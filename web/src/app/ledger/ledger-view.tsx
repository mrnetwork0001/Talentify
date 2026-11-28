"use client";

import Link from "next/link";
import { formatUnits } from "viem";
import { fmtCngn, fmtUsdt } from "@talentify/shared";
import { useAgentConfig, useLedger, useStats } from "@/lib/api";
import { AGENT_URL } from "@/lib/wagmi";
import { Addr, Empty, Stat, timeAgo } from "@/components/ui";
import { Seal, serial } from "@/components/ornaments";

export function LedgerView() {
  const stats = useStats();
  const ledger = useLedger();
  const cfg = useAgentConfig();
  const s = stats.data;
  const rows = ledger.data ?? [];
  const dec = cfg.data?.decimals ?? { usdt: 6, cngn: 6 };

  return (
    <div className="mx-auto max-w-[calc(50vw+36rem)] px-5 py-12">
      <div className="flex items-center justify-between border-b border-ink pb-2">
        <span className="label !text-ink">The public ledger</span>
        <span className="label">No keys required · read from chain {cfg.data?.chainId ?? ""}</span>
      </div>

      <div className="mt-10 grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <h1 className="display text-[56px] sm:text-[76px]">Every payout, <em className="text-note">on the record.</em></h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-2">
            Each settlement is a single on-chain transaction tagged{" "}
            <code className="num bg-ink/[0.06] px-1.5 py-0.5 text-[13px]">{cfg.data?.attributionTag ?? "celo_talentify_v1"}</code>, with
            its rate, fee and recipient open to anyone.
          </p>
        </div>
        <Seal text="PUBLIC · VERIFIABLE" size={120} className="hidden text-note md:block">
          <span className="num text-sm font-semibold">{s?.paidCount ?? 0}</span>
        </Seal>
      </div>

      <div className="mt-10 grid grid-cols-2 gap-x-8 gap-y-6 md:grid-cols-4">
        <Stat label="cNGN delivered" value={s ? fmtCngn(s.totalCngnPaid) : "—"} />
        <Stat label="USD₮ converted" value={s ? fmtUsdt(s.totalUsdtConverted) : "—"} sub={s ? `via ${s.providers.fx}` : undefined} />
        <Stat label="Payouts settled" value={s?.paidCount ?? "—"} sub={s ? `${s.uniqueRecipients} unique recipients` : undefined} />
        <Stat label="Verified contributors" value={s?.contributors ?? "—"} sub={s ? `identity · ${s.providers.identity}` : undefined} />
      </div>

      <div className="mt-14">
        {ledger.isError ? (
          <Empty title="Agent offline" body={`Couldn't reach ${AGENT_URL}`} />
        ) : rows.length === 0 ? (
          <Empty title="No payouts yet" body="The first settlement will appear here the moment it clears." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-[14px]">
              <thead>
                <tr className="border-y-2 border-ink text-left">
                  {["No.", "Settled", "For", "Paid to", "cNGN", "USD₮", "Rate", ""].map((h, i) => (
                    <th key={i} className={`label px-3 py-2.5 !text-ink ${i >= 4 && i <= 6 ? "text-right" : ""}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const rate = Number(formatUnits(BigInt(r.amountCngn), dec.cngn)) / Number(formatUnits(BigInt(r.usdtPaid || "1"), dec.usdt));
                  return (
                    <tr key={r.id} className="group border-b border-ink/12 transition-colors hover:bg-surface">
                      <td className="num px-3 py-4 text-[11px] text-rose">{serial(r.id)}</td>
                      <td className="whitespace-nowrap px-3 py-4 text-muted">{timeAgo(r.paidAt)}</td>
                      <td className="max-w-[260px] px-3 py-4">
                        <div className="display truncate text-[19px] leading-tight">{r.description ?? "—"}</div>
                      </td>
                      <td className="px-3 py-4">
                        <div className="font-medium">{r.contributor?.githubHandle ? `@${r.contributor.githubHandle}` : r.contributor?.selfAgentId}</div>
                        <Addr value={r.contributor?.payoutAddress} className="text-muted" />
                      </td>
                      <td className="num px-3 py-4 text-right text-[15px] font-semibold">{fmtCngn(r.amountCngn)}</td>
                      <td className="num px-3 py-4 text-right">{fmtUsdt(r.usdtPaid)}</td>
                      <td className="num px-3 py-4 text-right text-muted">₦{rate.toFixed(2)}</td>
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
                  <td colSpan={4} className="px-3 pt-3 font-semibold">Total settled</td>
                  <td className="num px-3 pt-3 text-right text-[15px] font-semibold">{s ? fmtCngn(s.totalCngnPaid) : ""}</td>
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
          <div className="leaders"><span className="text-muted">Agent wallet</span><Addr value={cfg.data.agent} n={6} /></div>
          <div className="leaders">
            <span className="text-muted">ERC-8004 identity</span>
            {cfg.data.erc8004 ? (
              <span className="num">agent #{cfg.data.erc8004.agentId}</span>
            ) : (
              <a className="underline underline-offset-4" href={`${AGENT_URL}/.well-known/agent-registration.json`} target="_blank" rel="noreferrer">registration file</a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
