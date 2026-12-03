import type { CSSProperties, ReactNode } from "react";
import { cx } from "./cx";

// ───────────────────────────────────────────── guilloche (banknote security pattern)

/**
 * One lace band: a closed hypotrochoid with `lobes` loops whose outer edge touches `outer`.
 * (R - r)/r = lobes makes it close after a single revolution, so it is perfectly symmetric.
 */
function bandPath(c: number, outer: number, lobes: number, loop: number, rot: number, steps: number) {
  const k = lobes + 1; // R / r
  const R = outer / (1 + (loop - 1) / k); // extent = R - r + d, with d = loop * r
  const r = R / k;
  const d = loop * r;
  let p = "";
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const x = (R - r) * Math.cos(t) + d * Math.cos(lobes * t);
    const y = (R - r) * Math.sin(t) - d * Math.sin(lobes * t);
    const xr = c + x * Math.cos(rot) - y * Math.sin(rot);
    const yr = c + x * Math.sin(rot) + y * Math.cos(rot);
    p += `${i ? "L" : "M"}${xr.toFixed(2)} ${yr.toFixed(2)}`;
  }
  return p + "Z";
}

/** Concentric guilloche rosette: lace bands, each engraved several times with a slight rotation. */
export function Rosette({ size = 120, className, strokeWidth = 0.45, rings = 4 }: { size?: number; className?: string; strokeWidth?: number; rings?: number }) {
  const c = size / 2;
  const bands = [
    { outer: 0.98, lobes: 24, loop: 2.4 },
    { outer: 0.74, lobes: 16, loop: 2.2 },
    { outer: 0.52, lobes: 10, loop: 2.0 },
    { outer: 0.32, lobes: 6, loop: 1.8 },
    { outer: 0.17, lobes: 5, loop: 1.6 },
    { outer: 0.09, lobes: 4, loop: 1.4 },
    { outer: 0.05, lobes: 3, loop: 1.2 },
  ].slice(0, Math.max(1, rings));
  const copies = size >= 80 ? 5 : 3;
  const paths: { d: string; o: number }[] = [];
  bands.forEach((b, i) => {
    for (let j = 0; j < copies; j++) {
      const rot = (j / copies) * ((Math.PI * 2) / b.lobes) * 0.5;
      paths.push({ d: bandPath(c, c * b.outer, b.lobes, b.loop, rot, b.lobes * 24), o: 1 - i * 0.12 });
    }
  });
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className={className} aria-hidden>
      {paths.map((p, i) => (
        <path key={i} d={p.d} fill="none" stroke="currentColor" strokeWidth={strokeWidth} opacity={p.o} />
      ))}
    </svg>
  );
}

/** Horizontal guilloche band: phase-shifted sine waves that weave like an intaglio border. */
export function GuillocheBand({ width = 800, height = 80, lines = 14, className, opacity = 0.5 }: { width?: number; height?: number; lines?: number; className?: string; opacity?: number }) {
  const paths = Array.from({ length: lines }, (_, k) => {
    let d = "";
    const phase = (k / lines) * Math.PI * 2;
    for (let x = 0; x <= width; x += 3) {
      const t = (x / width) * Math.PI * 2;
      const y = height / 2 + Math.sin(t * 9 + phase) * height * 0.3 * Math.cos(t * 2 + phase / 3) + Math.sin(t * 23 + phase * 2) * height * 0.06;
      d += `${x ? "L" : "M"}${x} ${y.toFixed(2)}`;
    }
    return d;
  });
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className={className} aria-hidden>
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth={0.5} vectorEffect="non-scaling-stroke" opacity={opacity} />
      ))}
    </svg>
  );
}

// ───────────────────────────────────────────── seals & stamps

