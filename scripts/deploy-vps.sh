#!/bin/bash
# Build the committed code (git HEAD) on this machine and run it on the VPS:
#   talentify-agent (127.0.0.1:8792) and talentify-web (127.0.0.1:8793) on a private "talentify" network,
#   behind nginx (talentify.<domain> → web, api.talentify.<domain> → agent).
# Builds happen locally (the web as a Next.js standalone build, so no install runs under emulation);
# the server only loads images. Secrets: /opt/talentify/agent.env on the server is created by hand once and
# is never touched here. The agent's data volume (/opt/talentify/data) is kept.
#
# Usage: HOST=root@38.49.213.208 DOMAIN=talentify.mrnetwork.tech scripts/deploy-vps.sh
set -euo pipefail
HOST=${HOST:?set HOST, e.g. root@1.2.3.4}
DOMAIN=${DOMAIN:-talentify.mrnetwork.tech}
REPO=$(cd "$(dirname "$0")/.." && pwd)
REV=$(git -C "$REPO" rev-parse --short HEAD)
WORK=$(mktemp -d)
SSH="ssh -o BatchMode=yes $HOST"
trap 'rm -rf "$WORK"' EXIT

echo "1) export $REV"
git -C "$REPO" archive HEAD | tar -x -C "$WORK"

echo "2) agent image (linux/amd64)"
docker build --platform linux/amd64 -f "$WORK/Dockerfile.agent" -t "talentify-agent:$REV" "$WORK" | tail -1

echo "3) web standalone build + image"
(cd "$WORK" && pnpm install --frozen-lockfile --filter @talentify/web... >/dev/null)
(cd "$WORK/web" && AGENT_ORIGIN=http://talentify-agent:8787 NEXT_PUBLIC_PASSKEY_RP_ID="$DOMAIN" \
  NEXT_PUBLIC_RPC_URL=https://forno.celo.org NEXT_TELEMETRY_DISABLED=1 pnpm exec next build >/dev/null)
find "$WORK/web/.next/standalone/node_modules/.pnpm" -maxdepth 1 -name "@img+sharp-*darwin*" -exec rm -r {} + 2>/dev/null || true
docker build --platform linux/amd64 -f "$WORK/Dockerfile.web" -t "talentify-web:$REV" "$WORK/web" | tail -1

echo "4) upload"
docker save "talentify-agent:$REV" "talentify-web:$REV" | gzip -1 | $SSH 'gunzip | docker load' | tail -2

echo "5) restart containers"
$SSH "set -e
test -f /opt/talentify/agent.env || { echo 'missing /opt/talentify/agent.env'; exit 1; }
docker network inspect talentify >/dev/null 2>&1 || docker network create talentify >/dev/null
docker rm -f talentify-agent >/dev/null 2>&1 || true
docker run -d --name talentify-agent --network talentify --restart unless-stopped --memory 512m --cpus 1 \
  -p 127.0.0.1:8792:8787 --env-file /opt/talentify/agent.env \
  -e PORT=8787 -e DATA_DIR=/data -e PUBLIC_URL=https://api.$DOMAIN -e WEB_URL=https://$DOMAIN \
  -v /opt/talentify/data:/data talentify-agent:$REV >/dev/null
docker rm -f talentify-web >/dev/null 2>&1 || true
docker run -d --name talentify-web --network talentify --restart unless-stopped --memory 384m --cpus 1 \
  -p 127.0.0.1:8793:3000 talentify-web:$REV >/dev/null
for i in \$(seq 1 30); do curl -s -m 3 http://127.0.0.1:8792/health | grep -q ok && break; sleep 2; done
for i in \$(seq 1 30); do curl -s -o /dev/null -w '%{http_code}' -m 3 http://127.0.0.1:8793/ | grep -q 200 && break; sleep 2; done
echo \"   agent \$(curl -s http://127.0.0.1:8792/health) · web \$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8793/client/wallet)\"
docker image prune -f --filter 'label!=keep' --filter 'dangling=true' >/dev/null || true"
echo "deployed $REV"
