"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import type { ContributionDTO } from "@talentify/shared";
import { tokenOf, useLedger, useStats } from "@/lib/api";
import { Button, cx } from "@/components/ui";
import { PayoutNote } from "@/components/payout-note";
import { GuillocheBand, Rosette, Seal, Stamp } from "@/components/ornaments";
import { CountUp, Reveal, Spotlight, TiltCard, WordRise, useInView, usePrefersReducedMotion } from "@/components/motion";
import { BuiltOn, OnTheRecord, OneTransaction, PayoutTriggers, RateBoard } from "./home-sections";

const CONDITIONS = [
  {
    n: "i",
    title: "The payee is a real, verified person",
    body: "Each contributor verifies once with Self, by QR code or in the Self app on their phone. One contributor per human, and the proof is checked again at every payout. Talentify keeps only the Self Agent ID, never passport data.",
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
    body: "The client's Altana wallet answers only to their passkey. The agent gets a session on it with a weekly USD₮ cap, an allowlist of exactly the contracts a payout touches, and an expiry. One passkey tap revokes it.",
    via: "Altana passkey wallet",
  },
  {
    n: "iv",
    title: "The exact amount arrives — or nothing moves",
    body: "Firm quote, USD₮ swapped to exactly the local stablecoin owed, delivered to the contributor. One transaction, all or none.",
    via: "Textile FX",
  },
];

