"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { formatUnits } from "viem";
import { fmtUsdt, shortAddr, type ContributionDTO } from "@talentify/shared";
import { fmtAmount, useAgentConfig, useLedger, useRates, useSession, useStats, type Rate } from "@/lib/api";
import { RECORD, agentScanUrl, celoscanAddress, celoscanTx, selfIdUrl } from "@/lib/record";
import { AGENT_URL } from "@/lib/wagmi";
import { cx } from "@/components/ui";
import { GuillocheBand, Rosette, Stamp } from "@/components/ornaments";
import { Reveal, useInView, usePrefersReducedMotion } from "@/components/motion";

const fmtRate = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: n >= 100 ? 0 : 2, minimumFractionDigits: n >= 100 ? 0 : 2 }).format(n);

/** A US$ amount in a payout currency at the indicative rate, e.g. "Rp 462,708"; undefined without a quote. */
function atRate(rates: Rate[] | undefined, symbol: string, usd: number) {
  const r = rates?.find((x) => x.symbol === symbol);
  return r?.perUsd != null ? `${r.prefix}${fmtRate(r.perUsd * usd)}` : undefined;
}

const orList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

/** USD₮ units as "2.50 USD₮". */
const fmtUsdtPlain = (units: string) => `${Number(formatUnits(BigInt(units), 6)).toFixed(2)} USD₮`;

