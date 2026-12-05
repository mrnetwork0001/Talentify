"use client";

import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { explorerAddress, explorerTx, shortAddr, type ContributionStatus } from "@talentify/shared";
import { CHAIN_ID } from "@/lib/wagmi";
import { cx } from "./cx";
import { Stamp } from "./ornaments";

export { cx };

/** A sheet of paper: hairline frame, square corners. */
export function Card({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cx("border border-ink/15 bg-surface", className)}>
      {children}
    </div>
  );
}

/** Section head: mono kicker, serif title, double rule beneath. */
export function CardHeader({ title, kicker, right }: { title: ReactNode; kicker?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b-[3px] border-double border-ink/70 px-5 pb-3 pt-4">
      <div className="min-w-0">
        {kicker && <div className="label mb-1">{kicker}</div>}
        <h2 className="display text-[26px] leading-none">{title}</h2>
      </div>
      {right}
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "outline" | "danger" | "sun";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
};

export function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        "group inline-flex items-center justify-center gap-2 font-semibold tracking-[-0.005em] transition-[background,color,box-shadow,transform] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45",
        size === "sm" && "h-8 px-3 text-[12.5px] max-md:h-10",
        size === "md" && "h-10 px-4 text-sm max-md:h-11",
        size === "lg" && "h-[52px] px-6 text-[15px]",
        variant === "primary" && "bg-ink text-paper shadow-[inset_0_-2px_0_rgba(0,0,0,.35)] hover:bg-ink-2",
        variant === "sun" && "bg-note text-paper shadow-[inset_0_-2px_0_rgba(0,0,0,.3)] hover:bg-note-2",
        variant === "outline" && "border border-ink/70 bg-transparent text-ink hover:bg-ink hover:text-paper",
        variant === "ghost" && "text-ink-2 underline decoration-ink/25 underline-offset-4 hover:decoration-ink",
        variant === "danger" && "border border-rose/60 text-rose hover:bg-rose hover:text-paper",
        className,
      )}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cx("inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

/** Form-slip field: label in mono caps, value on a ruled line. */
export function Input({ label, hint, suffix, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: ReactNode; suffix?: ReactNode }) {
  return (
    <label className={cx("block", className)}>
      {label && <span className="label mb-1 block">{label}</span>}
      <span className="flex h-11 items-center border-b-2 border-ink/25 bg-transparent transition-colors focus-within:border-ink">
        <input {...rest} className="w-full bg-transparent text-[15px] outline-none placeholder:text-muted/55" />
        {suffix && <span className="label ml-2 shrink-0 text-ink-2">{suffix}</span>}
      </span>
      {hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ label, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className="block">
      {label && <span className="label mb-1 block">{label}</span>}
      <select {...rest} className="h-11 w-full cursor-pointer border-b-2 border-ink/25 bg-transparent text-[15px] outline-none focus:border-ink">
        {children}
      </select>
    </label>
  );
}

const STAMP: Record<ContributionStatus, { tone: "ink" | "green" | "red" | "blue" | "ochre"; rotate: number }> = {
  none: { tone: "ink", rotate: 0 },
  pending: { tone: "ochre", rotate: -3 },
  approved: { tone: "blue", rotate: 2 },
  paid: { tone: "green", rotate: -4 },
  rejected: { tone: "red", rotate: 3 },
};

/** Status as an ink stamp. */
export function StatusBadge({ status, settling }: { status: ContributionStatus; settling?: boolean }) {
  const s = STAMP[status];
  return (
    <Stamp tone={settling ? "blue" : s.tone} rotate={s.rotate} className="text-[10px]">
      {settling ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-current" /> settling
        </span>
      ) : (
        status
      )}
    </Stamp>
  );
}

export function Addr({ value, kind = "address", n = 4, className }: { value?: string; kind?: "address" | "tx"; n?: number; className?: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="text-muted">-</span>;
  const href = kind === "tx" ? explorerTx(CHAIN_ID, value) : explorerAddress(CHAIN_ID, value);
  return (
    <span className={cx("inline-flex items-center gap-1.5 num text-[12.5px]", className)}>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="underline decoration-current/30 underline-offset-2 hover:decoration-current">
          {shortAddr(value, n)}
        </a>
      ) : (
        <span>{shortAddr(value, n)}</span>
      )}
      <button
        type="button"
        title="Copy"
        onClick={() => {
          navigator.clipboard?.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="opacity-45 hover:opacity-100"
      >
        {copied ? "✓" : "⧉"}
      </button>
    </span>
  );
}

/** A statement line item. */
export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode; dark?: boolean }) {
  return (
    <div className="border-t border-ink/70 pt-3">
      <div className="label">{label}</div>
      <div className="num mt-2 text-[28px] font-medium leading-none tracking-tight">{value}</div>
      {sub && <div className="mt-1.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ledger-lines flex flex-col items-center justify-center border border-dashed border-ink/25 px-6 py-12 text-center">
      <div className="display text-2xl">{title}</div>
      {body && <div className="mt-2 max-w-sm text-sm text-muted [overflow-wrap:anywhere]">{body}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Remaining budget as a ruler with tick marks. */
export function Meter({ value, max }: { value: bigint; max: bigint }) {
  const pct = max > 0n ? Math.min(100, Number((value * 1000n) / max) / 10) : 0;
  return (
    <div>
      <div className="relative h-3 border border-ink/60 bg-paper">
        <div className="h-full bg-note transition-all" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-0.5 flex justify-between">
        {Array.from({ length: 11 }, (_, i) => (
          <span key={i} className={cx("w-px bg-ink/50", i % 5 === 0 ? "h-2" : "h-1")} />
        ))}
      </div>
    </div>
  );
}

export function timeAgo(unix: number) {
  if (!unix) return "-";
  const s = Math.floor(Date.now() / 1000) - unix;
  if (s < 60) return `${Math.max(0, s)}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(unix * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
