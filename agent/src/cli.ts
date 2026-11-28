#!/usr/bin/env -S tsx
import { Command } from "commander";
import { getAddress, parseUnits, type Address, type Hex } from "viem";
import { fmtCngn, fmtUsdt } from "@talentify/shared";
import { loadConfig } from "./config.ts";
import { Talentify, explain } from "./talentify.ts";

const program = new Command()
  .name("talentify")
  .description("Talentify agent — pays verified African talent in cNGN on Celo")
  .option("--json", "machine-readable output");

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

program
  .command("register-agent")
  .description("Submit ERC-8004 registration for the Talentify agent")
  .option("--uri <tokenURI>", "registration file URL (default: <PUBLIC_URL>/.well-known/agent-registration.json)")
  .action(run(async (o) => {
    const t = await agent();
    const r = await t.registerAgent(o.uri);
    out(`✓ registered agent #${r.agentId} on ${r.registry}\n  tx ${r.txHash}`, r);
  }));

program
  .command("create-session")
  .description("Grant the agent a capped, expiring session over the client's USDT (signs with CLIENT_PRIVATE_KEY)")
  .requiredOption("--cap <usdt>", "spend cap in USDT, e.g. 250")
  .option("--period <period>", "week | day | total", "week")
  .option("--days <n>", "expiry in days", "30")
  .action(run(async (o) => {
    const t = await agent();
    if (!t.cfg.clientKey) {
      out(`Open ${t.cfg.webUrl}/client to create a session from your wallet (Altana or direct).`, { url: `${t.cfg.webUrl}/client` });
      return;
    }
    const periodSeconds = { week: 604_800, day: 86_400, total: 0 }[o.period as string];
    if (periodSeconds === undefined) throw new Error("--period must be week, day or total");
    const w = t.clients.makeWallet(t.cfg.clientKey);
    const r = await t.createSession(w, {
      capUsdt: parseUnits(o.cap, t.decimals.usdt),
      periodSeconds,
      expiresAt: Math.floor(Date.now() / 1000) + Number(o.days) * 86_400,
    });
    out(`✓ session created for ${w.account.address}: $${o.cap}/${o.period}, ${o.days}d expiry`, r);
  }));

program
  .command("add-contributor")
  .description("Register a Self-verified contributor")
  .requiredOption("--self-id <id>", "Self Agent ID")
  .requiredOption("--address <addr>", "payout address (fresh or MiniPay)")
  .option("--github <handle>", "GitHub handle (display only)", "")
  .action(run(async (o) => {
    const t = await agent();
    const r = await t.addContributor(o.selfId, getAddress(o.address), o.github);
    out(`✓ ${r.contributor.selfAgentId} → ${r.contributor.payoutAddress}\n  tx ${r.txHash}`, r);
  }));

program
  .command("create-contribution")
  .description("Create a pending contribution (agent acts as the client's approver)")
  .requiredOption("--contributor <ref>", "Self ID, contributor key or payout address")
  .requiredOption("--amount <cngn>", "amount in cNGN, e.g. 50000")
  .requiredOption("--desc <text>", "description (published off-chain, hash stored on-chain)")
  .option("--client <addr>", "client address (default: CLIENT_PRIVATE_KEY's address)")
  .action(run(async (o) => {
    const t = await agent();
    const client = (o.client ?? (t.cfg.clientKey && t.clients.makeWallet(t.cfg.clientKey).account.address)) as Address;
    if (!client) throw new Error("--client is required");
    const r = await t.createContribution(client, o.contributor, parseUnits(o.amount, t.decimals.cngn), o.desc);
    out(`✓ contribution ${r.id} created (₦${o.amount})\n  tx ${r.txHash}`, r);
  }));

program
  .command("approve-contribution")
  .description("Mark a contribution approved")
  .requiredOption("--id <id>", "contribution id")
  .action(run(async (o) => {
    const t = await agent();
    const r = await t.approveContribution(o.id as Hex);
    out(`✓ approved ${o.id}\n  tx ${r.txHash}`, r);
  }));

program
  .command("reject-contribution")
  .description("Reject a pending or approved contribution")
  .requiredOption("--id <id>", "contribution id")
  .action(run(async (o) => {
    const t = await agent();
    const r = await t.rejectContribution(o.id as Hex);
    out(`✓ rejected ${o.id}\n  tx ${r.txHash}`, r);
  }));

program
  .command("quote")
  .description("Get a firm FX quote for an exact cNGN amount")
  .requiredOption("--amount <cngn>", "cNGN the contributor should receive")
  .action(run(async (o) => {
    const t = await agent();
    const q = await t.quote(parseUnits(o.amount, t.decimals.cngn));
    out(
      `${fmtCngn(q.amountOutCngn)} costs ${fmtUsdt(q.amountInUsdt)} (fee ${fmtUsdt(q.feeUsdt)}, rate ₦${q.rate.toFixed(2)}/$)\n` +
        `max with ${q.slippageBps / 100}% slippage: ${fmtUsdt(q.maxAmountInUsdt)} · via ${q.provider}`,
      q,
    );
  }));

