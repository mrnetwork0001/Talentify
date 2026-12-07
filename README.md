# Talentify

**An on-chain agent on Celo that pays verified people in their own local stablecoin, only for work a client approved.**

A client funds a capped agent wallet with USD₮ (Tether's US dollar stablecoin). A contributor proves once with Self Agent ID that they are a unique real person, and picks how they are paid: cNGN, IDRX, wARS, wBRL, wMXN or wCOP. When work is approved (a click, a CSV payroll row, a merged GitHub pull request or a claim from a verified agent), the Talentify agent takes an exact-output quote from Textile FX (foreign exchange), then swaps and pays in **one atomic transaction** from the client's own wallet (Altana on mainnet). Everything is measured against one rule: **the contributor receives exactly the amount owed, in their currency, or nothing moves.**

Built for Celo's "Agents Open for Business" hackathon (submissions close 7 Dec 2026) · **Live on Celo mainnet** · App: https://talentify.mrnetwork.tech · Agent API: https://api.talentify.mrnetwork.tech/api/stats · Demo: [YouTube](https://www.youtube.com/watch?v=hngRDNBC2Mk) · Code: [github.com/mrnetwork0001/Talentify](https://github.com/mrnetwork0001/Talentify)

![The Talentify landing page: "Pay talent in their own currency, only for approved work", with the first mainnet payout note for ₦1,500](docs/screenshots/landing.jpg)

**Judges, start here:** the [demo video](https://www.youtube.com/watch?v=hngRDNBC2Mk) (2:50), then the public ledger at https://talentify.mrnetwork.tech/ledger, which needs no wallet. The first payout settled on mainnet on 3 Dec 2026: exactly ₦1,500 cNGN to a Self-verified contributor, converted from USD₮ on Textile FX and paid from the client's passkey wallet in [one transaction](https://celoscan.io/tx/0x6245a954284a8112ea7a2c243a057e256053e7d6a815acb75c1521f9b514bce0). On 4 Dec the first contributor outside the team, Raphael, a tester in Nigeria, was paid exactly ₦1,500 cNGN six seconds after the work was approved ([tx](https://celoscan.io/tx/0x964bef590dad767dad312fd5d7fdc03dbc34666cbc27014ea27c7b9cb5fbf972)). Three payouts have settled so far: one to the team's own claimer agent and two to Raphael. Everything below is on Celo mainnet (chain 42220). The agent's registration and the payouts carry the ERC-8021 attribution tag `celo_6b4e55205899`. Altana's session grant and revoke go out untagged (a known SDK gap, described under Attribution), and so does the x402 claim fee settlement:

| What | Where |
| --- | --- |
| `TalentifyRegistry` | [`0x30ad98Ab8082C85595DAC17604566B81aa771Cd7`](https://celoscan.io/address/0x30ad98Ab8082C85595DAC17604566B81aa771Cd7), block 84,343,674 |
| Talentify agent (ERC-8004 identity #10219, Self Agent ID #250, x402 PayTo) | [`0xeD77A5A4857f6043bA57476e137BC9b51c0eA836`](https://celoscan.io/address/0xeD77A5A4857f6043bA57476e137BC9b51c0eA836) · [registration tx](https://celoscan.io/tx/0x0bcfd9b271e037c5ab5972a6ad707d2763510b981abaca08b5c69b299bb70c34) · [set-URI tx](https://celoscan.io/tx/0xdec2bbdb1e905f984f9b985981be8e3f9021cfb638f97b391170c15f5196ea51) to [its registration file](https://api.talentify.mrnetwork.tech/.well-known/agent-registration.json) · look up #10219 on [8004scan](https://8004scan.io) |
| Talentify's own Self Agent ID #250, owned by the agent wallet above (a real person stands behind the agent) | Self agent key [`0x4Eae1983502b6102B242c64b445A98a9dC607E47`](https://celoscan.io/address/0x4Eae1983502b6102B242c64b445A98a9dC607E47) on Self's Agent ID registry [`0xaC3D…5944`](https://celoscan.io/address/0xaC3DF9ABf80d0F5c020C06B04Cced27763355944) |
| First x402 claim settled: a Self-signed `POST /x402/claims` paying the $0.01 USD₮ fee to the agent | [settlement tx](https://celoscan.io/tx/0x2e90982090d4b0f75d909cbe3f8cb7f61d2f9011046878555ee06e003208e683) · claimer agent (Self Agent ID #251) [`0xA7B469bc23Df795e8C3e02cB67c9C475D618988c`](https://celoscan.io/address/0xA7B469bc23Df795e8C3e02cB67c9C475D618988c), registered as a contributor in [this tx](https://celoscan.io/tx/0x0d042a01462794884c68aad6078bdcb34b3fed76855e052967f64d1a1f77e04d) |
| First client's payer: an Altana smart agentic wallet controlled by a passkey, created on the website | [`0x2aB54C10c29328c2BcFCa1b57dDeCA9Ac7A3122F`](https://celoscan.io/address/0x2aB54C10c29328c2BcFCa1b57dDeCA9Ac7A3122F) · agent session key [`0xde447b2DF069D42b07A778e3f1643da98EdF5841`](https://celoscan.io/address/0xde447b2DF069D42b07A778e3f1643da98EdF5841) (epoch 2), 8 USD₮ a week, expiry 18 Dec 2026 · payer since [this tx](https://celoscan.io/tx/0xe067ac1c8bf30f3c9a54ca9411fdd1d6e81107264ccdf918084835e1529b3243) · session [grant](https://celoscan.io/tx/0x2a7c29f5e3dfedaa03be86f2c4ef20261b7473b1f0882f88a074024fc14ebd8b), then **Change cap**: [new key granted](https://celoscan.io/tx/0xa8de91c315b131d215ae3f626a5f5268635e9710cfb35dcbc7d7cfb0e5efe72f), [old key revoked](https://celoscan.io/tx/0xfff04abfb68af320fdcecf74e0a0236852a185f02c879184e30a49747fd06c9b) |
| **First payout**: an x402 claim by contributor #251, approved, then paid by the autopilot from the passkey wallet's session | [`0x6245…bce0`](https://celoscan.io/tx/0x6245a954284a8112ea7a2c243a057e256053e7d6a815acb75c1521f9b514bce0): 1.040656 USD₮ to the Textile maker (plus a 0.000208 USD₮ Textile fee), exactly ₦1,500 cNGN to [`0xA7B4…988c`](https://celoscan.io/address/0xA7B469bc23Df795e8C3e02cB67c9C475D618988c); ERC-8021 tagged (Celo's `verifyTx` credits `altana` and `celo_6b4e55205899`) and it gave the agent its first ERC-8004 feedback (3 now, one per payout) |
| **First outside contributor**: Raphael (Self Agent ID #257, linked mode) verified with Self, chose cNGN, and was paid for testing the contributor onboarding: recorded and approved by the agent, paid by the autopilot | [`0x964b…f972`](https://celoscan.io/tx/0x964bef590dad767dad312fd5d7fdc03dbc34666cbc27014ea27c7b9cb5fbf972): exactly ₦1,500 cNGN to [`0x1EA0…a88E`](https://celoscan.io/address/0x1EA05E3CB37CBF17d94fAc2208A3afc3B90ba88E) for 1.038085 USD₮, paid six seconds after approval from the passkey wallet's session; ERC-8021 tagged `celo_6b4e55205899` |
| First client's identity (its earlier Altana wallet, made with the CLI) | [`0xCc4c18c8474326801412241dba0d6f83a38bF0B1`](https://celoscan.io/address/0xCc4c18c8474326801412241dba0d6f83a38bF0B1) (EIP-7702) · session [grant](https://celoscan.io/tx/0xebae0814b464fd2970949f8caf95d3064c890258f395e08f4db4793ac35b36c5), [revoke](https://celoscan.io/tx/0x5907f46558cf078093af282cb78a50758e49870f5de4c37296b7100a1841710c), [re-grant](https://celoscan.io/tx/0x120c032a312713f6b1036d380ca2c44b5fd3a828c0f5ae6eaa73e73e0cdd08b0); it no longer pays, it is the client |

---

## Four verbs

Connect any browser wallet (MetaMask, MiniPay or another injected wallet). The app asks the wallet to add and switch to Celo mainnet, and every transaction checks the network before signing.

| Verb | What it is | Try it |
| --- | --- | --- |
| **Verify** | A contributor taps **Verify with Self** and scans a QR code with the Self app: a zero-knowledge passport check. Self creates an agent owned by the contributor's own wallet ("linked" mode), so payouts still arrive in the wallet they already use. `registerSelfOwner()` checks on Self's registry that the caller owns the agent, that it has a human proof and that the proof is fresh, binds the human's nullifier to one contributor and stores the payout currency. A second registration by the same human reverts with `HumanAlreadyRegistered`. | `/contributor` → **Verify with Self** → pick a currency → **Register as a contributor**. |
| **Approve** | A client records work in the contributor's currency, with a live Textile quote showing what it will cost in USD₮. Contributions move `pending → approved → paid` (or `rejected`) in `TalentifyRegistry`. Only the client or an approver it named can create or approve. | `/client/new`, then approve on `/client/contributions`. |
| **Pay** | The autopilot (every 4 seconds) finds approved work, groups it per client, takes one firm Textile quote per currency with the client's Altana wallet as taker, and sends one batch through the client's session: approve USD₮, swap, approve, `settle()` for each payout, ERC-8004 feedback. *If any call fails (a stale Self proof, a spent cap, an expired quote), the whole batch reverts and no money moves.* | Approve something on `/client/contributions`, or tick several rows and press **Pay**. |
| **Prove** | Every payout emits `PayoutSettled` with the amount, the USD₮ spent, the payer and the attribution tag. The public ledger lists them all; each has a printable receipt with the quote, the effective rate and the batch size. | `/ledger` (no wallet), then any row's receipt → **Print / save as PDF**. |

### More to explore

| Feature | What it is | Where |
| --- | --- | --- |
| **Payroll run** | Paste a CSV (comma-separated values) of `recipient,amount,description`, 1 to 25 rows. Recipient is `@github` (only for a contributor who [proved their GitHub](#github-merge--payout)), a `0x` address or a Self ID; amount is in the contributor's currency or `$25` for US dollars at Textile's price. The client signs the file's hash once, and every row is created, approved and paid in **one** transaction. | `/client/payroll` |
| **GitHub pay-on-merge** | Link a repo with a signed message, point its webhook at the agent, and label pull requests `bounty:$15`, `bounty:50000` or `bounty:50000 cngn`. On merge, the PR becomes a contribution with a unique reference (`keccak256("github:owner/repo#n")`), so a redelivered webhook cannot pay twice. New GitHub accounts (under `MIN_GITHUB_ACCOUNT_AGE_DAYS`, default 14) and authors who have not [proved their GitHub](#github-merge--payout) are left pending for a human. | `/client/github` |
| **x402 work claims** | A contributor's own Self-verified agent submits work over HTTP 402 payments ("x402"): it signs the request with `@selfxyz/agent-sdk` and pays a $0.01 USD₮ fee to the agent's PayTo address; the claim lands as **pending** for the client to approve. Self decides who is served (verified, fresh proof, registered contributor) and limits it to 5 claims per human per day; an unsigned or unverified request gets 403. The first claim fee settled on mainnet on 3 Dec 2026 ([tx](https://celoscan.io/tx/0x2e90982090d4b0f75d909cbe3f8cb7f61d2f9011046878555ee06e003208e683)). | `/client/claims`; from the CLI `self-register --as claimer`, `claimer-setup --url <agent>`, `claimer-claim --url <agent>` ([below](#x402-agent-claim)) |
| **Agent wallet** | The budget: the client's Altana wallet, USD₮ balance, weekly cap, expiry, session key and the 10-contract allowlist. On the website the client creates the wallet with a **passkey** (Face ID, Touch ID or a phone), funds it from their connected wallet and grants the agent a capped session with one passkey prompt; **Change cap**, **Revoke now**, **Withdraw funds** and **Find it with my passkey** (from another browser) are on the same page. Altana's SDK does not accept browser-extension wallets as signers yet, so the passkey is the wallet's admin; the CLI (`altana-setup`, `altana-revoke`) still sets up a wallet on the client's own address with an admin key. | `/client/wallet` |
| **Overview** | The next thing to do (no wallet yet, nothing to approve, a held payout and why), the budget, and recent work. | `/client` |
| **Passbook** | A contributor's own payouts and pending work, their Self status and their currency, which they can change for future work with `setMyPayoutToken()`. Contributors also prove their GitHub handle here with a signed public gist. | `/contributor` |
| **Prove GitHub** | A contributor's own page, with its own sidebar entry under Get paid, for proving their GitHub handle: their payout wallet signs a one-line note, they publish it as a public gist, and their merged bounty PRs can then pay without the client's approval (new GitHub accounts still wait) ([how it is checked](#github-merge--payout)). | `/prove-github` |
| **Agent CLI** | `register-agent`, `set-agent-uri`, `altana-setup`, `altana-revoke`, `quote-check`, `self-register` (`--as agent` or `--as claimer`), `claimer-setup` (`--url` for a hosted agent), `claimer-claim` (`--url`), `add-contributor` (local chain only), `self-check`, `create-contribution`, `approve-contribution`, `reject-contribution`, `list`, `execute-payout`, `payroll`, `check-session`, `list-pending`, `receipt`, `quote`, `stats`, `github-simulate`. `--json` for machine output. | `cd agent && pnpm cli:mainnet <command>` |
| **ERC-8004 identity** | Agent #10219. Its registration file (name, services, capabilities, registry address, attribution code) is served by the agent. It was registered as a `data:` URI until the agent had a public URL; `set-agent-uri` then pointed it at https://api.talentify.mrnetwork.tech/.well-known/agent-registration.json ([tx](https://celoscan.io/tx/0xdec2bbdb1e905f984f9b985981be8e3f9021cfb638f97b391170c15f5196ea51)). The same wallet also owns Talentify's own Self Agent ID #250 (made with `self-register --as agent`), so a real person stands behind the agent. | `GET /.well-known/agent-registration.json` |

**The shell.** The landing page `/` has a top header; on phones a burger opens a drawer from the right. The app section has a collapsible left sidebar that folds to an icon rail (press `[` to toggle; the choice is remembered in the browser), and on phones a bottom bar plus a `/more` page for the rest. Receipts are print-ready pages with their own layout. The landing page's rate board reads `GET /api/rates`, a live Textile price for $1 in each corridor, cached for 60 seconds.

## Why the Celo primitives are essential

Talentify is a gate in front of money. Each gate is a sponsor primitive, enforced on-chain, not a promise in a database.

- **No Self proof, no payee.** `registerSelfOwner()` checks `ownerOf`, `hasHumanProof`, `isProofFresh` and `getHumanNullifier` on Self's registry (`registerSelfAgent()` does the same for an agent key that registers itself), and `settle()` calls `isProofFresh` again at payout time, because a verified agent stays verified after its proof expires (`contracts/src/TalentifyRegistry.sol`, `registerSelfOwner`, `_selfCheck` and `settle`). The registry also has an operator path, `registerContributor`, for the local test chain; it does not re-check Self at payout, and the agent refuses it on mainnet, so every mainnet payee came in through Self.
- **No Textile, no local currency.** The agent asks Textile's RFQ (request for quote) API for an *exact-output* quote (`buyAmount`, not `sellAmount`) bound to the client's wallet as taker (authenticated with a Textile live key), and puts Textile's own swap calldata inside the batch (`agent/src/providers/fx.ts`, `TextileFx.quote`). A quote for less than the amount owed is refused before anything is sent.
- **No agent wallet, no budget.** The agent never holds the client's key. It signs with a session key the client granted: a USD₮ cap per period, an allowlist of contracts and an expiry, revocable in one transaction (`agent/src/providers/wallet.ts`; the local twin `contracts/src/mocks/MockAgentWallet.sol` enforces the same rules and is what the tests run against).
- **No registry, no double pay.** A contribution is paid once: `settle()` requires `Approved`, flips it to `Paid` before transferring, measures the recipient's balance before and after, and reverts with `Underdelivered` if it got less. Only the client or its registered payer (`payerOf`) may settle.
- **No client, no reputation.** ERC-8004 feedback (`giveFeedback(agentId, 100, "payout", …)`) is written by the *client's* wallet inside the payout batch, so every point of the agent's reputation is tied to a real settled payout; the agent cannot rate itself.

## Architecture

Talentify has four layers:
- **The chain:** Celo mainnet holds the registry, the client's agent wallet, the Textile reactor, Self's registry, the ERC-8004 registries and the seven tokens.
- **The agent:** one Node process (`agent/`) with an HTTP API built on Hono, the payout engine, the autopilot and one provider per integration.
- **The web app:** Next.js 16 (`web/`), reading the agent's API and sending the client's and contributor's own transactions with wagmi.
- **The services:** Textile's RFQ API, Altana's relay, the Celo x402 facilitator and GitHub.

### System overview

```mermaid
flowchart LR
  subgraph People["People and agents"]
    direction TB
    CLIENT["Client or DAO<br/>browser wallet or MiniPay"]
    CONTRIB["Contributor<br/>Self Agent ID wallet"]
    SAGENT["Contributor's own agent<br/>@selfxyz/agent-sdk"]
    GH["GitHub repo<br/>merged PR, bounty label"]
  end

  subgraph Web["Next.js 16 web app"]
    direction TB
    SITE["Landing and receipts"]
    APP["Client desk, contributor<br/>portal, public ledger"]
  end

  subgraph Agent["Talentify agent, Node + Hono"]
    direction TB
    API["HTTP API<br/>agent/src/server.ts"]
    CORE["Payout engine + autopilot<br/>agent/src/talentify.ts"]
    PROV["Providers<br/>fx, wallet, identity,<br/>erc8004, github"]
    STORE[("Sidecar store<br/>data/store-chainId.json")]
    API --> CORE --> PROV
    CORE --> STORE
  end

  subgraph Services["Off-chain services"]
    direction TB
    TEXTILE["Textile RFQ v2"]
    ALTANA["Altana relay"]
    X402["Celo x402 facilitator"]
    GHAPI["GitHub REST API"]
  end

  subgraph Celo["Celo mainnet, chain 42220"]
    direction TB
    REG["TalentifyRegistry<br/>contributors, contributions"]
    WALLET["Client's Altana wallet<br/>holds USD₮, session-capped"]
    REACTOR["Textile LimitOrderReactor"]
    SELFREG["Self Agent ID registry"]
    E8004["ERC-8004 identity<br/>and reputation"]
  end

  CLIENT --> APP
  CONTRIB --> APP
  SITE -- "REST" --> API
  CLIENT -- "own txs: approve, setPayer" --> REG
  CONTRIB -- "own tx: registerSelfOwner" --> REG
  APP -- "REST" --> API
  SAGENT -- "signed POST /x402/claims" --> API
  GH -- "webhook, HMAC-SHA256" --> API
  PROV -- "exact-output quote" --> TEXTILE
  PROV -- "session-key batch" --> ALTANA
  PROV -- "verify and settle fee" --> X402
  PROV -- "account age" --> GHAPI
  PROV -. "eth_call only" .-> SELFREG
  ALTANA --> WALLET
  WALLET -- "swap" --> REACTOR
  WALLET -- "settle" --> REG
  WALLET -- "giveFeedback" --> E8004
  REG -- "isProofFresh at payout" --> SELFREG
```

**The chain is the source of truth.** Contributors, contributions, statuses, amounts and payouts all live in `TalentifyRegistry`. The agent's store (`agent/data/store-<chainId>.json`) only holds what enriches a receipt or drives automation: description text (the chain stores its hash), the quote used, payout transaction hashes, linked GitHub repos, which clients accept claims, claim counts per human, cached GitHub signals, GitHub proofs and serialized Altana sessions. Delete it and every payout can still be verified from `PayoutSettled` events, which the agent re-indexes from `DEPLOYED_AT_BLOCK` in chunks of 10,000 blocks.

**One code path, two sets of providers.** Each integration has a mainnet provider and a local twin behind the same interface: `TextileFx` / `LocalTextile`, `AltanaWallet` / `LocalAgentWallet`, and `SelfAgentId` and the ERC-8004 calls pointed at either the real registries or contracts with the same signatures (`contracts/src/mocks/`). `agent/src/config.ts` picks them by chain and refuses to start on a public chain with the local FX or wallet stand-ins.

### Who holds which key

```mermaid
flowchart LR
  subgraph Keys["Keys"]
    direction TB
    ADMIN["Client admin key<br/>the client's own wallet"]
    SESSION["Agent session key<br/>agent server"]
    AGENT["Agent key<br/>agent server"]
    CONTRIB["Contributor key<br/>their own wallet,<br/>owner of their Self agent"]
    OWNER["Registry owner<br/>deployer"]
  end
  subgraph Chain["On Celo"]
    direction TB
    WALLET["Client's agent wallet<br/>Altana on mainnet"]
    REG["TalentifyRegistry"]
    ID["ERC-8004 identity"]
  end
  ADMIN -- "create, grant, revoke" --> WALLET
  SESSION -- "execute a batch inside<br/>cap, allowlist, expiry" --> WALLET
  WALLET -- "settle as payerOf client" --> REG
  ADMIN -- "approve, reject, setPayer" --> REG
  AGENT -- "record and approve<br/>as an approver" --> REG
  CONTRIB -- "registerSelfOwner" --> REG
  OWNER -- "verifiers, tokens, cap" --> REG
  AGENT -- "register agentURI" --> ID
```

| Key | Lives in | Can | Can never |
| --- | --- | --- | --- |
| Client admin key | The client's own wallet. For a wallet made on the website, a passkey on the client's device. `CLIENT_PRIVATE_KEY` is read only by the one-off `altana-setup` and `altana-revoke` CLI commands, never by the running agent. | Create the agent wallet, grant, change or revoke the session in one transaction, fund it, set the payer, name approvers, approve or reject work | Pay someone who is not an active contributor, pay a Self-linked contributor whose proof expired, or pay a contribution twice |
| Agent session key (`AGENT_SESSION_PRIVATE_KEY`, defaults to `AGENT_PRIVATE_KEY`) | Agent server. Passkey wallets get a key derived from it per client, per wallet and per epoch. | Send batches from the client's wallet to the allowlisted contracts, within the USD₮ cap per period, before expiry | Call a contract off the allowlist, spend past the cap, act after a revoke or after expiry, or touch the client's admin rights |
| Agent key (`AGENT_PRIVATE_KEY`) | Agent server | Register contributors (it is a verifier), create, approve and reject work for clients that made it an approver, register the ERC-8004 identity | Call `settle()` (only the client or `payerOf(client)` can), move any client's USD₮, or give itself reputation |
| Registry owner | The deployer key (`DEPLOYER_PRIVATE_KEY`) | Add or remove verifiers and payout tokens, set the Self registry, set the weekly cap per human, transfer ownership | Approve, settle or move funds |
| Contributor key | The contributor's own wallet, which owns their Self agent (linked mode; a CLI-made Self agent registers its own key with `registerSelfAgent`) | Register once, choose the currency of future work | Register a second contributor for the same human, or change the currency of work already recorded |

Two honest limits. The session allowlist is per contract, not per function, so within its limits the session key could call `transfer` on an allowlisted token: the worst case is the USD₮ cap per period plus each local stablecoin's weekly spend limit (below), which is why the cap should be sized to one week of payroll and the wallet should not hold local stablecoins between payouts. And the registry owner is trusted: it chooses the Self registry and the verifiers, and ownership transfer is one step. A multisig owner is recommended for mainnet.

### The payout pipeline

```mermaid
flowchart TB
  subgraph REC["Step 1: record and approve"]
    direction LR
    SRC["Sources<br/>client desk, CSV payroll,<br/>GitHub merge, x402 claim"] --> CRE["createContribution<br/>pending, amount in the<br/>contributor's currency"]
    CRE --> APPR["approveContribution<br/>client or its approver"]
  end
  subgraph PREP["Step 2: prepare, off-chain in the agent"]
    direction LR
    PICK["Autopilot or Pay<br/>one batch per client"] --> CHECK["Pre-checks<br/>approved, active,<br/>Self proof fresh, session,<br/>cap, balance, weekly cap"]
    CHECK --> QUOTE["Firm Textile quote<br/>per currency, exact output,<br/>taker = client wallet"]
  end
  subgraph CHAIN["Step 3: one transaction on Celo"]
    direction LR
    BATCH["Batch: approve USD₮,<br/>swap, approve token,<br/>settle x n, giveFeedback"] --> EXEC["execute from the<br/>client's agent wallet"]
    EXEC --> SETTLE["settle re-checks on-chain<br/>exact amount or revert"]
    SETTLE --> OUT["PayoutSettled<br/>receipt, ledger"]
  end
  REC --> PREP --> CHAIN
```

`Talentify.pay()` (`agent/src/talentify.ts`) is the one function every source ends in. It checks everything it can off-chain first so a failure explains itself ("Self proof has expired, they must refresh it in the Self app"), then the registry and the wallet check the same rules again on-chain. The USD₮ of each quote is split across its rows in proportion to their amounts, recorded as `usdtIn` on each receipt and counted against that person's weekly cap. USD₮ allowances are reset to zero before being raised, because USD₮ requires it.

### Approve → autopilot batch payout

```mermaid
sequenceDiagram
  autonumber
  actor C as Client
  participant R as TalentifyRegistry
  participant A as Agent autopilot
  participant S as Self registry
  participant T as Textile RFQ
  participant W as Client agent wallet
  participant X as Textile reactor
  participant P as ERC-8004 reputation

  C->>R: approveContribution, two rows, own wallet
  loop every POLL_INTERVAL_MS, 4 s by default
    A->>R: list approved work, group by client
  end
  A->>S: isProofFresh for each Self-linked payee
  A->>W: session live, cap left, USD₮ balance
  A->>R: humanRemainingThisWeek per human
  A->>T: one quote per currency, exact buyAmount, taker W
  T-->>A: takerPays, swap calldata, expiry
  Note over A: refuses if cap or balance is short<br/>or a quote has expired
  A->>W: execute(batch) signed by the session key
  W->>X: approve USD₮, fill the swap
  X-->>W: exactly the cNGN and wARS owed
  W->>R: approve tokens, settle each row
  R->>S: isProofFresh again, on-chain
  R-->>R: transfer the exact amount to each payee
  W->>P: giveFeedback, value 100, tag payout
  A-->>C: one transaction, one receipt per row
```

The local seed runs exactly this: ₦77,500 cNGN to *demo-tunde* and ARS 25,000 wARS to *demo-valentina*, two currencies and two quotes, settled in one transaction.

### GitHub merge → payout

```mermaid
sequenceDiagram
  autonumber
  actor M as Maintainer
  participant G as GitHub
  participant A as Agent webhook
  participant L as Signal lookup
  participant T as Textile RFQ
  participant R as TalentifyRegistry

  M->>G: merge a PR labelled bounty:$15
  G->>A: pull_request closed and merged, signed
  A->>A: check X-Hub-Signature-256, repo linked to a client
  A->>R: author must be an active contributor
  A->>A: look up the author's GitHub proof
  A->>R: contributionByRef must be empty, else already recorded
  A->>T: preview $15 into the author's currency
  A->>L: account age signal
  alt X402_LOOKUP_URL is set
    L-->>A: profile bought over x402 from the client session
  else default
    L-->>A: free GitHub REST profile
  end
  alt handle proven and account old enough
    A->>R: createContribution and approveContribution
    Note over A,R: the autopilot pays it like any approved work
  else not proven, too new, or the lookup failed
    A->>R: createContribution, left pending
    Note over A,R: a person approves it on /client/contributions
  end
```

Without `GITHUB_WEBHOOK_SECRET` the webhook answers 503 on any public chain; locally it accepts unsigned events so `pnpm cli github-simulate` (in `agent/`) works. A signal lookup never pays or blocks on its own: if it fails, the bounty waits for a person.

**Prove your GitHub.** A handle typed at registration is only a claim, so a bounty pays automatically only to a contributor who has proved it. Contributors do this on the **Prove GitHub** page (`/prove-github`), which has its own sidebar entry under Get paid. There, the contributor's payout wallet signs `Talentify: my GitHub is @handle, payouts to 0x….` (no gas, nothing moves) and they paste that line and a `Signature: 0x…` line into a public gist on their GitHub account. They paste the gist link back and the agent (`POST /api/github/prove`) reads the gist through GitHub's public API. It checks that the gist is public, that its owner is the registered handle, that it is not a fork and has no revisions by anyone else, that one file holds only those two lines, and that the signature recovers to the contributor's payout address. It then keeps the proof with the owner's GitHub account number: one proof per handle, replaced only by a new proof for the same payout address. A merged PR pays without approval only when its author has that account number, so a renamed or reclaimed login does not inherit the proof. Merged bounties by anyone without a proof are still recorded, but left pending with the reason saved, and the client sees the payout wallet before approving. A payroll row can name `@handle` only for a proven handle. The client's pages show "GitHub ✓" next to proven handles. Each wallet gets 10 gist checks an hour, at least 20 seconds apart, and the agent stops checking gists while a quarter of GitHub's quota is left, so merged bounties can still check their authors; set `GITHUB_TOKEN` on mainnet for GitHub's higher limit.

### x402 agent claim

```mermaid
sequenceDiagram
  autonumber
  participant B as Contributor's agent
  participant A as Agent /x402/claims
  participant S as Self registry
  participant F as x402 facilitator
  participant R as TalentifyRegistry
  actor C as Client

  B->>A: POST a claim with x-self-agent signature headers
  A->>A: recover the signer, timestamp within 5 minutes
  A->>S: isVerifiedAgent and isProofFresh
  alt not verified, or proof stale
    A-->>B: 403, nothing recorded
  end
  opt x402 enabled, by default only on chain 42220
    A-->>B: 402 Payment Required, 0.01 USD₮ to the agent
    B->>A: retry with the payment signature
    A->>F: verify and settle with X402_API_KEY
  end
  A->>A: client accepts claims, at most 5 per human per day
  A->>R: createContribution, pending, source claim
  C->>R: approve or reject on /client/claims
  Note over C,R: approved claims are paid by the autopilot
```

Self decides who is served before anyone is asked to pay: the identity check runs before the payment middleware, so an unsigned or unverified request gets 403 and pays nothing. A claim is never auto-approved. A contributor who registered on the website with a linked Self agent can claim too: the agent finds them by human (`contributorKeyOfHuman`), falling back to the payout address.

**From the command line** (in `agent/`, with keys in `agent/.env.mainnet`):

```bash
pnpm cli:mainnet self-register --as claimer          # QR for the Self app; saves the claimer agent's key as CLAIMER_PRIVATE_KEY
pnpm cli:mainnet claimer-setup --url https://api.talentify.mrnetwork.tech
                                                     # gas and $0.03 USD₮ for the claimer, registerSelfAgent, client opens claims (signed)
pnpm cli:mainnet claimer-claim --url https://api.talentify.mrnetwork.tech --amount <n> --desc "<what was done>"
```

`claimer-claim` signs every attempt with `@selfxyz/agent-sdk`, including the retry `@x402/fetch` sends with the payment header (the exact body sent is the one signed), and prints the settlement transaction. Without `--url`, both commands talk to an agent on this machine. The first mainnet run: the claimer agent, Self Agent ID #251 ([`0xA7B4…988c`](https://celoscan.io/address/0xA7B469bc23Df795e8C3e02cB67c9C475D618988c)), registered as a contributor in [`0x0d04…e04d`](https://celoscan.io/tx/0x0d042a01462794884c68aad6078bdcb34b3fed76855e052967f64d1a1f77e04d), and its claim's $0.01 USD₮ fee settled to the agent wallet in [`0x2e90…e683`](https://celoscan.io/tx/0x2e90982090d4b0f75d909cbe3f8cb7f61d2f9011046878555ee06e003208e683).

**Check the three answers yourself.** The claim endpoint answers differently depending on who is asking:

| Request to `POST https://api.talentify.mrnetwork.tech/x402/claims` | Answer |
| --- | --- |
| No Self signature, or signed by an agent that is not Self-verified or whose proof expired | **403** `{"error":"Missing x-self-agent-* headers"}` (or `Not a Self-verified agent` / `Self proof expired`), before any payment is asked for |
| Signed by a Self-verified agent with a fresh proof, no payment | **402** with the x402 `payment-required` header ($0.01 USD₮ on Celo) |
| Signed and paid | **200**, the claim recorded for the client to approve, and the settlement in the `payment-response` header, e.g. [this one](https://celoscan.io/tx/0x2e90982090d4b0f75d909cbe3f8cb7f61d2f9011046878555ee06e003208e683) |
| The same signed request sent again | **403** `Replayed request: this signature was already used` (a signature is accepted once unpaid and once with its payment) |

```bash
# 403: anyone can try it, no keys needed
curl -s -X POST https://api.talentify.mrnetwork.tech/x402/claims -H 'content-type: application/json' -d '{}'
# 402 then 200: a Self-verified agent signs with @selfxyz/agent-sdk and pays with @x402/fetch (in agent/)
pnpm cli:mainnet claimer-claim --url https://api.talentify.mrnetwork.tech --amount 1500 --desc "test claim"
```

What the proof of a human changes here: one person cannot register as several contributors (the registry binds each Self human nullifier to one contributor), cannot be paid after their proof lapses (`settle()` re-checks it), and the claim endpoint limits each human, not each agent key, to 5 claims a day. A bot farm of fresh wallets gets 403.

### Failure path: one bad row reverts the whole batch

```mermaid
sequenceDiagram
  autonumber
  participant A as Agent
  participant W as Client agent wallet
  participant X as Textile reactor
  participant R as TalentifyRegistry
  participant S as Self registry

  A->>W: execute(batch): approve, swap, approve, settle x2
  W->>W: session live, target allowlisted, USD₮ within cap
  alt the approve is more than the cap left
    W-->>A: revert CapExceeded(remaining, requested)
  else within the cap
    W->>X: swap USD₮ for the exact cNGN
    W->>R: settle the first row
    R->>S: isProofFresh(agentId)
    S-->>R: false, the proof expired
    R-->>W: revert SelfProofStale
    W-->>A: revert CallFailed(index, reason)
  end
  Note over A,S: nothing happened: no USD₮ spent, no swap,<br/>nobody paid, rows stay approved
  A->>A: hold, retry row by row,<br/>back off from 10 s, doubling, up to 5 min
```

The agent checks the proof and the cap before sending, so this is the on-chain backstop for state that changes between the check and the block. The same revert covers `HumanCapExceeded`, `ContributorNotActive`, `BadStatus` (already paid) and an expired or replayed reactor order. Held payouts and their reasons are shown to the client (`GET /api/pending`).

### Onboarding

```mermaid
flowchart TB
  subgraph CL["Client setup"]
    direction LR
    C1["Admin key"] --> C2["Altana wallet<br/>own address, EIP-7702"]
    C2 --> C3["Grant session<br/>cap per week,<br/>allowlist, expiry"]
    C3 --> C4["Fund with USD₮"]
    C4 --> C5["setPayer and<br/>setApprover agent"]
  end
  subgraph CO["Contributor setup"]
    direction LR
    K1["Connect wallet"] --> K2["Verify with Self<br/>QR in the Self app"]
    K2 --> K3["Pick currency<br/>and GitHub handle"]
    K3 --> K4["registerSelfOwner<br/>one human, one payee"]
  end
  subgraph RUN["Every payout after that"]
    direction LR
    R1["Record, merge<br/>or claim"] --> R2["Approve"]
    R2 --> R3["Agent pays<br/>in one tx"]
    R3 --> R4["Receipt and ledger"]
  end
  CL -- "budget ready" --> RUN
  CO -- "payee ready" --> RUN
```

On the website (`/client/wallet`) the client connects their wallet, creates an Altana wallet with a passkey, funds it and grants the agent a session with one passkey prompt; the connected wallet then signs the session over to the agent and sends `setPayer` and `setApprover`. From the command line, `pnpm cli:mainnet altana-setup --cap 2.6 --days 14` does it on the client's own address instead: Altana turns it into a smart account (EIP-7702; a KeyStore registration fee of about 9 CELO for each key), grants the agent's session key and the agent sets the wallet as payer and itself as approver. The contributor's **Verify with Self** button starts a Self registration session in "linked" mode with their wallet as owner, shows the QR (or a deep link on a phone), and the page completes registration once Self writes the proof on Celo.

![The client's Agent wallet page: an Altana smart agentic wallet controlled by a passkey, with a live session of 8 USD₮ a week, its session key, expiry and allowlist, and the Change cap and Revoke now buttons (taken 3 Dec, before the revoke test; the current key is 0xde44…5841, expiry 18 Dec)](docs/screenshots/agent-wallet.jpg)

**Passkey wallets** (`web/src/lib/altana.ts`, agent routes `/api/altana/*`). The agent never sees the passkey. The browser grants a session to a key the agent derives from its master session key for this client, this wallet and an epoch: Altana never registers a revoked key again, so after a revoke the wallet moves to the next epoch's key. Before the wallet is funded, the agent keeps a copy of the passkey's public credential (signed for by the connected wallet), so **Find it with my passkey** works from any browser. The agent adopts a posted session only after checking the client's signature, that the session is for its derived key and allows every contract a payout calls, and that the key is on the wallet on-chain (`accountHasKey`). **Revoke now** is one passkey prompt, then a signed note the agent accepts only once the key is gone from the wallet.

**Spend limits and Change cap.** Altana spends a token from a session only if the session has a limit for it, so a grant carries the weekly USD₮ cap and a weekly limit for each payout stablecoin (`GET /api/altana/spend-limits`: the cap at Textile's live price with 50% headroom, or three times a reference price when Textile has no quote). A session without limits for the payout currencies is held with a message saying so. Altana never widens a key's permissions, so **Change cap** grants a session to the next epoch's key and then revokes the old key, two passkey prompts; Altana charges its CELO key fee again for the new key. The code path: `update()` in [`web/src/app/(app)/client/client-dashboard.tsx`](web/src/app/(app)/client/client-dashboard.tsx) calls `grant()` for the next epoch's key, then `revoke()` on the old one, both through `web/src/lib/altana.ts`. On mainnet this is how the first client moved from 2.50 to 8 USD₮ a week ([grant](https://celoscan.io/tx/0xa8de91c315b131d215ae3f626a5f5268635e9710cfb35dcbc7d7cfb0e5efe72f), [revoke](https://celoscan.io/tx/0xfff04abfb68af320fdcecf74e0a0236852a185f02c879184e30a49747fd06c9b)).

## Safety

`TalentifyRegistry` (`contracts/src/TalentifyRegistry.sol`) is the only place a payout can happen, and the client's agent wallet is the only place the money sits.

- **What the agent can and can never do.** It records and approves work only for clients that named it an approver, and pays only through the session the client granted. It cannot call `settle()` itself, never holds the client's admin key, and every batch it sends is bounded by the wallet's cap, allowlist and expiry.
- **Exact delivery.** `settle()` transfers exactly `amount` of the contribution's token from the payer and reverts with `Underdelivered(delivered, expected)` if the recipient's balance rose by less. The amount and currency are fixed when the work is recorded; changing your currency later only affects new work.
- **Hard limits and where they live.**
  - Session cap per period, allowlist and expiry: in the Altana wallet, enforced on-chain. The live session, on the passkey wallet, allows 8 USD₮ a week until 18 Dec 2026 over 10 contracts, with a weekly spend limit for each payout stablecoin.
  - Weekly USD₮ cap per verified human, across all clients: `humanWeeklyCapUsdt` (`HUMAN_WEEKLY_CAP_USDT` at deploy; off on mainnet).
  - One contributor per human: `contributorKeyOfHuman`. One contributor per payout address: `contributorKeyOf`.
  - One payment per contribution, and one contribution per external reference per client (`DuplicateRef`).
  - In the agent: at most 10 payouts a minute (`MAX_PAYOUTS_PER_MINUTE`), at most 25 rows per payroll, 240 API requests a minute per IP (`HTTP_RATE_LIMIT_PER_MIN`), 5 claims per human per day, and one payout in flight per contribution.
- **Price protection.** Quotes are exact-output and bound to the client's wallet as taker, so a quote cannot be filled by anyone else or deliver less. The agent refuses a Textile quote below the amount owed and refuses to send once the earliest quote in the batch has passed its own expiry, which Textile sets. Textile's minimum firm quote is about $1 per currency. The receipt shows the rate, the fee and the quote ID.
- **Kill switches.** The client revokes the session in one Altana transaction: **Revoke now** on `/client/wallet` for a passkey wallet, or `pnpm cli:mainnet altana-revoke` (done once on mainnet, see above). A revoked session key can never be registered again, so a re-grant uses a fresh key: the next epoch's derived key for a passkey wallet, or a new one from `agent/scripts/new-session-key.mjs` for the CLI. Before every payout the agent reads its key's state from the client's wallet (`accountHasKey`) and what is left of the weekly USD₮ cap for that key (the wallet's own `spendInfos`), so a revoke holds the next payout even if the client's revoke notice never reaches the agent, and the cap check uses what is left this week, not the full limit. The wallet enforces both on-chain anyway. Rotating the agent's master session key (`AGENT_SESSION_PRIVATE_KEY`) changes every derived key, so every passkey client would have to grant a new session; it is meant only for a compromised master key. The registry's verifiers can suspend a contributor, which blocks every payout to them. `AUTOPAY=false` stops the autopilot.
- **Mainnet refuses stand-ins.** `loadConfig()` throws "Refusing to run on a public chain with local FX or wallet stand-ins" unless `ALLOW_MOCKS_ON_MAINNET` is set, and the Self simulation route exists only on the local test chain. The web app runs on Celo mainnet only.
- **Signed client actions.** Linking a repo, turning claims on or off and running a CSV payroll each need the client's signature over an exact message (`GET /api/messages`); a payroll signature covers the hash of the whole file. GitHub webhooks are checked with HMAC-SHA256 in constant time.
- **Attribution.** The agent appends the ERC-8021 suffix for `celo_6b4e55205899` (built with `@celo/attribution-tags`) to every transaction it sends from its own wallet, the web app does the same for the client's and contributor's own transactions, Altana `execute` batches carry `altana,celo_6b4e55205899` (Altana tags the batch's last call), the agent appends the tag to Textile's swap call itself (`transactions.swap.data`), and Textile quotes carry it as a builder code. Celo's `verifyTx` credits the agent registration and its set-URI transaction to the code. Known gap: Altana SDK 1.2.0 sends `grantSession` and `revokeSession` without the tag (reported to Altana); the x402 claim fee settlement, sent by the facilitator, is untagged too.
- **Tests.** 29 Foundry tests, 1 of them a fuzz test (256 runs), all passing on 5 Dec 2026. They cover exact delivery in 6- and 18-decimal tokens, one quote paying many people, atomic revert when one `settle()` fails, double pay, payer-only settlement, suspended contributors, stale and missing Self proofs, linked Self agents (only the owner registers, fresh proof required, one contributor per human), the weekly cap per human, the session cap, revoke, expiry and allowlist, taker-bound reactor orders, ERC-8004 feedback in the same batch and no self-rating.

## Live on mainnet, and what is still to come

![The public ledger on mainnet: the first payout, ₦1,500 cNGN to a Self-verified contributor for an x402 agent claim, converted from $1.0409 USD₮ and tagged celo_6b4e55205899](docs/screenshots/ledger.jpg)

| Live on Celo mainnet, verified | How it was checked |
| --- | --- |
| `TalentifyRegistry` with the six corridor tokens, Self's registry, the agent as verifier and the tag `celo_6b4e55205899` | Deploy broadcast in `contracts/broadcast/Deploy.s.sol/42220`; `attributionTag()`, `isVerifier()`, `selfRegistry()` and `owner()` read back on-chain |
| ERC-8004 identity #10219, owned by the agent wallet, pointing at https://api.talentify.mrnetwork.tech/.well-known/agent-registration.json | `ownerOf(10219)`; Celo's `verifyTx` returns `{ codes: ["celo_6b4e55205899"] }` for the registration and for the set-URI transaction |
| Talentify's own Self Agent ID #250, on the same agent wallet as ERC-8004 #10219: owned by [`0xeD77…A836`](https://celoscan.io/address/0xeD77A5A4857f6043bA57476e137BC9b51c0eA836) in linked mode (a real person stands behind the agent), agent key [`0x4Eae…7E47`](https://celoscan.io/address/0x4Eae1983502b6102B242c64b445A98a9dC607E47) | On Self's registry: `ownerOf(250)` is the agent wallet, `hasHumanProof(250)` and `isProofFresh(250)` are true |
| Agent and website on a VPS behind nginx with Let's Encrypt: https://talentify.mrnetwork.tech and https://api.talentify.mrnetwork.tech | `GET /health` on the agent; see [Deploying](#deploying) |
| A passkey-controlled Altana wallet created on the website, [`0x2aB5…3122F`](https://celoscan.io/address/0x2aB54C10c29328c2BcFCa1b57dDeCA9Ac7A3122F), and the agent's session on it: 8 USD₮ a week, 10 contracts, a weekly limit per payout stablecoin, expiry 18 Dec 2026, session key `0xde44…5841` (granted after the revoke test below); the client's payer since [this tx](https://celoscan.io/tx/0xe067ac1c8bf30f3c9a54ca9411fdd1d6e81107264ccdf918084835e1529b3243) | The agent adopted the session only after `accountHasKey` found its key on the wallet; `GET /api/session/<client>` reports the session active |
| The earlier CLI-made Altana wallet on the client's own address: session granted, revoked and re-granted | Grant, revoke and re-grant transactions above; the address is now only the client's identity |
| **The first payout**: ₦1,500 cNGN to contributor #251 for an approved x402 claim, swapped on Textile FX and settled from the passkey wallet's session in [one transaction](https://celoscan.io/tx/0x6245a954284a8112ea7a2c243a057e256053e7d6a815acb75c1521f9b514bce0) | `PayoutSettled` on the registry; the transaction's `Transfer` logs show 1.040656 USD₮ to the Textile maker and exactly 1,500 cNGN to `0xA7B4…988c`; `verifyTx` returns `altana` and `celo_6b4e55205899`; ERC-8004 #10219 had 1 feedback after it (3 after the third payout); `/ledger` lists it |
| Textile RFQ v2 firm, exact-output quotes bound to the client's Altana wallet as taker (for example ₦1,500 for $1.0394 on 2 Dec 2026), authenticated by a Textile live key | `pnpm cli:mainnet quote-check` (read-only) |
| Live rates for cNGN, IDRX, wARS, wBRL and wCOP | `GET /api/rates`. wMXN has no Textile liquidity at the time of writing |
| x402 seller on `POST /x402/claims` with the Celo facilitator key, Self-signed requests only | Agent boot log `x402=true`; an unsigned or unverified request gets 403 |
| An x402 claim settled on mainnet: the claimer agent, Self Agent ID #251 [`0xA7B4…988c`](https://celoscan.io/address/0xA7B469bc23Df795e8C3e02cB67c9C475D618988c), registered as a contributor in [this tx](https://celoscan.io/tx/0x0d042a01462794884c68aad6078bdcb34b3fed76855e052967f64d1a1f77e04d), sent a Self-signed claim with `claimer-claim --url` and paid the $0.01 USD₮ fee in [this settlement](https://celoscan.io/tx/0x2e90982090d4b0f75d909cbe3f8cb7f61d2f9011046878555ee06e003208e683) | The settlement's USD₮ `Transfer` log: 0.01 USD₮ from `0xA7B4…988c` to the agent wallet `0xeD77…A836` |
| **Revoke tested on mainnet** (filmed for the demo video): the client revoked the agent's key in [this tx](https://celoscan.io/tx/0xf1d6c99bf9e2ecbb68df10949d3000eaebf05c3a4c256ecb446c67b24ccc5abe); the next approved payout was held because the agent could not spend; the client granted a new key in [this tx](https://celoscan.io/tx/0xf3b4bd9b7648d4710f8e382f404ede3760b19df8f7555ca5b9f05a86e932ebb4) and the agent paid 8 seconds after approval ([tx](https://celoscan.io/tx/0x69cdbb6e041765d4f861266d460302e57c821ccdf5c2bc3dc0734d1417cc9f68)) | Altana's session state on-chain; the agent's held-payout log; `PayoutSettled` for the payout after the re-grant |

| Still to come before judging | Notes |
| --- | --- |
| More outside contributors and clients | Raphael, the first outside contributor, was paid on 4 Dec; the next step is outside clients paying their own contributors |

Found on the way, kept for other builders: an Altana session key's `signOrderTypedData` signature is not accepted by the wallet's own ERC-1271 check, so Textile rejects it as a taker proof ("The signature does not match the taker wallet"). Talentify therefore uses a Textile live key; without one, the website asks the client's wallet to co-sign each quote's `TakerControl` proof at **Pay** (no funds, no gas) and autopay stays off.

**Local test chain.** Foundry tests and the agent can still run against anvil with stand-ins (`MockAgentWallet`, `MockTextileReactor`, `MockSelfAgentRegistry`, `MockErc8004Identity`/`Reputation`, `MockERC20` tokens) that mirror the mainnet interfaces. The web app no longer connects to the local chain.

### Stablecoin Corridors: check it yourself

**Which corridors quote today.** Textile's preview endpoint needs no key. On 5 Dec 2026, a 5 USD₮ preview returned a quote for cNGN, IDRX, wARS, wBRL and wCOP; wMXN returned `no_quote` (`no_makers_online`). The agent offers wMXN as a payout choice, but it can only pay in wMXN once a Textile maker quotes it.

```bash
# USD₮ → wCOP on Celo mainnet (swap the buyToken for any corridor address in the table under Deploying)
curl -s -X POST https://api.textilecredit.com/v2/rfq/preview -H 'content-type: application/json' \
  -d '{"chainId":42220,"sellToken":"0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e","buyToken":"0x8a1D45e102e886510e891d2Ec656a708991e2D76","sellAmount":"5000000"}'
```

**One transaction: swap and payout.** At payout time the agent asks Textile RFQ v2 for a firm exact-output quote (`buyAmount` = what the contributor is owed, `taker` = the client's Altana wallet) in [`agent/src/providers/fx.ts`](agent/src/providers/fx.ts). [`agent/src/talentify.ts`](agent/src/talentify.ts) `pay()` then builds one call list: the USD₮ approval for Textile's reactor, Textile's swap, the stablecoin approval for the registry, `settle()` for each contribution in the batch, and the ERC-8004 feedback. That list goes out once, as one Altana `execute` from the client's wallet. If the swap delivers less than the contributors are owed, `settle()` cannot move the amount and the whole transaction reverts: the contributor gets the exact amount, or nothing moves.

**Where the attribution tag sits.** The outer transaction is the Altana relay's call into the client's wallet. Altana tags the batch's last call with `altana,celo_6b4e55205899`, and the agent also appends the ERC-8021 suffix to Textile's swap calldata. Celo's own verifier (`verifyTx` from `@celo/attribution-tags`) credits each payout to the tag, with the client's wallet as sender:

| Payout | `verifyTx` result |
| --- | --- |
| [0x6245…ce0](https://celoscan.io/tx/0x6245a954284a8112ea7a2c243a057e256053e7d6a815acb75c1521f9b514bce0): ₦1,500 to contributor #251, 3 Dec | `codes: ["altana","celo_6b4e55205899"]`, sender `0x2ab5…122f` |
| [0x964b…972](https://celoscan.io/tx/0x964bef590dad767dad312fd5d7fdc03dbc34666cbc27014ea27c7b9cb5fbf972): ₦1,500 to Raphael (onboarding test), 4 Dec | `codes: ["altana","celo_6b4e55205899"]`, sender `0x2ab5…122f` |
| [0x69cd…f68](https://celoscan.io/tx/0x69cdbb6e041765d4f861266d460302e57c821ccdf5c2bc3dc0734d1417cc9f68): ₦1,500 to Raphael (bug report), 4 Dec | `codes: ["altana","celo_6b4e55205899"]`, sender `0x2ab5…122f` |

Reproduce with `cd agent && RPC_URL=https://rpc.ankr.com/celo npx tsx scripts/verify-tags.ts <hash>` (read-only). The public forno RPC sometimes returns `null` here because the verifier's log lookups time out; another RPC returns the codes. Forno also returns `null` for some of the older transaction hashes in this README; the Celoscan links and `https://rpc.ankr.com/celo` show them all.

## Getting paid out to a bank

Talentify pays on-chain, into the contributor's own wallet. Turning that into money in a bank account happens outside Talentify. Routes we found on 3 Dec 2026:

| Payout token | Off-ramp |
| --- | --- |
| cNGN on Celo | [Noblocks](https://noblocks.xyz) (built on Paycrest) to 174 Nigerian banks and mobile-money accounts. About ₦100 in fees on ₦1,500; minimum about ₦900. |
| wARS, wBRL, wMXN, wCOP | Ripio's off-ramp at [ramp.ripio.com/off-ramp](https://ramp.ripio.com/off-ramp), after an identity check (KYC). |

## Tech stack

Solidity 0.8.24 (via IR, optimizer 500 runs) with Foundry (forge 1.7.1) and forge-std · TypeScript 5.9 on Node with tsx 4.23, Hono 4.13 and `@hono/node-server`, viem 2.58, zod 4.6, commander 15 · `@altananetwork/sdk` 1.2.0, `@selfxyz/agent-sdk` 0.3.1, `@x402/core`, `@x402/evm`, `@x402/fetch` and `@x402/hono` 2.32, `@celo/attribution-tags` 0.7.0 · Next.js 16.4.6 (App Router), React 19.3, Tailwind CSS 4.3.3, wagmi 3.7.11, TanStack Query 5.108, lucide-react · Textile RFQ v2, Self Agent ID, ERC-8004, the Celo x402 facilitator, GitHub REST API · Celo mainnet · pnpm 9.15.9 workspaces.

## Run it

**Prerequisites:** Node 22 or later, pnpm 9 (`corepack enable`), and [Foundry](https://book.getfoundry.sh) for the contract tests. Clone with submodules so `forge-std` is present: `git clone --recurse-submodules https://github.com/mrnetwork0001/Talentify`.

**Against the live deployment** (read-only, no keys): open https://talentify.mrnetwork.tech, or point a local web app at the hosted agent.

```bash
pnpm install
AGENT_ORIGIN=https://api.talentify.mrnetwork.tech pnpm --filter @talentify/web dev   # http://localhost:3100, proxies /agent/* to the agent
```

**Your own agent on mainnet:**

```bash
node agent/scripts/new-mainnet-wallets.mjs    # agent/.env.mainnet with deployer, agent and client keys (addresses only are printed)
# fund them, then set ATTRIBUTION_CODE, TEXTILE_API_KEY and X402_API_KEY in agent/.env.mainnet
cd contracts && DEPLOYER_PRIVATE_KEY=… AGENT_ADDRESS=… ATTRIBUTION_TAG=… forge script script/Deploy.s.sol --rpc-url celo --broadcast && cd .. && pnpm abi
cd agent
pnpm cli:mainnet register-agent               # ERC-8004 identity from the agent wallet
pnpm cli:mainnet altana-setup --cap 25 --days 14
pnpm start:mainnet                            # agent API on :8787
```

`agent/.env.mainnet` is gitignored, like every `.env.*` file except the example.

**Agent variables** (a partial template is in [`agent/.env.example`](agent/.env.example)):

| Variable | What it does |
| --- | --- |
| `CHAIN_ID` (default `31337`, the local chain; `42220` for Celo mainnet), `RPC_URL` | Celo mainnet: Forno, or `https://celo-rpc.publicnode.com` when Forno's load balancer lags. |
| `AGENT_PRIVATE_KEY` | The agent's key: verifier, approver, ERC-8004 owner, x402 PayTo. Without it the agent is read-only. |
| `AGENT_SESSION_PRIVATE_KEY` | The session key granted on the client's Altana wallet. Defaults to `AGENT_PRIVATE_KEY`. Passkey wallets use keys derived from it, so a revoke needs no rotation; rotate it only after revoking a CLI-made session (`agent/scripts/new-session-key.mjs`) or if it is compromised. |
| `CLIENT_PRIVATE_KEY` | The client's admin key, for `altana-setup`, `altana-revoke` and `claimer-setup`; its address is also the default client for the other CLI commands. Never needed by the running agent. |
| `DEPLOYER_PRIVATE_KEY` | Deploys the registry; `claimer-setup` also uses it to send the claimer gas. |
| `REGISTRY_ADDRESS`, `DEPLOYED_AT_BLOCK` | The registry and where the payout indexer starts. |
| `ATTRIBUTION_CODE` | The ERC-8021 code the agent and web app append to their transactions, issued at hackathon enrolment. Set it: the default, `celo_talentify`, is not an enrolled code. |
| `FX_PROVIDER` (`local`/`textile`), `WALLET_PROVIDER` (`local`/`altana`), `ALLOW_MOCKS_ON_MAINNET` | Which providers run (picked by chain when unset), and the override for the mainnet stand-in refusal. |
| `TEXTILE_API_URL` (`https://api.textilecredit.com/v2`), `TEXTILE_API_KEY` | Textile RFQ. A live key authenticates firm quotes for the Altana wallet; without it the client co-signs at Pay and autopay is off. |
| `ERC8004_AGENT_ID`, `REPUTATION_FEEDBACK` (on), `ERC8004_SCAN_URL` (`https://8004scan.io`) | The agent ID, whether payout batches add feedback, and the explorer link shown in the app. |
| `GITHUB_WEBHOOK_SECRET`, `GITHUB_TOKEN`, `MIN_GITHUB_ACCOUNT_AGE_DAYS` (14) | Pay-on-merge. Without `GITHUB_TOKEN`, account checks and GitHub proofs share GitHub's 60 requests an hour. |
| `X402_ENABLED` (on for chain 42220; needs `AGENT_PRIVATE_KEY`), `X402_FACILITATOR_URL` (`https://api.x402.celo.org`), `X402_API_KEY`, `X402_CLAIM_PRICE` (`10000`, $0.01) | The paid claims endpoint. |
| `X402_LOOKUP_URL` | A paid profile lookup bought from the client's session. Unset means the free GitHub API. |
| `CLAIMER_PRIVATE_KEY`, `CLAIMER_SELF_AGENT_ID`, `SELF_AGENT_PRIVATE_KEY`, `SELF_AGENT_ID` | Written by `self-register --as claimer` and `self-register --as agent` (Self-generated agent keys, never printed). |
| `QUOTE_TTL_SECONDS` (90, local stand-in quotes only; Textile sets mainnet expiry), `AUTOPAY` (on with a Textile key), `POLL_INTERVAL_MS` (4000), `MAX_PAYOUTS_PER_MINUTE` (10), `HTTP_RATE_LIMIT_PER_MIN` (240), `CLAIMS_PER_HUMAN_PER_DAY` (5) | Autopilot and limits. |
| `PORT` (8787), `PUBLIC_URL`, `WEB_URL`, `DATA_DIR` (`./data`), `STORE_SEED_B64` | Where the API listens, the URLs written into the registration file and receipts, the store, and a one-time seed for a new host's empty volume. |

**Web:** `AGENT_ORIGIN` (where `/agent/*` is proxied; default `http://localhost:8787`), `NEXT_PUBLIC_RPC_URL` (default Forno), `NEXT_PUBLIC_PASSKEY_RP_ID` (the domain passkeys belong to; default the page's host name). `NEXT_PUBLIC_AGENT_URL` overrides the `/agent` path if the agent is called directly. All are read at build time.

**The agent API** (`agent/src/server.ts`):

| Route | Purpose |
| --- | --- |
| `GET /health`, `GET /api/config`, `GET /api/stats`, `GET /api/rates` | Status, addresses and providers, totals, the $1 rate board |
| `GET /api/contributors`, `GET /api/contributors/by-address/:address`, `GET /api/self/:address` | Contributors and Self status |
| `GET /api/contributions`, `GET /api/contributions/:id`, `POST /api/descriptions`, `GET /api/pending` | Work, descriptions, approved-but-unpaid and held payouts |
| `GET /api/session/:client`, `GET /api/quote` | The client's wallet session, a Textile price |
| `GET /api/altana/session-key/:wallet`, `GET /api/altana/passkey/:client`, `POST /api/altana/passkey`, `POST /api/altana/session`, `POST /api/altana/revoked`, `GET /api/altana/spend-limits?capUsdt=` | Passkey wallets: the agent's derived session key, the passkey backup, the per-token weekly limits a session needs, handing a granted session to the agent and telling it about a revoke (each `POST` signed by the client) |
| `POST /api/payouts/:id/execute`, `POST /api/payroll` (up to 25 IDs), `POST /api/payroll/csv` (signed) | Payouts. Anyone may nudge the agent; it only pays approved work inside the session. Optional `takerProofs` when the agent has no Textile key. |
| `GET /api/receipts/:ref`, `GET /api/ledger` | Receipts by contribution ID or transaction hash, and every paid row |
| `GET`/`POST /api/github/repos`, `GET /api/signals/:handle` (the last account check, cached only), `POST /webhooks/github` | Pay-on-merge |
| `POST /api/github/prove`, `GET /api/github/proof/:address` | Prove your GitHub: check a contributor's signed public gist, and read their proof |
| `GET /api/claims/:client`, `POST /api/claims/settings`, `POST /x402/claims` | Agent claims |
| `POST /api/self/simulate` | Local test chain only: a simulated Self registration |
| `GET /api/messages`, `GET /.well-known/agent-registration.json` | The exact text a client or contributor signs, and the ERC-8004 registration file |

**Checks:**

```bash
pnpm contracts:test       # forge test: 29 Foundry tests
pnpm typecheck            # tsc --noEmit in every workspace
```

**Test status (5 Dec 2026):** `Suite result: ok. 29 passed; 0 failed; 0 skipped`. The agent and web typecheck cleanly and the production web build passes. The agent has no unit-test suite yet; `agent/scripts/test-github-proof.mts` runs 26 offline checks of the GitHub proof rules.

## Deploying

What was done for the live deployment, in order:

1. **Wallets and funds.** `agent/scripts/new-mainnet-wallets.mjs` created the deployer, agent and client keys; about 50 CELO was split between them and the rest swapped to USD₮ for the client on Uniswap v3 (CELO/USD₮, 0.01% pool).
2. **Registry.** Deployed with the enrolment tag (above). Celoscan source verification is not configured yet.
3. **Agent identity.** `register-agent` (ERC-8004 #10219, registration file as a `data:` URI until the agent was hosted).
4. **Client wallet.** First `altana-setup --cap 2.6 --days 14` on the client's own address, funded with USD₮. Then a passkey wallet made on the website (first 2.50 USD₮ a week, then 8 USD₮ a week with per-token limits after **Change cap**; that key was later revoked in the revoke test and replaced by the current one, expiry 18 Dec 2026), which became the client's payer; the CLI-made wallet is now only the client's identity.
5. **Host the agent and the website** on a VPS behind nginx, with Let's Encrypt certificates: https://talentify.mrnetwork.tech serves the website and https://api.talentify.mrnetwork.tech the agent. `scripts/deploy-vps.sh` builds both images from the committed code on the developer's machine (`Dockerfile.agent`, and `Dockerfile.web`, which packages a Next.js standalone build), loads them on the server over SSH and runs them as the Docker containers `talentify-agent` and `talentify-web` on a private `talentify` network, listening on 127.0.0.1 only, behind nginx. The website reaches the agent on that network (`AGENT_ORIGIN=http://talentify-agent:8787`). The agent's variables (above) live in an env file on the server, created by hand and never in the image; its data volume is kept across deploys. Usage: `HOST=root@<server-ip> DOMAIN=talentify.mrnetwork.tech scripts/deploy-vps.sh`. (`railway.json`, which builds `Dockerfile.agent` with data on `/data`, remains as an alternative host for the agent.)
6. **Point the identity at the agent.** `set-agent-uri` set #10219's URI to https://api.talentify.mrnetwork.tech/.well-known/agent-registration.json ([tx](https://celoscan.io/tx/0xdec2bbdb1e905f984f9b985981be8e3f9021cfb638f97b391170c15f5196ea51)); Celo's `verifyTx` credits it to the tag.
7. **Talentify's own Self Agent ID.** Self Agent ID #250, owned by the agent wallet in linked mode, agent key `0x4Eae…7E47` (`self-register --as agent`).
8. **First x402 claim.** `self-register --as claimer` (Self Agent ID #251, `0xA7B4…988c`), `claimer-setup --url https://api.talentify.mrnetwork.tech` (registered as a contributor in [this tx](https://celoscan.io/tx/0x0d042a01462794884c68aad6078bdcb34b3fed76855e052967f64d1a1f77e04d)), then `claimer-claim --url https://api.talentify.mrnetwork.tech`, which settled the $0.01 USD₮ fee in [this tx](https://celoscan.io/tx/0x2e90982090d4b0f75d909cbe3f8cb7f61d2f9011046878555ee06e003208e683).
9. **First payout.** The claim was approved and the autopilot paid it from the passkey wallet's session: ₦1,500 cNGN, swapped on Textile FX in the same transaction ([tx](https://celoscan.io/tx/0x6245a954284a8112ea7a2c243a057e256053e7d6a815acb75c1521f9b514bce0)).

Sponsor contracts the deployment uses, all constants in `packages/shared/src/tokens.ts` and `contracts/script/Deploy.s.sol`:

| Contract | Celo mainnet |
| --- | --- |
| USD₮ (6 decimals) | [`0x4806…3D5e`](https://celoscan.io/address/0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e) |
| USD₮ fee adapter | [`0x0E2A…6f72`](https://celoscan.io/address/0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72) |
| cNGN (6 decimals) | [`0xF682…1a4f`](https://celoscan.io/address/0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f) |
| IDRX (2 decimals) | [`0x18Bc…3C22`](https://celoscan.io/address/0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22) |
| wARS (18 decimals) | [`0x0DC4…D90D`](https://celoscan.io/address/0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D) |
| wBRL (18 decimals) | [`0xD76f…90e0`](https://celoscan.io/address/0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0) |
| wMXN (18 decimals) | [`0x337E…0d34`](https://celoscan.io/address/0x337E7456B420bD3481e7FA61fA9850343d610d34) |
| wCOP (18 decimals) | [`0x8a1D…2D76`](https://celoscan.io/address/0x8a1D45e102e886510e891d2Ec656a708991e2D76) |
| Textile LimitOrderReactor | [`0xa9AA…35b3`](https://celoscan.io/address/0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3) |
| Self Agent ID registry | [`0xaC3D…5944`](https://celoscan.io/address/0xaC3DF9ABf80d0F5c020C06B04Cced27763355944) |
| ERC-8004 identity registry | [`0x8004…a432`](https://celoscan.io/address/0x8004A169FB4a3325136EB29fA0ceB6D2e539a432) |
| ERC-8004 reputation registry | [`0x8004…9b63`](https://celoscan.io/address/0x8004BAa17C55a88189AE136b182e5fdA19dE9b63) |
| **TalentifyRegistry** (ours) | [`0x30ad…1Cd7`](https://celoscan.io/address/0x30ad98Ab8082C85595DAC17604566B81aa771Cd7) |

## Repository map

```
contracts/src/TalentifyRegistry.sol      contributors, contributions, settle(): the payout rules
contracts/src/interfaces/                IERC20, ISelfAgentRegistry (the read side of Self's registry)
contracts/src/lib/SafeTransfer.sol       transfer helpers for tokens that return nothing
contracts/src/mocks/                     local stand-ins: MockAgentWallet (+ factory), MockTextileReactor,
                                         MockSelfAgentRegistry, MockErc8004 (identity + reputation), MockERC20
contracts/test/TalentifyRegistry.t.sol   29 Foundry tests, 1 fuzz
contracts/script/Deploy.s.sol            local stack or mainnet constants, writes deployments/<chainId>.json
contracts/deployments/42220.json         the Celo mainnet deployment (31337.json: the local test chain)
contracts/broadcast/Deploy.s.sol/42220/  the mainnet deploy transactions
agent/src/talentify.ts                   the engine: reads, contributions, pay(), receipts, autopilot,
                                         GitHub bounties, x402 claims, CSV payroll
agent/src/server.ts                      Hono HTTP API, GitHub webhook, x402 claims endpoint
agent/src/cli.ts                         the talentify CLI (commander), including Self registration and the x402 claimer
agent/scripts/                           mainnet wallets, session-key rotation, Celo attribution verifier,
                                         GitHub proof checks (test-github-proof.mts)
agent/src/config.ts                      env schema, defaults, the mainnet stand-in refusal
agent/src/chain.ts                       viem clients and the ERC-8021 data suffix
agent/src/store.ts                       sidecar JSON store (data/store-<chainId>.json)
agent/src/providers/fx.ts                TextileFx (RFQ v2) and LocalTextile
agent/src/providers/wallet.ts            AltanaWallet (session grant, execute, x402 fetch, taker proof) and LocalAgentWallet
agent/src/providers/identity.ts          SelfAgentId: registry reads, freshness by agent id, signed-request check
agent/src/providers/erc8004.ts           registration file, register(), feedback call, reputation summary
agent/src/providers/github.ts            webhook signature, bounty labels, account-age signal
packages/shared/src/                     ABIs and deployments (generated.ts), chains, tokens and mainnet addresses,
                                         API types, formatting and the attribution suffix
scripts/export-abi.mjs                   writes packages/shared/src/generated.ts from contracts/out and deployments/
web/src/app/(site)/                      landing page and printable receipts
web/src/app/(app)/                       client desk (/client and its sections), /contributor, /prove-github, /ledger, /more
web/src/components/                      app shell (sidebar, phone bottom bar), landing header, connect modal,
                                         wrong-network banner, More menu, UI kit, ornaments, motion, animated hero
                                         payout notes, GitHub proof card and Prove GitHub page, toasts
web/src/lib/                             wagmi config (Celo mainnet), network switch, Self linked-mode onboarding,
                                         Textile taker-proof co-sign, agent API hooks, transaction helper,
                                         Altana passkey wallets (altana.ts), the fixed on-chain records shown on the landing page (record.ts)
Dockerfile.agent, Dockerfile.web         agent container, and the website image from a Next.js standalone build
scripts/deploy-vps.sh                    builds both images and runs them on the VPS behind nginx
railway.json                             Railway config for the agent (an alternative host)
web/public/logos/                        sponsor marks shown on the landing page
Talentify_Specification.docx             the original product and technical specification
```

## Privacy and data

- **No passport data, anywhere.** Self's proof is zero-knowledge: the registry holds a Self agent ID, a human nullifier (an anonymous number that is the same for the same person) and a proof expiry. Talentify stores those and a payout address, nothing else about the person.
- **Public by design.** Payouts, amounts, currencies, payout addresses and GitHub handles are on-chain and on the public ledger. Descriptions are stored on-chain as a hash; the text (up to 500 characters) is kept by the agent and shown on receipts, so clients should not put private details in it.

## Pre-existing work and credits

- **Next.js scaffold** from `create-next-app` (config files, base `.gitignore` and `AGENTS.md` in `web/`).
- **forge-std** as a git submodule for tests and scripts. Open-source packages are listed in each `package.json`.
- **Sponsor contracts and services used as they are:** USD₮ and its fee adapter, cNGN, IDRX, wARS, wBRL, wMXN and wCOP, Textile's LimitOrderReactor and RFQ v2 API, Self's Agent ID registry and SDK, the ERC-8004 identity and reputation registries, Altana's SDK and relay, the Celo x402 facilitator, `@celo/attribution-tags`. The local mocks reproduce their interfaces and were written for this project.
- **Sponsor logos** in `web/public/logos/` belong to their owners.
- **No prior Talentify code.** The git history starts from an empty pnpm workspace; everything was written for this hackathon.

## License

The Solidity files carry `SPDX-License-Identifier: MIT`. The TypeScript code (agent, shared package, web app) has no license file or headers yet. Token names and sponsor marks belong to their owners.

---

Talentify is an independent hackathon project, not affiliated with Celo, Textile, Altana, Self or the token issuers. It is live on Celo mainnet, where three payouts have settled, two of them (₦1,500 cNGN each) to its first outside contributor; the two-currency batch described above ran on a local chain with stand-in contracts. Exchange rates shown are indicative until a firm quote is taken.

## License

[MIT](LICENSE)
