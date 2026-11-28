"use client";

import Link from "next/link";
import { useState } from "react";
import { useConnection, useReadContract } from "wagmi";
import { erc20Abi, type Address } from "viem";
import { fmtCngn, fmtUsdt, shortAddr, type ContributorDTO } from "@talentify/shared";
import { useQueryClient } from "@tanstack/react-query";
import { post, useAgentConfig, useContributions, useMe, type AgentConfig } from "@/lib/api";
import { IS_LOCAL } from "@/lib/wagmi";
import { ConnectButton } from "@/components/header";
import { useToast } from "@/components/toast";
import { Addr, Button, Card, CardHeader, Empty, Input, StatusBadge, timeAgo } from "@/components/ui";
import { GuillocheBand, Microprint, Rosette, Seal } from "@/components/ornaments";
import { AgentDown } from "../client/client-dashboard";

export function ContributorPortal() {
  const { address, isConnected } = useConnection();
  const cfg = useAgentConfig();
  const me = useMe(address);

  return (
    <div className="mx-auto max-w-[calc(50vw+36rem)] px-5 py-12">
      {!isConnected || !address ? (
        <Gate />
      ) : cfg.isError ? (
        <AgentDown />
      ) : !cfg.data || me.isLoading ? (
        <div className="py-20 text-center text-muted">Loading…</div>
      ) : me.data ? (
        <Profile me={me.data} cfg={cfg.data} />
      ) : (
        <Verify address={address} cfg={cfg.data} />
      )}
    </div>
  );
}

function Gate() {
  return (
    <div className="grid items-center gap-12 py-10 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div>
        <div className="label">For contributors</div>
        <h1 className="display mt-3 text-[56px] sm:text-[72px]">Get paid in Naira. <em className="text-note">No bank form.</em></h1>
        <p className="mt-5 max-w-md text-[16px] leading-relaxed text-ink-2">
          Verify once with Self, receive at the wallet you connect (MiniPay works great), and get exact cNGN whenever a client
          approves your work.
        </p>
        <div className="mt-8"><ConnectButton size="lg" /></div>
        {IS_LOCAL && <p className="mt-4 text-xs text-muted">Local demo: try <b>Contributor · Adaeze</b>, or <b>Newcomer</b> to see verification.</p>}
      </div>
      <div className="relative mx-auto hidden aspect-square w-full max-w-sm md:block">
        <Rosette size={380} rings={7} strokeWidth={0.45} className="absolute inset-0 h-full w-full text-note opacity-60" />
        <div className="absolute inset-0 grid place-items-center">
          <Seal text="SELF VERIFIED HUMAN" size={150} className="rounded-full bg-paper text-note">
            <span className="display text-4xl">✓</span>
          </Seal>
        </div>
      </div>
    </div>
  );
}

