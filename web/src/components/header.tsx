"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { shortAddr } from "@talentify/shared";
import { chain } from "@/lib/wagmi";
import { fmtAmount, useAgentConfig, useLedger } from "@/lib/api";
import { RECORD, agentScanUrl, celoscanAddress, selfIdUrl } from "@/lib/record";
import { cx } from "./ui";
import { ConnectButton } from "./connect-modal";

export { ConnectButton };
import { Microprint } from "./ornaments";
import { Mark } from "./mark";

const NAV = [
  { href: "/client", label: "Clients" },
  { href: "/contributor", label: "Contributors" },
  { href: "/ledger", label: "Ledger" },
];

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5">
      <Mark size={36} className="shrink-0 transition-transform duration-700 group-hover:rotate-60" />
      <span className="display text-[27px] leading-none tracking-[-0.03em]">
        Talentify
      </span>
    </Link>
  );
}

/** Static header shown while the route resolves (prerender-safe: no URL hooks). */
export function HeaderShell() {
  return (
    <header className="sticky top-0 z-40 bg-paper/97 backdrop-blur-sm">
      <div className="mx-auto flex h-[68px] max-w-[calc(75vw+19.25rem)] items-center gap-8 px-5 max-md:h-14 max-md:px-4">
        <Logo />
        <nav className="ml-auto hidden h-9 items-stretch border border-ink md:flex">
          {NAV.map((n, i) => (
            <Link key={n.href} href={n.href} className={cx("flex items-center px-4 text-[13.5px] font-medium text-ink", i > 0 && "border-l border-ink")}>
              {n.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="h-7 border-y border-ink bg-ink" />
    </header>
  );
}

const SECTIONS = [
  { href: "/#record", label: "On the record" },
  { href: "/#triggers", label: "How a payout starts" },
  { href: "/#conditions", label: "Conditions of payment" },
  { href: "/#pipeline", label: "One transaction" },
  { href: "/#rates", label: "Rates and cashing out" },
  { href: "/#statement", label: "Statement of account" },
  { href: "/#built-on", label: "Built on" },
];

export function Header() {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  // close on navigation and on Esc; lock the page behind the drawer
  useEffect(() => {
    setOpen(false);
  }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-40 bg-paper/97 backdrop-blur-sm">
      <div className="mx-auto flex h-[68px] max-w-[calc(75vw+19.25rem)] items-center gap-8 px-5 max-md:h-14 max-md:px-4">
        <Logo />
        {/* index tabs */}
        <nav className="ml-auto hidden h-9 items-stretch border border-ink md:flex">
          {NAV.map((n, i) => {
            const active = path?.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cx(
                  "flex items-center px-4 text-[13.5px] font-medium transition-colors",
                  i > 0 && "border-l border-ink",
                  active ? "bg-ink text-paper" : "text-ink hover:bg-ink/[0.06]",
                )}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <button
          className="burger ml-auto grid h-10 w-10 place-items-center content-center gap-[4.5px] border border-ink md:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="site-drawer"
          onClick={() => setOpen((o) => !o)}
        >
          <span /><span /><span />
        </button>
      </div>
      <Ticker />

      {/* phone: right drawer, under the burger */}
      <button aria-label="Close menu" tabIndex={-1} data-open={open} onClick={() => setOpen(false)} className="drawer-backdrop fixed inset-0 z-[60] bg-ink/50 md:hidden" />
      <div
        id="site-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        data-open={open}
        inert={!open}
        className="drawer fixed inset-y-0 right-0 z-[61] flex h-dvh w-[min(88vw,320px)] flex-col border-l border-ink bg-surface md:hidden"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-ink/15 px-4">
          <Logo />
          <button onClick={() => setOpen(false)} aria-label="Close menu" className="grid h-10 w-10 place-items-center border border-ink/30 text-xl leading-none">×</button>
        </div>
        <nav className="flex-1 overflow-y-auto px-4 py-5">
          <div className="label mb-2">Open</div>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className="tap display flex min-h-12 items-center border-b border-ink/10 text-[26px] leading-none">
              {n.label}
            </Link>
          ))}
          <div className="label mb-1 mt-7">On this page</div>
          {SECTIONS.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className="tap flex min-h-11 items-center border-b border-ink/10 text-[15px] text-ink-2">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="shrink-0 border-t border-ink/15 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Link href="/client" onClick={() => setOpen(false)} className="flex h-12 w-full items-center justify-center bg-ink text-[15px] font-semibold text-paper">
            Open the client desk
          </Link>
        </div>
      </div>
    </header>
  );
}

/** Ticker tape of settled payouts, like a wire service. */
export function Ticker() {
  const ledger = useLedger();
  const items = ledger.data ?? [];
  const text = ledger.isError
    ? ["Ledger unavailable"]
    : !ledger.data
      ? ["Reading the ledger"]
      : items.length > 0
        ? items.map((p) => `${fmtAmount(p.amount, p.token)} → ${p.contributor?.githubHandle ? `@${p.contributor.githubHandle}` : p.contributor?.selfAgentId ?? "contributor"} · ${p.description ?? "contribution"}`)
        : ["No payouts settled yet · each one appears here as it lands", "Verified people · approved work · paid in their own currency on Celo"];
  const run = [...text, ...text, ...text];
  return (
    <div className="flex h-7 items-center overflow-hidden border-y border-ink bg-ink text-paper">
      <div className="label z-10 flex h-full shrink-0 items-center gap-2 bg-sun px-3 !text-ink">
        <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-ink" /> Settled
      </div>
      <div className="relative flex-1 overflow-hidden">
        <div className="flex w-max animate-marquee gap-10 whitespace-nowrap pl-6 num text-[11.5px] text-paper/85">
          {[...run, ...run].map((t, i) => (
            <span key={i} className="flex items-center gap-10">
              {t}
              <span className="text-sun">✦</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const footLink = "underline decoration-ink/25 underline-offset-2 hover:decoration-ink";

function FootRow({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="leaders text-xs">
      <span className="text-muted">{k}</span>
      <span className="num text-right">{children}</span>
    </div>
  );
}

export function Footer() {
  const cfg = useAgentConfig();
  const c = cfg.data;
  const id = c?.erc8004.agentId;
  const ext = { target: "_blank", rel: "noreferrer", className: footLink } as const;
  return (
    <footer className="mt-28">
      <Microprint className="border-y border-ink/20 py-1 text-ink/40" />
      <div className="mx-auto grid max-w-[calc(50vw+36rem)] gap-8 px-5 py-10 md:grid-cols-[1.3fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm text-muted">
            Pays contributors in their own currency on Celo mainnet. Self-verified recipients, approved work, local stablecoins through
            Textile FX, paid from the client's own passkey Altana wallet.
          </p>
        </div>
        <div className="space-y-1.5 text-sm">
          <div className="label mb-2">Read</div>
          <Link href="/ledger" className="block hover:underline">Public ledger</Link>
          <Link href="/client" className="block hover:underline">For clients</Link>
          <Link href="/contributor" className="block hover:underline">For contributors</Link>
        </div>
        <div className="space-y-1.5">
          <div className="label mb-2">On-chain</div>
          {cfg.isError ? (
            <div className="text-xs text-muted">Agent offline</div>
          ) : (
            <>
              <FootRow k="Network">{chain.name}</FootRow>
              <FootRow k="Registry">{c ? <a href={celoscanAddress(c.registry)} {...ext}>{shortAddr(c.registry)}</a> : "—"}</FootRow>
              <FootRow k="Agent">{c?.agent ? <a href={celoscanAddress(c.agent)} {...ext}>{shortAddr(c.agent)}</a> : "—"}</FootRow>
              <FootRow k="Identity">
                {c ? (
                  <>
                    {id ? <a href={agentScanUrl(c.erc8004.scanUrl, id)} {...ext}>ERC-8004 #{id}</a> : "ERC-8004 —"}
                    {" · "}
                    <a href={selfIdUrl(c.addresses.selfRegistry)} {...ext}>Self #{RECORD.selfAgentId}</a>
                  </>
                ) : "—"}
              </FootRow>
              <FootRow k="Tag">{c?.attributionCode ?? "—"}</FootRow>
            </>
          )}
        </div>
      </div>
    </footer>
  );
}
