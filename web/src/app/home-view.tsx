"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { fmtCngn, fmtUsdt } from "@talentify/shared";
import { useLedger, useStats } from "@/lib/api";
import { Button } from "@/components/ui";
import { PayoutNote } from "@/components/payout-note";
import { GuillocheBand, Rosette, Seal, Stamp } from "@/components/ornaments";

const CONDITIONS = [
  {
    n: "i",
    title: "The payee is a real, verified person",
    body: "Every recipient proves who they are with Self. Talentify stores only the resulting ID, never passport data.",
    via: "Self Agent ID",
  },
  {
    n: "ii",
    title: "The work was approved, on the record",
    body: "A client or named approver signs off each contribution on-chain. Pending → approved → paid. Nothing skips a step.",
    via: "TalentifyRegistry",
  },
  {
    n: "iii",
    title: "The budget allows it",
    body: "The agent spends only through a session with a hard cap, a contract allowlist and an expiry. Revocable in one click.",
    via: "Altana session key",
  },
  {
    n: "iv",
    title: "The exact Naira arrives — or nothing moves",
    body: "Firm quote, USD₮ swapped to exactly the cNGN owed, delivered to the contributor. One transaction, all or none.",
    via: "Textile FX",
  },
];

export function HomeView() {
  const stats = useStats();
  const ledger = useLedger();
  const s = stats.data;
  const latest = ledger.data?.[0];
  const second = ledger.data?.[1];
  const avgRate =
    s && BigInt(s.totalUsdtConverted) > 0n
      ? Number(formatUnits(BigInt(s.totalCngnPaid), 6)) / Number(formatUnits(BigInt(s.totalUsdtConverted), 6))
      : undefined;
  const [today, setToday] = useState("");
  useEffect(() => setToday(new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })), []);

  return (
    <div>
      {/* ───────────────── hero */}
      <section className="mx-auto max-w-[calc(50vw+36rem)] px-5 pb-20 pt-12 lg:pt-16">
        <div className="flex items-center justify-between border-b border-ink pb-2">
          <span className="label !text-ink">Vol. I — No. {s ? String(s.paidCount).padStart(3, "0") : "000"}</span>
          <span className="label hidden sm:block">An ERC-8004 payout agent on Celo</span>
          <span className="label !text-ink">{today}</span>
        </div>

        <div className="mt-12 grid items-center gap-12 lg:grid-cols-[1.12fr_1fr]">
          <div className="rise">
            <h1 className="display text-[54px] sm:text-[72px] xl:text-[84px]">
              Pay African talent in&nbsp;Naira<span className="text-note">,</span> <em className="text-note">only</em> for approved&nbsp;work.
            </h1>
            <p className="mt-7 max-w-[34rem] text-[17px] leading-[1.6] text-ink-2">
              Talentify is an on-chain agent that pays contributors in cNGN. It checks the payee is a verified human, checks the
              work is approved, then converts USD₮ to <span className="font-semibold text-ink">exactly</span> what's owed and
              delivers it in one atomic transaction — under a budget you can revoke at any moment.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/client"><Button size="lg" variant="sun">Pay contributors</Button></Link>
              <Link href="/contributor"><Button size="lg" variant="outline">Get paid in cNGN</Button></Link>
            </div>
            <div className="mt-8 flex items-center gap-6 text-xs text-muted">
              <span className="flex items-center gap-2"><span className="h-px w-6 bg-ink/40" /> Self-verified recipients</span>
              <span className="hidden items-center gap-2 sm:flex"><span className="h-px w-6 bg-ink/40" /> No bank details shared</span>
            </div>
          </div>

          {/* stacked notes */}
          <div className="rise relative mx-auto w-full max-w-[640px] [animation-delay:150ms]">
            <div className="absolute inset-0 translate-x-5 translate-y-6 rotate-[3.5deg] opacity-90">
              <PayoutNote p={second} blank className="aspect-[1.95/1] w-full !bg-brand-2" />
            </div>
            <PayoutNote p={latest} className="relative aspect-[1.95/1] w-full -rotate-[1.2deg]" />
            <div className="mt-10 flex items-center justify-between text-xs text-muted">
              <span className="label">Latest settlement · live from chain</span>
              {latest ? <Link href={`/receipt/${latest.id}`} className="font-semibold text-ink underline underline-offset-4">View receipt</Link> : <span>Specimen</span>}
            </div>
          </div>
        </div>
      </section>

      {/* ───────────────── statement */}
      <section className="border-y border-ink bg-surface">
        <div className="mx-auto grid max-w-[calc(50vw+36rem)] gap-10 px-5 py-14 md:grid-cols-[1fr_1.4fr]">
          <div>
            <div className="label">Statement of account</div>
            <h2 className="display mt-2 text-5xl">Every naira, <em>accounted for.</em></h2>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
              Totals read straight from the registry contract. Every line below is backed by tagged, public transactions.
            </p>
            <Link href="/ledger" className="mt-5 inline-block text-sm font-semibold underline underline-offset-4">Open the ledger</Link>
          </div>
          <div className="text-[15px]">
            {[
              ["cNGN delivered to contributors", s ? fmtCngn(s.totalCngnPaid) : "—"],
              ["USD₮ converted via Textile FX", s ? fmtUsdt(s.totalUsdtConverted) : "—"],
              ["Payouts settled", s ? String(s.paidCount) : "—"],
              ["Unique people paid", s ? String(s.uniqueRecipients) : "—"],
              ["Self-verified contributors", s ? String(s.contributors) : "—"],
            ].map(([k, v]) => (
              <div key={k} className="leaders border-b border-ink/10 py-3">
                <span>{k}</span>
                <span className="num text-[17px] font-medium">{v}</span>
              </div>
            ))}
            <div className="rule-double mt-1 flex items-baseline justify-between pt-3">
              <span className="font-semibold">Average effective rate</span>
              <span className="num text-[22px] font-semibold">{avgRate ? `₦${avgRate.toFixed(2)} / $1` : "—"}</span>
            </div>
          </div>
        </div>
      </section>

      {/* ───────────────── conditions */}
      <section className="mx-auto max-w-[calc(50vw+36rem)] px-5 pt-24">
        <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-end">
          <div>
            <div className="label">Conditions of payment</div>
            <h2 className="display mt-2 max-w-3xl text-[44px] sm:text-[56px]">
              Remittance rails pay anyone. <em className="text-note">Talentify pays the right person,</em> for approved work.
            </h2>
          </div>
          <Seal text="FOUR CONDITIONS" size={112} className="hidden text-note md:block">
            <span className="display text-3xl">iv</span>
          </Seal>
        </div>

        <div className="mt-12 grid border-t-2 border-ink md:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-ink/15">
          {CONDITIONS.map((c, i) => (
            <div key={c.n} className="rise group relative border-b border-ink/15 px-0 pb-8 pt-6 lg:border-b-0 lg:px-6 lg:first:pl-0" style={{ animationDelay: `${i * 80}ms` }}>
              <div className="display text-[64px] italic leading-none text-note/90">{c.n}.</div>
              <h3 className="display mt-5 text-[25px] leading-[1.05]">{c.title}</h3>
              <p className="mt-3 text-[14px] leading-relaxed text-muted">{c.body}</p>
              <div className="mt-6">
                <Stamp tone="green" rotate={i % 2 ? 2 : -2} className="text-[9.5px]">via {c.via}</Stamp>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ───────────────── notices */}
      <section className="mx-auto max-w-[calc(50vw+36rem)] px-5 pt-24">
        <div className="grid gap-10 md:grid-cols-3">
          <Notice kicker="For clients & DAOs" title="Fund once. Approve work. Done." href="/client" cta="Open the client desk" points={["Grant a capped, expiring USD₮ session", "Record and approve contributions on-chain", "The agent settles each one in cNGN, in seconds"]} />
          <Notice kicker="For contributors" title="Get paid without a bank form." href="/contributor" cta="Verify & get paid" points={["Verify once with Self — nothing personal stored", "Receive the exact Naira you were promised", "Works with MiniPay and any Celo wallet"]} />
          <Notice kicker="For everyone" title="Audit every payout, no login." href="/ledger" cta="Read the ledger" points={["Each settlement tagged on-chain", "Rates, fees and recipients public", "Printable receipt for every transfer"]} />
        </div>
      </section>

      {/* ───────────────── closing band */}
      <section className="mx-auto mt-24 max-w-[calc(50vw+36rem)] px-5">
        <div className="relative overflow-hidden bg-note px-8 py-14 text-paper sm:px-14">
          <GuillocheBand className="absolute inset-0 h-full w-full text-sun" lines={22} opacity={0.16} />
          <Rosette size={420} rings={6} strokeWidth={0.4} className="absolute -right-24 top-1/2 -translate-y-1/2 text-sun opacity-30" />
          <div className="pointer-events-none absolute inset-3 border border-sun/35" />
          <div className="relative max-w-2xl">
            <div className="label !text-sun">Ready when the work is</div>
            <h2 className="display mt-3 text-[46px] sm:text-[60px]">Settle your first contribution <em>today.</em></h2>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/client"><Button size="lg" className="bg-sun text-ink hover:brightness-105">Start paying</Button></Link>
              <Link href="/ledger"><Button size="lg" variant="outline" className="!border-sun/60 !text-paper hover:!bg-paper hover:!text-ink">See the ledger</Button></Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Notice({ kicker, title, points, href, cta }: { kicker: string; title: string; points: string[]; href: string; cta: string }) {
  return (
    <Link href={href} className="group block border-t-[5px] border-ink pt-4">
      <div className="label">{kicker}</div>
      <h3 className="display mt-2 text-[32px] leading-[1.02] group-hover:text-note">{title}</h3>
      <ul className="mt-5 space-y-2.5 border-t border-ink/15 pt-4">
        {points.map((p) => (
          <li key={p} className="flex gap-3 text-[14px] text-ink-2">
            <span className="mt-[9px] h-px w-3 shrink-0 bg-ink/50" />
            {p}
          </li>
        ))}
      </ul>
      <div className="mt-6 text-sm font-semibold underline decoration-ink/30 underline-offset-4 group-hover:decoration-ink">{cta}</div>
    </Link>
  );
}
