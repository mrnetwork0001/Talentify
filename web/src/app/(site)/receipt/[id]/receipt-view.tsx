"use client";

import Link from "next/link";
import { formatUnits } from "viem";
import { fmtUsdt } from "@talentify/shared";
import { fmtAmount, tokenOf, useReceipt } from "@/lib/api";
import { Mark } from "@/components/mark";
import { Addr, Button, Empty } from "@/components/ui";
import { GuillocheBand, Microprint, Rosette, Seal, Stamp, amountInWords, serial } from "@/components/ornaments";

export function ReceiptView({ id }: { id: string }) {
  const r = useReceipt(id);

  if (r.isLoading) return <div className="py-24 text-center text-muted">Loading receipt…</div>;
  if (r.isError || !r.data)
    return (
      <div className="mx-auto max-w-lg px-5 py-16">
        <Empty title="Receipt not found" body={(r.error as Error)?.message} action={<Link href="/ledger"><Button variant="outline">Back to the ledger</Button></Link>} />
      </div>
    );

  const d = r.data;
  const when = new Date(d.timestamp * 1000);
  const payee = d.contributor.githubHandle ? `@${d.contributor.githubHandle}` : d.contributor.selfAgentId;
  const token = tokenOf(d.token);

  return (
    <div className="mx-auto max-w-[44rem] px-5 py-12">
      <div className="no-print mb-6 flex items-center justify-between text-sm">
        <Link href="/ledger" className="underline decoration-ink/30 underline-offset-4 hover:decoration-ink">← The public ledger</Link>
        <Button variant="outline" size="sm" onClick={() => window.print()}>Print / save as PDF</Button>
      </div>

      <article className="rise perforated relative bg-surface px-10 pb-14 pt-14 shadow-[var(--shadow-note)]">
        <Rosette size={380} rings={6} strokeWidth={0.35} className="pointer-events-none absolute left-1/2 top-40 -translate-x-1/2 text-note opacity-[0.07]" />

        {/* head */}
        <div className="relative text-center">
          <div className="label">Talentify · payout receipt</div>
          <div className="num mt-1 text-[12px] tracking-[0.14em] text-rose">{serial(d.contributionId)}</div>
          <div className="mx-auto mt-6 h-px w-16 bg-ink/40" />
          <div className="label mt-6">Paid to {payee}</div>
          <div className="display mt-2 text-[68px] leading-none tracking-tight">{fmtAmount(d.amount, d.token)}</div>
          <div className="label mt-1">{token?.symbol} · {token?.country}</div>
          <div className="display mt-2 text-[19px] italic text-ink-2">{token ? amountInWords(Number(formatUnits(BigInt(d.amount), token.decimals)), token.currency) : ""}</div>
          <div className="mt-2 text-xs text-muted">{when.toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}</div>
          <Stamp tone="green" rotate={-9} animate className="absolute -bottom-9 right-0 bg-surface/0 px-3 py-1 text-[16px] sm:-right-2 sm:bottom-auto sm:top-14 sm:text-[22px]">
            Paid
          </Stamp>
        </div>

        {/* body */}
        <div className="relative mt-10 space-y-5 text-[14px]">
          <Section title="For">
            <div className="display text-[22px] leading-tight">{d.description ?? "Contribution"}</div>
            {d.source?.kind === "github" && <Line k="Source" v={<a href={d.source.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">merged PR {d.source.repo}#{d.source.number}</a>} />}
            {d.source?.kind === "claim" && <Line k="Source" v="claim by a Self-verified agent (x402)" />}
          </Section>

          <Section title="Recipient">
            <Line k="Self ID" v={<span className="num">{d.contributor.selfAgentId}</span>} />
            <Line k="Payout address" v={<Addr value={d.contributor.payoutAddress} n={8} />} />
            <Line k="Identity" v={<span className="font-semibold text-brand-2">{d.contributor.selfLinked ? "✓ Self Agent ID, proof fresh at payout" : "✓ verified by Talentify"}</span>} />
          </Section>

          <Section title="Conversion">
            {d.quote && <Line k={`Firm quote · ${d.quote.provider}`} v={<span className="num">{d.quote.rfqId ?? "-"}</span>} />}
            {d.quote && <Line k="Quote, all payouts in this currency" v={<span className="num">{fmtAmount(d.quote.buyAmount, d.token)} for {fmtUsdt(d.quote.takerPays)}</span>} />}
            {d.quote && <Line k="Textile fee" v={<span className="num">{fmtUsdt(d.quote.feeUsdt)}</span>} />}
            <Line k="Effective rate, fees in" v={<span className="num">{token?.prefix}{d.effectiveRate.toFixed(2)} / $1</span>} />
            <div className="rule-double mt-2 flex items-baseline justify-between pt-2">
              <span className="font-semibold">USD₮ for this payout</span>
              <span className="num text-[20px] font-semibold">{fmtUsdt(d.usdtIn)}</span>
            </div>
          </Section>

          <Section title="Settlement">
            <Line k="Client" v={<Addr value={d.client} n={8} />} />
            <Line k="Paid from" v={<span className="inline-flex items-center gap-2"><Addr value={d.payer} n={8} /><span className="text-xs text-muted">agent wallet · session key</span></span>} />
            <Line k="Batch" v={`${d.batchSize} payout${d.batchSize > 1 ? "s" : ""} in this transaction`} />
            {d.reputation && <Line k="ERC-8004" v={`feedback for agent #${d.reputation.agentId}, same tx`} />}
            <Line k="Transaction" v={<Addr value={d.txHash} kind="tx" n={10} />} />
            <Line k="Block · chain" v={<span className="num">{d.blockNumber} · {d.chainId}</span>} />
            <Line k="Attribution tag" v={<span className="num">{d.attributionTag}</span>} />
          </Section>
        </div>

        {/* foot */}
        <div className="relative mt-10 flex items-center gap-6 border-t border-dashed border-ink/30 pt-6">
          <Seal text="ATOMIC SETTLEMENT" size={92} className="shrink-0 text-note">
            <Mark size={40} />
          </Seal>
          <p className="text-[13px] leading-relaxed text-muted">
            USD₮ was pulled, swapped and delivered as exact {token?.symbol ?? "local stablecoin"} in a single transaction. If any step had failed, nothing would
            have moved.{" "}
            {d.explorerUrl && <a href={d.explorerUrl} target="_blank" rel="noreferrer" className="font-semibold text-ink underline underline-offset-4">Verify on the explorer</a>}
          </p>
        </div>
        <GuillocheBand className="relative mt-8 h-10 w-full text-note" lines={10} opacity={0.35} />
        <Microprint className="relative mt-2 text-ink/35" />
      </article>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-2 border-t border-ink/15 pt-4 sm:grid-cols-[120px_1fr] sm:gap-4">
      <div className="label pt-1">{title}</div>
      <div className="min-w-0 space-y-1.5">{children}</div>
    </section>
  );
}

function Line({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="leaders">
      <span className="max-w-[55%] text-ink-2">{k}</span>
      <span className="min-w-0 text-right [overflow-wrap:anywhere]">{v}</span>
    </div>
  );
}
