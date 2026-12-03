"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useConnection, useDisconnect } from "wagmi";
import {
  BadgeCheck,
  Bot,
  Ellipsis,
  GitMerge,
  LayoutDashboard,
  ListChecks,
  LogOut,
  NotebookTabs,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Sheet,
  SquarePen,
  Wallet,
} from "lucide-react";
import { shortAddr } from "@talentify/shared";
import { useContributions, useHydrated, usePendingHeld, useSession } from "@/lib/api";
import { chain } from "@/lib/wagmi";
import { useGithubVerified } from "@/components/github-proof";
import { ConnectButton, ConnectModal } from "./connect-modal";
import { Ticker } from "./header";
import { Mark } from "./mark";
import { cx } from "./ui";

type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;
export interface NavItem { id: string; href: string; label: string; icon: Icon; exact?: boolean }

export const NAV: NavItem[] = [
  { id: "overview", href: "/client", label: "Overview", icon: LayoutDashboard, exact: true },
  { id: "contributions", href: "/client/contributions", label: "Contributions", icon: ListChecks },
  { id: "new", href: "/client/new", label: "Record work", icon: SquarePen },
  { id: "payroll", href: "/client/payroll", label: "Payroll run", icon: Sheet },
  { id: "github", href: "/client/github", label: "GitHub bounties", icon: GitMerge },
  { id: "claims", href: "/client/claims", label: "Agent claims", icon: Bot },
  { id: "wallet", href: "/client/wallet", label: "Agent wallet", icon: Wallet },
  { id: "passbook", href: "/contributor", label: "Passbook", icon: NotebookTabs },
  { id: "prove-github", href: "/prove-github", label: "Prove GitHub", icon: BadgeCheck },
  { id: "ledger", href: "/ledger", label: "Public ledger", icon: ScrollText },
];

/** Ordered the way a client's day runs: check in, approve and pay, automate, mind the budget. */
const GROUPS: { label: string; ids: string[] }[] = [
  { label: "", ids: ["overview"] },
  { label: "Pay", ids: ["contributions", "new", "payroll"] },
  { label: "Automate", ids: ["github", "claims"] },
  { label: "Budget", ids: ["wallet"] },
  { label: "Get paid", ids: ["passbook", "prove-github"] },
  { label: "Public", ids: ["ledger"] },
];

/** Phone bottom bar: four destinations plus More. */
const BAR = ["overview", "contributions", "wallet", "passbook"];

const byId = (id: string) => NAV.find((n) => n.id === id)!;
export const isActive = (n: NavItem, path: string | null) => (n.exact ? path === n.href : !!path?.startsWith(n.href));

/** `done` marks something finished (a calm tick, never a count): e.g. a GitHub handle already proven. */
type Count = { waiting?: number; urgent?: number; done?: boolean; note?: string };

/** Live counts for the signed-in wallet: work waiting for approval, payouts held, a wallet that needs attention, a proven GitHub. */
export function useNavCounts(): Record<string, Count> {
  const { address } = useConnection();
  const rows = useContributions({ client: address }, !!address).data ?? [];
  const held = usePendingHeld().data?.held ?? {};
  const session = useSession(address).data;
  const github = useGithubVerified(address);
  // The budget badge is for clients: only a wallet that already has a payer wallet, or has recorded work as a client, is nudged.
  const isClient = !!session?.wallet || rows.length > 0;
  const pending = rows.filter((r) => r.status === "pending").length;
  const stuck = rows.filter((r) => held[r.id]).length;
  return {
    contributions: { waiting: pending, urgent: stuck, note: [pending && `${pending} to approve`, stuck && `${stuck} held`].filter(Boolean).join(" · ") },
    wallet: address && session && !session.active && isClient ? { urgent: 1, note: session.wallet ? "session inactive" : "not set up" } : {},
    "prove-github": address && github.verified ? { done: true, note: "proven" } : {},
  };
}