function Verify({ address, cfg }: { address: Address; cfg: AgentConfig }) {
  const [step, setStep] = useState<"intro" | "scan" | "done">("intro");
  const [session, setSession] = useState<string>();
  const [gh, setGh] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  const mock = cfg.providers.identity.startsWith("mock");

  async function start() {
    setBusy(true);
    try {
      const r = await post<{ sessionId: string; alreadyVerified: boolean }>("/api/verify/start", { address });
      if (r.alreadyVerified) return qc.invalidateQueries({ queryKey: ["me"] });
      setSession(r.sessionId);
      setStep("scan");
    } catch (e) {
      toast.push({ kind: "error", title: "Could not start verification", detail: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function complete() {
    setBusy(true);
    try {
      const r = await post<{ contributor: ContributorDTO; txHash: string }>("/api/verify/complete", { sessionId: session, address, githubHandle: gh });
      toast.push({ kind: "success", title: `Verified as ${r.contributor.selfAgentId}`, detail: r.txHash });
      setStep("done");
      await qc.invalidateQueries();
    } catch (e) {
      toast.push({ kind: "error", title: "Verification failed", detail: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const steps = [
    ["Verify with Self", "Scan with the Self app to prove you're a unique, real person. Zero-knowledge — nothing personal leaves your phone."],
    ["Link your payout address", `cNGN is delivered to ${shortAddr(address, 6)}, the wallet you're connected with.`],
    ["Get approved, get paid", "When a client approves your work, the agent delivers the exact Naira — atomically."],
  ];

  return (
    <div className="grid gap-12 lg:grid-cols-[1fr_440px]">
      <div className="pt-2">
        <div className="label">Contributor onboarding</div>
        <h1 className="display mt-3 text-[56px] sm:text-[68px]">Prove you're you. <em className="text-note">Once.</em></h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-2">
          Clients can only pay contributors with a verified Self identity. Talentify keeps the resulting ID and your payout
          address — never your passport data.
        </p>
        <ol className="mt-10 border-t-2 border-ink">
          {steps.map(([t, b], i) => (
            <li key={t} className="grid grid-cols-[56px_1fr] gap-4 border-b border-ink/15 py-5">
              <span className="display text-[44px] italic leading-none text-note">{["i", "ii", "iii"][i]}.</span>
              <div>
                <div className="display text-[24px] leading-tight">{t}</div>
                <div className="mt-1 text-sm text-muted">{b}</div>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <Card className="self-start">
        <CardHeader kicker={`Identity · ${cfg.providers.identity}`} title={step === "scan" ? "Complete verification" : "Start verification"} />
        <div className="space-y-5 p-5">
          {step === "intro" && (
            <>
              <div className="relative grid aspect-square place-items-center overflow-hidden border border-ink/15 bg-paper">
                <Rosette size={340} rings={6} strokeWidth={0.4} className="absolute h-full w-full text-note opacity-30" />
                <Seal text="SELF · ZERO KNOWLEDGE" size={140} className="rounded-full bg-paper text-note">
                  <span className="display text-4xl">✓</span>
                </Seal>
              </div>
              <Button className="w-full" size="lg" variant="sun" loading={busy} onClick={start}>Verify with Self</Button>
            </>
          )}
          {step === "scan" && (
            <>
              {mock ? (
                <div className="border-l-4 border-amber bg-amber-soft px-4 py-3 text-[13px] text-ink-2">
                  <b>Demo mode.</b> On mainnet this shows the Self QR code. Here we simulate a successful scan.
                </div>
              ) : (
                <div className="grid aspect-square place-items-center border border-ink/15 bg-paper text-sm text-muted">Self QR</div>
              )}
              <Input label="GitHub handle — optional, shown to clients" value={gh} onChange={(e) => setGh(e.target.value)} placeholder="your-handle" />
              <Button className="w-full" size="lg" variant="sun" loading={busy} onClick={complete}>
                {mock ? "Simulate successful Self scan" : "I've scanned the code"}
              </Button>
            </>
          )}
          {step === "done" && <div className="display py-8 text-center text-2xl text-note">Verified ✓ — opening your passbook…</div>}
        </div>
      </Card>
    </div>
  );
}

function Profile({ me, cfg }: { me: ContributorDTO; cfg: AgentConfig }) {
  const rows = useContributions({ contributor: me.payoutAddress }).data ?? [];
  const bal = useReadContract({ address: cfg.cngn, abi: erc20Abi, functionName: "balanceOf", args: [me.payoutAddress], query: { refetchInterval: 4000 } });
  const paid = rows.filter((r) => r.status === "paid");
  const upcoming = rows.filter((r) => r.status === "pending" || r.status === "approved");
  const total = paid.reduce((s, r) => s + BigInt(r.amountCngn), 0n);
  const incoming = upcoming.reduce((s, r) => s + BigInt(r.amountCngn), 0n);

  return (
    <div className="space-y-10">
      {/* passbook */}
      <div className="relative overflow-hidden bg-note text-paper shadow-[var(--shadow-note)]">
        <GuillocheBand className="absolute inset-0 h-full w-full text-sun" lines={20} opacity={0.14} />
        <div className="pointer-events-none absolute inset-2.5 border border-sun/40" />
        <div className="relative px-8 pb-7 pt-6">
          <Microprint text="TALENTIFY CONTRIBUTOR PASSBOOK · SELF VERIFIED · " className="text-[5.5px] text-sun/55" />
          <div className="mt-5 grid items-center gap-8 md:grid-cols-[auto_1fr_auto]">
            <Seal text={me.status === "suspended" ? "SUSPENDED" : "SELF VERIFIED"} size={108} className="text-sun">
              <span className="display text-3xl text-paper">✓</span>
            </Seal>
            <div className="min-w-0">
              <div className="label !text-sun/80">Contributor passbook</div>
              <h1 className="display mt-1 truncate text-[48px] italic leading-none">{me.githubHandle ? `@${me.githubHandle}` : "Verified contributor"}</h1>
              <div className="num mt-2 text-[12.5px] text-paper/60">
                {me.selfAgentId} · since {new Date(me.verifiedAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
              </div>
            </div>
            <div className="border border-sun/50 bg-ink/25 px-5 py-3 text-right">
              <div className="label !text-sun/80">cNGN balance</div>
              <div className="display mt-1 text-[44px] leading-none text-sun">{bal.data !== undefined ? fmtCngn(bal.data as bigint) : "—"}</div>
              <Addr value={me.payoutAddress} n={6} className="mt-1 text-paper/65" />
            </div>
          </div>
          <div className="mt-7 grid grid-cols-3 border-t border-sun/30">
            {[["Earned to date", fmtCngn(total)], ["On the way", fmtCngn(incoming)], ["Payouts received", String(paid.length)]].map(([k, v], i) => (
              <div key={k} className={`pt-4 ${i ? "border-l border-sun/30 pl-6" : ""}`}>
                <div className="label !text-paper/50">{k}</div>
                <div className="num mt-1 text-[22px] font-medium">{v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Card>
        <CardHeader kicker="Entries" title="Your work & payouts" />
        {rows.length === 0 ? (
          <div className="p-5"><Empty title="No entries yet" body="When a client records your work it appears here — then lands in your wallet as cNGN." /></div>
        ) : (
          <ul>
            {rows.map((r) => (
              <li key={r.id} className="grid grid-cols-[1fr_auto] items-center gap-6 border-b border-ink/10 px-5 py-4 last:border-b-0">
                <div className="min-w-0">
                  <div className="display truncate text-[21px] leading-tight">{r.description ?? "Contribution"}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                    <span>from <Addr value={r.client} /></span>
                    <span>{timeAgo(r.paidAt || r.createdAt)}</span>
                    {r.status === "paid" && <Link href={`/receipt/${r.id}`} className="font-semibold text-ink underline underline-offset-4">Receipt</Link>}
                  </div>
                </div>
                <div className="flex items-center gap-5">
                  <StatusBadge status={r.status} settling={r.status === "approved"} />
                  <div className="w-32 text-right">
                    <div className="num text-[16px] font-semibold">{fmtCngn(r.amountCngn)}</div>
                    {r.status === "paid" && <div className="num text-[11px] text-muted">{fmtUsdt(r.usdtPaid)} converted</div>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
