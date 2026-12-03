#!/usr/bin/env -S tsx
import { Command } from "commander";
import { getAddress, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { TakerProof } from "./providers/fx.ts";
import { SelfAgent, requestRegistration } from "@selfxyz/agent-sdk";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { erc20Abi } from "viem";
import { x402Client, wrapFetchWithPayment, decodePaymentResponseHeader } from "@x402/fetch";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { explorerTx, fmtToken, fmtUsdt, talentifyRegistryAbi } from "@talentify/shared";
import { ANVIL_KEYS, loadConfig } from "./config.ts";
import { SIGNED_MESSAGES, Talentify, explain } from "./talentify.ts";
import { AltanaWallet } from "./providers/wallet.ts";
import { signGithubBody } from "./providers/github.ts";

const program = new Command().name("talentify").description("Talentify agent - pays verified talent in local stablecoins on Celo").option("--json", "machine-readable output");

let tf: Talentify | undefined;
const agent = async () => (tf ??= await Talentify.create(loadConfig()));
const out = (human: string, data: unknown) =>
  console.log(program.opts().json ? JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) : human);
const run = (fn: (...a: any[]) => Promise<void>) => async (...a: any[]) => {
  try {
    await fn(...a);
  } catch (e) {
    console.error(`✗ ${explain(e)}`);
    process.exitCode = 1;
  }
};
const clientAddr = (t: Talentify, o: { client?: string }) =>
  (o.client ?? (t.cfg.clientKey && t.clients.makeWallet(t.cfg.clientKey).account.address)) as Address;

program.command("register-agent").description("Register the agent's ERC-8004 identity from the agent wallet")
  .option("--uri <agentURI>", "registration file URL").action(run(async (o) => {
    const t = await agent();
    const r = await t.registerAgent(o.uri);
    out(`✓ ERC-8004 agent #${r.agentId} on ${r.registry}\n  tx ${r.txHash}\n  set ERC8004_AGENT_ID=${r.agentId}`, r);
  }));

program.command("quote-check").description("Read-only: request a firm Textile quote for the client's agent wallet as taker, signed through the session. Sends nothing.")
  .option("--token <symbol>", "payout token", "cNGN").option("--amount <units>", "exact amount the contributor receives", "500")
  .action(run(async (o) => {
    const t = await agent();
    const client = clientAddr(t, {});
    const payer = await t.wallet.walletOf(client);
    if (!payer) throw new Error("Client has no agent wallet set as payer");
    const token = t.tokenBySymbol(o.token);
    if (!token) throw new Error(`Unknown token ${o.token}`);
    // As the website does: the wallet's owner (the client) co-signs Textile's TakerControl proof.
    let takerProof: TakerProof | undefined;
    if (!t.cfg.textile.apiKey && t.cfg.clientKey) {
      const admin = privateKeyToAccount(t.cfg.clientKey);
      const issuedAt = Date.now();
      const nonce = keccak256(toHex(`${payer}:${issuedAt}:${Math.random()}`));
      const signature = await admin.signTypedData({
        domain: { name: "Textile Taker Control", version: "1", chainId: t.cfg.chainId },
        types: { TakerControl: [{ name: "taker", type: "address" }, { name: "chainId", type: "uint256" }, { name: "nonce", type: "bytes32" }, { name: "issuedAt", type: "uint256" }] },
        primaryType: "TakerControl",
        message: { taker: payer, chainId: BigInt(t.cfg.chainId), nonce, issuedAt: BigInt(issuedAt) },
      });
      takerProof = { nonce, issuedAt, signature };
    }
    const q = await t.fx.quote({ taker: payer, buyToken: token, buyAmount: parseUnits(o.amount, token.decimals), signTakerProof: t.wallet.takerProofSigner?.(client), takerProof });
    out(`✓ firm quote: ${fmtToken(q.buyAmount, token)} for ${fmtUsdt(q.takerPays)} · taker ${payer} · reactor ${q.reactor ?? "?"} · expires ${new Date(Number(q.expiresAt) * (Number(q.expiresAt) < 1e12 ? 1000 : 1)).toISOString()}`, q);
  }));