program
  .command("execute-payout")
  .description("Quote via FX and execute the atomic USDT → cNGN payout")
  .requiredOption("--id <id>", "contribution id")
  .action(run(async (o) => {
    const t = await agent();
    const r = await t.executePayout(o.id as Hex);
    out(
      `✓ paid ${fmtCngn(r.amountCngn)} → ${r.contributor.selfAgentId} (${r.contributor.payoutAddress})\n` +
        `  spent ${fmtUsdt(r.usdtSpent)} · rate ₦${r.effectiveRate.toFixed(2)}/$ · tag ${r.attributionTag}\n  tx ${r.txHash}`,
      r,
    );
  }));

program
  .command("check-session")
  .description("Verify the client's session is valid and under cap")
  .option("--client <addr>", "client address")
  .action(run(async (o) => {
    const t = await agent();
    const client = (o.client ?? (t.cfg.clientKey && t.clients.makeWallet(t.cfg.clientKey).account.address)) as Address;
    if (!client) throw new Error("--client is required");
    const s = await t.checkSession(client);
    out(
      `${s.active ? "✓ active" : "✗ inactive"} · ${fmtUsdt(s.remainingUsdt)} of ${fmtUsdt(s.capUsdt)} left` +
        (s.expiresAt ? ` · expires ${new Date(s.expiresAt * 1000).toISOString()}` : "") +
        (s.reasons.length ? `\n  ${s.reasons.join("\n  ")}` : ""),
      s,
    );
  }));

program
  .command("list-pending")
  .description("Show approved but unpaid contributions")
  .option("--client <addr>", "only this client")
  .action(run(async (o) => {
    const t = await agent();
    const rows = await t.listPending(o.client);
    out(
      rows.length
        ? rows.map((r) => `${r.id}  ${fmtCngn(r.amountCngn).padStart(12)}  ${r.contributor?.selfAgentId ?? "?"}  ${r.description ?? ""}`).join("\n")
        : "No approved, unpaid contributions.",
      rows,
    );
  }));

program
  .command("list")
  .description("Show all contributions")
  .action(run(async () => {
    const t = await agent();
    const rows = await t.listContributions();
    out(rows.map((r) => `${r.status.padEnd(9)} ${fmtCngn(r.amountCngn).padStart(12)}  ${r.contributor?.selfAgentId ?? "?"}  ${r.description ?? r.id}`).join("\n"), rows);
  }));

program
  .command("receipt")
  .description("Human-readable receipt for a payout")
  .requiredOption("--tx <hash>", "payout tx hash or contribution id")
  .action(run(async (o) => {
    const t = await agent();
    const r = await t.receipt(o.tx as Hex);
    out(
      [
        "TALENTIFY PAYOUT RECEIPT",
        `  paid        ${fmtCngn(r.amountCngn)} cNGN`,
        `  to          ${r.contributor.selfAgentId} (${r.contributor.payoutAddress})`,
        `  for         ${r.description ?? "—"}`,
        `  cost        ${fmtUsdt(r.usdtSpent)} USDT  (₦${r.effectiveRate.toFixed(2)}/$ incl. fees)`,
        r.quote ? `  quote       ${fmtUsdt(r.quote.amountInUsdt)} via ${r.quote.provider}, fee ${fmtUsdt(r.quote.feeUsdt)}` : "",
        `  client      ${r.client}`,
        `  executor    ${r.executor}`,
        `  tag         ${r.attributionTag}`,
        `  time        ${new Date(r.timestamp * 1000).toISOString()}`,
        `  tx          ${r.explorerUrl ?? r.txHash}`,
      ].filter(Boolean).join("\n"),
      r,
    );
  }));

program
  .command("stats")
  .description("Totals across all payouts")
  .action(run(async () => {
    const t = await agent();
    const s = await t.stats();
    out(
      `${s.paidCount} payouts · ${fmtCngn(s.totalCngnPaid)} to ${s.uniqueRecipients} people · ${fmtUsdt(s.totalUsdtConverted)} converted · ${s.contributors} verified contributors`,
      s,
    );
  }));

program
  .command("seed-local")
  .description("Seed the local chain with demo data")
  .action(run(async () => {
    const t = await agent();
    await t.seedLocal((m) => console.log(`  ${m}`));
    console.log("✓ seeded");
  }));

program.parseAsync().then(() => process.exit(process.exitCode ?? 0));