/** A unix time as "17 Dec 2026". */
const fmtDay = (secs: number) => new Date(secs * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const textLink = "font-semibold underline decoration-ink/30 underline-offset-4 transition-colors hover:decoration-note";

// ───────────────────────────────────────────── on the record: live mainnet facts a reader can check

export function OnTheRecord() {
  const cfg = useAgentConfig();
  const c = cfg.data;
  const id = c?.erc8004.agentId ?? undefined;
  // the first client's passkey wallet, read live so a changed cap or a revoke shows here
  const sq = useSession(RECORD.client);
  const s = sq.data;
  const sessionOn = !!s?.active && s.expiresAt * 1000 > Date.now();
  const cells: { label: string; title: ReactNode; line: string; links: [string, string | undefined][] }[] = [
    {
      label: "Payout registry",
      title: "TalentifyRegistry",
      line: c ? shortAddr(c.registry) : "-",
      links: [["Celoscan", c && celoscanAddress(c.registry)]],
    },
    {
      label: "The agent",
      title: (
        <>
          <span className="whitespace-nowrap">ERC-8004 #{id ?? "-"}</span> · <span className="whitespace-nowrap">Self Agent ID #{RECORD.selfAgentId}</span>
        </>
      ),
      line: `A real person stands behind it · ${c?.agent ? shortAddr(c.agent) : "-"}`,
      links: [
        ["8004scan", c && id ? agentScanUrl(c.erc8004.scanUrl, id) : undefined],
        ["Self ID", c && selfIdUrl(c.addresses.selfRegistry)],
      ],
    },
    {
      label: "A client's passkey wallet",
      title: !s ? "-" : sessionOn ? `${fmtUsdtPlain(s.capUsdt)} a ${s.period}` : "No active session",
      line: !s
        ? sq.isError ? "Agent offline" : "Reading the agent session"
        : sessionOn
          ? `Agent session until ${fmtDay(s.expiresAt)}, revocable with one passkey tap`
          : "The agent cannot spend from this wallet now",
      links: [["Celoscan", s?.wallet ? celoscanAddress(s.wallet) : undefined]],
    },
    {
      label: "First x402 claim",
      title: `${RECORD.x402.fee} paid`,
      line: `by a Self-verified claimer agent, Self Agent ID #${RECORD.x402.claimerSelfId}`,
      links: [["Celoscan", celoscanTx(RECORD.x402.tx)]],
    },
  ];

  return (
    <section id="record" className="scroll-mt-28 border-y border-ink bg-surface">
      <div className="mx-auto grid max-w-[calc(50vw+36rem)] gap-6 px-5 py-8 lg:grid-cols-[minmax(0,14rem)_1fr] lg:gap-10">
        <div>
          <div className="label">On the record</div>
          <h2 className="display mt-2 text-[28px]">Live on Celo mainnet.</h2>
          <p className="mt-2 text-xs text-muted">
            Every Talentify transaction is tagged <span className="num text-ink">{c?.attributionCode ?? "-"}</span>.
          </p>
        </div>
        <div className="rule-double grid grid-cols-2 gap-x-4 gap-y-6 pt-5 lg:grid-cols-4 lg:gap-x-0 lg:divide-x lg:divide-ink/15">
          {cells.map((cell) => (
            <div key={cell.label} className="min-w-0 break-words lg:px-5 lg:first:pl-0 lg:last:pr-0">
              <div className="label">{cell.label}</div>
              <div className="display mt-1.5 text-[20px] leading-[1.1]">{cell.title}</div>
              <div className="num mt-1.5 text-xs text-muted">{cell.line}</div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {cell.links.map(([text, href]) =>
                  href ? (
                    <a key={text} href={href} target="_blank" rel="noreferrer" className={textLink}>{text}</a>
                  ) : (
                    <span key={text} className="font-semibold text-muted/60">{text}</span>
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ───────────────────────────────────────────── corridors: a live departures-style rate board

export function RateBoard() {
  const rates = useRates();
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.25 });
  const [updated, setUpdated] = useState("");
  useEffect(() => {
    if (rates.dataUpdatedAt) setUpdated(new Date(rates.dataUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  }, [rates.dataUpdatedAt]);
  const rows = rates.data ?? [];
  const unquoted = rows.filter((r) => r.perUsd == null).map((r) => r.symbol);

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
              stablecoin, and USD₮ becomes exactly what's owed - no bank, no card, no spread you can't see.
            </p>
          </Reveal>
          <div className="label flex items-center gap-2 !text-paper/55">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-sun" /> {rows[0]?.provider ?? "textile"} · updated {updated || "-"}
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
              className={cx("reveal grid grid-cols-2 gap-x-4 gap-y-3 border-b border-paper/10 px-4 py-4 transition-colors last:border-b-0 hover:bg-paper/[0.04] md:grid-cols-[1.4fr_1fr_1fr_1.2fr] md:items-center md:gap-4", inView && "is-in")}
              style={{ transitionDelay: `${i * 90}ms` }}
            >
              <div>
                <div className="display text-[26px] leading-none">{r?.country ?? "-"}</div>
                <div className="label mt-1 !text-paper/45">USD₮ → {r?.currency ?? "-"}</div>
              </div>
              <div className="num pt-1 text-right text-[15px] text-sun md:pt-0 md:text-left">{r?.symbol ?? ""}</div>
              {/* phones have no header row, so each figure carries its own caption */}
              <div className="num text-[26px] font-medium [perspective:600px] md:text-right">
                <div className="label mb-1 !text-paper/45 md:hidden">Per US$1</div>
                {r?.perUsd != null ? (
                  <span key={r.perUsd} className="flip-in inline-block">{r.prefix.trim()} {fmtRate(r.perUsd)}</span>
                ) : <span className="text-paper/30">{rows.length ? "no quote" : "···"}</span>}
              </div>
              <div className="num flex flex-col justify-between text-right text-[15px] text-paper/75 md:block">
                <div className="label mb-1 !text-paper/45 md:hidden">A $25 bounty pays</div>
                {r?.perUsd != null ? `${r.prefix}${fmtRate(r.perUsd * 25)}` : "-"}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 text-xs leading-relaxed text-paper/45">
          Indicative prices. Each payout takes a firm quote bound to the client's wallet, settled in the same transaction.
          Textile's smallest firm quote is about $1 per currency in a batch; contributors paid in the same currency share one quote.
          {unquoted.length > 0 && ` No Textile maker quotes ${orList(unquoted)} today.`}
        </div>

        <CashOut />
      </div>
    </section>
  );
}

/** Third-party off-ramps, checked 3 Dec 2026. No IDRX line: there is no sourced route yet. */
const OFF_RAMPS = [
  {
    corridor: "cNGN · Nigeria",
    service: "Noblocks",
    href: "https://noblocks.xyz",
    body: "Noblocks (built on Paycrest): 174 banks and mobile-money accounts, including GTBank, Access, OPay, PalmPay, Moniepoint and Kuda. About ₦100 fee on ₦1,500, minimum about ₦900, usually in about 30 seconds.",
  },
  {
    corridor: "wARS · wBRL · wMXN · wCOP",
    service: "Ripio off-ramp",
    href: "https://ramp.ripio.com/off-ramp",
    body: "Ripio's off-ramp pays out by bank transfer in Argentina, by PIX in Brazil, and in Mexico and Colombia, after an identity check.",
  },
];

function CashOut() {
  return (
    <div className="mt-12 grid gap-6 border-t border-paper/15 pt-8 md:grid-cols-[minmax(0,16rem)_1fr]">
      <Reveal>
        <div className="label !text-sun">After the payout</div>
        <h3 className="display mt-3 text-[30px]">From wallet <em className="text-sun">to bank.</em></h3>
      </Reveal>
      <div>
        {OFF_RAMPS.map((r) => (
          <div key={r.href} className="border-b border-paper/10 py-4 first:pt-0">
            <div className="leaders text-paper/75 before:!border-paper/25">
              <span className="num text-[14px] text-sun">{r.corridor}</span>
              <a href={r.href} target="_blank" rel="noreferrer" className="shrink-0 text-[13px] font-semibold underline decoration-sun/50 underline-offset-4 hover:decoration-sun">
                {r.service}
              </a>
            </div>
            <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-paper/75">{r.body}</p>
          </div>
        ))}
        <p className="mt-4 text-xs text-paper/45">
          Third-party services, checked 3 Dec 2026. Talentify pays into the contributor's own wallet and never asks for bank details.
        </p>
      </div>
    </div>
  );
}

// ───────────────────────────────────────────── how a payout starts: four triggers, one rail

const TRIGGERS = [
  { key: "merge", title: "Merge a PR", kicker: "GitHub · pay on merge", body: "Label a pull request bounty:$25. When it merges, the agent records the work, checks the author, converts on Textile and pays them." },
  { key: "payroll", title: "Run payroll", kicker: "CSV · one signature", body: "Paste one line per person. One Textile quote per currency, every contributor paid in a single signed transaction." },
  { key: "desk", title: "Approve in the desk", kicker: "Client desk", body: "Record work in the contributor's currency and approve it. The autopilot settles approved work within seconds." },
  { key: "claim", title: "An agent claims it", kicker: "x402 · Self Agent ID", body: "A contributor's own AI agent submits work over x402 and pays a $0.01 USD₮ fee to the Talentify agent. Only Self-verified agents are served, a few claims per human per day, and each claim waits for your approval." },
] as const;

export function PayoutTriggers() {
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  const reduced = usePrefersReducedMotion();
  const ledger = useLedger();
  const rates = useRates().data;
  const gh = ledger.data?.find((p) => p.source?.kind === "github");
  const fromLedger = TRIGGERS[i].key === "merge" && !!gh;
  // advance only while the section is on screen, so nothing changes behind a reader further down
  const [ref, inView] = useInView<HTMLElement>({ threshold: 0.2, once: false });
  const auto = inView && !hold && !reduced;

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setI((x) => (x + 1) % TRIGGERS.length), 6500);
    return () => clearInterval(t);
  }, [auto]);

  const scene = (key: (typeof TRIGGERS)[number]["key"]) =>
    key === "merge" ? <MergeScene gh={gh} example={atRate(rates, "IDRX", 25)} />
    : key === "payroll" ? <PayrollScene />
    : key === "desk" ? <DeskScene cngn={atRate(rates, "cNGN", 50)} />
    : <ClaimScene />;

  return (
    <section ref={ref} id="triggers" className="mx-auto max-w-[calc(50vw+36rem)] scroll-mt-28 px-5 pt-24">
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
              {i === n && auto && <span key={i} className="progress-bar absolute bottom-0 left-0 h-[2px] bg-note/60" />}
            </button>
          ))}
        </div>

        <div className="relative overflow-hidden border border-ink/15 bg-surface p-4 sm:p-8">
          <Rosette size={420} rings={6} strokeWidth={0.35} className="spin-slow pointer-events-none absolute -right-32 -top-32 text-note opacity-[0.08]" />
          <div className="label relative mb-3 text-right">{fromLedger ? "From the ledger" : "Example"}</div>
          {/* every scene shares one grid cell: the panel keeps the tallest scene's height, so the page below never jumps */}
          <div className="relative grid grid-cols-[minmax(0,1fr)]">
            {TRIGGERS.map((t, n) =>
              n === i ? (
                <div key={`on-${n}`} className="rise [grid-area:1/1]">{scene(t.key)}</div>
              ) : (
                <div key={t.key} aria-hidden inert className="invisible [grid-area:1/1]">{scene(t.key)}</div>
              ),
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** GitHub's merge glyph, drawn as a small inline icon. */
function MergeIcon() {
  return (
    <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <circle cx="4.5" cy="3.5" r="1.7" />
      <circle cx="4.5" cy="12.5" r="1.7" />
      <circle cx="11.5" cy="8" r="1.7" />
      <path d="M4.5 5.2v5.6M4.5 5.2c0 1.7 1.5 2.8 3.4 2.8h1.9" />
    </svg>
  );
}

/**
 * A merged, labelled PR paying out. With a real GitHub payout from the ledger it shows that payout;
 * otherwise an example $25 bounty priced in IDRX at the live indicative rate.
 */
function MergeScene({ gh, example }: { gh?: ContributionDTO; example?: string }) {
  const src = gh?.source?.kind === "github" ? gh.source : undefined;
  const payee = gh?.contributor?.githubHandle ?? src?.author ?? "qa-tester";
  const usd = gh && src ? fmtUsdt(gh.usdtIn) : "$25";
  const amount = gh && src ? fmtAmount(gh.amount, gh.token) : (example ?? "-");
  return (
    <div>
      <div className="border border-ink/20 bg-paper/70 p-4">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="seq inline-flex items-center gap-1.5 rounded-full bg-[#8250df] px-2.5 py-0.5 text-[11px] font-semibold text-white" style={{ animationDelay: "500ms" }}>
            <MergeIcon /> Merged
          </span>
          <span className="num min-w-0 truncate text-muted">{src ? `${src.repo} #${src.number}` : "your-org/website #7"}</span>
        </div>
        <div className="mt-2 text-[17px] font-semibold">{gh?.description ?? "Add Bahasa Indonesia translations"}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-ink/20 px-2 py-0.5">@{payee}</span>
          {!src && <span className="num rounded-full bg-sun/50 px-2 py-0.5 font-semibold">bounty:$25</span>}
        </div>
      </div>
      <Steps
        items={[
          ["Webhook received", "signature verified"],
          [`@${payee} is a Self-verified contributor`, "paid in their own stablecoin"],
          [`${usd} converted at Textile's price`, "exact-output quote"],
          ["Recorded on-chain, approved, settled", "one transaction from the client's wallet"],
        ]}
      />
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Stamp tone="red" rotate={-8} className="stamp-in !text-rose text-[18px]">Paid</Stamp>
        <span className="display text-[26px]">{amount}</span>
        <span className="text-sm text-muted">to @{payee}</span>
      </div>
    </div>
  );
}

function PayrollScene() {
  const lines = ["@docs-writer,20000,Docs sprint - week 48", "@translator,$12,Spanish release notes", "@qa-tester,$15,Bahasa QA pass"];
  return (
    <div>
      <div className="ledger-lines num border border-ink/20 bg-white/60 px-3 py-2 text-[10.5px] leading-8 sm:px-4 sm:text-[13px]">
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

/** An example $50 approval, priced in cNGN at the live indicative rate. */
function DeskScene({ cngn }: { cngn?: string }) {
  return (
    <div>
      <div className="flex items-center justify-between border border-ink/20 bg-paper/70 px-4 py-4">
        <div>
          <div className="display text-[21px]">Fix WalletConnect reconnect bug</div>
          <div className="mt-1 text-xs text-muted">@frontend-dev · Self ✓ · paid in cNGN</div>
        </div>
        <div className="relative h-10 w-28">
          <Stamp tone="ochre" rotate={-3} className="seq-out absolute right-0 top-1 text-[10px]">Pending</Stamp>
          <Stamp tone="blue" rotate={2} className="seq-swap absolute right-0 top-1 text-[10px]" >Approved</Stamp>
          <Stamp tone="green" rotate={-4} className="seq absolute right-0 top-1 text-[10px]" style={{ animationDelay: "2600ms" }}>Paid</Stamp>
        </div>
      </div>
      <Steps
        items={[
          ["$50 approved", "by the client, one click, signed on-chain"],
          ["Autopilot picks it up", "batches approved work per client"],
          [cngn ? `${cngn} settled to @frontend-dev` : "Settled to @frontend-dev in cNGN", "Self proof re-checked at payout"],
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
          ["Self Agent ID checked first", "unsigned or unverified requests get 403 and pay nothing"],
          ["$0.01 USD₮ fee settled on Celo", "paid to the Talentify agent wallet"],
          ["Claims limited per human per day", "nullifier-based, not per wallet"],
        ]}
        start={2900}
      />
      <div className="seq mt-4 text-xs text-muted" style={{ animationDelay: "4300ms" }}>
        First settled on mainnet:{" "}
        <a href={celoscanTx(RECORD.x402.tx)} target="_blank" rel="noreferrer" className="num text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-note">
          {shortAddr(RECORD.x402.tx)}
        </a>
      </div>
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
  { fn: "reactor.swap", what: "USD₮ to exactly the stablecoin owed, on a firm quote bound to the client's wallet", via: "Textile FX" },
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
        <div className="label max-w-sm md:text-right">
          From the client's passkey Altana wallet, signed with a session key the agent derived for that wallet alone. The batch and the
          Textile swap call are both tagged <span className="normal-case !text-ink">{cfg.data?.attributionCode ?? "-"}</span>
        </div>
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
          <span className="text-[14px] text-ink-2">If any call fails - a stale Self proof, a spent cap, an expired quote - the whole batch reverts and no money moves.</span>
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
  { name: "Altana", role: "passkey smart wallet · session keys", href: "https://altana.network", logo: "/logos/altana.svg", h: 30 },
  { name: "Self", role: "Agent ID · verified humans", href: "https://docs.self.xyz/docs/agent-id/overview/", logo: "/logos/self.svg", h: 30, mark: true },
  { name: "ERC-8004", role: "agent identity & reputation", href: "https://8004.org", logo: "/logos/erc8004.png", h: 30 },
  { name: "x402", role: "paid claims from verified agents", href: "https://x402.org", logo: "/logos/x402.svg", h: 28 },
];

const sunLink = "font-semibold underline decoration-sun/50 underline-offset-4 hover:decoration-sun";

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
              <div className="label !text-sun">Agent identity</div>
              <div className="mt-3 flex items-baseline gap-3">
                <span className="display text-[64px] leading-none">{id ? <>#{id}</> : "-"}</span>
                <span className="label !text-paper/60">ERC-8004</span>
              </div>
              <div className="mt-1 text-sm text-paper/70">Agent wallet <span className="num">{cfg.data?.agent ? shortAddr(cfg.data.agent) : "-"}</span> on Celo mainnet</div>
              <div className="display mt-5 text-[30px] leading-none">Self Agent ID #{RECORD.selfAgentId}</div>
              <div className="mt-1.5 text-sm text-paper/70">Owned by the agent wallet: a real person stands behind this agent.</div>
              <dl className="mt-6 space-y-2 text-[13px]">
                <div className="leaders"><dt className="text-paper/60">Reputation entries</dt><dd className="num">{!stats.data ? "-" : stats.data.reputation.feedbackCount || "Nil"}</dd></div>
                <div className="leaders"><dt className="text-paper/60">Self-verified contributors</dt><dd className="num">{stats.data ? `${stats.data.selfLinkedContributors}/${stats.data.contributors}` : "-"}</dd></div>
                <div className="leaders"><dt className="text-paper/60">Attribution tag</dt><dd className="num">{cfg.data?.attributionCode ?? "-"}</dd></div>
              </dl>
              <div className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                <a href={`${AGENT_URL}/.well-known/agent-registration.json`} target="_blank" rel="noreferrer" className={sunLink}>Registration file</a>
                {cfg.data && id && <a href={agentScanUrl(cfg.data.erc8004.scanUrl, id)} target="_blank" rel="noreferrer" className={sunLink}>8004scan</a>}
                {cfg.data && <a href={selfIdUrl(cfg.data.addresses.selfRegistry)} target="_blank" rel="noreferrer" className={sunLink}>Self ID on Celoscan</a>}
                <Link href="/ledger" className={sunLink}>Public ledger</Link>
                <a href="https://github.com/mrnetwork0001/Talentify" target="_blank" rel="noreferrer" className={sunLink}>Code on GitHub</a>
                <a href="https://www.youtube.com/watch?v=hngRDNBC2Mk" target="_blank" rel="noreferrer" className={sunLink}>Demo video</a>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