program.command("set-agent-uri").description("Point the ERC-8004 identity at the live registration file (after hosting)")
  .option("--uri <agentURI>", "registration file URL (default: PUBLIC_URL/.well-known/agent-registration.json)").action(run(async (o) => {
    const t = await agent();
    const r = await t.setAgentURI(o.uri);
    out(`✓ ERC-8004 agent #${r.agentId} now points at ${r.agentURI.slice(0, 80)}\n  tx ${r.txHash}`, r);
  }));

program.command("altana-setup").description("Client: create/reuse an Altana wallet and grant the agent a capped session (signs with CLIENT_PRIVATE_KEY)")
  .requiredOption("--cap <usdt>", "weekly spend cap in USD₮").option("--days <n>", "session expiry in days", "14")
  .action(run(async (o) => {
    const t = await agent();
    if (!(t.wallet instanceof AltanaWallet)) throw new Error("WALLET_PROVIDER is not altana");
    if (!t.cfg.clientKey) throw new Error("CLIENT_PRIVATE_KEY required");
    const r = await t.wallet.setup(t.cfg.clientKey, {
      capUsdt: parseUnits(o.cap, 6), period: "week", expiresAt: Math.floor(Date.now() / 1000) + Number(o.days) * 86_400, allowlist: t.sessionAllowlist(), tokenLimits: await t.sessionSpendLimits(parseUnits(o.cap, 6)),
    });
    const c = t.clients.makeWallet(t.cfg.clientKey);
    for (const [fn, args] of [["setPayer", [r.wallet]], ["setApprover", [t.agentAddress, true]]] as const) {
      const hash = await c.writeContract({ address: t.registry, abi: (await import("@talentify/shared")).talentifyRegistryAbi, functionName: fn as never, args: args as never, dataSuffix: t.clients.dataSuffix });
      await t.clients.publicClient.waitForTransactionReceipt({ hash });
    }
    out(`✓ Altana wallet ${r.wallet} · $${o.cap}/week · ${o.days}d · payer set · agent approver\n  grant tx ${r.grantTx ?? "(relayed)"}\n  fund it with USD₮ before the first payout`, r);
  }));

program.command("altana-revoke").description("Client: revoke the agent's Altana session in one transaction").action(run(async () => {
  const t = await agent();
  if (!(t.wallet instanceof AltanaWallet) || !t.cfg.clientKey) throw new Error("Needs WALLET_PROVIDER=altana and CLIENT_PRIVATE_KEY");
  const r = await t.wallet.revoke(t.cfg.clientKey);
  out(`✓ session ${r.status} ${r.txHash ?? ""}`, r);
}));

program.command("local-wallet").description("Local chain: create, grant and fund an agent wallet for the client")
  .option("--cap <usdt>", "weekly cap", "500").option("--fund <usdt>", "USD₮ to mint into the wallet", "1000").action(run(async (o) => {
    const t = await agent();
    const r = await t.setupLocalClient(t.cfg.clientKey!, { capUsdt: parseUnits(o.cap, 6), fundUsdt: parseUnits(o.fund, 6), days: 30 });
    out(`✓ client ${r.client} · wallet ${r.wallet}`, r);
  }));

program.command("add-contributor").description("Verifier path: register a contributor checked out-of-band")
  .requiredOption("--self-id <id>").requiredOption("--address <addr>").option("--token <symbol>", "payout currency", "cNGN").option("--github <handle>", "", "")
  .action(run(async (o) => {
    const t = await agent();
    const token = t.tokenBySymbol(o.token);
    if (!token) throw new Error(`Unknown currency ${o.token}`);
    const r = await t.addContributor(o.selfId, getAddress(o.address), token, o.github);
    out(`✓ ${r.contributor.selfAgentId} → ${r.contributor.payoutAddress} (${token.symbol})\n  tx ${r.txHash}`, r);
  }));

