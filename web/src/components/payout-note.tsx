"use client";

import { memo, useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { tokenByAddress, type ContributionDTO } from "@talentify/shared";
import { CHAIN_ID } from "@/lib/wagmi";
import { cx } from "./cx";
import { GuillocheBand, Microprint, Rosette, Stamp, serial } from "./ornaments";

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 31000 → "31,000.00" */
export const fmtMoney = (n: number) => money.format(n);

/** Everything a note prints, already resolved: a settled payout from the ledger, or a labelled specimen. */
export interface NoteView {
  key: string;
  /** contribution id; present only on a real, settled payout */
  id?: `0x${string}`;
  payee: string;
  symbol: string;
  currency: string;
  /** currency sign without trailing space: "₦", "Rp", "R$" */
  prefix: string;
  value: number;
  serial: string;
  /** the paid date, or how a specimen was priced */
  dateLine: string;
}

/** The static specimen other pages show (the client desk's illustration). */
const DEFAULT_SPECIMEN: NoteView = {
  key: "specimen",
  payee: "@docs-writer",
  symbol: "cNGN",
  currency: "NGN",
  prefix: "₦",
  value: 31000,
  serial: serial(),
  dateLine: "Specimen",
};

/** A settled contribution from the agent API as a note. */
export function noteFromContribution(p: ContributionDTO): NoteView {
  const token = tokenByAddress(CHAIN_ID, p.token);
  return {
    key: p.id,
    id: p.id,
    payee: p.contributor?.githubHandle ? `@${p.contributor.githubHandle}` : p.contributor?.selfAgentId || "Verified contributor",
    symbol: token?.symbol ?? "",
    currency: token?.currency ?? "",
    prefix: token?.prefix.trim() ?? "",
    value: Number(formatUnits(BigInt(p.amount), token?.decimals ?? 18)),
    serial: serial(p.id),
    dateLine: p.paidAt ? new Date(p.paidAt * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "",
  };
}

// ───────────────────────────────────────────── amount in words

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: [number, string][] = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]];

/** [plural, singular] as written on the words line */
const UNITS: Record<string, [string, string]> = {
  NGN: ["Naira", "Naira"],
  IDR: ["Rupiah", "Rupiah"],
  ARS: ["Argentine Pesos", "Argentine Peso"],
  BRL: ["Reais", "Real"],
  MXN: ["Mexican Pesos", "Mexican Peso"],
  COP: ["Colombian Pesos", "Colombian Peso"],
  USD: ["US Dollars", "US Dollar"],
};

function below1000(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} hundred`);
  if (r) parts.push(r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? `-${ONES[r % 10]}` : ""}`);
  return parts.join(" and ");
}

/**
 * The cheque's words line, exact to the cent as the figure is ("only" means nothing more):
 * 31000, "NGN" → "Thirty-one thousand Naira only"; 140, "BRL" → "One hundred and forty Reais only";
 * 1234.5, "NGN" → "One thousand two hundred and thirty-four Naira and 50/100 only".
 */
