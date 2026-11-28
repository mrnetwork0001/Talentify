"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useConnection, useReadContract } from "wagmi";
import { erc20Abi, maxUint256, parseUnits, type Address, type Hex } from "viem";
import {
  fmtCngn,
  fmtUsdt,
  mockErc20Abi,
  talentifyRegistryAbi,
  type ContributionDTO,
  type ContributionStatus,
} from "@talentify/shared";
import { post, useAgentConfig, useContributions, useContributors, usePendingHeld, useQuote, useSession, type AgentConfig } from "@/lib/api";
import { useTx } from "@/lib/tx";
import { IS_LOCAL } from "@/lib/wagmi";
import { ConnectButton } from "@/components/header";
import { PayoutNote } from "@/components/payout-note";
import { useToast } from "@/components/toast";
import { Addr, Button, Card, CardHeader, Empty, Input, Meter, Select, StatusBadge, cx, timeAgo } from "@/components/ui";

export function ClientDashboard() {
  const { address, isConnected } = useConnection();
  const cfg = useAgentConfig();

  if (!isConnected || !address) {
    return (
      <Shell>
        <div className="grid items-center gap-12 py-10 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div>
            <div className="label">For clients &amp; DAOs</div>
            <h1 className="display mt-3 text-[56px] sm:text-[72px]">The client desk. <em className="text-note">Fund once, approve work.</em></h1>
            <p className="mt-5 max-w-md text-[16px] leading-relaxed text-ink-2">
              Connect the wallet that holds your USD₮ budget. You grant Talentify a capped, revocable session. It never holds
              your keys.
            </p>
            <div className="mt-8"><ConnectButton size="lg" /></div>
            {IS_LOCAL && <p className="mt-4 text-xs text-muted">Local demo: pick <b>Demo client · Lagos DAO</b>.</p>}
          </div>
          <div className="hidden md:block"><PayoutNote className="aspect-[1.95/1] w-full -rotate-[1.5deg]" /></div>
        </div>
      </Shell>
    );
  }
  if (cfg.isError) return <Shell><AgentDown /></Shell>;
  if (!cfg.data) return <Shell><div className="py-20 text-center text-muted">Loading…</div></Shell>;
  return <Dashboard client={address} cfg={cfg.data} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-[calc(50vw+36rem)] px-5 py-10">{children}</div>;
}

export function AgentDown() {
  return <Empty title="Talentify agent is offline" body={<>Start it with <code className="num">pnpm agent</code> and refresh.</>} />;
}

