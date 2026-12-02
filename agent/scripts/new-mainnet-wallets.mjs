// Creates agent/.env.mainnet with three fresh wallets and a GitHub webhook secret.
// Prints addresses only; private keys stay in the file (mode 600). Refuses to overwrite.
import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";

const file = new URL("../.env.mainnet", import.meta.url);
if (existsSync(file)) {
  console.error("agent/.env.mainnet already exists; not overwriting it.");
  process.exit(1);
}

const roles = [
  ["DEPLOYER_PRIVATE_KEY", "Deployer (owns the registry)"],
  ["AGENT_PRIVATE_KEY", "Agent (ERC-8004 identity, approves and pays out)"],
  ["CLIENT_PRIVATE_KEY", "Client (the payer: funds the Altana wallet)"],
];
const keys = roles.map(([name, label]) => { const k = generatePrivateKey(); return { name, label, k, addr: privateKeyToAddress(k) }; });

const body = `# Celo mainnet settings. NEVER commit or share this file. Back it up somewhere safe (password manager).
# Created ${new Date().toISOString().slice(0, 10)}. Run mainnet commands with: pnpm --filter agent cli:mainnet <command>
CHAIN_ID=42220
RPC_URL=https://forno.celo.org
PORT=8787
WEB_URL=http://localhost:3100

${keys.map((x) => `# ${x.label}: ${x.addr}\n${x.name}=${x.k}`).join("\n")}

GITHUB_WEBHOOK_SECRET=${randomBytes(32).toString("hex")}

# Fill these in as we go:
# ATTRIBUTION_CODE=        # from hackathon enrolment
# REGISTRY_ADDRESS=        # after the mainnet deploy
# DEPLOYED_AT_BLOCK=
# ERC8004_AGENT_ID=        # printed by register-agent
# TEXTILE_API_KEY=
# X402_API_KEY=
`;
writeFileSync(file, body, { mode: 0o600 });
for (const x of keys) console.log(`${x.label.padEnd(50)} ${x.addr}`);
