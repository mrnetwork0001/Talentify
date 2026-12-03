"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useConnection, useDisconnect } from "wagmi";
import { BadgeCheck, Bot, GitMerge, House, LogOut, ScrollText, Sheet, SquarePen, Wallet } from "lucide-react";
import { shortAddr } from "@talentify/shared";
import { useAgentConfig, useHydrated } from "@/lib/api";
import { chain } from "@/lib/wagmi";
import { useGithubVerified } from "@/components/github-proof";
import { ConnectModal } from "./connect-modal";
import { Mark } from "./mark";

/** Phone-only "More": everything the bottom bar has no room for, plus account and network. */
export function MoreView() {
  const router = useRouter();
  const { address, isConnected } = useConnection();
  const { mutateAsync: disconnect } = useDisconnect();
  const cfg = useAgentConfig();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const connected = hydrated && isConnected && !!address;
  const github = useGithubVerified(connected ? address : undefined);

  // wide windows never show a phone screen
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 901px)");
    const go = () => mq.matches && router.replace("/client");
    go();
    mq.addEventListener("change", go);
    return () => mq.removeEventListener("change", go);
  }, [router]);

  return (
    <div className="space-y-7">
      {connected ? (
        <button onClick={() => setOpen(true)} className="tap flex min-h-[76px] w-full items-center gap-4 border border-ink/15 bg-surface px-4 text-left">
          <span className="display grid h-12 w-12 shrink-0 place-items-center bg-note text-[20px] text-paper">
            <Wallet className="h-5 w-5" strokeWidth={1.6} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="display block truncate text-[24px] leading-tight">Your wallet</span>
            <span className="num block truncate text-xs text-muted">{shortAddr(address)}</span>
          </span>
          <span className="label">Switch</span>
        </button>
      ) : (
        <button onClick={() => setOpen(true)} className="tap flex min-h-[76px] w-full items-center gap-4 bg-ink px-4 text-left text-paper">
          <span className="grid h-12 w-12 shrink-0 place-items-center border border-paper/30"><Wallet className="h-5 w-5" strokeWidth={1.6} /></span>
          <span>
            <span className="block text-[16px] font-semibold">Connect a wallet</span>
            <span className="block text-xs text-paper/65">To pay contributors or get paid</span>
          </span>
        </button>
      )}

      <Group title="Pay & automate">
        <Row href="/client/new" icon={<SquarePen />} title="Record work" sub="One contribution, with a live quote in USD₮" />
        <Row href="/client/payroll" icon={<Sheet />} title="Payroll run" sub="Pay everyone in one transaction" />
        <Row href="/client/github" icon={<GitMerge />} title="GitHub bounties" sub="Pay automatically when a PR merges" />
        <Row href="/client/claims" icon={<Bot />} title="Agent claims" sub="Let verified AI agents submit work" />
      </Group>

      <Group title="Get paid">
        <Row
          href="/prove-github"
          icon={<BadgeCheck />}
          title="Prove GitHub"
          sub="So merged bounty PRs pay you automatically"
          aside={connected && github.verified ? <span className="label shrink-0 !text-brand-2"><span aria-hidden>✓ </span>proven</span> : undefined}
        />
      </Group>

      <Group title="Read">
        <Row href="/ledger" icon={<ScrollText />} title="Public ledger" sub="Every payout, open to anyone" />
        <Row href="/" icon={<House />} title="About Talentify" sub="How it works, rates, what it's built on" />
        {connected && (
          <button onClick={() => disconnect()} className="tap flex min-h-[68px] w-full items-center gap-4 px-4 text-left">
            <Tile tone="rose"><LogOut /></Tile>
            <span>
              <span className="block font-semibold text-rose">Disconnect</span>
              <span className="block text-[13px] text-muted">Sign this wallet out of Talentify</span>
            </span>
          </button>
        )}
      </Group>

      <div className="flex flex-col items-center gap-2 pt-2 text-center">
        <Mark size={30} />
        <div className="label flex items-center gap-2">
          <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-brand-2" />
          {chain.name}
        </div>
        {cfg.data && <div className="num text-[11px] text-muted">Registry {shortAddr(cfg.data.registry)} · tag {cfg.data.attributionCode}</div>}
      </div>

      {open && <ConnectModal onClose={() => setOpen(false)} />}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="label mb-2 px-1">{title}</h2>
      <div className="divide-y divide-ink/10 border border-ink/15 bg-surface">{children}</div>
    </section>
  );
}

function Tile({ children, tone }: { children: ReactNode; tone?: "rose" }) {
  return (
    <span className={`grid h-11 w-11 shrink-0 place-items-center border [&>svg]:h-5 [&>svg]:w-5 [&>svg]:stroke-[1.6] ${tone === "rose" ? "border-rose/40 text-rose" : "border-ink/20 text-note"}`}>
      {children}
    </span>
  );
}

function Row({ href, icon, title, sub, aside }: { href: string; icon: ReactNode; title: string; sub: string; aside?: ReactNode }) {
  return (
    <Link href={href} className="tap flex min-h-[68px] items-center gap-4 px-4">
      <Tile>{icon}</Tile>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-[13px] text-muted">{sub}</span>
      </span>
      {aside}
    </Link>
  );
}
