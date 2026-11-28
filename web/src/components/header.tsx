"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useConnect, useConnection, useConnectors, useDisconnect } from "wagmi";
import { fmtCngn, shortAddr } from "@talentify/shared";
import { IS_LOCAL, PERSONAS, chain } from "@/lib/wagmi";
import { useAgentConfig, useLedger } from "@/lib/api";
import { Button, cx } from "./ui";
import { Microprint, Rosette } from "./ornaments";

const NAV = [
  { href: "/client", label: "Clients" },
  { href: "/contributor", label: "Contributors" },
  { href: "/ledger", label: "Ledger" },
];

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5">
      <span className="relative grid h-9 w-9 place-items-center text-note">
        <Rosette size={36} rings={1} strokeWidth={0.6} className="absolute inset-0 transition-transform duration-700 group-hover:rotate-45" />
        <span className="display relative text-[19px] leading-none text-ink">₦</span>
      </span>
      <span className="display text-[27px] leading-none tracking-[-0.03em]">
        Talentify
      </span>
    </Link>
  );
}

/** Static header shown while the route resolves (prerender-safe: no URL hooks). */
export function HeaderShell() {
  return (
    <header className="sticky top-0 z-40 bg-paper/92 backdrop-blur-sm">
      <div className="mx-auto flex h-[68px] max-w-[calc(50vw+36rem)] items-center gap-8 px-5">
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

export function Header() {
  const path = usePathname();
  // a wallet is only needed where you sign something
  const needsWallet = path?.startsWith("/client") || path?.startsWith("/contributor");
  return (
    <header className="sticky top-0 z-40 bg-paper/92 backdrop-blur-sm">
      <div className="mx-auto flex h-[68px] max-w-[calc(50vw+36rem)] items-center gap-8 px-5">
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
        {needsWallet && (
          <div className="ml-auto flex items-center md:ml-0">
            <ConnectButton />
          </div>
        )}
      </div>
      <Ticker />
      <nav className="flex gap-5 overflow-x-auto border-b border-ink/15 px-5 py-2 md:hidden">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={cx("shrink-0 text-sm", path?.startsWith(n.href) ? "font-semibold underline underline-offset-4" : "text-ink-2")}>
            {n.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/** Ticker tape of settled payouts, like a wire service. */
function Ticker() {
  const ledger = useLedger();
  const items = ledger.data ?? [];
  const text =
    items.length > 0
      ? items.map((p) => `${fmtCngn(p.amountCngn)} → ${p.contributor?.githubHandle ? `@${p.contributor.githubHandle}` : p.contributor?.selfAgentId ?? "contributor"} · ${p.description ?? "contribution"}`)
      : ["Awaiting first settlement", "Verified humans · approved work · atomic cNGN payouts on Celo"];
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

export function ConnectButton({ size = "md" }: { size?: "md" | "lg" }) {
  const { address, connector, isConnected } = useConnection();
  const connectors = useConnectors();
  const { mutate: connect, isPending } = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  if (!mounted) return <Button size={size} disabled>Connect wallet</Button>;

  const personaFor = (a?: string) => PERSONAS.find((p) => p.address.toLowerCase() === a?.toLowerCase());
  const injected = connectors.filter((c) => !c.id.startsWith("demo-"));
  const demos = connectors.filter((c) => c.id.startsWith("demo-"));

  return (
    <div className="relative" ref={ref}>
      <Button size={size} variant={isConnected ? "outline" : "primary"} loading={isPending} onClick={() => setOpen((o) => !o)}>
        {isConnected ? (
          <>
            <span className="h-1.5 w-1.5 rounded-full bg-brand-2" />
            <span className="num text-[12.5px]">{personaFor(address)?.name.split(" · ")[1] ?? shortAddr(address)}</span>
          </>
        ) : (
          "Connect wallet"
        )}
      </Button>
      {open && (
        <div className="rise absolute right-0 top-12 z-50 w-[22rem] border border-ink bg-surface shadow-[6px_6px_0_rgba(20,33,27,.9)]">
          {isConnected && (
            <div className="border-b border-ink/15 px-4 py-3">
              <div className="label">Connected · {connector?.name}</div>
              <div className="num mt-1 break-all text-[12.5px]">{address}</div>
              <button className="mt-2 text-xs font-semibold text-rose underline underline-offset-4" onClick={() => { disconnect(); setOpen(false); }}>
                Disconnect
              </button>
            </div>
          )}
          <div className="label px-4 pb-1 pt-3">Wallet</div>
          {injected.map((c) => (
            <ConnectorRow key={c.uid} name={c.name === "Injected" ? "Browser wallet — MetaMask / MiniPay" : c.name} onClick={() => { connect({ connector: c }); setOpen(false); }} />
          ))}
          {IS_LOCAL && demos.length > 0 && (
            <>
              <div className="label border-t border-dashed border-ink/20 px-4 pb-1 pt-3">Demo personas · local chain</div>
              {demos.map((c) => {
                const p = PERSONAS.find((p) => `demo-${p.address.toLowerCase()}` === c.id);
                return (
                  <ConnectorRow
                    key={c.uid}
                    name={c.name}
                    sub={p ? shortAddr(p.address) : undefined}
                    active={connector?.id === c.id}
                    onClick={() => {
                      if (isConnected) disconnect();
                      setTimeout(() => connect({ connector: c }), 50);
                      setOpen(false);
                    }}
                  />
                );
              })}
            </>
          )}
          <div className="h-2" />
        </div>
      )}
    </div>
  );
}

function ConnectorRow({ name, sub, active, onClick }: { name: string; sub?: string; active?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cx("flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-paper", active && "bg-brand-soft")}>
      <span className="font-medium">{name}</span>
      {sub && <span className="num text-[11px] text-muted">{sub}</span>}
    </button>
  );
}

export function Footer() {
  const cfg = useAgentConfig();
  return (
    <footer className="mt-28">
      <Microprint className="border-y border-ink/20 py-1 text-ink/40" />
      <div className="mx-auto grid max-w-[calc(50vw+36rem)] gap-8 px-5 py-10 md:grid-cols-[1.3fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm text-muted">
            Verified talent payouts on Celo. Self-verified recipients, approved work, cNGN settled via Textile FX.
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
          {cfg.data ? (
            <>
              <div className="leaders text-xs"><span className="text-muted">Network</span><span className="num">{chain.name}{IS_LOCAL ? " · demo" : ""}</span></div>
              <div className="leaders text-xs"><span className="text-muted">Registry</span><span className="num">{shortAddr(cfg.data.registry)}</span></div>
              <div className="leaders text-xs"><span className="text-muted">Agent</span><span className="num">{shortAddr(cfg.data.agent)}</span></div>
              <div className="leaders text-xs"><span className="text-muted">Tag</span><span className="num">{cfg.data.attributionTag}</span></div>
            </>
          ) : (
            <div className="text-xs text-muted">Agent offline</div>
          )}
        </div>
      </div>
    </footer>
  );
}