function Dashboard({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const contributions = useContributions({ client });
  const rows = contributions.data ?? [];
  const counts = useMemo(() => {
    const c: Record<ContributionStatus, number> = { none: 0, pending: 0, approved: 0, paid: 0, rejected: 0 };
    rows.forEach((r) => c[r.status]++);
    return c;
  }, [rows]);
  const paidTotal = rows.filter((r) => r.status === "paid").reduce((s, r) => s + BigInt(r.amountCngn), 0n);

  return (
    <Shell>
      <div className="flex items-center justify-between border-b border-ink pb-2">
        <span className="label !text-ink">The client desk</span>
        <span className="label"><Addr value={client} n={6} /></span>
      </div>
      <div className="mt-8 flex flex-wrap items-end justify-between gap-8">
        <div>
          <h1 className="display text-[52px] sm:text-[64px]">Pay your <em className="text-note">contributors.</em></h1>
          <div className="mt-3 text-sm text-muted">{counts.paid} settled · {fmtCngn(paidTotal)} delivered to date</div>
        </div>
        <div className="flex divide-x divide-ink/15 border-y-2 border-ink">
          {(["pending", "approved", "paid", "rejected"] as const).map((s) => (
            <div key={s} className="px-6 py-3 text-center">
              <div className="num text-[30px] font-medium leading-none">{counts[s]}</div>
              <div className="label mt-1.5">{s}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[400px_1fr]">
        <div className="space-y-8">
          <SessionCard client={client} cfg={cfg} />
          <NewContribution client={client} cfg={cfg} />
          <AutoApprove client={client} cfg={cfg} />
        </div>
        <ContributionsTable rows={rows} loading={contributions.isLoading} cfg={cfg} client={client} />
      </div>
    </Shell>
  );
}

// ───────────────────────────────────────────────────────── session

function SessionCard({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const session = useSession(client);
  const { run, busy } = useTx(cfg.attributionTag);
  const s = session.data;
  const [cap, setCap] = useState("500");
  const [period, setPeriod] = useState("604800");
  const [days, setDays] = useState("30");
  const [editing, setEditing] = useState(false);
  const usdt = (v: string) => parseUnits(v || "0", cfg.decimals.usdt);
  const hasGrant = !!s && s.expiresAt > 0;

  const create = () =>
    cfg.agent &&
    run(
      "Create session",
      [
        { address: cfg.usdt, abi: erc20Abi, functionName: "approve", args: [cfg.registry, maxUint256] },
        {
          address: cfg.registry,
          abi: talentifyRegistryAbi,
          functionName: "grantOperator",
          args: [cfg.agent, usdt(cap), BigInt(period), BigInt(Math.floor(Date.now() / 1000) + Number(days) * 86400)],
        },
        { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setApprover", args: [cfg.agent, true] },
      ],
      { success: `Session live: ${fmtUsdt(usdt(cap))} cap` },
    ).then(() => setEditing(false));

  const revoke = () =>
    cfg.agent &&
    run("Revoke session", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "revokeOperator", args: [cfg.agent] }], {
      success: "Session revoked — the agent can no longer spend",
    });

  const mint = () =>
    run("Mint test USD₮", [{ address: cfg.usdt, abi: mockErc20Abi, functionName: "mint", args: [client, usdt("1000")] }], {
      success: "Minted 1,000 test USD₮",
    });

  const spent = s ? BigInt(s.capUsdt) - BigInt(s.remainingUsdt) : 0n;

  return (
    <Card>
      <CardHeader
        kicker={`Agent session · ${s?.provider ?? cfg.providers.session}`}
        title="Budget & guardrails"
        right={s && <SessionPill active={s.active} hasGrant={hasGrant} />}
      />
      <div className="p-5">
        {hasGrant && s && !editing ? (
          <>
            <div className="flex items-baseline justify-between">
              <div className="display text-[52px] leading-none">{fmtUsdt(s.remainingUsdt)}</div>
              <div className="text-xs text-muted">of {fmtUsdt(s.capUsdt)} {s.periodSeconds ? `/ ${periodLabel(s.periodSeconds)}` : "total"}</div>
            </div>
            <div className="mt-3"><Meter value={BigInt(s.remainingUsdt)} max={BigInt(s.capUsdt)} /></div>
            <dl className="mt-4 grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-muted">Spent this period</dt><dd className="num text-right">{fmtUsdt(spent)}</dd>
              {s.resetsAt > 0 && (<><dt className="text-muted">Resets</dt><dd className="text-right">{new Date(s.resetsAt * 1000).toLocaleDateString()}</dd></>)}
              <dt className="text-muted">Expires</dt><dd className="text-right">{new Date(s.expiresAt * 1000).toLocaleDateString()}</dd>
              <dt className="text-muted">Wallet USD₮</dt><dd className="num text-right">{fmtUsdt(s.balanceUsdt)}</dd>
              <dt className="text-muted">Agent</dt><dd className="text-right"><Addr value={cfg.agent} /></dd>
            </dl>
            {s.reasons.length > 0 && (
              <ul className="mt-4 space-y-1 border-l-4 border-amber bg-amber-soft px-3 py-2 text-xs text-ink-2">
                {s.reasons.map((r) => <li key={r}>• {r}</li>)}
              </ul>
            )}
            <div className="mt-5 flex gap-2">
              <Button variant="danger" size="sm" loading={busy === "Revoke session"} onClick={revoke}>Revoke now</Button>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Change cap</Button>
              {IS_LOCAL && <Button variant="ghost" size="sm" loading={busy === "Mint test USD₮"} onClick={mint}>+1,000 test USD₮</Button>}
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              Let the Talentify agent settle approved contributions from your USD₮ — up to a hard cap, until it expires. Enforced on-chain.
            </p>
            <Input label="Spend cap" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^\d.]/g, ""))} suffix="USD₮" inputMode="decimal" />
            <div className="grid grid-cols-2 gap-3">
              <Select label="Cap resets" value={period} onChange={(e) => setPeriod(e.target.value)}>
                <option value="86400">Daily</option>
                <option value="604800">Weekly</option>
                <option value="0">Never (total)</option>
              </Select>
              <Input label="Expires in" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} suffix="days" />
            </div>
            <div className="border-l-2 border-ink/30 pl-3 text-xs text-muted">
              Signs 3 transactions: approve USD₮ → grant capped session → let agent record & approve work.
            </div>
            <div className="flex gap-2">
              <Button className="flex-1" loading={busy === "Create session"} onClick={create} disabled={!cfg.agent || !Number(cap)}>
                {hasGrant ? "Update session" : "Create session"}
              </Button>
              {editing && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
            {IS_LOCAL && s && BigInt(s.balanceUsdt) === 0n && (
              <Button variant="outline" size="sm" loading={busy === "Mint test USD₮"} onClick={mint}>Mint 1,000 test USD₮</Button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

function SessionPill({ active, hasGrant }: { active: boolean; hasGrant: boolean }) {
  const label = active ? "Active" : hasGrant ? "Expired" : "None";
  return (
    <span className={cx("stamp px-2 py-0.5 text-[10px]", active ? "text-brand-2" : "text-muted")} style={{ transform: "rotate(-3deg)" }}>
      {label}
    </span>
  );
}

const periodLabel = (s: number) => (s === 86400 ? "day" : s === 604800 ? "week" : `${Math.round(s / 86400)}d`);

// ───────────────────────────────────────────────────────── new contribution

function NewContribution({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const contributors = useContributors();
  const active = (contributors.data ?? []).filter((c) => c.status === "active");
  const [who, setWho] = useState("");
  const [amount, setAmount] = useState("");
  const [desc, setDesc] = useState("");
  const [approveNow, setApproveNow] = useState(true);
  const { run, busy } = useTx(cfg.attributionTag);
  const toast = useToast();
  const units = useMemo(() => {
    try { return amount ? parseUnits(amount, cfg.decimals.cngn) : undefined; } catch { return undefined; }
  }, [amount, cfg.decimals.cngn]);
  const quote = useQuote(units);
  const key = (who || active[0]?.key) as Hex | undefined;

  async function submit() {
    if (!key || !units || !desc.trim()) return;
    let hash: Hex;
    try {
      hash = (await post<{ hash: Hex }>("/api/descriptions", { text: desc })).hash;
    } catch (e) {
      toast.push({ kind: "error", title: "Could not save description", detail: (e as Error).message });
      return;
    }
    const hashes = await run(
      "Record contribution",
      [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "createContribution", args: [client, key, units, hash] }],
      { success: approveNow ? "Recorded — approving next" : "Contribution recorded as pending" },
    );
    if (!hashes) return;
    if (approveNow) {
      // find the new id: newest contribution by this client with this description hash
      const rows = await fetchNewest(client, hash);
      if (rows) {
        await run("Approve contribution", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "approveContribution", args: [rows] }], {
          success: cfg.autopay ? "Approved — the agent is settling it now" : "Approved",
        });
      }
    }
    setAmount("");
    setDesc("");
  }

  return (
    <Card>
      <CardHeader kicker="New entry" title="Record a contribution" />
      <div className="space-y-4 p-5">
        {active.length === 0 ? (
          <Empty title="No verified contributors yet" body={<>Share <Link className="underline" href="/contributor">/contributor</Link> — they verify with Self and appear here.</>} />
        ) : (
          <>
            <Select label="Verified contributor" value={key} onChange={(e) => setWho(e.target.value)}>
              {active.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.githubHandle ? `@${c.githubHandle}` : c.selfAgentId} — {c.payoutAddress.slice(0, 8)}…
                </option>
              ))}
            </Select>
            <Input label="They receive" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} suffix="cNGN" placeholder="50000" inputMode="decimal" />
            <Input label="What was the work?" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Fixed wallet reconnect bug (#42)" maxLength={500} />
            {units && (
              <div className="border border-dashed border-ink/30 bg-paper px-4 py-3 text-[13px]">
                {quote.data ? (
                  <div className="space-y-1">
                    <Row k="Estimated cost" v={fmtUsdt(quote.data.amountInUsdt)} strong />
                    <Row k="Rate" v={`₦${quote.data.rate.toFixed(2)} / $1`} />
                    <Row k="FX fee" v={fmtUsdt(quote.data.feeUsdt)} />
                    <Row k={`Max with ${quote.data.slippageBps / 100}% slippage`} v={fmtUsdt(quote.data.maxAmountInUsdt)} />
                    <div className="pt-1 text-muted">via {quote.data.provider}</div>
                  </div>
                ) : quote.isError ? (
                  <span className="text-rose">{(quote.error as Error).message}</span>
                ) : (
                  <span className="text-muted">Quoting…</span>
                )}
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" />
              Approve immediately
            </label>
            <Button className="w-full" loading={busy === "Record contribution" || busy === "Approve contribution"} disabled={!units || !desc.trim()} onClick={submit}>
              {approveNow ? "Record & approve" : "Record as pending"}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

async function fetchNewest(client: Address, descHash: Hex): Promise<Hex | undefined> {
  const { api } = await import("@/lib/api");
  const rows = await api<ContributionDTO[]>(`/api/contributions?client=${client}&status=pending`);
  return rows.find((r) => r.descriptionHash === descHash)?.id;
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{k}</span>
      <span className={cx("num", strong && "font-semibold text-ink")}>{v}</span>
    </div>
  );
}

// ───────────────────────────────────────────────────────── auto-approve

function AutoApprove({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const current = useReadContract({ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "autoApproveThreshold", args: [client] });
  const [v, setV] = useState("");
  const { run, busy } = useTx(cfg.attributionTag);
  const cur = current.data as bigint | undefined;

  return (
    <Card>
      <CardHeader kicker="Optional" title="Auto-approve small tasks" />
      <div className="space-y-3 p-5">
        <p className="text-sm text-muted">
          Contributions at or under this amount are approved the moment they're recorded.
          {cur !== undefined && <> Currently: <b className="text-ink">{cur === 0n ? "off" : fmtCngn(cur)}</b>.</>}
        </p>
        <div className="flex gap-2">
          <Input className="flex-1" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ""))} suffix="cNGN" placeholder="10000 (0 = off)" />
          <Button
            variant="outline"
            loading={busy === "Set threshold"}
            disabled={v === ""}
            onClick={() =>
              run("Set threshold", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setAutoApproveThreshold", args: [parseUnits(v || "0", cfg.decimals.cngn)] }]).then(() => {
                setV("");
                current.refetch();
              })
            }
          >
            Save
          </Button>
        </div>
      </div>
    </Card>
  );
}

// ───────────────────────────────────────────────────────── table

function ContributionsTable({ rows, loading, cfg, client }: { rows: ContributionDTO[]; loading: boolean; cfg: AgentConfig; client: Address }) {
  const [filter, setFilter] = useState<"all" | ContributionStatus>("all");
  const { run, busy } = useTx(cfg.attributionTag);
  const toast = useToast();
  const held = usePendingHeld();
  const [paying, setPaying] = useState<string | null>(null);
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);

  async function payNow(id: Hex) {
    setPaying(id);
    try {
      const r = await post<{ amountCngn: string; txHash: Hex }>(`/api/payouts/${id}/execute`, {});
      toast.push({ kind: "success", title: `Paid ${fmtCngn(r.amountCngn)}`, detail: r.txHash });
    } catch (e) {
      toast.push({ kind: "error", title: "Payout held", detail: (e as Error).message });
    } finally {
      setPaying(null);
    }
  }

  const call = (fn: "approveContribution" | "rejectContribution", id: Hex) =>
    run(fn === "approveContribution" ? "Approve" : "Reject", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: fn, args: [id] }]);

  return (
    <Card className="self-start overflow-hidden">
      <CardHeader
        kicker="On-chain records"
        title="Contributions"
        right={
          <div className="flex gap-4">
            {(["all", "pending", "approved", "paid", "rejected"] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={cx("label border-b-2 pb-0.5 !text-[10.5px]", filter === f ? "border-ink !text-ink" : "border-transparent hover:!text-ink")}>
                {f}
              </button>
            ))}
          </div>
        }
      />
      {loading ? (
        <div className="p-10 text-center text-sm text-muted">Loading…</div>
      ) : shown.length === 0 ? (
        <div className="p-5"><Empty title="Nothing here yet" body="Record a contribution to get started." /></div>
      ) : (
        <ul>
          {shown.map((r) => {
            const h = held.data?.held[r.id];
            const settling = r.status === "approved" && cfg.autopay && !h;
            return (
              <li key={r.id} className="grid grid-cols-[1fr_auto] gap-4 border-b border-ink/10 px-5 py-4 transition last:border-b-0 hover:bg-paper/50">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={r.status} settling={settling} />
                    <span className="display truncate text-[20px] leading-tight">{r.description ?? <span className="num text-muted">{r.descriptionHash.slice(0, 18)}…</span>}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span>{r.contributor?.githubHandle ? `@${r.contributor.githubHandle}` : r.contributor?.selfAgentId}</span>
                    <span>→ <Addr value={r.contributor?.payoutAddress} /></span>
                    <span>{timeAgo(r.createdAt)}</span>
                    {r.payoutTx && <Link href={`/receipt/${r.id}`} className="font-semibold text-brand hover:underline">Receipt</Link>}
                  </div>
                  {h && <div className="mt-2 border-l-4 border-amber bg-amber-soft px-2.5 py-1.5 text-xs text-ink-2">Held: {h.reason}</div>}
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="text-right">
                    <div className="num text-[15px] font-semibold">{fmtCngn(r.amountCngn)}</div>
                    {r.status === "paid" && <div className="num text-[11px] text-muted">{fmtUsdt(r.usdtPaid)}</div>}
                  </div>
                  {r.client.toLowerCase() === client.toLowerCase() && (
                    <div className="flex gap-1.5">
                      {r.status === "pending" && (
                        <>
                          <Button size="sm" loading={busy === "Approve"} onClick={() => call("approveContribution", r.id)}>Approve</Button>
                          <Button size="sm" variant="ghost" onClick={() => call("rejectContribution", r.id)}>Reject</Button>
                        </>
                      )}
                      {r.status === "approved" && (
                        <>
                          <Button size="sm" variant="sun" loading={paying === r.id} onClick={() => payNow(r.id)}>Pay now</Button>
                          <Button size="sm" variant="ghost" onClick={() => call("rejectContribution", r.id)}>Reject</Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="border-t border-ink/15 bg-paper/50 px-5 py-3 text-xs text-muted">
        {cfg.autopay ? "Autopilot on — the agent settles approved contributions within seconds." : "Autopilot off — use Pay now."} Max slippage {cfg.maxSlippageBps / 100}%.
      </div>
    </Card>
  );
}
