"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, fmtAmount, useAgentConfig, useHydrated, useLedger, useStats } from "@/lib/api";
import { AGENT_URL } from "@/lib/wagmi";
import { cx } from "@/components/ui";
import { GuillocheBand, Rosette, Stamp } from "@/components/ornaments";
import { Reveal, useInView, usePrefersReducedMotion } from "@/components/motion";

type Rate = { token: string; symbol: string; country: string; currency: string; prefix: string; perUsd: number | null; provider: string };

const fmtRate = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: n >= 100 ? 0 : 2, minimumFractionDigits: n >= 100 ? 0 : 2 }).format(n);

// ───────────────────────────────────────────── corridors: a live departures-style rate board

export function RateBoard() {
  const ratesQ = useQuery({ queryKey: ["rates"], queryFn: () => api<Rate[]>("/api/rates"), refetchInterval: 30_000 });
  const hydrated = useHydrated();
  const rates = { ...ratesQ, data: hydrated ? ratesQ.data : undefined };
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.25 });
  const [updated, setUpdated] = useState("");
  useEffect(() => {
    if (rates.dataUpdatedAt) setUpdated(new Date(rates.dataUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  }, [rates.dataUpdatedAt]);
  const rows = rates.data ?? [];

  return (
    <section id="rates" className="relative scroll-mt-28 overflow-hidden bg-ink text-paper">
      <GuillocheBand className="flow absolute inset-x-0 top-0 h-24 w-full text-sun" lines={12} opacity={0.12} />
      <div ref={ref} className="relative mx-auto max-w-[calc(50vw+36rem)] px-5 py-20">
        <div className="grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
          <Reveal>
            <div className="label !text-sun">Corridors · live from Textile FX</div>
            <h2 className="display mt-3 text-[46px] sm:text-[60px]">Six currencies. <em className="text-sun">One rail.</em></h2>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-paper/65">
              Every contributor chooses how they're paid. The agent asks Textile's makers for an exact-output price in that
              stablecoin, and USD₮ becomes exactly what's owed — no bank, no card, no spread you can't see.
            </p>
          </Reveal>
          <div className="label flex items-center gap-2 !text-paper/55">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-sun" /> {rows[0]?.provider ?? "textile"} · updated {updated || "—"}
          </div>
        </div>

        <div className="mt-10 border-y-2 border-sun/50">
          <div className="label hidden grid-cols-[1.4fr_1fr_1fr_1.2fr] gap-4 border-b border-paper/15 px-4 py-2.5 !text-paper/45 md:grid">
            <span>Corridor</span>
            <span>Stablecoin</span>
            <span className="text-right">Per US$1</span>
            <span className="text-right">A $25 bounty pays</span>
          </div>
          {(rows.length ? rows : Array.from({ length: 6 }, () => null)).map((r, i) => (
            <div
              key={r?.symbol ?? i}
              className={cx("reveal grid grid-cols-2 items-center gap-4 border-b border-paper/10 px-4 py-4 transition-colors last:border-b-0 hover:bg-paper/[0.04] md:grid-cols-[1.4fr_1fr_1fr_1.2fr]", inView && "is-in")}
              style={{ transitionDelay: `${i * 90}ms` }}
            >
              <div>
                <div className="display text-[26px] leading-none">{r?.country ?? "—"}</div>
                <div className="label mt-1 !text-paper/45">USD₮ → {r?.currency ?? "—"}</div>
              </div>
              <div className="num text-[15px] text-sun">{r?.symbol ?? ""}</div>
              <div className="num text-right text-[26px] font-medium [perspective:600px]">
                {r?.perUsd != null ? (
                  <span key={r.perUsd} className="flip-in inline-block">{r.prefix.trim()} {fmtRate(r.perUsd)}</span>
                ) : <span className="text-paper/30">{rows.length ? "no quote" : "···"}</span>}
              </div>
              <div className="num text-right text-[15px] text-paper/75">
                {r?.perUsd != null ? `${r.prefix}${fmtRate(r.perUsd * 25)}` : "—"}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 text-xs text-paper/45">Indicative prices. Each payout takes a firm quote bound to the client's wallet, settled in the same transaction.</div>
      </div>
    </section>
  );
}

// ───────────────────────────────────────────── how a payout starts: four triggers, one rail

const TRIGGERS = [
  { key: "merge", title: "Merge a PR", kicker: "GitHub · pay on merge", body: "Label a pull request bounty:$25. When it merges, the agent records the work, checks the author, converts on Textile and pays them." },
  { key: "payroll", title: "Run payroll", kicker: "CSV · one signature", body: "Paste one line per person. One Textile quote per currency, every contributor paid in a single signed transaction." },
  { key: "desk", title: "Approve in the desk", kicker: "Client desk", body: "Record work in the contributor's currency and approve it. The autopilot settles approved work within seconds." },
  { key: "claim", title: "An agent claims it", kicker: "x402 · Self Agent ID", body: "A contributor's AI agent submits work over x402. Only Self-verified agents are served, limited per human, pending your approval." },
] as const;

export function PayoutTriggers() {
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  const reduced = usePrefersReducedMotion();
  const ledger = useLedger();
  const gh = ledger.data?.find((p) => p.source?.kind === "github");

  useEffect(() => {
    if (hold || reduced) return;
    const t = setInterval(() => setI((x) => (x + 1) % TRIGGERS.length), 6500);
    return () => clearInterval(t);
  }, [hold, reduced]);

  return (
    <section id="triggers" className="mx-auto max-w-[calc(50vw+36rem)] scroll-mt-28 px-5 pt-24">
      <Reveal>
        <div className="label">How a payout starts</div>
        <h2 className="display mt-2 max-w-3xl text-[44px] sm:text-[56px]">Four ways in. <em className="text-note">One rail out.</em></h2>
      </Reveal>
      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]" onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)}>
        <div className="border-t-2 border-ink">
          {TRIGGERS.map((t, n) => (
            <button
              key={t.key}
              onClick={() => setI(n)}
              className={cx("group relative block w-full border-b border-ink/15 py-5 pl-6 pr-2 text-left transition-colors", i === n ? "bg-surface" : "hover:bg-surface/60")}
            >
              <span className={cx("absolute left-0 top-0 h-full w-[4px] origin-top bg-note transition-transform duration-500", i === n ? "scale-y-100" : "scale-y-0")} />
              <div className="label">{t.kicker}</div>
              <div className={cx("display mt-1 text-[28px] leading-none transition-colors", i === n ? "text-note" : "text-ink group-hover:text-note")}>{t.title}</div>
              <div className={cx("grid transition-all duration-500", i === n ? "mt-2 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                <p className="overflow-hidden text-[14px] leading-relaxed text-muted">{t.body}</p>
              </div>
              {i === n && !hold && !reduced && <span key={i} className="progress-bar absolute bottom-0 left-0 h-[2px] bg-note/60" />}
            </button>
          ))}
        </div>

        <div className="relative min-h-[360px] overflow-hidden border border-ink/15 bg-surface p-6 sm:p-8">
          <Rosette size={420} rings={6} strokeWidth={0.35} className="spin-slow pointer-events-none absolute -right-32 -top-32 text-note opacity-[0.08]" />
          <div key={i} className="rise relative">
            {TRIGGERS[i].key === "merge" && <MergeScene payee={gh?.contributor?.githubHandle ?? "demo-putri"} amount={gh ? fmtAmount(gh.amount, gh.token) : "Rp 246,701"} title={gh?.description ?? "Add Bahasa Indonesia translations"} />}
            {TRIGGERS[i].key === "payroll" && <PayrollScene />}
            {TRIGGERS[i].key === "desk" && <DeskScene />}
            {TRIGGERS[i].key === "claim" && <ClaimScene />}
          </div>
        </div>
      </div>
    </section>
  );
}

function MergeScene({ payee, amount, title }: { payee: string; amount: string; title: string }) {
  return (
    <div>
      <div className="border border-ink/20 bg-paper/70 p-4">
        <div className="flex items-center gap-2 text-[13px]">
          <span className="seq inline-flex items-center gap-1.5 rounded-full bg-[#8250df] px-2.5 py-0.5 text-[11px] font-semibold text-white" style={{ animationDelay: "500ms" }}>⮕ Merged</span>
          <span className="num text-muted">talentify-demo/website #7</span>
        </div>
        <div className="mt-2 text-[17px] font-semibold">{title}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-ink/20 px-2 py-0.5">@{payee}</span>
          <span className="num rounded-full bg-sun/50 px-2 py-0.5 font-semibold">bounty:$15</span>
        </div>
      </div>
      <Steps
        items={[
          ["Webhook received", "signature verified"],
          [`@${payee} is a Self-verified contributor`, "paid in their own stablecoin"],
          ["$15 converted at Textile's price", "exact-output quote"],
          ["Recorded on-chain, approved, settled", "one transaction from the client's wallet"],
        ]}
      />
      <div className="mt-5 flex items-center gap-4">
        <Stamp tone="red" rotate={-8} className="stamp-in !text-rose text-[18px]">Paid</Stamp>
        <span className="display text-[26px]">{amount}</span>
        <span className="text-sm text-muted">→ @{payee}</span>
      </div>
    </div>
  );
}

function PayrollScene() {
  const lines = ["@demo-adaeze,20000,Docs sprint — week 48", "@demo-valentina,$12,Spanish release notes", "@demo-putri,$15,Bahasa QA pass"];
  return (
    <div>
      <div className="ledger-lines num border border-ink/20 bg-white/60 px-4 py-2 text-[13px] leading-8">
        {lines.map((l, n) => (
          <div key={l} className="typing overflow-hidden whitespace-nowrap" style={{ animationDelay: `${300 + n * 700}ms` }}>{l}</div>
        ))}
      </div>
      <Steps
        items={[
          ["Signed once by the client", "personal_sign over the CSV"],
          ["3 quotes: cNGN, wARS, IDRX", "one per currency on Textile FX"],
          ["3 people paid in one transaction", "approve → swap ×3 → settle ×3"],
        ]}
        start={2400}
      />
    </div>
  );
}

function DeskScene() {
  return (
    <div>
      <div className="flex items-center justify-between border border-ink/20 bg-paper/70 px-4 py-4">
        <div>
          <div className="display text-[21px]">Fix WalletConnect reconnect bug</div>
          <div className="mt-1 text-xs text-muted">@demo-tunde · Self ✓ · paid in cNGN</div>
        </div>
        <div className="relative h-10 w-28">
          <Stamp tone="ochre" rotate={-3} className="seq-out absolute right-0 top-1 text-[10px]">Pending</Stamp>
          <Stamp tone="blue" rotate={2} className="seq-swap absolute right-0 top-1 text-[10px]" >Approved</Stamp>
          <Stamp tone="green" rotate={-4} className="seq absolute right-0 top-1 text-[10px]" style={{ animationDelay: "2600ms" }}>Paid</Stamp>
        </div>
      </div>
      <Steps
        items={[
          ["Client approves", "one click, signed on-chain"],
          ["Autopilot picks it up", "batches approved work per client"],
          ["₦77,500 settled to @demo-tunde", "Self proof re-checked at payout"],
        ]}
        start={600}
      />
    </div>
  );
}

function ClaimScene() {
  const lines: [string, string][] = [
    ["→", "POST /x402/claims   x-self-agent-signature: 0x9f…"],
    ["←", "402 Payment Required · $0.01 USD₮ · eip155:42220"],
    ["→", "PAYMENT-SIGNATURE: eip3009 transferWithAuthorization"],
    ["←", "200 { status: \"pending\", token: \"cNGN\" }"],
  ];
  return (
    <div>
      <div className="num space-y-1.5 bg-ink px-4 py-4 text-[12.5px] text-paper">
        {lines.map(([dir, l], n) => (
          <div key={l} className="seq flex gap-3" style={{ animationDelay: `${300 + n * 650}ms` }}>
            <span className={dir === "→" ? "text-sun" : "text-[#7ee2a8]"}>{dir}</span>
            <span className="truncate">{l}</span>
          </div>
        ))}
      </div>
      <Steps
        items={[
          ["Self Agent ID checked first", "unverified agents never pay"],
          ["x402 fee settled on Celo", "anti-spam, paid by the agent"],
          ["Claim limited per human per day", "nullifier-based, not per wallet"],
        ]}
        start={2900}
      />
    </div>
  );
}

function Steps({ items, start = 900 }: { items: [string, string][]; start?: number }) {
  return (
    <ol className="mt-5 space-y-2.5">
      {items.map(([a, b], n) => (
        <li key={a} className="seq flex items-start gap-3" style={{ animationDelay: `${start + n * 450}ms` }}>
          <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center border border-note text-[10px] text-note">✓</span>
          <div>
            <div className="text-[14px] font-semibold">{a}</div>
            <div className="text-xs text-muted">{b}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

// ───────────────────────────────────────────── one transaction

const CALLS = [
  { fn: "USD₮.approve", what: "lets the Textile reactor pull the quoted amount", via: "Altana session key" },
  { fn: "reactor.swap", what: "USD₮ → exactly the stablecoin owed", via: "Textile FX" },
  { fn: "token.approve", what: "hands the local currency to the registry", via: "Altana session key" },
  { fn: "registry.settle ×n", what: "verified recipient, approved work, paid once", via: "TalentifyRegistry" },
  { fn: "giveFeedback", what: "the client's wallet rates the agent", via: "ERC-8004" },
];

export function OneTransaction() {
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.4, once: false });
  const [step, setStep] = useState(-1);
  const reduced = usePrefersReducedMotion();
  const cfg = useAgentConfig();

  useEffect(() => {
    if (!inView) return;
    if (reduced) return setStep(CALLS.length);
    setStep(-1);
    let n = -1;
    const t = setInterval(() => {
      n = n >= CALLS.length + 2 ? -1 : n + 1;
      setStep(n);
    }, 700);
    return () => clearInterval(t);
  }, [inView, reduced]);

  return (
    <section id="pipeline" className="mx-auto max-w-[calc(50vw+36rem)] scroll-mt-28 px-5 pt-24">
      <Reveal className="grid gap-6 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <div className="label">Settlement</div>
          <h2 className="display mt-2 max-w-3xl text-[44px] sm:text-[56px]">Five calls. <em className="text-note">One transaction.</em> All or nothing.</h2>
        </div>
        <div className="label max-w-xs md:text-right">From the client's Altana wallet, signed by the agent's session key, tagged <span className="!text-ink">{cfg.data?.attributionCode ?? "celo_talentify"}</span></div>
      </Reveal>

      <div ref={ref} className="relative mt-12">
        <div className="absolute left-0 right-0 top-[27px] hidden h-[2px] bg-ink/15 lg:block" />
        <div className="absolute left-0 top-[26px] hidden h-[4px] bg-note transition-[width] duration-700 ease-out lg:block" style={{ width: `${Math.max(0, Math.min(step + 1, CALLS.length)) / CALLS.length * 100}%` }} />
        <ol className="grid gap-6 lg:grid-cols-5 lg:gap-4">
          {CALLS.map((c, n) => {
            const lit = step >= n;
            return (
              <li key={c.fn} className="relative">
                <div className={cx("relative z-10 grid h-14 w-14 place-items-center border-2 transition-all duration-500", lit ? "scale-105 border-note bg-note text-paper shadow-[0_6px_18px_-8px_rgba(29,74,55,.8)]" : "border-ink/25 bg-paper text-ink/40")}>
                  <span className="display text-[24px] italic">{n + 1}</span>
                </div>
                <div className={cx("num mt-4 text-[15px] font-semibold transition-colors duration-500", lit ? "text-ink" : "text-ink/40")}>{c.fn}</div>
                <div className="mt-1 text-[13px] text-muted">{c.what}</div>
                <div className="label mt-2">{c.via}</div>
              </li>
            );
          })}
        </ol>
        <div className={cx("mt-8 flex items-center gap-4 border-t border-ink/15 pt-5 transition-opacity duration-500", step >= CALLS.length ? "opacity-100" : "opacity-30")}>
          <Stamp tone="green" rotate={-5} className="text-[13px]">Settled</Stamp>
          <span className="text-[14px] text-ink-2">If any call fails — a stale Self proof, a spent cap, an expired quote — the whole batch reverts and no money moves.</span>
        </div>
      </div>
    </section>
  );
}

// ───────────────────────────────────────────── built on + agent identity

/** Official marks, fetched from each project's own site or repo (web/public/logos). */
const STACK: { name: string; role: string; href: string; logo: string; h: number; mark?: boolean }[] = [
  { name: "Celo", role: "mainnet · ERC-8021 tags", href: "https://celo.org", logo: "/logos/celo.svg", h: 25 },
  { name: "Textile", role: "RFQ FX conversion", href: "https://www.textilecredit.com", logo: "/logos/textile.svg", h: 32, mark: true },
  { name: "Altana", role: "smart agentic wallet", href: "https://altana.network", logo: "/logos/altana.svg", h: 30 },
  { name: "Self", role: "Agent ID · verified humans", href: "https://docs.self.xyz/docs/agent-id/overview/", logo: "/logos/self.svg", h: 30, mark: true },
  { name: "ERC-8004", role: "agent identity & reputation", href: "https://8004.org", logo: "/logos/erc8004.png", h: 30 },
  { name: "x402", role: "pay-per-request", href: "https://x402.org", logo: "/logos/x402.svg", h: 28 },
];

export function BuiltOn() {
  const cfg = useAgentConfig();
  const stats = useStats();
  const id = cfg.data?.erc8004.agentId;

  return (
    <section id="built-on" className="mx-auto max-w-[calc(50vw+36rem)] scroll-mt-28 px-5 pt-24">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          <Reveal>
            <div className="label">Built on</div>
            <h2 className="display mt-2 text-[40px] sm:text-[48px]">Open rails, <em className="text-note">nothing custodial.</em></h2>
          </Reveal>
          <div className="mt-8 grid grid-cols-2 border-l border-t border-ink/15 sm:grid-cols-3">
            {STACK.map((s, n) => (
              <Reveal key={s.name} delay={n * 70}>
                <a href={s.href} target="_blank" rel="noreferrer" className="group block h-full border-b border-r border-ink/15 px-5 py-6 transition-colors hover:bg-surface">
                  <div className="flex h-9 items-center gap-2.5 transition-transform duration-300 group-hover:-translate-y-0.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.logo} alt={s.name} style={{ height: s.h }} className="w-auto max-w-full object-contain" />
                    {s.mark && <span className="text-[22px] font-semibold tracking-tight text-ink">{s.name}</span>}
                  </div>
                  <div className="label mt-3">{s.role}</div>
                </a>
              </Reveal>
            ))}
          </div>
        </div>

        <Reveal delay={150}>
          <div className="relative h-full overflow-hidden bg-note p-7 text-paper">
            <GuillocheBand className="flow absolute inset-0 h-full w-full text-sun" lines={16} opacity={0.14} />
            <div className="pointer-events-none absolute inset-2.5 border border-sun/40" />
            <div className="relative">
              <div className="label !text-sun">Agent identity · ERC-8004</div>
              <div className="display mt-3 text-[64px] leading-none">{id ? <>#{id}</> : "—"}</div>
              <div className="mt-1 text-sm text-paper/70">Talentify, registered on Celo</div>
              <dl className="mt-6 space-y-2 text-[13px]">
                <div className="leaders"><dt className="text-paper/60">Reputation entries</dt><dd className="num">{stats.data?.reputation.feedbackCount ?? "—"}</dd></div>
                <div className="leaders"><dt className="text-paper/60">Self-verified contributors</dt><dd className="num">{stats.data ? `${stats.data.selfLinkedContributors}/${stats.data.contributors}` : "—"}</dd></div>
                <div className="leaders"><dt className="text-paper/60">Attribution tag</dt><dd className="num">{cfg.data?.attributionCode ?? "—"}</dd></div>
              </dl>
              <div className="mt-6 flex flex-wrap gap-3 text-sm">
                <a href={`${AGENT_URL}/.well-known/agent-registration.json`} target="_blank" rel="noreferrer" className="font-semibold underline decoration-sun/50 underline-offset-4 hover:decoration-sun">Registration file</a>
                {cfg.data && <a href={cfg.data.erc8004.scanUrl} target="_blank" rel="noreferrer" className="font-semibold underline decoration-sun/50 underline-offset-4 hover:decoration-sun">8004scan</a>}
                <Link href="/ledger" className="font-semibold underline decoration-sun/50 underline-offset-4 hover:decoration-sun">Public ledger</Link>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