program.command("self-check").description("Check an address against the Self Agent ID registry").requiredOption("--address <addr>").action(run(async (o) => {
  const t = await agent();
  const s = await t.selfStatus(getAddress(o.address));
  out(`${s.registered ? `agent #${s.agentId}` : "not registered"} · verified ${s.verified} · fresh ${s.fresh} · human ${s.humanId.slice(0, 12)}…`, s);
}));

program.command("create-contribution").description("Record work (agent acts as the client's approver)")
  .requiredOption("--contributor <ref>", "@github, address or Self ID").requiredOption("--amount <n>", "in the contributor's currency, or $25 for USD")
  .requiredOption("--desc <text>").option("--client <addr>").option("--approve", "approve immediately")
  .action(run(async (o) => {
    const t = await agent();
    const c = await t.resolveContributor(o.contributor);
    const token = t.token(c.payoutToken);
    const amount = o.amount.startsWith("$") ? await t.usdToLocal(token, Number(o.amount.slice(1))) : parseUnits(o.amount, token.decimals);
    const r = await t.createContribution(clientAddr(t, o), c, amount, o.desc, { approve: !!o.approve });
    out(`✓ ${r.id} · ${fmtToken(amount, token)}${o.approve ? " · approved" : ""}`, r);
  }));

program.command("approve-contribution").requiredOption("--id <id>").action(run(async (o) => out(`✓ approved ${o.id}`, await (await agent()).approveContribution(o.id))));
program.command("reject-contribution").requiredOption("--id <id>").action(run(async (o) => out(`✓ rejected ${o.id}`, await (await agent()).rejectContribution(o.id))));

program.command("quote").description("Textile price for an exact local-currency amount").requiredOption("--token <symbol>").requiredOption("--amount <n>")
  .action(run(async (o) => {
    const t = await agent();
    const token = t.tokenBySymbol(o.token);
    if (!token) throw new Error(`Unknown currency ${o.token}`);
    const q = await t.quote(token, parseUnits(o.amount, token.decimals));
    out(`${fmtToken(q.buyAmount, token)} costs ${fmtUsdt(q.takerPays)} USD₮ (${token.prefix}${q.rate.toFixed(2)}/$1) via ${q.provider}`, q);
  }));

program.command("execute-payout").description("Pay one approved contribution").requiredOption("--id <id>").action(run(async (o) => {
  const r = await (await agent()).pay([o.id as Hex]);
  out(`✓ paid in tx ${r.txHash}`, r);
}));

program.command("payroll").description("Pay several approved contributions in one transaction").requiredOption("--ids <ids...>").action(run(async (o) => {
  const r = await (await agent()).pay(o.ids);
  out(`✓ ${r.receipts.length} payouts in one tx ${r.txHash}`, r);
}));

program.command("check-session").description("The client's agent wallet session").option("--client <addr>").action(run(async (o) => {
  const t = await agent();
  const s = await t.sessionStatus(clientAddr(t, o));
  out(`${s.active ? "✓ active" : "✗ inactive"} · wallet ${s.wallet ?? "-"} · ${fmtUsdt(s.remainingUsdt)} of ${fmtUsdt(s.capUsdt)}/${s.period} · balance ${fmtUsdt(s.balanceUsdt)}${s.reasons.length ? `\n  ${s.reasons.join("\n  ")}` : ""}`, s);
}));

program.command("list-pending").option("--client <addr>").action(run(async (o) => {
  const t = await agent();
  const rows = await t.listPending(o.client);
  out(rows.map((r) => `${r.id}  ${fmtToken(r.amount, t.token(r.token)).padStart(16)}  ${r.contributor?.githubHandle ?? "?"}  ${r.description ?? ""}`).join("\n") || "Nothing approved and unpaid.", rows);
}));

program.command("list").action(run(async () => {
  const t = await agent();
  const rows = await t.listContributions();
  out(rows.map((r) => `${r.status.padEnd(9)} ${fmtToken(r.amount, t.token(r.token)).padStart(16)}  ${(r.contributor?.githubHandle ?? "?").padEnd(16)} ${r.description ?? r.id}`).join("\n"), rows);
}));

program.command("receipt").requiredOption("--tx <ref>", "payout tx or contribution id").action(run(async (o) => {
  const t = await agent();
  const r = await t.receipt(o.tx);
  const tok = t.token(r.token);
  out([
    "TALENTIFY PAYOUT RECEIPT",
    `  paid        ${fmtToken(r.amount, tok)} ${tok.symbol}`,
    `  to          ${r.contributor.githubHandle ? "@" + r.contributor.githubHandle : r.contributor.selfAgentId} (${r.contributor.payoutAddress})${r.contributor.selfLinked ? " · Self-verified" : ""}`,
    `  for         ${r.description ?? "-"}`,
    `  converted   ${fmtUsdt(r.usdtIn)} USD₮ (${tok.prefix}${r.effectiveRate.toFixed(2)}/$1)${r.quote?.rfqId ? ` · ${r.quote.provider} ${r.quote.rfqId}` : ""}`,
    `  from        ${r.payer} (agent wallet of ${r.client})`,
    `  batch       ${r.batchSize} payout(s) in this tx${r.reputation ? ` · ERC-8004 feedback for agent #${r.reputation.agentId}` : ""}`,
    `  tag         ${r.attributionTag}`,
    `  tx          ${r.explorerUrl ?? r.txHash}`,
  ].join("\n"), r);
}));

program.command("stats").action(run(async () => {
  const t = await agent();
  const s = await t.stats();
  out(`${s.paidCount} payouts to ${s.uniqueRecipients} people · ${fmtUsdt(s.totalUsdtConverted)} converted · ${s.byToken.map((b) => fmtToken(b.amount, t.token(b.token))).join(" + ")} · ${s.selfLinkedContributors}/${s.contributors} Self-linked · ERC-8004 feedback ${s.reputation.feedbackCount}`, s);
}));

program.command("github-simulate").description("Send a signed 'PR merged' webhook to the running agent")
  .requiredOption("--repo <owner/name>").requiredOption("--author <login>").requiredOption("--label <label>", 'e.g. "bounty:$20" or "bounty:50000"')
  .option("--number <n>", "PR number", String(Math.floor(Math.random() * 9000) + 100)).option("--title <t>", "", "Improve docs")
  .option("--author-id <n>", "the author's GitHub account number (a proven handle pays without approval only when it matches)")
  .action(run(async (o) => {
    const cfg = loadConfig();
    const user = { login: o.author, ...(o.authorId ? { id: Number(o.authorId) } : {}) };
    const payload = JSON.stringify({ action: "closed", repository: { full_name: o.repo }, pull_request: { number: Number(o.number), title: o.title, html_url: `https://github.com/${o.repo}/pull/${o.number}`, merged: true, merged_at: new Date().toISOString(), user, labels: [{ name: o.label }] } });
    const headers: Record<string, string> = { "content-type": "application/json", "x-github-event": "pull_request" };
    if (cfg.github.webhookSecret) headers["x-hub-signature-256"] = signGithubBody(cfg.github.webhookSecret, payload);
    const res = await fetch(`${cfg.publicUrl}/webhooks/github`, { method: "POST", headers, body: payload });
    out(`${res.status} ${await res.text()}`, null);
  }));

program.command("claim-demo").description("Local: a Self-verified contributor agent submits a signed claim to /x402/claims")
  .option("--key <privateKey>", "agent key (default: Adaeze, anvil #3)", ANVIL_KEYS.adaeze).option("--amount <n>", "", "15000").option("--desc <text>", "", "Reviewed the Yoruba translation PR")
  .action(run(async (o) => {
    const t = await agent();
    const selfAgent = new SelfAgent({ privateKey: o.key, registryAddress: t.cfg.addresses.selfRegistry, rpcUrl: t.clients.chain.rpcUrls.default.http[0] });
    const client = t.clients.makeWallet(ANVIL_KEYS.client).account.address;
    const res = await selfAgent.fetch(`${t.cfg.publicUrl}/x402/claims`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client, amount: o.amount, description: o.desc }) });
    out(`${res.status} ${await res.text()}`, null);
  }));

