# Talentify

Verified-talent payout agent on Celo. Pays Self-verified contributors in cNGN after contribution approval, settled atomically (USD₮ → cNGN → contributor) under a capped, revocable session.

```
contracts/        Foundry — TalentifyRegistry.sol (+ mocks for local), 22 tests incl. fuzz
agent/            TypeScript agent — CLI (spec §10 commands), HTTP API, autopilot payer
packages/shared/  ABIs, chain config, DTO types, formatters (shared by agent + web)
web/              Next.js 16 — landing, client dashboard, contributor portal, public ledger, receipts
```

## Run locally

```bash
pnpm install
anvil --port 8555 --chain-id 31337          # terminal 1 (local chain)
pnpm deploy:local && pnpm seed              # deploy mocks + registry, seed demo data
pnpm agent                                  # terminal 2 → http://localhost:8787
pnpm web                                    # terminal 3 → http://localhost:3100
```

In the web app, **Connect wallet → Demo personas** gives one-click local wallets (anvil dev accounts):
client, two verified contributors, and an unverified newcomer to demo Self onboarding.

Anvil state is in-memory: after restarting it, re-run `pnpm deploy:local && pnpm seed` and delete `agent/data/store-31337.json`.

## Agent CLI

```bash
cd agent
pnpm cli stats
pnpm cli list-pending
pnpm cli quote --amount 50000
pnpm cli create-contribution --contributor self:mock-… --amount 25000 --desc "Docs fix"
pnpm cli approve-contribution --id 0x…
pnpm cli execute-payout --id 0x…
pnpm cli check-session
pnpm cli receipt --tx 0x…
pnpm cli register-agent            # ERC-8004 (needs ERC8004_IDENTITY_REGISTRY)
```

## Guardrails (enforced on-chain in TalentifyRegistry)

- Only verifier-registered (Self-verified) contributors can be paid; suspension blocks payouts.
- pending → approved → paid; a contribution id can be paid exactly once.
- Recipient must receive exactly `amountCngn`; spend is bounded by the quote's `maxUsdtIn`; leftover refunded.
- Agent spends under a per-client operator grant: cap per period, expiry, one-click revoke.
- Every payout emits `PayoutExecuted` with the attribution tag; agent txs also carry it as a calldata suffix.

## Integration status

| Piece | Status |
|---|---|
| Registry, atomic payout, caps, double-pay guard | ✅ done, tested |
| Agent CLI + API + autopilot | ✅ done |
| Web: client / contributor / ledger / receipts | ✅ done |
| Textile FX (RFQ + on-chain adapter) | ⏳ needs sponsor docs — `agent/src/providers/fx.ts` |
| Altana session keys | ⏳ needs sponsor docs — `agent/src/providers/session.ts` |
| Self verification | ⏳ needs sponsor docs — `agent/src/providers/identity.ts` |
| ERC-8004 registration | ⏳ needs registry address — `agent/src/providers/erc8004.ts` |

The agent refuses to start on Celo mainnet with mock FX or mock identity.