export function amountWords(amount: number, currency: string) {
  // cents come from the printed figure, so words and figure always round alike (1.005 → "1.01" and "01/100")
  const cents = Number.isFinite(amount) ? Math.round(Number(fmtMoney(Math.max(0, amount)).replace(/,/g, "")) * 100) : 0;
  const n = Math.floor(cents / 100);
  const frac = cents % 100 ? ` and ${String(cents % 100).padStart(2, "0")}/100` : "";
  const [plural, singular] = UNITS[currency] ?? [currency, currency];
  const unit = (n === 1 ? singular : plural) + frac;
  if (n === 0) return `Zero ${unit} only`;
  const parts: string[] = [];
  let rem = n;
  for (const [v, name] of SCALES) {
    const q = Math.floor(rem / v);
    if (q) {
      parts.push(`${below1000(q)} ${name}`);
      rem %= v;
    }
  }
  // British cheque style: "one thousand and fifty"
  if (rem) parts.push(`${parts.length && rem < 100 ? "and " : ""}${below1000(rem)}`);
  const s = parts.join(" ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} ${unit} only`;
}

// ───────────────────────────────────────────── the story of one note

/**
 * When each part of a playing note fills in, in ms after it lands on the stack
 * (HeroNotes shows one note every 9 s): payee typed, the three conditions ticked,
 * amount counted up, the words written once the figure has all but landed, a beat, then
 * the stamp. The stamped note is then held complete for about 2.7 s, long enough to read.
 */
export const STORY = {
  type: 900,
  typeSpan: 1100,
  ticks: [2250, 2650, 3050],
  count: 3550,
  countSpan: 1100,
  words: 4300,
  wordsSpan: 1100,
  /** ms per letter at most: handwriting pace on short lines */
  wordsStep: 40,
  stamp: 5900,
} as const;

const delay = (ms: number) => ({ animationDelay: `${Math.round(ms)}ms` });

/** Letters that appear one by one, `start` ms in, spread over at most `span` ms. */
function Typed({ text, start, span, maxStep, className }: { text: string; start: number; span: number; maxStep: number; className: string }) {
  const chars = Array.from(text);
  const step = Math.min(maxStep, span / Math.max(1, chars.length));
  return (
    <>
      {chars.map((c, i) => (
        <span key={i} className={className} style={delay(start + i * step)}>
          {c}
        </span>
      ))}
    </>
  );
}

/**
 * A figure with every digit in a fixed cell (the display face has no tabular figures), so a changing
 * number does not shift its comma and point sideways. Cells are as wide as the widest digit, "0".
 */
function Cells({ text }: { text: string }) {
  return (
    <>
      {Array.from(text).map((c, i) =>
        c >= "0" && c <= "9" ? (
          <span key={i} className="inline-block w-[0.46em] text-center">
            {c}
          </span>
        ) : (
          c
        ),
      )}
    </>
  );
}

/**
 * Counts up to `value` after `start` ms, in whole units until the last frame (so the cents do not churn),
 * which prints the exact figure. Time only advances while not frozen, so an off-screen note resumes where
 * it stopped. The final figure sits invisibly underneath to fix the box's width.
 */
function CountFigure({ value, start, span, frozen }: { value: number; start: number; span: number; frozen?: boolean }) {
  const [shown, setShown] = useState("");
  const elapsed = useRef(0);
  useEffect(() => {
    if (frozen) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      elapsed.current += Math.min(now - last, 64);
      last = now;
      const p = Math.min(1, (elapsed.current - start) / span);
      if (p > 0) setShown(fmtMoney(p < 1 ? Math.floor(value * (1 - Math.pow(1 - p, 3))) : value));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frozen, value, start, span]);
  return (
    <span className="relative inline-block whitespace-nowrap">
      <span className="invisible">
        <Cells text={fmtMoney(value)} />
      </span>
      <span className="absolute inset-y-0 right-0">
        <Cells text={shown} />
      </span>
    </span>
  );
}

/** Security printing: lace band, rosette and the double frame. Drawn once per note. */
const NoteGround = memo(function NoteGround({ live }: { live?: boolean }) {
  return (
    <>
      <GuillocheBand className={cx("absolute inset-x-0 top-[18%] h-[64%] w-full text-sun", live && "flow")} lines={18} opacity={0.22} />
      <Rosette size={260} rings={5} strokeWidth={0.4} className={cx("absolute -left-16 top-[calc(50%-130px)] text-sun opacity-25", live && "spin-slow")} />
      <div className="pointer-events-none absolute inset-2.5 border border-sun/45" />
      <div className="pointer-events-none absolute inset-[13px] border border-sun/20" />
    </>
  );
});

/**
 * Stamp sizes. The title, serial and date line are fixed-size type, so the space the stamp gets between them grows
 * with the note: from 530px wide it sits there (Specimen scaled to that space; Paid always fits); narrower, the
 * serial column is hidden and the stamp has the top right to itself; on phones (under 448px) it steps down again.
 */
const STAMP_FIT = {
  paid: "-translate-y-1 text-[24px] @max-[530px]:translate-y-0 @max-[530px]:text-[19px] @max-md:px-2 @max-md:text-[15px]",
  specimen:
    "-translate-y-1 text-[length:clamp(15px,calc(16cqw_-_69px),24px)] @max-[530px]:translate-y-0 @max-[530px]:text-[19px] @max-md:px-2 @max-md:text-[length:clamp(13px,calc(12cqw_-_25px),15px)]",
} as const;

const CONDITIONS = [
  ["Self", "verified human"],
  ["Client", "approved work"],
  ["Textile", "settled atomically"],
] as const;

/**
 * A payout rendered as a banknote-cheque: guilloche field, serial number,
 * payee, amount in figures and words, and the three conditions that cleared it.
 *
 * `play` writes the note in (see STORY); otherwise it is drawn complete. `unfilled` draws the blank form
 * (frame, printed labels and rules; no payee, figure, ticks or stamp). `still` drops the stamp's landing
 * animation; `frozen` pauses the count-up (CSS animations are paused by the caller).
 */
export function PayoutNote({
  p,
  note,
  className,
  stamp = true,
  blank,
  unfilled,
  live,
  play,
  still,
  frozen,
}: {
  p?: ContributionDTO;
  note?: NoteView;
  className?: string;
  stamp?: boolean;
  blank?: boolean;
  unfilled?: boolean;
  live?: boolean;
  play?: boolean;
  still?: boolean;
  frozen?: boolean;
}) {
  const n = note ?? (p ? noteFromContribution(p) : DEFAULT_SPECIMEN);
  const real = !!n.id;
  const words = amountWords(n.value, n.currency);
  // on phones a long payee beside a wide figure steps both down a size so the handle is not cut
  const tight = n.payee.length + n.prefix.length + fmtMoney(n.value).length > 28;
  // a blank form shows the conditions as a playing note does before they are ticked
  const ticked = !unfilled;

  return (
    <div className={cx("@container relative overflow-hidden bg-note text-paper shadow-[var(--shadow-note)]", className)}>
      {/* security printing; under 448px wide (phones) the type steps down so payee, amount and the three checks still fit,
          and again under 300px (320px screens), where the signature gives up its room */}
      <NoteGround live={live} />

      {!blank && (
      // note-face: what is written and stamped on the note; the stack clears it from notes that go under (globals.css)
      <div className="note-face relative flex h-full flex-col px-7 pb-5 pt-5 @max-md:px-5 @max-md:pb-3.5 @max-md:pt-3.5">
        <Microprint className="-mx-1 text-[5.5px] text-sun/55 @max-md:hidden" />
        <div className="mt-2 flex items-start justify-between">
          <div className="shrink-0">
            <div className="display text-[22px] leading-none @max-md:text-[17px]">Talentify</div>
            <div className="label mt-1 !text-[9px] !text-sun/80">Payout note · Celo{n.symbol && ` · ${n.symbol}`}</div>
          </div>
          {/* the stamp is centred in whatever space the title and the serial leave, and sized to fit it */}
          <div className="relative min-w-0 flex-1 self-stretch">
            {stamp && !unfilled && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <Stamp
                  tone="red"
                  rotate={-14}
                  animate={!play && !still}
                  style={play ? delay(STORY.stamp) : undefined}
                  className={cx("shrink-0 whitespace-nowrap bg-transparent px-3 py-1 !text-[#e0634b] opacity-[0.88]", STAMP_FIT[real ? "paid" : "specimen"], play && "stamp-press")}
                >
                  {real ? "Paid" : "Specimen"}
                </Stamp>
              </div>
            )}
          </div>
          <div className="shrink-0 text-right @max-[530px]:hidden">
            <div className="num text-[12px] tracking-[0.12em] text-[#f0a38e]">{n.serial}</div>
            <div className="num mt-0.5 text-[10px] text-paper/55">{n.dateLine}</div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-[1fr_auto] items-end gap-6 @max-md:mt-3 @max-md:gap-3">
          <div className="min-w-0">
            <div className="label truncate !text-[9px] !text-sun/80">Pay to the order of</div>
            <div
              className={cx(
                "display mt-1 truncate border-b border-sun/40 pb-1 text-[34px] italic leading-none @max-[300px]:!text-[18px]",
                tight ? "@max-md:text-[20px]" : "@max-md:text-[24px]",
              )}
            >
              {unfilled ? " " : play ? <Typed text={n.payee} start={STORY.type} span={STORY.typeSpan} maxStep={70} className="ch-in" /> : n.payee}
            </div>
          </div>
          {!unfilled && (
            <div className="border border-sun/60 bg-ink/25 px-3 py-1.5 @max-md:px-2 @max-md:py-1">
              <div className={cx("display text-[38px] leading-none tracking-tight text-sun @max-[300px]:!text-[20px]", tight ? "@max-md:text-[22px]" : "@max-md:text-[26px]")}>
                {/* Instrument Serif has no ₦: only that glyph falls through to Plex Mono */}
                <span
                  className={cx(
                    "mr-1 align-top font-[family-name:var(--font-instrument),var(--font-plex-mono),Georgia,serif] text-[22px] @max-[300px]:!text-[12px]",
                    tight ? "@max-md:text-[13px]" : "@max-md:text-[15px]",
                  )}
                >
                  {n.prefix}
                </span>
                {play ? <CountFigure value={n.value} start={STORY.count} span={STORY.countSpan} frozen={frozen} /> : fmtMoney(n.value)}
              </div>
            </div>
          )}
        </div>

        {/* never cut: the words are the legal amount. Sized to the note so about 80 letters fit on one line; longer wraps to a second */}
        <div className="mt-3 line-clamp-2 border-b border-dotted border-sun/40 pb-1 font-[family-name:var(--font-display)] text-[length:clamp(12px,2.7cqw,17px)] italic leading-[1.3] text-paper/85 @max-md:mt-2 @max-md:text-[12px] @max-md:leading-[1.2]">
          {unfilled ? " " : play ? <Typed text={words} start={STORY.words} span={STORY.wordsSpan} maxStep={STORY.wordsStep} className="ch-ink" /> : words}
        </div>

        <div className="mt-auto flex items-end justify-between pt-5 @max-md:pt-2">
          <div className="flex gap-5 @max-md:gap-3">
            {CONDITIONS.map(([k, v], i) => (
              <div key={k} className={play ? "cond-on" : !ticked ? "opacity-[0.38]" : undefined} style={play ? delay(STORY.ticks[i]) : undefined}>
                <div className="flex items-center gap-1.5 text-[12px] font-semibold @max-md:text-[10.5px]">
                  <span className="grid h-3.5 w-3.5 place-items-center border border-sun/70 text-[9px] text-sun">
                    <span className={play ? "tick-in" : !ticked ? "invisible" : undefined} style={play ? delay(STORY.ticks[i]) : undefined}>✓</span>
                  </span>
                  {k}
                </div>
                <div className="label mt-0.5 !text-[8.5px] !tracking-[0.1em] !text-paper/50 @max-md:hidden">{v}</div>
              </div>
            ))}
          </div>
          <div className="text-right @max-[300px]:hidden">
            <div className="display text-[20px] italic leading-none text-paper/80 @max-md:text-[14px]">Talentify Agent</div>
            <div className="mt-1 border-t border-sun/50 pt-0.5 label !text-[8px] !text-paper/45 @max-md:hidden">authorised signatory</div>
          </div>
        </div>
      </div>

      )}
    </div>
  );
}