const units = (v?: string) => (v ? Number(formatUnits(BigInt(v), 6)) : 0);
const dollars = (n: number) => `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
const whole = (n: number) => String(Math.round(n));

export function HomeView() {
  const stats = useStats();
  const ledger = useLedger();
  const s = stats.data;

  return (
    <div className="overflow-x-clip">
      {/* ───────────────── hero */}
      <section className="mx-auto max-w-[calc(50vw+36rem)] px-5 pb-20 pt-12 lg:pt-16">
        <div className="mt-4 grid items-center gap-12 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
          <div>
            <h1 className="display text-[54px] sm:text-[72px] xl:text-[84px]">
              <WordRise text="Pay talent in their own currency," />{" "}
              <em className="text-note"><WordRise text="only" start={330} /></em>{" "}
              <WordRise text="for approved work." start={385} />
            </h1>
            <Reveal delay={550}>
              <p className="mt-7 max-w-[34rem] text-[17px] leading-[1.6] text-ink-2">
                Talentify is an agent on Celo that pays contributors in their own stablecoin: cNGN, IDRX, wARS, wBRL, wMXN or wCOP.
                You create an Altana wallet here with a passkey (Face ID, Touch ID or your phone), add USD₮ and set a weekly cap.
                When you approve work, the agent checks the payee is a Self-verified person, converts on Textile FX
                to <span className="font-semibold text-ink">exactly</span> what's owed and pays in one transaction. Talentify never
                holds your key, and one passkey tap stops the agent.
              </p>
            </Reveal>
            <Reveal delay={700}>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link href="/client"><Button size="lg" variant="sun" className="btn-shine">Pay contributors</Button></Link>
                <Link href="/contributor"><Button size="lg" variant="outline">Get paid in your currency</Button></Link>
              </div>
            </Reveal>
            <Reveal delay={850}>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted">
                <span className="flex items-center gap-2"><span className="h-px w-6 bg-ink/40" /> Your passkey, your wallet</span>
                <span className="flex items-center gap-2"><span className="h-px w-6 bg-ink/40" /> Self-verified recipients</span>
                <span className="hidden items-center gap-2 sm:flex"><span className="h-px w-6 bg-ink/40" /> No bank details shared</span>
              </div>
            </Reveal>
          </div>

          <HeroNotes items={ledger.data ?? []} />
        </div>
      </section>

      <OnTheRecord />
      <PayoutTriggers />
      <Conditions />
      <OneTransaction />
      <div className="mt-24"><RateBoard /></div>
      <Statement s={s} />

      {/* ───────────────── notices */}
      <section id="who" className="mx-auto max-w-[calc(50vw+36rem)] scroll-mt-28 px-5 pt-24">
        <div className="grid gap-10 md:grid-cols-3">
          {[
            {
              kicker: "For clients & DAOs",
              title: "Fund once. Approve work. Done.",
              href: "/client",
              cta: "Open the client desk",
              points: [
                "Create an Altana wallet here with a passkey: Face ID, Touch ID or your phone",
                "Add USD₮, plus Altana's one-time setup fee in CELO (partly refunded), and set a weekly cap",
                "Approve work and the agent pays; change the cap, revoke or withdraw at any time",
              ],
            },
            {
              kicker: "For contributors",
              title: "Get paid without a bank form.",
              href: "/contributor",
              cta: "Verify & get paid",
              points: [
                "Verify once with Self: scan a QR code, or open the Self app on your phone",
                "Pick cNGN, IDRX, wARS, wBRL, wMXN or wCOP",
                "Cash out to a bank through Noblocks or Ripio, if you want",
              ],
            },
            {
              kicker: "For everyone",
              title: "Audit every payout, no login.",
              href: "/ledger",
              cta: "Read the ledger",
              points: ["Every transaction tagged on-chain (ERC-8021)", "Rates, recipients and Self status public", "Each payout adds ERC-8004 feedback for the agent"],
            },
          ].map((n, i) => (
            <Reveal key={n.href} delay={i * 120}>
              <Notice {...n} />
            </Reveal>
          ))}
        </div>
      </section>

      <BuiltOn />

      {/* ───────────────── closing band */}
      <section className="mx-auto mt-24 max-w-[calc(50vw+36rem)] px-5">
        <Reveal>
          <Spotlight className="relative overflow-hidden bg-note px-8 py-14 text-paper sm:px-14">
            <GuillocheBand className="flow absolute inset-0 h-full w-full text-sun" lines={22} opacity={0.16} />
            <Rosette size={420} rings={6} strokeWidth={0.4} className="spin-slow absolute -right-24 top-[calc(50%-210px)] text-sun opacity-30" />
            <div className="pointer-events-none absolute inset-3 border border-sun/35" />
            <div className="relative max-w-2xl">
              <div className="label !text-sun">Ready when the work is</div>
              <h2 className="display mt-3 text-[46px] sm:text-[60px]">Pay your first contributor <em>today.</em></h2>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/client"><Button size="lg" className="btn-shine bg-sun text-ink hover:brightness-105">Start paying</Button></Link>
                <Link href="/ledger"><Button size="lg" variant="outline" className="!border-sun/60 !text-paper hover:!bg-paper hover:!text-ink">See the ledger</Button></Link>
              </div>
            </div>
          </Spotlight>
        </Reveal>
      </section>
    </div>
  );
}

// ───────────────────────────────────────────── hero notes: tilt, foil, live shuffle

function HeroNotes({ items }: { items: ContributionDTO[] }) {
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = usePrefersReducedMotion();
  const count = items.length;

  useEffect(() => {
    if (count < 2 || paused || reduced) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % count), 5200);
    return () => clearInterval(t);
  }, [count, paused, reduced]);

  const front = count ? items[idx % count] : undefined;
  const back = count > 1 ? items[(idx + 1) % count] : undefined;

  return (
    <div className="rise relative mx-auto w-full max-w-[640px] [animation-delay:200ms]" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}>
      <Rosette size={620} rings={7} strokeWidth={0.4} className="spin-slow pointer-events-none absolute -right-28 -top-24 -z-10 text-note opacity-[0.09]" />

      <div className="float-y relative">
        <div className="absolute inset-0 translate-x-5 translate-y-6 rotate-[3.5deg] opacity-90 transition-transform duration-700">
          <PayoutNote p={back} blank className="aspect-[1.7/1] w-full !bg-brand-2 sm:aspect-[1.95/1]" />
        </div>
        <TiltCard className="relative -rotate-[1.2deg]">
          <div key={front?.id ?? "specimen"} className="note-in">
            <PayoutNote p={front} live className="aspect-[1.7/1] w-full sm:aspect-[1.95/1]" />
          </div>
        </TiltCard>
      </div>

      <div className="mt-10 flex items-center justify-between gap-4 text-xs text-muted">
        <span className="label">{count ? "Live from chain · hover to hold" : "Specimen · real notes appear here as payouts settle"}</span>
        {count > 1 && (
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Recent payouts">
            {items.slice(0, 6).map((p, i) => (
              <button
                key={p.id}
                aria-label={`Show payout ${i + 1}`}
                onClick={() => setIdx(i)}
                className={cx("h-1.5 transition-all duration-500", i === idx % count ? "w-6 bg-ink" : "w-1.5 bg-ink/25 hover:bg-ink/50")}
              />
            ))}
          </div>
        )}
        {front && <Link href={`/receipt/${front.id}`} className="font-semibold text-ink underline underline-offset-4">View receipt</Link>}
      </div>
    </div>
  );
}

// ───────────────────────────────────────────── statement: count-up figures, drawn leaders

function Statement({ s }: { s?: ReturnType<typeof useStats>["data"] }) {
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.3 });
  const usdt = units(s?.totalUsdtConverted);
  const perCurrency: [string, number, (n: number) => string][] = (s?.byToken ?? []).map((b) => {
    const t = tokenOf(b.token);
    const n = t ? Number(formatUnits(BigInt(b.amount), t.decimals)) : 0;
    return [`${t?.symbol ?? "?"} paid out · ${t?.country ?? ""}`, n, (x: number) => `${t?.prefix ?? ""}${whole(x).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`];
  });
  const rows: [string, number, (n: number) => string][] = [
    ...perCurrency,
    ["Payouts settled", s?.paidCount ?? 0, whole],
    ["Unique people paid", s?.uniqueRecipients ?? 0, whole],
    ["Self Agent ID–verified contributors", s?.selfLinkedContributors ?? 0, whole],
    ["ERC-8004 reputation entries", s?.reputation.feedbackCount ?? 0, whole],
  ];
  const live = inView && !!s;
  // nothing settled yet: zero lines read "Nil", the ledger convention, instead of counting up to 0
  const empty = !!s && s.paidCount === 0;
  const figure = (v: number, f: (n: number) => string, duration: number) =>
    !s ? "—" : empty && v === 0 ? <span className="text-muted">Nil</span> : <CountUp value={v} active={live} format={f} duration={duration} />;

  return (
    <section id="statement" className="scroll-mt-28 border-y border-ink bg-surface">
      <div ref={ref} className={cx("mx-auto grid max-w-[calc(50vw+36rem)] gap-10 px-5 py-14 md:grid-cols-[1fr_1.4fr]", inView && "is-in")}>
        <Reveal>
          <div className="label">Statement of account</div>
          <h2 className="display mt-2 text-5xl">Every naira, peso and rupiah, <em>accounted for.</em></h2>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
            {empty
              ? "No payouts have settled on mainnet yet. Each one is added here from the registry, with a public receipt, as it lands."
              : "Totals read straight from the registry contract. Every line below is backed by tagged, public transactions."}
          </p>
          <Link href="/ledger" className="mt-5 inline-block text-sm font-semibold underline underline-offset-4">Open the ledger</Link>
        </Reveal>
        <div className="text-[15px]">
          {rows.map(([k, v, f], i) => (
            <div
              key={k}
              className={cx("leaders leaders-draw group border-b border-ink/10 py-3 transition-colors hover:bg-paper/60", inView && "is-in")}
              style={{ transitionDelay: `${i * 110}ms` }}
            >
              <span className="transition-transform duration-300 group-hover:translate-x-1">{k}</span>
              <span className="num text-[17px] font-medium">{figure(v, f, 1300 + i * 120)}</span>
            </div>
          ))}
          <Reveal delay={600} className="rule-double mt-1 flex items-baseline justify-between gap-4 pt-3">
            <span className="font-semibold">USD₮ converted on Textile FX</span>
            <span className="num text-[22px] font-semibold">{figure(usdt, dollars, 1800)}</span>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

// ───────────────────────────────────────────── conditions: a payout "clears" one gate at a time

function Conditions() {
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.35 });
  const [step, setStep] = useState(0);
  const [run, setRun] = useState(0);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    if (!inView) return;
    if (reduced) return setStep(4);
    setStep(0);
    const timers = [1, 2, 3, 4].map((n) => setTimeout(() => setStep(n), 350 + n * 650));
    return () => timers.forEach(clearTimeout);
  }, [inView, run, reduced]);

  return (
    <section id="conditions" className="mx-auto max-w-[calc(50vw+36rem)] scroll-mt-28 px-5 pt-24">
      <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-end">
        <Reveal>
          <div className="label">Conditions of payment</div>
          <h2 className="display mt-2 max-w-3xl text-[44px] sm:text-[56px]">
            Remittance rails pay anyone. <em className="text-note">Talentify pays the right person,</em> for approved work.
          </h2>
        </Reveal>
        <Reveal delay={150} className="hidden md:block">
          <Seal text="FOUR CONDITIONS" size={112} className="text-note">
            <span className="display text-3xl">{step}/4</span>
          </Seal>
        </Reveal>
      </div>

      <div ref={ref} className="relative mt-12">
        {/* clearing rail */}
        <div className="h-[2px] w-full bg-ink/80" />
        <div className="absolute left-0 top-0 h-[5px] -translate-y-[1.5px] bg-note transition-[width] duration-700 ease-out" style={{ width: `${(step / 4) * 100}%` }} />

        <div className="grid md:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-ink/15">
          {CONDITIONS.map((c, i) => {
            const cleared = step > i;
            const current = step === i && inView;
            return (
              <div
                key={c.n}
                className={cx(
                  "group relative border-b border-ink/15 px-0 pb-8 pt-6 transition-colors duration-500 lg:border-b-0 lg:px-6 lg:first:pl-0",
                  "hover:bg-surface/70",
                )}
              >
                <div className="flex items-start justify-between">
                  <div className={cx("display text-[64px] italic leading-none transition-all duration-500 group-hover:-translate-y-1", cleared ? "text-note" : "text-ink/20")}>
                    {c.n}.
                  </div>
                  <div className="h-8 pt-2">
                    {cleared ? (
                      <Stamp tone="green" rotate={i % 2 ? 5 : -5} className="thunk text-[10px]">Cleared ✓</Stamp>
                    ) : current ? (
                      <span className="label inline-flex items-center gap-1.5 !text-amber"><span className="pulse-dot h-1.5 w-1.5 rounded-full bg-amber" /> checking</span>
                    ) : null}
                  </div>
                </div>
                <h3 className="display mt-5 text-[25px] leading-[1.05]">{c.title}</h3>
                <p className="mt-3 text-[14px] leading-relaxed text-muted">{c.body}</p>
                <div className="label mt-6 transition-colors group-hover:!text-note">via {c.via}</div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-ink/15 pt-5 lg:border-t">
          <div className={cx("flex items-center gap-4 transition-opacity duration-500", step === 4 ? "opacity-100" : "opacity-0")}>
            {step === 4 && <Stamp tone="red" rotate={-6} className="thunk text-[15px] !text-rose">Paid</Stamp>}
            <span className="display text-[22px] italic">All four cleared — the payout is released.</span>
          </div>
          <Button variant="ghost" size="sm" className="-ml-3 sm:ml-0" onClick={() => setRun((r) => r + 1)} disabled={step < 4}>
            Run it again
          </Button>
        </div>
      </div>
    </section>
  );
}

function Notice({ kicker, title, points, href, cta }: { kicker: string; title: string; points: string[]; href: string; cta: string }) {
  return (
    <Link href={href} className="group relative block pt-4 transition-transform duration-300 hover:-translate-y-1">
      <span className="absolute left-0 top-0 h-[5px] w-full bg-ink" />
      <span className="absolute left-0 top-0 h-[5px] w-0 bg-note transition-[width] duration-500 ease-out group-hover:w-full" />
      <div className="label">{kicker}</div>
      <h3 className="display mt-2 text-[32px] leading-[1.02] transition-colors group-hover:text-note">{title}</h3>
      <ul className="mt-5 space-y-2.5 border-t border-ink/15 pt-4">
        {points.map((p, i) => (
          <li key={p} className="flex gap-3 text-[14px] text-ink-2 transition-transform duration-300 group-hover:translate-x-1" style={{ transitionDelay: `${i * 50}ms` }}>
            <span className="mt-[9px] h-px w-3 shrink-0 bg-ink/50 transition-all duration-300 group-hover:w-5 group-hover:bg-note" />
            {p}
          </li>
        ))}
      </ul>
      <div className="mt-6 text-sm font-semibold underline decoration-ink/30 underline-offset-4 transition-colors group-hover:decoration-note">{cta}</div>
    </Link>
  );
}