// ─────────────────────────────────────────── Self Agent ID + x402 on mainnet

const ENV_FILE = new URL("../.env.mainnet", import.meta.url);
/** Writes NAME=value into agent/.env.mainnet (replacing any existing line). Values are never printed. */
function setEnv(name: string, value: string, comment?: string) {
  let env = readFileSync(ENV_FILE, "utf8");
  const line = `${name}=${value}`;
  env = new RegExp(`^#? ?${name}=.*$`, "m").test(env) ? env.replace(new RegExp(`^#? ?${name}=.*$`, "m"), line) : `${env.trimEnd()}\n${comment ? `# ${comment}\n` : ""}${line}\n`;
  writeFileSync(ENV_FILE, env, { mode: 0o600 });
}

program.command("self-register").description("Register a Self Agent ID (linked mode): shows the QR on this screen, waits for the Self app, saves the agent key to .env.mainnet")
  .requiredOption("--as <role>", "claimer (a contributor agent that pays x402) | agent (Talentify's own Self Agent ID)")
  .option("--human <address>", "wallet that owns the Self agent (default: claimer → client wallet, agent → the Talentify agent wallet)")
  .action(run(async (o) => {
    if (!["claimer", "agent"].includes(o.as)) throw new Error("--as must be claimer or agent");
    const t = await agent();
    const human = getAddress(o.human ?? (o.as === "agent" ? t.agentAddress! : clientAddr(t, {})));
    const session = await requestRegistration({ mode: "linked", network: "mainnet", humanAddress: human, disclosures: { minimumAge: 18 } });
    console.log(`Scan with the Self app (opening it on this screen): ${session.scanUrl}\n  on a phone: ${session.deepLink}\n  owner ${human} · agent ${session.agentAddress} · expires ${session.expiresAt}`);
    try { execFileSync("open", [session.scanUrl]); } catch { /* print only */ }
    const r = await session.waitForCompletion({ timeoutMs: 30 * 60_000, pollIntervalMs: 5000 });
    const key = await session.exportKey();
    const name = o.as === "agent" ? "SELF_AGENT_PRIVATE_KEY" : "CLAIMER_PRIVATE_KEY";
    setEnv(name, key, `Self Agent ID #${r.agentId} (${o.as}), owned by ${human}: ${r.agentAddress}`);
    setEnv(o.as === "agent" ? "SELF_AGENT_ID" : "CLAIMER_SELF_AGENT_ID", String(r.agentId));
    out(`✓ Self Agent ID #${r.agentId} · agent ${r.agentAddress} · owner ${human} · key saved to .env.mainnet as ${name}`, { agentId: r.agentId, agentAddress: r.agentAddress, owner: human });
  }));

