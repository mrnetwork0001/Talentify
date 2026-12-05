"use client";

import Link from "next/link";
import { formatUnits } from "viem";
import { fmtUsdt } from "@talentify/shared";
import { fmtAmount, tokenOf, useAgentConfig, useLedger, useStats } from "@/lib/api";
import { AGENT_URL } from "@/lib/wagmi";
import { agentScanUrl } from "@/lib/record";
import { Addr, Empty, Stat, timeAgo } from "@/components/ui";
import { Seal, Stamp, serial } from "@/components/ornaments";

export function LedgerView() {
  const stats = useStats();
  const ledger = useLedger();
  const cfg = useAgentConfig();
  const s = stats.data;
  const rows = ledger.data ?? [];
  const agentId = cfg.data?.erc8004.agentId;

  return (
    <div>
      <div className="flex items-center justify-between border-b border-ink pb-2">
        <span className="label !text-ink">The public ledger</span>
        <span className="label">No keys required · read from chain {cfg.data?.chainId ?? ""}</span>
      </div>

      <div className="mt-10 grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <h1 className="display text-[56px] sm:text-[76px]">Every payout, <em className="text-note">on the record.</em></h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-2">
            Each settlement is converted on Textile FX and paid from the client's agent wallet in one transaction tagged{" "}
            <code className="num bg-ink/[0.06] px-1.5 py-0.5 text-[13px]">{cfg.data?.attributionCode ?? "celo_talentify"}</code>, with its
            rate, recipient and Self verification open to anyone.
          </p>
        </div>
        <Seal text="PUBLIC · VERIFIABLE" size={120} className="hidden text-note md:block">
          <span className="num text-sm font-semibold">{s?.paidCount ?? 0}</span>
        </Seal>
      </div>

      <div className="mt-10 grid grid-cols-2 gap-x-8 gap-y-6 md:grid-cols-4">
        <Stat label="USD₮ converted" value={s ? fmtUsdt(s.totalUsdtConverted) : "-"} sub={s ? `via ${s.providers.fx}` : undefined} />
        <Stat label="Payouts settled" value={s?.paidCount ?? "-"} sub={s ? `${s.uniqueRecipients} people · ${s.byToken.length} ${s.byToken.length === 1 ? "currency" : "currencies"}` : undefined} />
        <Stat label="Self-verified" value={s ? `${s.selfLinkedContributors}/${s.contributors}` : "-"} sub="contributors with a Self Agent ID" />
        <Stat
          label="ERC-8004 reputation"
          value={s?.reputation.feedbackCount ?? "-"}
          sub={agentId ? <a className="underline underline-offset-2" href={agentScanUrl(cfg.data!.erc8004.scanUrl, agentId)} target="_blank" rel="noreferrer">agent #{agentId} on 8004scan</a> : "agent not registered"}
        />
      </div>

      {s && s.byToken.length > 0 && (
        <div className="mt-8 flex flex-wrap gap-x-8 gap-y-2 border-y border-ink/15 py-3 text-[13px]">
          {s.byToken.map((b) => {
            const t = tokenOf(b.token);
            return (
              <span key={b.token} className="flex items-baseline gap-2">
                <span className="label">{t?.symbol} · {t?.country}</span>
                <span className="num font-semibold">{fmtAmount(b.amount, b.token)}</span>
                <span className="text-muted">({b.count})</span>
              </span>
            );
          })}
        </div>
      )}

      <div className="mt-10">
        {ledger.isError ? (
          <Empty title="Agent offline" body={`Couldn't reach ${AGENT_URL}`} />
        ) : rows.length === 0 ? (
          <Empty title="No payouts yet" body="The first settlement will appear here the moment it clears." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-[14px]">
              <thead>
                <tr className="border-y-2 border-ink text-left">
                  {["No.", "Settled", "For", "Paid to", "Amount", "USD₮", "Rate", ""].map((h, i) => (
                    <th key={i} className={`label px-3 py-2.5 !text-ink ${i >= 4 && i <= 6 ? "text-right" : ""}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const t = tokenOf(r.token);
                  const usd = Number(formatUnits(BigInt(r.usdtIn || "0"), 6));
                  const rate = t && usd > 0 ? Number(formatUnits(BigInt(r.amount), t.decimals)) / usd : 0;
                  return (
                    <tr key={r.id} className="group border-b border-ink/12 transition-colors hover:bg-surface">
                      <td className="num px-3 py-4 text-[11px] text-rose">{serial(r.id)}</td>
                      <td className="whitespace-nowrap px-3 py-4 text-muted">{timeAgo(r.paidAt)}</td>
                      <td className="max-w-[280px] px-3 py-4">
                        <div className="display truncate text-[19px] leading-tight">{r.description ?? "-"}</div>
                        {r.source?.kind === "github" && <a href={r.source.url} target="_blank" rel="noreferrer" className="label mt-0.5 inline-block hover:!text-ink">merged PR · {r.source.repo}#{r.source.number}</a>}
                        {r.source?.kind === "claim" && <span className="label mt-0.5 inline-block">agent claim · x402</span>}
                      </td>
                      <td className="px-3 py-4">
                        <div className="flex items-center gap-2 font-medium">
                          {r.contributor?.githubHandle ? `@${r.contributor.githubHandle}` : r.contributor?.selfAgentId}
                          {r.contributor?.selfLinked && <Stamp tone="green" rotate={-3} className="text-[8px]">Self</Stamp>}
                        </div>
                        <Addr value={r.contributor?.payoutAddress} className="text-muted" />
                      </td>
                      <td className="num px-3 py-4 text-right text-[15px] font-semibold">
                        {fmtAmount(r.amount, r.token)}
                        <div className="label !text-[9.5px]">{t?.symbol}</div>
                      </td>
                      <td className="num px-3 py-4 text-right">{fmtUsdt(r.usdtIn)}</td>
                      <td className="num px-3 py-4 text-right text-muted">{rate ? `${t?.prefix}${rate.toFixed(2)}` : "-"}</td>
                      <td className="px-3 py-4 text-right">
                        <Link href={`/receipt/${r.id}`} className="whitespace-nowrap text-[13px] font-semibold underline decoration-ink/30 underline-offset-4 group-hover:decoration-ink">
                          Receipt
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="rule-double">
                  <td colSpan={5} className="px-3 pt-3 font-semibold">Total converted</td>
                  <td className="num px-3 pt-3 text-right font-semibold">{s ? fmtUsdt(s.totalUsdtConverted) : ""}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {cfg.data && (
        <div className="mt-14 grid gap-x-10 gap-y-2 border-t border-ink/20 pt-6 text-[13px] md:grid-cols-3">
          <div className="leaders"><span className="text-muted">Registry contract</span><Addr value={cfg.data.registry} n={6} /></div>
          <div className="leaders"><span className="text-muted">Agent</span><Addr value={cfg.data.agent} n={6} /></div>
          <div className="leaders">
            <span className="text-muted">ERC-8004</span>
            {agentId ? <span className="num">agent #{agentId}</span> : <a className="underline underline-offset-4" href={`${AGENT_URL}/.well-known/agent-registration.json`} target="_blank" rel="noreferrer">registration file</a>}
          </div>
        </div>
      )}
    </div>
  );
}
