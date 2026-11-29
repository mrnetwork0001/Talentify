"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useConnect, useConnection, useConnectors, useDisconnect, type Connector } from "wagmi";
import { shortAddr } from "@talentify/shared";
import { IS_LOCAL, PERSONAS, chain } from "@/lib/wagmi";
import { Button, Spinner, cx } from "./ui";
import { GuillocheBand, Microprint, Rosette, Stamp } from "./ornaments";

const ROLE: Record<(typeof PERSONAS)[number]["role"], { label: string; tone: "green" | "blue" | "ochre" }> = {
  client: { label: "Client", tone: "blue" },
  contributor: { label: "Contributor", tone: "green" },
  newcomer: { label: "Unverified", tone: "ochre" },
};

/** The demo persona behind an address, if any: "Demo client · Lagos DAO" → { short: "Lagos DAO", … }. */
export function personaOf(address?: string) {
  const p = PERSONAS.find((x) => x.address.toLowerCase() === address?.toLowerCase());
  return p ? { ...p, short: p.name.split(" · ")[1] ?? p.name, roleLabel: ROLE[p.role].label } : undefined;
}

/** Header/page button that opens the wallet modal. */
export function ConnectButton({ size = "md" }: { size?: "md" | "lg" }) {
  const { address, isConnected } = useConnection();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) return <Button size={size} disabled>Connect wallet</Button>;
  const persona = PERSONAS.find((p) => p.address.toLowerCase() === address?.toLowerCase());

  return (
    <>
      <Button size={size} variant={isConnected ? "outline" : "primary"} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {isConnected ? (
          <>
            <span className="h-1.5 w-1.5 rounded-full bg-brand-2" />
            <span className="num text-[12.5px]">{persona?.name.split(" · ")[1] ?? shortAddr(address)}</span>
          </>
        ) : (
          "Connect wallet"
        )}
      </Button>
      {open && <ConnectModal onClose={() => setOpen(false)} />}
    </>
  );
}