program.command("claimer-setup").description("Give the claimer agent gas and $0.03 USD₮, register it as a contributor, and open the client to agent claims")
  .option("--token <symbol>", "payout token", "cNGN").option("--gh <handle>", "GitHub handle", "").option("--url <base>", "agent base URL (default: this machine)", "")
  .action(run(async (o) => {
    const t = await agent();
    const key = process.env.CLAIMER_PRIVATE_KEY as Hex | undefined;
    if (!key || !t.cfg.clientKey) throw new Error("Run self-register --as claimer first (needs CLAIMER_PRIVATE_KEY and CLIENT_PRIVATE_KEY)");
    const claimer = t.clients.makeWallet(key);
    const me = claimer.account.address;
    const pc = t.clients.publicClient;
    const client = t.clients.makeWallet(t.cfg.clientKey);
    const deployerKey = process.env.DEPLOYER_PRIVATE_KEY as Hex | undefined;
    if ((await pc.getBalance({ address: me })) < parseUnits("0.03", 18)) {
      const funder = deployerKey ? t.clients.makeWallet(deployerKey) : client;
      const h = await funder.sendTransaction({ to: me, value: parseUnits("0.06", 18), data: t.clients.dataSuffix } as never);
      await pc.waitForTransactionReceipt({ hash: h });
      console.log(`  gas → ${me} (${h})`);
    }
    const usdtBal = await pc.readContract({ address: t.usdt.address, abi: erc20Abi, functionName: "balanceOf", args: [me] });
    if (usdtBal < 20_000n) {
      const h = await client.writeContract({ address: t.usdt.address, abi: erc20Abi, functionName: "transfer", args: [me, 30_000n], dataSuffix: t.clients.dataSuffix } as never);
      await pc.waitForTransactionReceipt({ hash: h });
      console.log(`  $0.03 USD₮ → ${me} (${h})`);
    }
    if (!(await t.contributorByAddress(me))) {
      const token = t.tokenBySymbol(o.token);
      if (!token) throw new Error(`Unknown token ${o.token}`);
      const h = await claimer.writeContract({ address: t.registry, abi: talentifyRegistryAbi, functionName: "registerSelfAgent", args: [token.address, o.gh], dataSuffix: t.clients.dataSuffix } as never);
      const rc = await pc.waitForTransactionReceipt({ hash: h });
      if (rc.status !== "success") throw new Error(`registerSelfAgent reverted: ${h}`);
      console.log(`  registered as a contributor (${h})`);
    }
    const clientAddress = client.account.address;
    const signature = await client.signMessage({ message: SIGNED_MESSAGES.claims(true, clientAddress) });
    const res = await fetch(`${o.url || `http://localhost:${t.cfg.port}`}/api/claims/settings`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client: clientAddress, enabled: true, signature }) });
    if (!res.ok) throw new Error(`claims settings: ${res.status} ${await res.text()}`);
    out(`✓ claimer ${me} ready · client ${clientAddress} accepts agent claims`, { claimer: me, client: clientAddress });
  }));

program.command("claimer-claim").description("The claimer agent submits work: Self-signed request + $0.01 x402 payment to /x402/claims")
  .requiredOption("--amount <n>", "amount in the claimer's payout token").requiredOption("--desc <text>", "what was done")
  .option("--url <base>", "agent base URL", "")
  .action(run(async (o) => {
    const t = await agent();
    const key = process.env.CLAIMER_PRIVATE_KEY as Hex | undefined;
    if (!key) throw new Error("CLAIMER_PRIVATE_KEY missing: run self-register --as claimer");
    const base = o.url || `http://localhost:${t.cfg.port}`;
    const selfAgent = new SelfAgent({ privateKey: key, registryAddress: t.cfg.addresses.selfRegistry, rpcUrl: t.cfg.rpcUrl ?? t.clients.chain.rpcUrls.default.http[0] });
    // x402 calls this with a Request (and adds the payment header on the retry): Self-sign each attempt afresh, keeping every header.
    const signedFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const body = (await req.text()) || undefined; // the exact string signed is the one sent
      const headers = new Headers(req.headers);
      for (const [k, v] of Object.entries(await selfAgent.signRequest(req.method, req.url, body))) headers.set(k, v);
      return fetch(req.url, { method: req.method, headers, body, redirect: req.redirect, signal: req.signal });
    }) as typeof fetch;
    const payer = new x402Client();
    registerExactEvmScheme(payer, { signer: privateKeyToAccount(key) } as never);
    const paidFetch = wrapFetchWithPayment(signedFetch, payer);
    const client = clientAddr(t, {});
    const res = await paidFetch(`${base}/x402/claims`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client, amount: o.amount, description: o.desc }) });
    const paid = res.headers.get("payment-response") ?? res.headers.get("x-payment-response");
    const receipt = paid ? decodePaymentResponseHeader(paid) : null;
    const tx = receipt?.transaction || null;
    const link = tx && explorerTx(t.cfg.chainId, tx);
    const settlement = receipt
      ? `x402 settlement ${receipt.success ? "✓" : "✗"} tx ${tx ?? "(none)"}${link ? ` · ${link}` : ""}${receipt.errorReason ? ` · ${receipt.errorReason}` : ""}`
      : "x402 settlement: none (no payment-response header)";
    out(`${res.status} ${await res.text()}\n  ${settlement}`, { status: res.status, settlementTx: tx, receipt });
  }));

program.command("seed-local").description("Seed the local chain with the full demo").action(run(async () => {
  const t = await agent();
  await t.seedLocal((m) => console.log(`  ${m}`));
  console.log("✓ seeded");
}));

program.parseAsync().then(() => process.exit(process.exitCode ?? 0));