/** Round seal with text set on a circle around a rosette. */
export function Seal({ text, children, size = 96, className }: { text: string; children?: ReactNode; size?: number; className?: string }) {
  const id = `seal-${text.replace(/[^a-z]/gi, "").slice(0, 16)}-${size}`;
  const c = size / 2;
  const r = c - 9;
  const circ = 2 * Math.PI * r;
  const unit = (text.length + 3) * size * 0.085 * 0.62; // approx. mono advance of "TEXT · "
  const reps = Math.max(1, Math.floor(circ / (unit * 1.25)));
  return (
    <div className={cx("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="absolute inset-0" aria-hidden>
        <defs>
          <path id={id} d={`M ${c} ${c} m -${r} 0 a ${r} ${r} 0 1 1 ${r * 2} 0 a ${r} ${r} 0 1 1 -${r * 2} 0`} />
        </defs>
        <circle cx={c} cy={c} r={c - 1} fill="none" stroke="currentColor" strokeWidth="1" />
        <circle cx={c} cy={c} r={c - 16} fill="none" stroke="currentColor" strokeWidth="0.75" />
        <text fontFamily="var(--font-mono)" fontSize={size * 0.085} fill="currentColor">
          {/* repeat to fill the ring, then stretch spacing so the join is seamless */}
          <textPath href={`#${id}`} startOffset="0" textLength={circ - 1} lengthAdjust="spacing">
            {`${text} · `.repeat(reps)}
          </textPath>
        </text>
      </svg>
      <div className="absolute inset-[18px] grid place-items-center">
        <Rosette size={size - 36} className="absolute inset-0 opacity-50" strokeWidth={0.35} rings={3} />
        <div className="relative">{children}</div>
      </div>
    </div>
  );
}

export function Stamp({ children, tone = "ink", rotate = -6, className, animate, style }: { children: ReactNode; tone?: "ink" | "green" | "red" | "blue" | "ochre"; rotate?: number; className?: string; animate?: boolean; style?: CSSProperties }) {
  const color = { ink: "text-ink", green: "text-brand-2", red: "text-rose", blue: "text-sky", ochre: "text-amber" }[tone];
  return (
    <span
      className={cx("stamp inline-block px-2 py-0.5 leading-tight", color, animate && "stamp-in", className)}
      style={{ transform: `rotate(${rotate}deg)`, ["--r" as string]: `${rotate}deg`, ...style }}
    >
      {children}
    </span>
  );
}

export function Microprint({ text = "TALENTIFY VERIFIED TALENT PAYOUT · CELO · NGN · IDR · ARS · BRL · MXN · COP · ", className }: { text?: string; className?: string }) {
  // contain: size keeps the long line from inflating grid/flex min-content widths
  return <div className={cx("microprint [contain:inline-size]", className)} aria-hidden>{text.repeat(40)}</div>;
}

// ───────────────────────────────────────────── helpers

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function under1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} hundred`);
  if (rest) parts.push(rest < 20 ? ONES[rest] : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? `-${ONES[rest % 10]}` : ""}`);
  return parts.join(" and ");
}

const CURRENCY_WORDS: Record<string, string> = {
  NGN: "Naira",
  IDR: "Rupiah",
  ARS: "Argentine pesos",
  BRL: "Brazilian reais",
  MXN: "Mexican pesos",
  COP: "Colombian pesos",
  USD: "US dollars",
};

/** 31000, "NGN" → "Thirty-one thousand Naira only" - the amount-in-words line on a cheque. */
export function amountInWords(amount: number, currency = "NGN"): string {
  const n = Math.floor(amount);
  const unit = CURRENCY_WORDS[currency] ?? currency;
  if (n === 0) return `Zero ${unit} only`;
  const scales: [number, string][] = [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"], [1, ""]];
  let rem = n;
  const words: string[] = [];
  for (const [v, name] of scales) {
    const q = Math.floor(rem / v);
    if (q) {
      words.push(`${under1000(q)}${name ? ` ${name}` : ""}`);
      rem %= v;
    }
  }
  const s = words.join(" ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} ${unit} only`;
}

/** @deprecated use amountInWords */
export const nairaInWords = (amount: number) => amountInWords(amount, "NGN");

/** 0x72a8d73f… → "TF 72A8·D73F·21B6" */
export function serial(id?: string) {
  if (!id) return "TF 0000·0000·0000";
  const h = id.replace(/^0x/, "").toUpperCase();
  return `TF ${h.slice(0, 4)}·${h.slice(4, 8)}·${h.slice(8, 12)}`;
}