function setSidebar(collapsed: boolean) {
  const el = document.documentElement;
  if (collapsed) el.dataset.sidebar = "collapsed";
  else delete el.dataset.sidebar;
  try {
    localStorage.setItem("talentify.sidebar", collapsed ? "collapsed" : "open");
  } catch {}
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(document.documentElement.dataset.sidebar === "collapsed");
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      setCollapsed((c) => {
        setSidebar(!c);
        return !c;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // changing page starts at the top
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [path]);

  const toggle = () => setCollapsed((c) => (setSidebar(!c), !c));

  return (
    <div className="flex min-h-dvh w-full">
      <Sidebar path={path} collapsed={collapsed} onToggle={toggle} />
      <div className="flex min-w-0 flex-1 flex-col">
        <PhoneTopBar path={path} />
        <div className="max-md:hidden"><Ticker /></div>
        <main className="mx-auto w-full min-w-0 max-w-[1280px] flex-1 px-6 py-8 lg:px-10 max-md:px-4 max-md:pb-32 max-md:pt-5">{children}</main>
      </div>
      <BottomBar path={path} />
    </div>
  );
}

/** Static frame while the route resolves (no URL hooks). */
export function AppShellFallback() {
  return (
    <div className="flex min-h-dvh w-full">
      <aside className="app-sidebar sticky top-0 h-dvh w-[272px] shrink-0 border-r-[3px] border-double border-ink/25 bg-surface rail:w-[76px] max-md:hidden" />
      <div className="flex-1" />
    </div>
  );
}

// ───────────────────────────────────────────────────────── desktop sidebar

function Sidebar({ path, collapsed, onToggle }: { path: string | null; collapsed: boolean; onToggle: () => void }) {
  const counts = useNavCounts();
  return (
    <aside
      aria-label="Navigation"
      className="app-sidebar sticky top-0 z-30 flex h-dvh w-[272px] shrink-0 flex-col border-r-[3px] border-double border-ink/25 bg-surface rail:w-[76px] max-md:hidden"
    >
      {/* brand + toggle; the toggle stays at the top in both states */}
      <div className="flex h-[68px] items-center justify-between border-b border-ink/15 px-4 rail:h-auto rail:flex-col rail:justify-center rail:gap-2 rail:px-0 rail:py-3">
        <Link href="/" aria-label="Talentify home" className="group flex items-center gap-2.5">
          <Mark size={34} className="shrink-0 transition-transform duration-700 group-hover:rotate-60" />
          <span className="display text-[25px] leading-none tracking-[-0.03em] rail:hidden">Talentify</span>
        </Link>
        <button
          onClick={onToggle}
          aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
          title={`${collapsed ? "Expand" : "Collapse"}  [`}
          className="grid h-8 w-8 place-items-center text-ink-2 transition-colors hover:bg-ink/[0.06] hover:text-ink max-lg:hidden"
        >
          <PanelLeftClose className="h-[18px] w-[18px] rail:hidden" strokeWidth={1.6} />
          <PanelLeftOpen className="hidden h-[18px] w-[18px] rail:block" strokeWidth={1.6} />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto overflow-x-hidden py-4 rail:overflow-visible">
        {GROUPS.map((g) => (
          <div key={g.label || "top"} className="mb-3">
            {g.label && (
              <>
                <p className="label flex items-center gap-2 px-5 pb-1.5 pt-1 !text-[10px] rail:hidden">
                  {g.label}
                  <span className="h-px flex-1 bg-ink/15" />
                </p>
                <div className="mx-auto mb-2 mt-1 hidden w-6 border-t border-ink/25 rail:block" />
              </>
            )}
            <ul className="space-y-0.5 px-2.5">
              {g.ids.map((id) => {
                const n = byId(id);
                const active = isActive(n, path);
                const c = counts[id] ?? {};
                return (
                  <li key={id} className="group/tip relative">
                    <Link
                      href={n.href}
                      aria-current={active ? "page" : undefined}
                      className={cx(
                        "relative flex items-center gap-3 py-2.5 pl-4 pr-3 text-[14px] transition-colors rail:h-11 rail:justify-center rail:p-0",
                        active ? "bg-sun/25 font-semibold text-ink" : "text-ink-2 hover:bg-ink/[0.05] hover:text-ink",
                      )}
                    >
                      {active && <span aria-hidden className="nav-stub absolute inset-y-0 left-0 w-[6px] bg-note" />}
                      <span className="relative">
                        <n.icon className={cx("h-5 w-5", c.done && "text-brand-2")} strokeWidth={active ? 1.9 : 1.6} />
                        {!!c.urgent && <span className="absolute -right-1.5 -top-1 hidden h-2.5 w-2.5 animate-pulse rounded-full bg-rose ring-2 ring-surface rail:block" />}
                        {!c.urgent && !!c.waiting && <span className="absolute -right-1.5 -top-1 hidden h-2 w-2 rounded-full bg-sun ring-2 ring-surface rail:block" />}
                      </span>
                      <span className="flex-1 truncate rail:hidden">{n.label}</span>
                      {id === "wallet" && !!c.urgent && <span className="label !text-[9.5px] !text-rose rail:hidden">{c.note === "not set up" ? "Set up" : "Off"}</span>}
                      {id !== "wallet" && !!c.urgent && <Badge tone="urgent">{c.urgent}</Badge>}
                      {!!c.waiting && <Badge>{c.waiting}</Badge>}
                      {c.done && (
                        <span className="label !text-[9.5px] !text-brand-2 rail:hidden">
                          <span aria-hidden>✓ </span>
                          {c.note}
                        </span>
                      )}
                    </Link>
                    <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap bg-ink px-2.5 py-1.5 text-[12.5px] text-paper opacity-0 transition-opacity group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 rail:block">
                      {n.label}
                      {c.note ? <span className="text-paper/60"> · {c.note}</span> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <SidebarFooter />
    </aside>
  );
}

function Badge({ children, tone }: { children: ReactNode; tone?: "urgent" }) {
  return (
    <span className={cx("num grid h-5 min-w-5 place-items-center px-1.5 text-[11px] font-semibold rail:hidden", tone === "urgent" ? "bg-rose text-paper" : "bg-ink/10 text-ink")}>
      {children}
    </span>
  );
}

/** Pinned footer: network, then the signed-in wallet. */
function SidebarFooter() {
  const { address, isConnected } = useConnection();
  const { mutateAsync: disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const connected = hydrated && isConnected && !!address;

  return (
    <div className="space-y-3 border-t border-ink/15 p-3 rail:px-2">
      <div className="label flex items-center gap-2 px-1 !text-[10px] rail:justify-center rail:px-0" title={chain.name}>
        <span className="pulse-dot h-1.5 w-1.5 shrink-0 rounded-full bg-brand-2" />
        <span className="truncate rail:hidden">{chain.name}</span>
        <span className="hidden rail:inline">Celo</span>
      </div>

      {connected ? (
        <div className="flex items-center gap-2.5 rail:flex-col rail:gap-1.5">
          <button onClick={() => setOpen(true)} title="Switch wallet" className="flex min-w-0 flex-1 items-center gap-2.5 text-left rail:flex-none">
            <span className="display grid h-10 w-10 shrink-0 place-items-center bg-note text-[17px] text-paper">
              <Wallet className="h-[18px] w-[18px]" strokeWidth={1.6} />
            </span>
            <span className="min-w-0 rail:hidden">
              <span className="block truncate text-[14px] font-semibold leading-tight">Your wallet</span>
              <span className="num block truncate text-[11px] text-muted">{shortAddr(address)}</span>
            </span>
          </button>
          <button onClick={() => disconnect()} aria-label="Disconnect" title="Disconnect" className="grid h-9 w-9 shrink-0 place-items-center text-ink-2 transition-colors hover:bg-rose-soft hover:text-rose">
            <LogOut className="h-[17px] w-[17px]" strokeWidth={1.6} />
          </button>
        </div>
      ) : (
        <>
          <div className="rail:hidden [&>button]:w-full"><ConnectButton /></div>
          <button onClick={() => setOpen(true)} aria-label="Connect wallet" title="Connect wallet" className="mx-auto hidden h-10 w-10 place-items-center bg-ink text-paper rail:grid">
            <Wallet className="h-[18px] w-[18px]" strokeWidth={1.6} />
          </button>
        </>
      )}
      {open && <ConnectModal onClose={() => setOpen(false)} />}
    </div>
  );
}

// ───────────────────────────────────────────────────────── phone (≤ 900px)

function PhoneTopBar({ path }: { path: string | null }) {
  const here = path === "/more" ? "More" : NAV.find((n) => isActive(n, path))?.label;
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-ink/15 bg-paper/92 px-4 backdrop-blur-md md:hidden">
      <Link href="/" aria-label="Talentify home" className="shrink-0">
        <Mark size={30} />
      </Link>
      <span className="display min-w-0 flex-1 truncate text-[22px] leading-none">{here ?? "Talentify"}</span>
      <div className="shrink-0 [&_button]:h-9 [&_button]:px-3 [&_button]:text-[12.5px]"><ConnectButton /></div>
    </header>
  );
}

function BottomBar({ path }: { path: string | null }) {
  const counts = useNavCounts();
  const items = [...BAR.map(byId), { id: "more", href: "/more", label: "More", icon: Ellipsis as Icon }];
  return (
    <nav
      aria-label="App"
      className="fixed inset-x-0 bottom-0 z-45 grid grid-cols-5 border-t border-ink/20 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      {items.map((n) => {
        const active = n.id === "more" ? path === "/more" : isActive(n, path);
        const c = counts[n.id] ?? {};
        const badge = n.id === "wallet" ? 0 : (c.waiting ?? 0) + (c.urgent ?? 0);
        return (
          <Link
            key={n.id}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={cx("tap relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[10px] uppercase tracking-[0.1em]", active ? "font-semibold text-note" : "text-muted")}
          >
            <span className={cx("absolute inset-x-[24%] -top-px h-[3px] bg-note transition-transform", active ? "scale-x-100" : "scale-x-0")} />
            <span className="relative">
              <n.icon className="h-6 w-6" strokeWidth={active ? 1.9 : 1.5} />
              {badge > 0 && (
                <span className={cx("num absolute -right-3 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-bold text-paper", c.urgent ? "bg-rose" : "bg-ink")}>
                  {badge}
                </span>
              )}
              {n.id === "wallet" && !!c.urgent && <span className="absolute -right-1 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-rose ring-2 ring-surface" />}
            </span>
            {n.label === "Contributions" ? "Work" : n.label === "Agent wallet" ? "Wallet" : n.label}
          </Link>
        );
      })}
    </nav>
  );
}
