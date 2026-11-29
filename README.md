# Talentify

**An on-chain agent on Celo that pays verified people in their own local stablecoin, only for work a client approved.**

A client funds a capped agent wallet with USD₮ (Tether's US dollar stablecoin). A contributor proves once with Self Agent ID that they are a unique real person, and picks how they are paid: cNGN, IDRX, wARS, wBRL, wMXN or wCOP. When work is approved (a click, a CSV payroll row, a merged GitHub pull request or a claim from a verified agent), the Talentify agent takes an exact-output quote from Textile FX (foreign exchange), then swaps and pays in **one atomic transaction** from the client's own wallet (Altana on mainnet). Everything is measured against one rule: **the contributor receives exactly the amount owed, in their currency, or nothing moves.**

Built for Celo's "Agents Open for Business" hackathon (submissions close 7 Dec 2026) · App: `<LIVE_URL>` (not deployed yet) · Demo: `<VIDEO_URL>` · Code: [github.com/mrnetwork0001/Talentify](https://github.com/mrnetwork0001/Talentify) (private for now, access on request)

**Judges, start here:** the demo video `<VIDEO_URL>`, then the public ledger at `<LIVE_URL>/ledger`, which needs no wallet. To click through every flow yourself, [run it locally](#run-it-locally) (five commands) and pick a demo persona under **Connect wallet**: client *Lagos DAO*, contributors *Adaeze* and *Valentina*, and the unverified newcomer *Bola*.

---

## Four verbs, no browser wallet needed

Locally, **Connect wallet → Demo personas** signs with anvil dev accounts, so no extension is needed. The personas exist only on the local chain (31337).

| Verb | What it is | Try it locally |
| --- | --- | --- |
| **Verify** | A contributor registers a wallet as a Self Agent ID (a zero-knowledge passport proof in the Self app: Self learns they are a unique human, Talentify never sees the passport). `registerSelfAgent()` reads Self's registry on-chain, binds the human's nullifier to one contributor and picks the payout currency. A second wallet from the same human reverts with `HumanAlreadyRegistered`. | `/contributor` as **Newcomer · Bola** → **Simulate Self app** → pick a currency → **Register as a contributor**. |
| **Approve** | A client records work in the contributor's currency, with a live Textile quote showing what it will cost in USD₮. Contributions move `pending → approved → paid` (or `rejected`) in `TalentifyRegistry`. Only the client or an approver it named can create or approve. | `/client/new` as **Lagos DAO**, then approve on `/client/contributions`. |
| **Pay** | The autopilot (every 4 seconds by default) finds approved work, groups it per client, takes one firm Textile quote per currency with the client's wallet as taker, and sends one batch: approve USD₮, swap, approve, `settle()` for each payout, ERC-8004 feedback. *If any call fails, a stale Self proof, a spent cap, an expired quote, the whole batch reverts and no money moves.* | Approve something on `/client/contributions`, or tick several rows and press **Pay** to settle them in one transaction. |
| **Prove** | Every payout emits `PayoutSettled` with the amount, the USD₮ spent, the payer and the attribution tag. The public ledger lists them all; each has a printable receipt with the quote, the effective rate and the batch size. | `/ledger` (no wallet), then any row's receipt at `/receipt/<contributionId>` → **Print / save as PDF**. |

### More to explore

| Feature | What it is | Where |
| --- | --- | --- |
| **Payroll run** | Paste a CSV (comma-separated values) of `recipient,amount,description`, 1 to 25 rows. Recipient is `@github`, a `0x` address or a Self ID; amount is in the contributor's currency or `$25` for US dollars at Textile's price. The client signs the file's hash once, and every row is created, approved and paid in **one** transaction. | `/client/payroll` |
| **GitHub pay-on-merge** | Link a repo with a signed message, point its webhook at the agent, and label pull requests `bounty:$15`, `bounty:50000` or `bounty:50000 cngn`. On merge, the PR becomes a contribution with a unique reference (`keccak256("github:owner/repo#n")`), so a redelivered webhook cannot pay twice. New GitHub accounts (under `MIN_GITHUB_ACCOUNT_AGE_DAYS`, default 14) are left pending for a human. | `/client/github` |
| **x402 work claims** | A contributor's own Self-verified agent can submit work to a client over HTTP 402 payments ("x402"): it signs the request with `@selfxyz/agent-sdk`, pays a $0.01 USD₮ fee on mainnet, and the claim lands as **pending** for the client to approve. At most 5 claims per human per day. | `/client/claims` |
| **Agent wallet** | The budget: wallet address, USD₮ balance, cap left this week, expiry, session key and the contract allowlist (10 contracts locally). Locally you can create, re-grant, top up and **Revoke now**; on mainnet the same controls are the Altana CLI commands. | `/client/wallet` |
| **Overview** | The next thing to do (no wallet yet, nothing to approve, a held payout and why), the budget, and recent work. | `/client` |
| **Passbook** | A contributor's own payouts and pending work, their Self status and their currency, which they can change for future work with `setMyPayoutToken()`. | `/contributor` |
| **Agent CLI** | Every action from the original spec's command list and more: `register-agent`, `altana-setup`, `altana-revoke`, `add-contributor`, `create-contribution`, `approve-contribution`, `execute-payout`, `payroll`, `check-session`, `list-pending`, `receipt`, `quote`, `stats`, `github-simulate`, `claim-demo`, `seed-local`. `--json` for machine output. | `cd agent && pnpm cli <command>` |
| **ERC-8004 identity** | The agent's registration file (name, services, capabilities, registry address, attribution code), served for the ERC-8004 agent identity registry. | `GET /.well-known/agent-registration.json` on the agent |

**The shell.** The landing page `/` has a top header; on phones a burger opens a left drawer. The app section has a collapsible left sidebar that folds to an icon rail (press `[` to toggle; the choice is remembered in the browser), and on phones a bottom bar plus a `/more` page for the rest. **Connect wallet** opens one modal: a browser wallet (MetaMask, MiniPay or any injected wallet) and, on the local chain only, the four demo personas. Receipts are print-ready pages with their own layout. The landing page's rate board reads `GET /api/rates`, an indicative Textile price for $1 in each corridor, cached for 60 seconds.

## Why the Celo primitives are essential

Talentify is a gate in front of money. Each gate is a sponsor primitive, enforced on-chain, not a promise in a database.

- **No Self proof, no payee.** `registerSelfAgent()` calls `getAgentId`, `isVerifiedAgent`, `isProofFresh` and `getHumanNullifier` on Self's registry, and `settle()` calls `isProofFresh` again at payout time, because `isVerifiedAgent` stays true after a proof expires (`contracts/src/TalentifyRegistry.sol`, `_selfCheck` and `settle`).
- **No Textile, no local currency.** The agent asks Textile's RFQ (request for quote) API for an *exact-output* quote (`buyAmount`, not `sellAmount`) bound to the client's wallet as taker, and puts Textile's own swap calldata inside the batch (`agent/src/providers/fx.ts`, `TextileFx.quote`). A quote for less than the amount owed is refused before anything is sent.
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
  CONTRIB -- "own tx: registerSelfAgent" --> REG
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

**The chain is the source of truth.** Contributors, contributions, statuses, amounts and payouts all live in `TalentifyRegistry`. The agent's store (`agent/data/store-<chainId>.json`) only holds what enriches a receipt or drives automation: description text (the chain stores its hash), the quote used, payout transaction hashes, linked GitHub repos, which clients accept claims, claim counts per human, cached GitHub signals and serialized Altana sessions. Delete it and every payout can still be verified from `PayoutSettled` events, which the agent re-indexes from `DEPLOYED_AT_BLOCK` in chunks of 10,000 blocks.

**One code path, two sets of providers.** Each integration has a mainnet provider and a local twin behind the same interface: `TextileFx` / `LocalTextile`, `AltanaWallet` / `LocalAgentWallet`, and `SelfAgentId` and the ERC-8004 calls pointed at either the real registries or contracts with the same signatures (`contracts/src/mocks/`). `agent/src/config.ts` picks them by chain and refuses to start on a public chain with the local FX or wallet stand-ins.

### Who holds which key

```mermaid
flowchart LR
  subgraph Keys["Keys"]
    direction TB
    ADMIN["Client admin key<br/>the client's own wallet"]
    SESSION["Agent session key<br/>agent server"]
    AGENT["Agent key<br/>agent server"]
    CONTRIB["Contributor key<br/>their Self agent address"]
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
  CONTRIB -- "registerSelfAgent" --> REG
  OWNER -- "verifiers, tokens, cap" --> REG
  AGENT -- "register agentURI" --> ID
```

| Key | Lives in | Can | Can never |
| --- | --- | --- | --- |
| Client admin key | The client's own wallet. `CLIENT_PRIVATE_KEY` is read only by the one-off `altana-setup` and `altana-revoke` CLI commands, never by the running agent. | Create the agent wallet, grant, change or revoke the session in one transaction, fund it, set the payer, name approvers, approve or reject work | Pay someone who is not an active contributor, pay a Self-linked contributor whose proof expired, or pay a contribution twice |
| Agent session key (`AGENT_SESSION_PRIVATE_KEY`, defaults to `AGENT_PRIVATE_KEY`) | Agent server | Send batches from the client's wallet to the allowlisted contracts, within the USD₮ cap per period, before expiry | Call a contract off the allowlist, spend past the cap, act after a revoke or after expiry, or touch the client's admin rights |
| Agent key (`AGENT_PRIVATE_KEY`) | Agent server | Register contributors (it is a verifier), create, approve and reject work for clients that made it an approver, register the ERC-8004 identity | Call `settle()` (only the client or `payerOf(client)` can), move any client's USD₮, or give itself reputation |
| Registry owner | The deployer key (`DEPLOYER_PRIVATE_KEY`) | Add or remove verifiers and payout tokens, set the Self registry, set the weekly cap per human, transfer ownership | Approve, settle or move funds |
| Contributor key | The contributor's own wallet, which is also their Self agent address | Register once, choose the currency of future work | Register a second contributor for the same human, or change the currency of work already recorded |

Two honest limits. The session allowlist is per contract, not per function, so within the cap the session key could call `transfer` on an allowlisted token: the cap per period is the worst case, which is why it should be sized to one week of payroll. And the registry owner is trusted: it chooses the Self registry and the verifiers, and ownership transfer is one step. A multisig owner is recommended for mainnet.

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
  A->>R: contributionByRef must be empty, else already recorded
  A->>T: preview $15 into the author's currency
  A->>L: account age signal
  alt X402_LOOKUP_URL is set
    L-->>A: profile bought over x402 from the client session
  else default
    L-->>A: free GitHub REST profile
  end
  alt account old enough
    A->>R: createContribution and approveContribution
    Note over A,R: the autopilot pays it like any approved work
  else too new, or the lookup failed
    A->>R: createContribution, left pending
    Note over A,R: a person approves it on /client/contributions
  end
```

Without `GITHUB_WEBHOOK_SECRET` the webhook answers 503 on any public chain; locally it accepts unsigned events so `pnpm cli github-simulate` works. A signal lookup never pays or blocks on its own: if it fails, the bounty waits for a person.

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

Self decides who is served before anyone is asked to pay: the identity check runs before the payment middleware. A claim is never auto-approved.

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
  A->>A: hold, retry row by row,<br/>back off from 5 s, doubling, up to 5 min
```

The agent checks the proof and the cap before sending, so this is the on-chain backstop for state that changes between the check and the block. The same revert covers `HumanCapExceeded`, `ContributorNotActive`, `BadStatus` (already paid) and an expired or replayed reactor order. Held payouts and their reasons are shown to the client (`GET /api/pending`).

### Onboarding

```mermaid
flowchart TB
  subgraph CL["Client setup, own transactions"]
    direction LR
    C1["Connect wallet"] --> C2["Create agent wallet<br/>Altana, or local factory"]
    C2 --> C3["Grant session<br/>cap per week,<br/>allowlist, expiry"]
    C3 --> C4["Fund with USD₮"]
    C4 --> C5["setPayer and<br/>setApprover agent"]
  end
  subgraph CO["Contributor setup"]
    direction LR
    K1["Connect wallet"] --> K2["Self Agent ID<br/>proof in the Self app"]
    K2 --> K3["Pick currency<br/>and GitHub handle"]
    K3 --> K4["registerSelfAgent<br/>one human, one payee"]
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

Locally, the wallet card signs the client steps in a row (create, grant, fund with test USD₮, set payer, make the agent an approver), and **Simulate Self app** stands in for the Self app. On mainnet the client runs `pnpm cli altana-setup --cap 250 --days 14` (or pastes an Altana wallet it already granted) and the contributor uses the real Self app.

### End to end, on the local chain

No mainnet run exists yet, so there is no explorer link to give. The closest real example is the local seed, read from `GET /api/receipts/<id>` on 29 Nov 2026 (local demo data on anvil, chain 31337, not real usage): a pull request on the demo repo `talentify-demo/website`, number 7, labelled `bounty:$15`; the seed feeds the agent a merged-PR event in the same shape GitHub sends. The agent found the author *demo-putri* (Self agent 4, paid in IDRX), priced $15 at the local reactor's rate (Rp 16,446.71 per USD₮ after the 2 bps fee), and the client's agent wallet paid **Rp 246,700.65 IDRX for exactly 15.000000 USD₮** in one transaction (anvil block 33), with ERC-8004 feedback for agent 1 and the tag `celo_talentify` in the event. The first mainnet payout will replace this paragraph with a Celoscan link.

## Safety

`TalentifyRegistry` (`contracts/src/TalentifyRegistry.sol`) is the only place a payout can happen, and the client's agent wallet is the only place the money sits.

- **What the agent can and can never do.** It records and approves work only for clients that named it an approver, and pays only through the session the client granted. It cannot call `settle()` itself, never holds the client's admin key, and every batch it sends is bounded by the wallet's cap, allowlist and expiry.
- **Exact delivery.** `settle()` transfers exactly `amount` of the contribution's token from the payer and reverts with `Underdelivered(delivered, expected)` if the recipient's balance rose by less. The amount and currency are fixed when the work is recorded; changing your currency later only affects new work.
- **Hard limits and where they live.**
  - Session cap per period, allowlist and expiry: in the wallet (Altana; `MockAgentWallet.execute` and `_charge` locally). The seed grants $500 a week for 30 days.
  - Weekly USD₮ cap per verified human, across all clients: `humanWeeklyCapUsdt`, set at deploy (`HUMAN_WEEKLY_CAP_USDT`; $500 locally, off on mainnet unless set).
  - One contributor per human: `contributorKeyOfHuman`. One contributor per payout address: `contributorKeyOf`.
  - One payment per contribution, and one contribution per external reference per client (`DuplicateRef`).
  - In the agent: at most 10 payouts a minute (`MAX_PAYOUTS_PER_MINUTE`), at most 25 rows per payroll, 240 API requests a minute per IP (`HTTP_RATE_LIMIT_PER_MIN`), 5 claims per human per day, and one payout in flight per contribution.
- **Price protection.** Quotes are exact-output and bound to the client's wallet as taker, so a quote cannot be filled by anyone else or deliver less. The agent refuses a Textile quote below the amount owed and refuses to send once the earliest quote in the batch has expired (90 seconds locally, `QUOTE_TTL_SECONDS`). The receipt shows the rate, the fee and the quote ID.
- **Kill switches.** The client revokes the session in one transaction (`revokeSession`, or `pnpm cli altana-revoke`). The registry's verifiers can suspend a contributor, which blocks every payout to them. `AUTOPAY=false` stops the autopilot; payouts then only happen when someone presses Pay.
- **Mainnet refuses stand-ins.** `loadConfig()` throws "Refusing to run on a public chain with local FX or wallet stand-ins" unless `ALLOW_MOCKS_ON_MAINNET` is set; on chain 42220 the Self and ERC-8004 addresses come from mainnet constants, and **Simulate Self app** refuses to run off the local chain.
- **Signed client actions.** Linking a repo, turning claims on or off and running a CSV payroll each need the client's signature over an exact message (`GET /api/messages`); a payroll signature covers the hash of the whole file. GitHub webhooks are checked with HMAC-SHA256 in constant time.
- **Attribution on every transaction.** The agent appends an ERC-8021 attribution suffix (built with `@celo/attribution-tags`) to everything it sends, the web app does the same for the client's and contributor's own transactions, Altana is created with the same `appCode`, and Textile quotes carry it as a builder code.
- **Tests.** 26 Foundry tests, 1 of them a fuzz test (256 runs), all passing on 29 Nov 2026 (see [test status](#run-it-locally)). They cover exact delivery in 6- and 18-decimal tokens, one quote paying many people, atomic revert when one `settle()` fails, double pay, payer-only settlement, suspended contributors, stale and missing Self proofs, one contributor per human, the weekly cap per human resetting after 7 days, the session cap, revoke, expiry and allowlist, taker-bound reactor orders, ERC-8004 feedback in the same batch and no self-rating.

## What's real and what's simulated

| Real | Simulated |
| --- | --- |
| `TalentifyRegistry` and every rule above, tested with Foundry; the same bytecode deploys to Celo mainnet | Locally, Altana is replaced by `MockAgentWallet` (`contracts/src/mocks/MockAgentWallet.sol`), which mirrors its cap, allowlist, expiry and one-transaction revoke |
| Celo mainnet addresses for USD₮, the six stablecoins, Textile's reactor, Self's registry and the ERC-8004 registries, read on-chain on 29 Nov 2026: token symbols and decimals match the code, and the reactor and registries have contract code | Locally, Textile is replaced by `MockTextileReactor`: prices come from `rateWad`, set at deploy (₦1,442, Rp 16,450, ARS 1,185, R$5.42, MX$18.35 and COP 4,120 per USD₮) with a 2 bps fee, and it mints the bought tokens itself |
| Textile RFQ v2 exact-output previews on mainnet: on 29 Nov 2026 at 07:57 UTC, ₦50,000 cNGN priced at 34.684935 USD₮ and R$100 wBRL at 17.743681 USD₮, each with a 2 bps fee | Locally, Self is replaced by `MockSelfAgentRegistry`: **Simulate Self app** registers a wallet with a 90-day proof and a nullifier derived from its address |
| Self registry view calls on mainnet (`getAgentId`, `isProofFresh`), the same calls the registry makes | Locally, ERC-8004 is replaced by `MockErc8004Identity` and `MockErc8004Reputation`, with the mainnet function signatures |
| ERC-8004 reputation `getClients` on mainnet | Local USD₮ and stablecoins are `MockERC20` tokens anyone can mint; the wallet card's "fund" button mints test USD₮ |
| GitHub's public REST API for the account-age signal | Demo personas are anvil dev accounts, and the seeded people (`demo-adaeze`, `demo-tunde`, `demo-valentina`, `demo-putri`) and repo `talentify-demo/website` are fictional |
| | Every number from the local demo, such as the stats below, is local demo data, not real usage |

**Mainnet integration status.** The code paths below exist and typecheck; what has not been exercised on mainnet is listed plainly.

| Piece | Verified live against mainnet | Not yet verified on mainnet (needs keys or funds) |
| --- | --- | --- |
| Textile FX | RFQ v2 exact-output previews for cNGN and wBRL | Firm quotes (`/rfq/request`) with a keyless EIP-1271 (smart-wallet signature) taker proof signed through the Altana session. A Textile API key is recommended, and Textile reviews Celo live keys by hand. |
| Altana | | Wallet creation, session grant and `execute` through the relay, with gas paid in USD₮ (`feeToken`). The Altana provider reports the session's cap, not the amount left; the wallet enforces the remainder on-chain. |
| Self Agent ID | Registry view calls | A real contributor registering with a real Self proof |
| ERC-8004 | Reputation `getClients` | `register()` of the Talentify agent and feedback from a client wallet |
| x402 | | Settlement needs `X402_API_KEY`, and the Celo facilitator does not write ERC-8021 attribution tags yet |
| Attribution | Suffix built with `@celo/attribution-tags` | The code `celo_talentify` is a placeholder until the enrolment-issued code is set via `ATTRIBUTION_CODE` (and `ATTRIBUTION_TAG` at deploy) |
| Signal lookups | Free GitHub API fallback | buy (usebuy.ai) has no GitHub lookup service, so `X402_LOOKUP_URL` is configurable and the agent falls back to the free GitHub API when it is unset |

**Local demo stats** (`GET /api/stats` on the running local agent, 29 Nov 2026, local demo data, not real usage): 7 payouts to 5 people in 5 transactions, 164.912248 USD₮ converted, 11 contributions, 5 Self-linked contributors, 5 ERC-8004 feedback entries; paid out ₦128,500 cNGN (3 payouts), ARS 39,217 wARS (2), R$150 wBRL (1) and Rp 246,700.65 IDRX (1).

## Tech stack

Solidity 0.8.24 (via IR, optimizer 500 runs) with Foundry (forge 1.7.1) and forge-std · TypeScript 5.9 on Node with tsx 4.23, Hono 4.13 and `@hono/node-server`, viem 2.58, zod 4.6, commander 15 · `@altananetwork/sdk` 1.2.0, `@selfxyz/agent-sdk` 0.3.1, `@x402/core`, `@x402/evm`, `@x402/fetch` and `@x402/hono` 2.32, `@celo/attribution-tags` 0.7.0 · Next.js 16.4.6 (App Router), React 19.3, Tailwind CSS 4.3.3, wagmi 3.7.11, TanStack Query 5.108, lucide-react · Textile RFQ v2, Self Agent ID, ERC-8004, the Celo x402 facilitator, GitHub REST API · Celo mainnet (Forno RPC) and anvil locally · pnpm 9.15.9 workspaces.

## Run it locally

**Prerequisites:** Node (developed on v26), pnpm 9 (`corepack enable`), and [Foundry](https://book.getfoundry.sh) for `forge` and `anvil`. Clone with submodules so `forge-std` is present: `git clone --recurse-submodules https://github.com/mrnetwork0001/Talentify`.

```bash
pnpm install
pnpm chain                          # terminal 1: anvil on :8555, chain 31337
pnpm deploy:local && pnpm seed      # deploy registry + local stand-ins, export ABIs, seed the demo
pnpm agent                          # terminal 2: agent API on http://localhost:8787
pnpm web                            # terminal 3: web app on http://localhost:3100
```

No `.env` is needed locally: on chain 31337 the agent uses anvil's public dev accounts and the addresses in `contracts/deployments/31337.json`. The seed creates the client's agent wallet ($500 a week, funded with $2,000 test USD₮), registers the ERC-8004 identity, Self-verifies four contributors in three currencies, and leaves one contribution pending, one rejected, one single payout, one two-currency batch, one paid GitHub bounty and claims switched on. *Bola* stays unverified so you can try onboarding.

Anvil keeps state in memory. After restarting it, run `pnpm deploy:local && pnpm seed` again and delete `agent/data/store-31337.json`.

**Agent** (`agent/.env`, template in [`agent/.env.example`](agent/.env.example)):

| Variable | What it does |
| --- | --- |
| `CHAIN_ID` (default `31337`), `RPC_URL` | The chain. `42220` is Celo mainnet (Forno by default). Any chain other than 31337 needs a deployment file or `REGISTRY_ADDRESS`. |
| `AGENT_PRIVATE_KEY` | The agent's key: verifier, approver, ERC-8004 owner. Locally an anvil dev account; required on mainnet, otherwise the agent is read-only. |
| `AGENT_SESSION_PRIVATE_KEY` | The session key the client grants on its Altana wallet. Defaults to `AGENT_PRIVATE_KEY`. |
| `CLIENT_PRIVATE_KEY` | Only for `altana-setup` and `altana-revoke`. Never needed by the running agent. |
| `REGISTRY_ADDRESS`, `DEPLOYED_AT_BLOCK` | The registry after a mainnet deploy, and where the payout indexer starts. |
| `ATTRIBUTION_CODE` (default `celo_talentify`, a placeholder) | The ERC-8021 code on every transaction: lowercase letters, digits and `_`, up to 32 characters. Set the one issued at enrolment. |
| `FX_PROVIDER` (`local` or `textile`), `WALLET_PROVIDER` (`local` or `altana`), `ALLOW_MOCKS_ON_MAINNET` | Provider choice. Defaults to the local twins on 31337 and Textile + Altana elsewhere; local twins on a public chain are refused unless the override is set. |
| `TEXTILE_API_URL` (default `https://api.textilecredit.com/v2`), `TEXTILE_API_KEY` | Textile RFQ. With a key, quotes are authenticated by it; without one, the agent signs an EIP-712 `TakerControl` proof as the Altana wallet. |
| `ERC8004_AGENT_ID`, `REPUTATION_FEEDBACK` (default on), `ERC8004_SCAN_URL` | The agent ID printed by `register-agent`, whether payout batches add feedback, and the explorer link shown in the app. |
| `GITHUB_WEBHOOK_SECRET`, `GITHUB_TOKEN`, `MIN_GITHUB_ACCOUNT_AGE_DAYS` (default 14) | Pay-on-merge. Without the secret the webhook is refused off the local chain; the token only raises GitHub API limits. |
| `X402_ENABLED` (default on only for 42220), `X402_FACILITATOR_URL` (default `https://api.x402.celo.org`), `X402_API_KEY`, `X402_CLAIM_PRICE` (default `10000`, $0.01) | The paid claims endpoint. Settlement needs the API key. |
| `X402_LOOKUP_URL` | A paid profile lookup (`{handle}` is substituted) bought from the client's session. Unset means the free GitHub API. |
| `QUOTE_TTL_SECONDS` (90), `AUTOPAY` (on), `POLL_INTERVAL_MS` (4000), `MAX_PAYOUTS_PER_MINUTE` (10), `HTTP_RATE_LIMIT_PER_MIN` (240), `CLAIMS_PER_HUMAN_PER_DAY` (5) | Autopilot and limits. |
| `PORT` (8787), `PUBLIC_URL`, `WEB_URL`, `DATA_DIR` (`./data`) | Where the API listens, the URLs written into the registration file and receipts, and the sidecar store. |

**Web** (`web/.env.local`): `NEXT_PUBLIC_CHAIN_ID` (default `31337`; demo personas exist only there), `NEXT_PUBLIC_AGENT_URL` (default `http://localhost:8787`), `NEXT_PUBLIC_RPC_URL` (default: the chain's public RPC). They are inlined at build time.

**Deploy script** (`contracts/script/Deploy.s.sol`): `DEPLOYER_PRIVATE_KEY` (mainnet only; anvil's key is used locally), `AGENT_ADDRESS` (made a verifier), `HUMAN_WEEKLY_CAP_USDT` (6-decimal units; default 500 USD₮ locally, 0 = off on mainnet), `ATTRIBUTION_TAG` (default `celo_talentify`, stored immutably in the registry).

**The agent API** (`agent/src/server.ts`), for anyone scripting against it:

| Route | Purpose |
| --- | --- |
| `GET /health`, `GET /api/config`, `GET /api/stats`, `GET /api/rates` | Status, addresses and providers, totals, the $1 rate board |
| `GET /api/contributors`, `GET /api/contributors/by-address/:address`, `GET /api/self/:address`, `POST /api/self/simulate` (local only) | Contributors and Self status |
| `GET /api/contributions`, `GET /api/contributions/:id`, `POST /api/descriptions`, `GET /api/pending` | Work, descriptions, approved-but-unpaid and held payouts |
| `GET /api/session/:client`, `GET /api/quote` | The client's wallet session, a Textile price |
| `POST /api/payouts/:id/execute`, `POST /api/payroll` (up to 25 IDs), `POST /api/payroll/csv` (signed) | Payouts. Anyone may nudge the agent; it only pays approved work inside the session. |
| `GET /api/receipts/:ref`, `GET /api/ledger` | Receipts by contribution ID or transaction hash, and every paid row |
| `GET`/`POST /api/github/repos`, `GET /api/signals/:handle`, `POST /webhooks/github` | Pay-on-merge |
| `GET /api/claims/:client`, `POST /api/claims/settings`, `POST /x402/claims` | Agent claims |
| `GET /api/messages`, `GET /.well-known/agent-registration.json` | The exact text a client signs, and the ERC-8004 registration file |

**Checks:**

```bash
pnpm contracts:test       # forge test: 26 Foundry tests
pnpm typecheck            # tsc --noEmit in every workspace
pnpm abi                  # re-export ABIs and deployments into packages/shared/src/generated.ts
```

**Test status (29 Nov 2026):** `Suite result: ok. 26 passed; 0 failed; 0 skipped`. The fuzz test `testFuzz_settlementDeliversExactly` ran 256 times. The agent and shared packages typecheck cleanly. The agent has no automated test suite yet: its `pnpm test` script points at a `test/` folder that does not exist.

## Deploying

1. **Get the keys and codes first.** A funded deployer, an agent key, the ERC-8021 attribution code issued at hackathon enrolment, and a Textile live API key (Textile reviews Celo live keys by hand, so ask early).
2. **Deploy the registry to Celo mainnet.** `cd contracts && DEPLOYER_PRIVATE_KEY=… AGENT_ADDRESS=… ATTRIBUTION_TAG=<code> forge script script/Deploy.s.sol --rpc-url celo --broadcast`. On chain 42220 the script deploys no stand-ins: it passes the six mainnet stablecoins and Self's registry to the constructor, makes the agent a verifier, sets the weekly cap per human if given, and writes `deployments/42220.json`. Then run `pnpm abi`. Verification on Celoscan is not configured in `foundry.toml` yet. Hand ownership to a multisig with `transferOwnership`.
3. **Run the agent on a long-lived host.** It is a Node process with a 4-second autopilot loop and a file store, so it needs a persistent disk and a process manager, not serverless functions. Set `CHAIN_ID=42220`, `AGENT_PRIVATE_KEY`, `REGISTRY_ADDRESS`, `DEPLOYED_AT_BLOCK`, `ATTRIBUTION_CODE`, `TEXTILE_API_KEY`, `GITHUB_WEBHOOK_SECRET`, `X402_API_KEY`, `PUBLIC_URL` and `WEB_URL`. The agent refuses to start with local stand-ins.
4. **Register the agent.** `pnpm cli register-agent` registers the ERC-8004 identity pointing at `PUBLIC_URL/.well-known/agent-registration.json`; set the printed `ERC8004_AGENT_ID`.
5. **Onboard the first client.** `pnpm cli altana-setup --cap 250 --days 14` with that client's `CLIENT_PRIVATE_KEY` creates or reuses its Altana wallet, grants the agent's session key over the session allowlist (USD₮, the Textile reactor, the six stablecoins, the registry and ERC-8004 reputation), sets the wallet as payer and makes the agent an approver. Fund the wallet with USD₮.
6. **Deploy the web app** anywhere that runs Next.js, with `NEXT_PUBLIC_CHAIN_ID=42220`, `NEXT_PUBLIC_AGENT_URL` and `NEXT_PUBLIC_RPC_URL` set before the build. The live URL will be `<LIVE_URL>`.
7. **First live run.** Not done yet. The first mainnet payout, with its Celoscan link, goes here.

Sponsor contracts the mainnet deployment uses, all constants in `packages/shared/src/tokens.ts` and `contracts/script/Deploy.s.sol`:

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

Talentify's own registry has no mainnet address yet.

## Repository map

```
contracts/src/TalentifyRegistry.sol      contributors, contributions, settle(): the payout rules
contracts/src/interfaces/                IERC20, ISelfAgentRegistry (the read side of Self's registry)
contracts/src/lib/SafeTransfer.sol       transfer helpers for tokens that return nothing
contracts/src/mocks/                     local stand-ins: MockAgentWallet (+ factory), MockTextileReactor,
                                         MockSelfAgentRegistry, MockErc8004 (identity + reputation), MockERC20
contracts/test/TalentifyRegistry.t.sol   26 Foundry tests, 1 fuzz
contracts/script/Deploy.s.sol            local stack or mainnet constants, writes deployments/<chainId>.json
contracts/deployments/31337.json         local addresses (deterministic on a fresh anvil)
agent/src/talentify.ts                   the engine: reads, contributions, pay(), receipts, autopilot,
                                         GitHub bounties, x402 claims, CSV payroll, local seed
agent/src/server.ts                      Hono HTTP API, GitHub webhook, x402 claims endpoint
agent/src/cli.ts                         the talentify CLI (commander)
agent/src/config.ts                      env schema, defaults, the mainnet stand-in refusal
agent/src/chain.ts                       viem clients and the ERC-8021 data suffix
agent/src/store.ts                       sidecar JSON store (data/store-<chainId>.json)
agent/src/providers/fx.ts                TextileFx (RFQ v2) and LocalTextile
agent/src/providers/wallet.ts            AltanaWallet (session grant, execute, x402 fetch, taker proof) and LocalAgentWallet
agent/src/providers/identity.ts          SelfAgentId: registry reads, signed-request check, local simulation
agent/src/providers/erc8004.ts           registration file, register(), feedback call, reputation summary
agent/src/providers/github.ts            webhook signature, bounty labels, account-age signal
packages/shared/src/                     ABIs and deployments (generated.ts), chains, tokens and mainnet addresses,
                                         API types, formatting and the attribution suffix
scripts/export-abi.mjs                   writes packages/shared/src/generated.ts from contracts/out and deployments/
web/src/app/(site)/                      landing page and printable receipts
web/src/app/(app)/                       client desk (/client and its sections), /contributor, /ledger, /more
web/src/components/                      app shell (sidebar, phone bottom bar), landing header, connect modal
                                         with demo personas, More menu, UI kit, ornaments, motion
web/src/lib/                             wagmi config and personas, agent API hooks, transaction helper
web/public/logos/                        sponsor marks shown on the landing page
Talentify_Specification.docx             the original product and technical specification
```

## Privacy and data

- **No passport data, anywhere.** Self's proof is zero-knowledge: the registry holds a Self agent ID, a human nullifier (an anonymous number that is the same for the same person) and a proof expiry. Talentify stores those and a payout address, nothing else about the person.
- **Public by design.** Payouts, amounts, currencies, payout addresses and GitHub handles are on-chain and on the public ledger. Descriptions are stored on-chain as a hash; the text (up to 500 characters) is kept by the agent and shown on receipts, so clients should not put private details in it.
- **Fictional demo people.** The seeded names, handles and repo are made up for the local demo.

## Pre-existing work and credits

- **Next.js scaffold** from `create-next-app` (config files, base `.gitignore` and `AGENTS.md` in `web/`).
- **forge-std** as a git submodule for tests and scripts. Open-source packages are listed in each `package.json`.
- **Sponsor contracts and services used as they are:** USD₮ and its fee adapter, cNGN, IDRX, wARS, wBRL, wMXN and wCOP, Textile's LimitOrderReactor and RFQ v2 API, Self's Agent ID registry and SDK, the ERC-8004 identity and reputation registries, Altana's SDK and relay, the Celo x402 facilitator, `@celo/attribution-tags`. The local mocks reproduce their interfaces and were written for this project.
- **Sponsor logos** in `web/public/logos/` belong to their owners.
- **No prior Talentify code.** The git history starts from an empty pnpm workspace; everything was written for this hackathon.

## License

The Solidity files carry `SPDX-License-Identifier: MIT`. The TypeScript code (agent, shared package, web app) has no license file or headers yet. Token names and sponsor marks belong to their owners.

---

Talentify is an independent hackathon project, not affiliated with Celo, Textile, Altana, Self or the token issuers. It is not deployed to mainnet yet; every payout described above ran on a local chain with stand-in contracts. Exchange rates shown are indicative until a firm quote is taken.