export function ConnectModal({ onClose }: { onClose: () => void }) {
  const { address, connector, isConnected } = useConnection();
  const connectors = useConnectors();
  const { mutateAsync: connect, error, reset } = useConnect();
  const { mutateAsync: disconnect } = useDisconnect();
  const [pending, setPending] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [copied, setCopied] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setClosing(true);
    setTimeout(onClose, 180);
  }, [onClose]);

  // escape to close, lock page scroll, focus the panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [close]);

  useEffect(() => () => reset(), [reset]);

  async function pick(c: Connector) {
    setPending(c.uid);
    try {
      if (isConnected) await disconnect();
      await connect({ connector: c });
      close();
    } catch {
      /* surfaced via `error` */
    } finally {
      setPending(null);
    }
  }

  const wallets = connectors.filter((c) => !c.id.startsWith("demo-"));
  const demos = connectors.filter((c) => c.id.startsWith("demo-"));
  const hasInjected = typeof window !== "undefined" && !!(window as { ethereum?: unknown }).ethereum;
  const persona = PERSONAS.find((p) => p.address.toLowerCase() === address?.toLowerCase());

  return createPortal(
    <div className={cx("fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4", closing ? "modal-out" : "modal-in")} role="dialog" aria-modal="true" aria-labelledby="connect-title">
      {/* backdrop */}
      <button aria-label="Close" onClick={close} className="modal-backdrop absolute inset-0 cursor-default bg-ink/55 backdrop-blur-[3px]" />

      <div
        ref={panel}
        tabIndex={-1}
        className="modal-panel relative w-full max-w-[34rem] overflow-hidden border border-ink bg-surface outline-none sm:shadow-[10px_10px_0_rgba(20,33,27,.85)] max-sm:max-h-[94dvh] max-sm:overflow-y-auto max-sm:overscroll-contain max-sm:border-x-0 max-sm:border-b-0"
      >
        {/* masthead strip */}
        <div className="relative h-14 overflow-hidden bg-note">
          <GuillocheBand className="flow absolute inset-0 h-full w-full text-sun" lines={14} opacity={0.35} />
          <Microprint text="TALENTIFY · CONNECT A WALLET · NEVER YOUR KEYS · " className="absolute inset-x-0 bottom-1 text-[5.5px] text-sun/60" />
          <Rosette size={88} rings={4} strokeWidth={0.5} className="spin-slow absolute -right-4 top-[calc(50%-44px)] text-sun opacity-60" />
        </div>

        <div className="flex items-start justify-between gap-4 border-b-[3px] border-double border-ink/70 bg-surface px-6 pb-4 pt-5 max-sm:sticky max-sm:top-0 max-sm:z-10">
          <div>
            <div className="label">{chain.name}{IS_LOCAL ? " · demo" : ""}</div>
            <h2 id="connect-title" className="display mt-1 text-[34px] leading-none">
              {isConnected ? <>Your <em className="text-note">wallet.</em></> : <>Connect a <em className="text-note">wallet.</em></>}
            </h2>
          </div>
          <button onClick={close} aria-label="Close" className="grid h-10 w-10 place-items-center border border-ink/30 text-lg leading-none transition-colors hover:border-ink hover:bg-ink hover:text-paper">
            ×
          </button>
        </div>

        <div className="px-6 pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:max-h-[min(70vh,560px)] sm:overflow-y-auto sm:pb-6">
          {/* connected account */}
          {isConnected && address && (
            <div className="relative mb-6 border border-ink/15 bg-paper px-4 py-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="label">Connected · {connector?.id.startsWith("demo-") ? "demo persona" : connector?.name}</div>
                  <div className="display mt-1 text-[24px] leading-none">{persona?.name.split(" · ")[1] ?? "Your account"}</div>
                </div>
                <Stamp tone="green" rotate={-4} className="shrink-0 text-[10px]">Signed in</Stamp>
              </div>
              <div className="num mt-3 break-all text-[12.5px] text-ink-2">{address}</div>
              <div className="mt-4 flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard?.writeText(address);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1200);
                  }}
                >
                  {copied ? "Copied ✓" : "Copy address"}
                </Button>
                <Button size="sm" variant="danger" onClick={async () => { await disconnect(); close(); }}>
                  Disconnect
                </Button>
              </div>
            </div>
          )}

          {/* wallets */}
          <div className="label mb-2">{isConnected ? "Switch wallet" : "Wallets"}</div>
          <div className="border-t border-ink/15">
            {wallets.map((c) => {
              const generic = c.id === "injected";
              const name = generic ? "Browser wallet" : c.name;
              const available = generic ? hasInjected : true;
              const sub = !available
                ? "No wallet extension found — install MetaMask or open in MiniPay"
                : generic
                  ? "MetaMask, MiniPay or any injected wallet"
                  : "Detected in this browser";
              return (
                <button
                  key={c.uid}
                  onClick={() => pick(c)}
                  disabled={!!pending || !available}
                  className={cx(
                    "group flex w-full items-center gap-4 border-b border-ink/15 py-3.5 text-left transition-colors enabled:hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60",
                    connector?.uid === c.uid && "bg-brand-soft/60",
                  )}
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center border border-ink/25 bg-paper">
                    {c.icon ? <img src={c.icon} alt="" className="h-6 w-6" /> : <WalletGlyph />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{name}</span>
                    <span className="block truncate text-xs text-muted">{sub}</span>
                  </span>
                  {pending === c.uid ? (
                    <Spinner />
                  ) : (
                    <span className={cx("label transition-colors", available ? "!text-brand-2" : "")}>{available ? "Detected" : "Not found"}</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* local personas */}
          {IS_LOCAL && demos.length > 0 && (
            <div className="mt-6">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="label">Demo personas</span>
                <span className="text-[11px] text-muted">Local chain only, signed by anvil</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {demos.map((c) => {
                  const p = PERSONAS.find((x) => `demo-${x.address.toLowerCase()}` === c.id);
                  if (!p) return null;
                  const role = ROLE[p.role];
                  const active = connector?.id === c.id;
                  return (
                    <button
                      key={c.uid}
                      onClick={() => pick(c)}
                      disabled={!!pending}
                      className={cx(
                        "group relative overflow-hidden border bg-paper px-3.5 pb-3 pt-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-[4px_4px_0_rgba(20,33,27,.85)] disabled:opacity-60",
                        active ? "border-note ring-2 ring-note/30" : "border-ink/25 hover:border-ink",
                      )}
                    >
                      <Rosette size={70} rings={3} strokeWidth={0.4} className="absolute -right-4 -top-4 text-note opacity-25 transition-transform duration-700 group-hover:rotate-90" />
                      <Stamp tone={role.tone} rotate={-3} className="relative text-[8.5px]">{role.label}</Stamp>
                      <div className="display relative mt-2.5 text-[21px] leading-none">{p.name.split(" · ")[1]}</div>
                      <div className="relative mt-1.5 flex items-center justify-between">
                        <span className="num text-[11px] text-muted">{shortAddr(p.address)}</span>
                        {pending === c.uid ? <Spinner className="h-3 w-3" /> : active ? <span className="label !text-note">Active</span> : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <div className="mt-5 border-l-4 border-rose bg-rose-soft px-3 py-2 text-[13px] text-ink-2">
              {error.message.split("\n")[0]}
            </div>
          )}

          <p className="mt-6 border-t border-dashed border-ink/25 pt-4 text-[12.5px] leading-relaxed text-muted">
            Talentify never holds your keys. Clients grant the agent a capped, revocable session; contributors only receive.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function WalletGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="3" y="6" width="18" height="13" rx="1" />
      <path d="M3 9h18M16 14h2" />
      <path d="M6 6V4.5h10V6" />
    </svg>
  );
}
