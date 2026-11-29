"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useConfig, useConnection, useReadContract } from "wagmi";
import { readContract, signMessage } from "wagmi/actions";
import { erc20Abi, parseUnits, zeroHash, type Address, type Hex } from "viem";
import {
  fmtUsdt,
  mockAgentWalletAbi,
  mockAgentWalletFactoryAbi,
  mockErc20Abi,
  shortAddr,
  talentifyRegistryAbi,
  type ContributionDTO,
  type ContributionStatus,
  type SessionDTO,
} from "@talentify/shared";
import {
  fmtAmount,
  messageFor,
  post,
  tokenOf,
  useAgentConfig,
  useClaims,
  useContributions,
  useContributors,
  usePendingHeld,
  useQuote,
  useRepos,
  useHydrated,
  useSession,
  type AgentConfig,
} from "@/lib/api";
import { useTx } from "@/lib/tx";
import { IS_LOCAL } from "@/lib/wagmi";
import { ConnectButton } from "@/components/header";
import { PayoutNote } from "@/components/payout-note";
import { useToast } from "@/components/toast";
import { Addr, Button, Card, CardHeader, Empty, Input, Meter, Select, StatusBadge, cx, timeAgo } from "@/components/ui";
import { GuillocheBand, Stamp } from "@/components/ornaments";
import { personaOf } from "@/components/connect-modal";

/** Every /client page: the connect hero when signed out, then the page with the client's address and config. */
function ClientGate({ render }: { render: (client: Address, cfg: AgentConfig) => ReactNode }) {
  const { address, isConnected } = useConnection();
  const cfg = useAgentConfig();
  const hydrated = useHydrated();

  if (!hydrated) return <div className="py-20 text-center text-muted">Loading…</div>;
  if (!isConnected || !address) {
    return (
      <div className="grid items-center gap-12 py-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:py-10">
        <div>
          <div className="label">For clients &amp; DAOs</div>
          <h1 className="display mt-3 text-[46px] leading-[0.98] sm:text-[72px]">The client desk. <em className="text-note">Fund once, approve work.</em></h1>
          <p className="mt-5 max-w-md text-[16px] leading-relaxed text-ink-2">
            Your USD₮ sits in your own agent wallet. Talentify acts on it only through a session key you grant (capped,
            allowlisted, expiring, revocable in one transaction) and pays each contributor in their local stablecoin.
          </p>
          <div className="mt-8"><ConnectButton size="lg" /></div>
          {IS_LOCAL && <p className="mt-4 text-xs text-muted">Local demo: pick <b>Demo client · Lagos DAO</b>.</p>}
        </div>
        <div className="hidden md:block"><PayoutNote className="aspect-[1.95/1] w-full -rotate-[1.5deg]" /></div>
      </div>
    );
  }
  if (cfg.isError) return <AgentDown />;
  if (!cfg.data) return <div className="py-20 text-center text-muted">Loading…</div>;
  return <>{render(address, cfg.data)}</>;
}

export function AgentDown() {
  return <Empty title="Talentify agent is offline" body={<>Start it with <code className="num">pnpm agent</code> and refresh.</>} />;
}

/** Page masthead shared by the app pages. */
export function PageHead({ kicker, title, sub, right }: { kicker: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-8 max-md:mb-6">
      <div className="flex items-center justify-between gap-4 border-b border-ink pb-2">
        <span className="label !text-ink">{kicker}</span>
        {right}
      </div>
      <h1 className="display mt-6 text-[44px] leading-[1] sm:text-[56px] max-md:mt-4">{title}</h1>
      {sub && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-2">{sub}</p>}
    </div>
  );
}

const linkBtn = "inline-flex h-11 items-center justify-center px-5 text-sm font-semibold transition-colors";

// ───────────────────────────────────────────────────────── pages

export function OverviewPage() {
  return <ClientGate render={(client, cfg) => <Overview client={client} cfg={cfg} />} />;
}

export function ContributionsPage() {
  return (
    <ClientGate
      render={(client, cfg) => (
        <>
          <PageHead
            kicker="Pay · contributions"
            title={<>Approve the work, <em className="text-note">pay in one go.</em></>}
            sub="Everything recorded for your desk: by hand, from merged bounty PRs, payroll and agent claims. Tick several approved rows to settle them in a single transaction."
            right={<Link href="/client/new" className="label !text-ink underline underline-offset-4">Record work</Link>}
          />
          <ContributionsList client={client} cfg={cfg} />
        </>
      )}
    />
  );
}

export function NewPage() {
  return (
    <ClientGate
      render={(client, cfg) => (
        <>
          <PageHead kicker="Pay · record work" title={<>Record a <em className="text-note">contribution.</em></>} sub="Pick a verified contributor, enter what they receive in their own currency, and see the live Textile quote in USD₮ before you sign." />
          <div className="grid gap-8 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
            <NewContribution client={client} cfg={cfg} />
            <Aside
              title="What happens next"
              points={[
                ["Recorded on-chain", "The contribution is written to the registry under your desk, with a hash of the description."],
                ["Approved", "Approve now or later. Only approved work can ever be paid."],
                ["Settled by the agent", "Your agent wallet swaps exactly the USD₮ needed on Textile and pays the contributor, in one transaction."],
              ]}
            />
          </div>
        </>
      )}
    />
  );
}

export function PayrollPage() {
  return (
    <ClientGate
      render={(client) => (
        <>
          <PageHead kicker="Pay · payroll" title={<>Pay everyone <em className="text-note">at once.</em></>} sub="Paste one line per person. Talentify takes one Textile quote per currency and settles the whole run in one signed transaction." />
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
            <PayrollCsvCard client={client} />
            <Aside
              title="Each line"
              points={[
                ["Recipient", "@github handle, wallet address or Self Agent ID of a verified contributor."],
                ["Amount", "In their currency (20000), or in dollars with a $ ($12)."],
                ["Description", "What the payment is for. It appears on their receipt."],
              ]}
            />
          </div>
        </>
      )}
    />
  );
}

export function GithubPage() {
  return (
    <ClientGate
      render={(client, cfg) => (
        <>
          <PageHead kicker="Automate · GitHub" title={<>Pay when the <em className="text-note">PR merges.</em></>} sub="Connect a repo and label pull requests with a bounty. On merge the agent records the work, checks the author, and pays them." />
          <div className="max-w-2xl"><GithubCard client={client} cfg={cfg} /></div>
        </>
      )}
    />
  );
}

export function ClaimsPage() {
  return (
    <ClientGate
      render={(client, cfg) => (
        <>
          <PageHead kicker="Automate · agent claims" title={<>Let verified agents <em className="text-note">send you work.</em></>} sub="Contributors' AI agents can submit work over x402. Only agents bound to a real, verified human get through, and every claim waits for your approval." />
          <div className="max-w-2xl"><ClaimsCard client={client} cfg={cfg} /></div>
        </>
      )}
    />
  );
}

export function WalletPage() {
  return (
    <ClientGate
      render={(client, cfg) => (
        <>
          <PageHead kicker="Budget · agent wallet" title={<>Your money, <em className="text-note">your limits.</em></>} sub="Funds stay in a wallet you own. The agent can only spend through the session you grant here, and you can revoke it in one transaction." />
          <div className="grid gap-8 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
            <AgentWalletCard client={client} cfg={cfg} />
            <Aside
              title="The session guardrails"
              points={[
                ["Weekly cap", "The most the agent can spend in a week, counted on-chain by the wallet."],
                ["Allowlist", "Exactly the contracts a payout touches: USD₮, the Textile reactor, the payout tokens, the registry and ERC-8004 reputation."],
                ["Expiry", "The session ends on its own; renew it when you want to keep paying."],
                ["Revoke", "One transaction from your key stops the agent immediately."],
              ]}
            />
          </div>
        </>
      )}
    />
  );
}

function Aside({ title, points }: { title: string; points: [string, string][] }) {
  return (
    <aside className="border-t-2 border-ink pt-4 lg:mt-0">
      <div className="label !text-ink">{title}</div>
      <ol className="mt-3 divide-y divide-ink/10">
        {points.map(([k, v], i) => (
          <li key={k} className="grid grid-cols-[2rem_1fr] gap-2 py-3.5">
            <span className="display text-[22px] leading-none text-note">{["i", "ii", "iii", "iv", "v"][i]}</span>
            <span>
              <span className="block font-semibold">{k}</span>
              <span className="mt-0.5 block text-[13.5px] leading-relaxed text-muted">{v}</span>
            </span>
          </li>
        ))}
      </ol>
    </aside>
  );
}

// ───────────────────────────────────────────────────────── overview

type Action = { tone: "alarm" | "go" | "done"; kicker: string; title: string; body: string; href: string; cta: string; secondary?: { href: string; label: string } };

function Overview({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const contributions = useContributions({ client });
  const rows = contributions.data ?? [];
  const session = useSession(client).data;
  const held = usePendingHeld().data?.held ?? {};
  const counts = useMemo(() => {
    const c: Record<ContributionStatus, number> = { none: 0, pending: 0, approved: 0, paid: 0, rejected: 0 };
    rows.forEach((r) => c[r.status]++);
    return c;
  }, [rows]);
  const converted = rows.filter((r) => r.status === "paid").reduce((s, r) => s + BigInt(r.usdtIn), 0n);
  const stuck = rows.filter((r) => held[r.id]);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning." : hour < 18 ? "Good afternoon." : "Good evening.";
  const persona = personaOf(client);

  // one action, chosen by a priority ladder: the first rung that applies wins
  const action: Action | null = contributions.isLoading || !session
    ? null
    : !session.wallet || !session.active
      ? { tone: "alarm", kicker: "Before anything else", title: session.wallet ? "Renew your agent session" : "Set up your agent wallet", body: session.wallet ? "The session has expired or was revoked, so approved work cannot be paid." : "Fund it and grant Talentify a capped weekly session. Nothing can be paid until then.", href: "/client/wallet", cta: session.wallet ? "Renew the session" : "Set up the wallet" }
      : stuck.length
        ? { tone: "alarm", kicker: "Needs you", title: `${stuck.length} payout${stuck.length > 1 ? "s" : ""} held`, body: held[stuck[0].id].reason, href: "/client/contributions?status=approved", cta: "See what's held" }
        : counts.pending
          ? { tone: "go", kicker: "Waiting for you", title: `${counts.pending} contribution${counts.pending > 1 ? "s" : ""} to approve`, body: "Approve and the agent pays each one in their own currency within seconds.", href: "/client/contributions?status=pending", cta: "Review and approve", secondary: { href: "/client/new", label: "Record work" } }
          : counts.approved && !cfg.autopay
            ? { tone: "go", kicker: "Ready to pay", title: `${counts.approved} approved, not yet paid`, body: "Select them and settle in one transaction.", href: "/client/contributions?status=approved", cta: "Pay approved work" }
            : rows.length === 0
              ? { tone: "go", kicker: "First step", title: "Record your first contribution", body: "Pick a verified contributor and the amount in their currency. Or connect a GitHub repo and pay on merge.", href: "/client/new", cta: "Record work", secondary: { href: "/client/github", label: "Connect GitHub" } }
              : { tone: "done", kicker: "All clear", title: "Everything is settled", body: `${counts.paid} paid, nothing waiting on you.`, href: "/client/new", cta: "Record more work", secondary: { href: "/client/payroll", label: "Run payroll" } };

  return (
    <>
      <div className="flex items-center justify-between gap-4 border-b border-ink pb-2">
        <span className="label !text-ink">The client desk</span>
        <span className="label"><Addr value={client} n={6} /></span>
      </div>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6 max-md:mt-4">
        <div>
          <div className="label">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</div>
          <h1 className="display mt-2 text-[44px] leading-[1] sm:text-[56px]">{greeting} <em className="text-note">{persona?.short ?? "Welcome back"}.</em></h1>
          <div className="mt-3 text-sm text-muted">{counts.paid} settled · {fmtUsdt(converted)} converted on Textile FX</div>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] max-md:mt-6 max-md:gap-6">
        <div className="min-w-0 space-y-8 max-md:space-y-6">
          {action ? <ActionCard a={action} /> : <div className="h-[212px] animate-pulse bg-ink/[0.05]" />}
          <RecentWork rows={rows} />
        </div>
        <div className="min-w-0 space-y-8 max-md:space-y-6">
          <div className="grid grid-cols-4 divide-x divide-ink/15 border-y-2 border-ink">
            {(["pending", "approved", "paid", "rejected"] as const).map((s) => (
              <Link key={s} href={`/client/contributions?status=${s}`} className="tap px-2 py-3 text-center hover:bg-ink/[0.04]">
                <div className="num text-[28px] font-medium leading-none">{counts[s]}</div>
                <div className="label mt-1.5 !text-[10px]">{s}</div>
              </Link>
            ))}
          </div>
          <BudgetSummary session={session} />
          <div className="grid grid-cols-2 gap-px border border-ink/15 bg-ink/15">
            {[
              ["/client/new", "Record work", "One contribution, live quote"],
              ["/client/payroll", "Payroll run", "Everyone in one transaction"],
              ["/client/github", "GitHub bounties", "Pay when a PR merges"],
              ["/client/claims", "Agent claims", "Verified agents send work"],
            ].map(([href, t, d]) => (
              <Link key={href} href={href} className="tap block bg-surface px-4 py-4 transition-colors hover:bg-paper">
                <div className="font-semibold">{t}</div>
                <div className="mt-0.5 text-[12.5px] text-muted">{d}</div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function ActionCard({ a }: { a: Action }) {
  const done = a.tone === "done";
  return (
    <div className={cx("relative overflow-hidden p-7 max-md:p-5", done ? "border border-brand/30 bg-brand-soft/60 text-ink" : "bg-note text-paper")}>
      {!done && <GuillocheBand className="flow absolute inset-0 h-full w-full text-sun" lines={14} opacity={0.14} />}
      {!done && <div className="pointer-events-none absolute inset-2.5 border border-sun/40" />}
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <span className={cx("label", done ? "!text-note" : "!text-sun")}>{a.kicker}</span>
          {a.tone === "alarm" && <Stamp tone="red" rotate={-4} className="bg-paper text-[9.5px]">Action needed</Stamp>}
        </div>
        <h2 className="display mt-3 text-[38px] leading-[1.02] max-md:text-[32px]">{a.title}</h2>
        <p className={cx("mt-2 max-w-md text-[14.5px] leading-relaxed", done ? "text-ink-2" : "text-paper/75")}>{a.body}</p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link href={a.href} className={cx(linkBtn, "min-h-[46px]", done ? "bg-ink text-paper hover:bg-ink-2" : "bg-sun text-ink hover:bg-paper")}>{a.cta}</Link>
          {a.secondary && (
            <Link href={a.secondary.href} className={cx(linkBtn, "border", done ? "border-ink/40 hover:bg-ink hover:text-paper" : "border-paper/40 hover:bg-paper/10")}>
              {a.secondary.label}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function RecentWork({ rows }: { rows: ContributionDTO[] }) {
  return (
    <section>
      <div className="flex items-baseline justify-between border-b border-ink/20 pb-2">
        <h2 className="label !text-ink">Recent work</h2>
        <Link href="/client/contributions" className="label underline underline-offset-4 hover:!text-ink">See all</Link>
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-sm text-muted">Nothing recorded yet.</p>
      ) : (
        <ul>
          {rows.slice(0, 5).map((r) => (
            <li key={r.id}>
              <Link href={r.payoutTx ? `/receipt/${r.id}` : `/client/contributions?status=${r.status}`} className="tap flex min-h-[68px] items-center gap-3 border-b border-ink/10 py-3 transition-colors hover:bg-ink/[0.03]">
                <span className="w-[88px] shrink-0"><StatusBadge status={r.status} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{r.description ?? "Contribution"}</span>
                  <span className="block truncate text-xs text-muted">
                    {r.contributor?.githubHandle ? `@${r.contributor.githubHandle}` : r.contributor?.selfAgentId} · {timeAgo(r.createdAt)}
                  </span>
                </span>
                <span className="num shrink-0 text-[14px] font-semibold">{fmtAmount(r.amount, r.token)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BudgetSummary({ session: s }: { session?: SessionDTO }) {
  return (
    <Link href="/client/wallet" className="tap block border border-ink/15 bg-surface p-5 transition-colors hover:border-ink/40">
      <div className="flex items-center justify-between">
        <span className="label">Agent wallet · this {s?.period ?? "week"}</span>
        <span className="label underline underline-offset-4">Manage</span>
      </div>
      {s?.wallet ? (
        <>
          <div className="mt-3 flex items-baseline justify-between gap-3">
            <span className="display text-[40px] leading-none">{fmtUsdt(s.remainingUsdt)}</span>
            <span className="text-xs text-muted">left of {fmtUsdt(s.capUsdt)}</span>
          </div>
          <div className="mt-3"><Meter value={BigInt(s.remainingUsdt)} max={BigInt(s.capUsdt) || 1n} /></div>
          <div className="mt-3 flex justify-between text-xs text-muted">
            <span>Wallet holds {fmtUsdt(s.balanceUsdt)}</span>
            <span className={s.active ? "text-brand-2" : "text-rose"}>{s.active ? "Session live" : "Session off"}</span>
          </div>
        </>
      ) : (
        <p className="mt-3 text-sm text-muted">No agent wallet yet. Set one up to start paying.</p>
      )}
    </Link>
  );
}

// ───────────────────────────────────────────────────────── agent wallet (Altana on mainnet)

function useAllowlistNames(cfg: AgentConfig) {
  return (a: string) => {
    const x = a.toLowerCase();
    if (x === cfg.usdt.address.toLowerCase()) return "USD₮";
    if (x === cfg.addresses.textileReactor.toLowerCase()) return "Textile FX reactor";
    if (x === cfg.registry.toLowerCase()) return "Talentify registry";
    if (x === cfg.addresses.erc8004Reputation.toLowerCase()) return "ERC-8004 reputation";
    return cfg.tokens.find((t) => t.address.toLowerCase() === x)?.symbol ?? shortAddr(a);
  };
}

function AgentWalletCard({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const session = useSession(client);
  const s = session.data;
  const wagmi = useConfig();
  const { run, busy } = useTx(cfg.attributionCode);
  const toast = useToast();
  const name = useAllowlistNames(cfg);
  const [cap, setCap] = useState("500");
  const [days, setDays] = useState("30");
  const [fund, setFund] = useState("1000");
  const [payerInput, setPayerInput] = useState("");
  const [showAllow, setShowAllow] = useState(false);
  const usdt = (v: string) => parseUnits(v || "0", 6);
  const altana = cfg.providers.wallet === "altana";
  const expiry = () => BigInt(Math.floor(Date.now() / 1000) + Number(days) * 86_400);

  async function createLocal() {
    const factory = cfg.addresses.walletFactory;
    if (!factory || !cfg.agent) return;
    const made = await run("Create agent wallet", [{ address: factory, abi: mockAgentWalletFactoryAbi, functionName: "create" }]);
    if (!made) return;
    const wallet = await readContract(wagmi, { address: factory, abi: mockAgentWalletFactoryAbi, functionName: "walletOf", args: [client] });
    await run(
      "Grant agent session",
      [
        { address: wallet, abi: mockAgentWalletAbi, functionName: "grantSession", args: [cfg.agent, expiry(), cfg.sessionAllowlist, cfg.usdt.address, usdt(cap), 604_800n] },
        { address: cfg.usdt.address, abi: mockErc20Abi, functionName: "mint", args: [wallet, usdt(fund)] },
        { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setPayer", args: [wallet] },
        { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setApprover", args: [cfg.agent, true] },
      ],
      { success: `Agent wallet ready · $${cap}/week session` },
    );
  }

  const regrant = () =>
    s?.wallet && cfg.agent &&
    run("Update session", [{ address: s.wallet, abi: mockAgentWalletAbi, functionName: "grantSession", args: [cfg.agent, expiry(), cfg.sessionAllowlist, cfg.usdt.address, usdt(cap), 604_800n] }], { success: "Session updated" });
  const revoke = () =>
    s?.wallet && run("Revoke session", [{ address: s.wallet, abi: mockAgentWalletAbi, functionName: "revokeSession" }], { success: "Session revoked in one transaction" });
  const topUp = () =>
    s?.wallet &&
    run("Top up", [IS_LOCAL
      ? { address: cfg.usdt.address, abi: mockErc20Abi, functionName: "mint", args: [s.wallet, usdt(fund)] }
      : { address: cfg.usdt.address, abi: erc20Abi, functionName: "transfer", args: [s.wallet, usdt(fund)] }], { success: `Added $${fund} USD₮ to the agent wallet` });
  const setPayer = () => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(payerInput) || !cfg.agent) return toast.push({ kind: "error", title: "Enter your Altana wallet address" });
    run("Set payer", [
      { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setPayer", args: [payerInput as Address] },
      { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setApprover", args: [cfg.agent, true] },
    ]);
  };

  const spent = s ? BigInt(s.capUsdt) - BigInt(s.remainingUsdt) : 0n;

  return (
    <Card>
      <CardHeader
        kicker={altana ? "Altana smart agentic wallet" : "Agent wallet · Altana stand-in"}
        title="Budget & guardrails"
        right={s && <Stamp tone={s.active ? "green" : "ochre"} rotate={-3} className="text-[10px]">{s.active ? "Session live" : s.wallet ? "Inactive" : "No wallet"}</Stamp>}
      />
      <div className="p-5">
        {s?.wallet ? (
          <>
            <div className="label">Wallet</div>
            <Addr value={s.wallet} n={8} className="text-ink" />
            <div className="mt-4 flex items-baseline justify-between">
              <div className="display text-[50px] leading-none">{fmtUsdt(s.remainingUsdt)}</div>
              <div className="text-xs text-muted">of {fmtUsdt(s.capUsdt)} / {s.period}</div>
            </div>
            <div className="mt-3"><Meter value={BigInt(s.remainingUsdt)} max={BigInt(s.capUsdt) || 1n} /></div>
            <dl className="mt-4 space-y-1.5 text-[13px]">
              <div className="leaders"><dt className="text-muted">Wallet USD₮</dt><dd className="num">{fmtUsdt(s.balanceUsdt)}</dd></div>
              <div className="leaders"><dt className="text-muted">Spent this period</dt><dd className="num">{fmtUsdt(spent)}</dd></div>
              {s.expiresAt > 0 && <div className="leaders"><dt className="text-muted">Session expires</dt><dd>{new Date(s.expiresAt * 1000).toLocaleDateString()}</dd></div>}
              <div className="leaders"><dt className="text-muted">Session key</dt><dd><Addr value={s.operator} /></dd></div>
              <div className="leaders">
                <dt className="text-muted">Allowlist</dt>
                <dd><button className="underline underline-offset-2" onClick={() => setShowAllow((v) => !v)}>{s.allowlist.length} contracts</button></dd>
              </div>
            </dl>
            {showAllow && (
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-l-2 border-ink/20 pl-3 text-[12px]">
                {s.allowlist.map((a) => <li key={a} className="truncate">{name(a)}</li>)}
              </ul>
            )}
            {s.reasons.length > 0 && (
              <ul className="mt-4 space-y-1 border-l-4 border-amber bg-amber-soft px-3 py-2 text-xs text-ink-2">
                {s.reasons.map((r) => <li key={r}>{r}</li>)}
              </ul>
            )}
            {altana ? (
              <div className="mt-5 border-l-2 border-ink/30 pl-3 text-xs text-muted">
                Revoke or change the cap from your Altana admin key: <code className="num">pnpm cli altana-revoke</code> ·{" "}
                <code className="num">altana-setup --cap N</code>. Revocation takes one transaction.
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-3 gap-2">
                <Input label="Cap $/wk" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^\d.]/g, ""))} />
                <Input label="Days" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />
                <Input label="Top-up $" value={fund} onChange={(e) => setFund(e.target.value.replace(/[^\d.]/g, ""))} />
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {!altana && <Button variant="danger" size="sm" loading={busy === "Revoke session"} onClick={revoke}>Revoke now</Button>}
              {!altana && <Button variant="outline" size="sm" loading={busy === "Update session"} onClick={regrant}>Update session</Button>}
              <Button variant="ghost" size="sm" loading={busy === "Top up"} onClick={topUp}>Top up ${fund}</Button>
            </div>
          </>
        ) : altana ? (
          <div className="space-y-4 text-sm">
            <p className="text-muted">Create an Altana smart agentic wallet and grant the Talentify agent a capped session:</p>
            <pre className="num overflow-x-auto bg-ink px-3 py-2.5 text-[12px] text-paper">pnpm cli altana-setup --cap 250 --days 14</pre>
            <p className="text-muted">Or point Talentify at an Altana wallet you already granted:</p>
            <Input label="Altana wallet address" value={payerInput} onChange={(e) => setPayerInput(e.target.value.trim())} placeholder="0x…" />
            <Button className="w-full" loading={busy === "Set payer"} onClick={setPayer}>Use this wallet</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              Create your agent wallet and grant Talentify a session: a weekly USD₮ cap, an allowlist of exactly the contracts a
              payout touches, and an expiry. On mainnet this is your Altana wallet.
            </p>
            <div className="grid grid-cols-3 gap-2">
              <Input label="Cap $/wk" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^\d.]/g, ""))} />
              <Input label="Days" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />
              <Input label="Fund $" value={fund} onChange={(e) => setFund(e.target.value.replace(/[^\d.]/g, ""))} />
            </div>
            <Button className="w-full" variant="sun" loading={busy === "Create agent wallet" || busy === "Grant agent session"} onClick={createLocal}>
              Create wallet &amp; grant session
            </Button>
            <div className="text-xs text-muted">Signs: create wallet → grant session → fund (local test USD₮) → set as payer → make agent an approver.</div>
          </div>
        )}
      </div>
    </Card>
  );
}

// ───────────────────────────────────────────────────────── new contribution

function NewContribution({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const contributors = useContributors();
  const active = (contributors.data ?? []).filter((c) => c.status === "active");
  const [who, setWho] = useState("");
  const [amount, setAmount] = useState("");
  const [desc, setDesc] = useState("");
  const [approveNow, setApproveNow] = useState(true);
  const { run, busy } = useTx(cfg.attributionCode);
  const toast = useToast();
  const sel = active.find((c) => c.key === who) ?? active[0];
  const token = tokenOf(sel?.payoutToken);
  const units = useMemo(() => {
    try { return amount && token ? parseUnits(amount, token.decimals) : undefined; } catch { return undefined; }
  }, [amount, token]);
  const quote = useQuote(token?.address, units);

  async function submit() {
    if (!sel || !units || !desc.trim()) return;
    let hash: Hex;
    try {
      hash = (await post<{ hash: Hex }>("/api/descriptions", { text: desc })).hash;
    } catch (e) {
      return toast.push({ kind: "error", title: "Could not save description", detail: (e as Error).message });
    }
    const created = await run("Record contribution", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "createContribution", args: [client, sel.key, units, hash, zeroHash] }], { success: approveNow ? "Recorded — approving" : "Recorded as pending" });
    if (!created) return;
    if (approveNow) {
      const { api } = await import("@/lib/api");
      const id = (await api<ContributionDTO[]>(`/api/contributions?client=${client}&status=pending`)).find((r) => r.descriptionHash === hash)?.id;
      if (id) await run("Approve contribution", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "approveContribution", args: [id] }], { success: cfg.autopay ? "Approved — the agent is settling it" : "Approved" });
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
            <Select label="Verified contributor" value={sel?.key} onChange={(e) => setWho(e.target.value)}>
              {active.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.githubHandle ? `@${c.githubHandle}` : c.selfAgentId} · paid in {tokenOf(c.payoutToken)?.symbol}{c.selfLinked ? " · Self ✓" : ""}
                </option>
              ))}
            </Select>
            <Input label="They receive" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} suffix={token?.symbol} placeholder="50000" inputMode="decimal" />
            <Input label="What was the work?" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Fixed wallet reconnect bug (#42)" maxLength={500} />
            {units && (
              <div className="border border-dashed border-ink/30 bg-paper px-4 py-3 text-[13px]">
                {quote.data ? (
                  <div className="space-y-1">
                    <div className="leaders"><span className="text-muted">Estimated USD₮</span><span className="num font-semibold">{fmtUsdt(quote.data.takerPays)}</span></div>
                    <div className="leaders"><span className="text-muted">Rate</span><span className="num">{token?.prefix}{quote.data.rate.toFixed(2)} / $1</span></div>
                    <div className="pt-1 text-xs text-muted">Indicative · {quote.data.provider}. The firm quote is taken at payout, with your wallet as taker.</div>
                  </div>
                ) : quote.isError ? <span className="text-rose">{(quote.error as Error).message}</span> : <span className="text-muted">Quoting on Textile…</span>}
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

// ───────────────────────────────────────────────────────── GitHub: pay on merge

function GithubCard({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const repos = useRepos(client);
  const wagmi = useConfig();
  const toast = useToast();
  const [repo, setRepo] = useState("");
  const [busy, setBusy] = useState(false);
  const isApprover = useReadContract({ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "isApprover", args: [client, cfg.agent ?? client] });

  async function connect() {
    setBusy(true);
    try {
      const full = repo.trim().replace(/^https:\/\/github\.com\//, "");
      const message = await messageFor({ type: "connectRepo", client, repo: full });
      const signature = await signMessage(wagmi, { message });
      await post("/api/github/repos", { client, repo: full, signature });
      toast.push({ kind: "success", title: `Connected ${full}`, detail: "Merged PRs with a bounty label now pay out automatically" });
      setRepo("");
      repos.refetch();
    } catch (e) {
      toast.push({ kind: "error", title: "Could not connect repo", detail: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader kicker="Pay on merge" title="GitHub bounties" />
      <div className="space-y-4 p-5 text-sm">
        <p className="text-muted">
          Label a PR <code className="num bg-ink/[0.06] px-1">bounty:50000</code> (in the contributor's currency) or{" "}
          <code className="num bg-ink/[0.06] px-1">bounty:$25</code>. When it merges, the agent records the work, checks the author, and pays them.
        </p>
        {repos.data && repos.data.length > 0 && (
          <ul className="space-y-1 border-y border-ink/15 py-2">
            {repos.data.map((r) => (
              <li key={r.repo} className="flex items-center justify-between">
                <span className="num text-[13px]">{r.repo}</span>
                <Stamp tone="green" rotate={-2} className="text-[8.5px]">Live</Stamp>
              </li>
            ))}
          </ul>
        )}
        {isApprover.data === false && <div className="border-l-4 border-amber bg-amber-soft px-3 py-2 text-xs text-ink-2">Set up your agent wallet first: it makes the agent an approver so it can record bounties.</div>}
        <div className="flex gap-2">
          <Input className="flex-1" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/repo" />
          <Button variant="outline" loading={busy} disabled={!repo.includes("/")} onClick={connect}>Connect</Button>
        </div>
        <div className="space-y-1 border-l-2 border-ink/30 pl-3 text-xs text-muted">
          <div>Webhook URL: <code className="num break-all text-ink">{cfg.github.webhookUrl}</code></div>
          <div>Content type JSON · event “Pull requests” · secret = <code className="num">GITHUB_WEBHOOK_SECRET</code> {cfg.github.secretConfigured ? "✓ set" : "(not set)"}</div>
        </div>
      </div>
    </Card>
  );
}

// ───────────────────────────────────────────────────────── x402 claims from Self-verified agents

function ClaimsCard({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const claims = useClaims(client);
  const wagmi = useConfig();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const enabled = !!claims.data?.enabled;

  async function toggle() {
    setBusy(true);
    try {
      const message = await messageFor({ type: "claims", client, enabled: String(!enabled) });
      const signature = await signMessage(wagmi, { message });
      await post("/api/claims/settings", { client, enabled: !enabled, signature });
      claims.refetch();
    } catch (e) {
      toast.push({ kind: "error", title: "Could not update", detail: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader kicker="x402 · Self Agent ID" title="Agent work claims" right={<Stamp tone={enabled ? "green" : "ink"} rotate={-3} className="text-[9px]">{enabled ? "Accepting" : "Off"}</Stamp>} />
      <div className="space-y-3 p-5 text-sm">
        <p className="text-muted">
          Let contributors' AI agents submit work to you. Only agents with a fresh Self Agent ID are served; each claim pays a{" "}
          {fmtUsdt(cfg.x402.claimPrice)} x402 fee, is limited per verified human per day, and arrives as <b>pending</b> for your approval.
        </p>
        <code className="num block break-all bg-ink/[0.06] px-2 py-1.5 text-[11.5px]">POST {cfg.github.webhookUrl.replace("/webhooks/github", "/x402/claims")}</code>
        <Button variant={enabled ? "outline" : "primary"} size="sm" loading={busy} onClick={toggle}>{enabled ? "Stop accepting claims" : "Accept agent claims"}</Button>
      </div>
    </Card>
  );
}

// ───────────────────────────────────────────────────────── payroll (CSV)

function PayrollCsvCard({ client }: { client: Address }) {
  const wagmi = useConfig();
  const toast = useToast();
  const [csv, setCsv] = useState("@demo-adaeze,20000,Docs sprint — week 48\n@demo-valentina,$12,Spanish release notes");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      const message = await messageFor({ type: "payroll", client, csv });
      const signature = await signMessage(wagmi, { message });
      const r = await post<{ txHash: Hex; ids: Hex[] }>("/api/payroll/csv", { client, csv, signature });
      toast.push({ kind: "success", title: `Paid ${r.ids.length} people in one transaction`, detail: r.txHash });
    } catch (e) {
      toast.push({ kind: "error", title: "Payroll failed", detail: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader kicker="Batch" title="Payroll run" />
      <div className="space-y-3 p-5">
        <p className="text-sm text-muted">
          One line per person: <code className="num">recipient,amount,description</code>. Recipient is <code className="num">@github</code>, an address or a Self ID;
          amount is in their currency, or <code className="num">$12</code> for US dollars. One Textile quote per currency, one signed transaction for everyone.
        </p>
        <textarea
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          rows={4}
          className="ledger-lines num w-full resize-y border border-ink/25 bg-white/60 px-3 py-2 text-[13px] leading-8 outline-none focus:border-ink"
        />
        <Button variant="sun" loading={busy} disabled={!csv.trim()} onClick={submit}>Sign &amp; pay everyone</Button>
      </div>
    </Card>
  );
}

// ───────────────────────────────────────────────────────── contributions ledger

function ContributionsList({ client, cfg }: { client: Address; cfg: AgentConfig }) {
  const contributions = useContributions({ client });
  return <ContributionsTable rows={contributions.data ?? []} loading={contributions.isLoading} cfg={cfg} client={client} />;
}

function ContributionsTable({ rows, loading, cfg, client }: { rows: ContributionDTO[]; loading: boolean; cfg: AgentConfig; client: Address }) {
  const [filter, setFilter] = useState<"all" | ContributionStatus>("all");
  // deep links from the overview: /client/contributions?status=pending
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("status");
    if (q && ["pending", "approved", "paid", "rejected"].includes(q)) setFilter(q as ContributionStatus);
  }, []);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { run, busy } = useTx(cfg.attributionCode);
  const toast = useToast();
  const held = usePendingHeld();
  const [paying, setPaying] = useState<string | null>(null);
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const approvedIds = rows.filter((r) => r.status === "approved").map((r) => r.id as string);
  const picked = [...selected].filter((id) => approvedIds.includes(id));

  async function pay(ids: string[], key: string) {
    setPaying(key);
    try {
      const r = await post<{ txHash: Hex }>(ids.length === 1 ? `/api/payouts/${ids[0]}/execute` : "/api/payroll", ids.length === 1 ? {} : { ids });
      toast.push({ kind: "success", title: ids.length === 1 ? "Paid" : `Paid ${ids.length} contributions in one transaction`, detail: r.txHash });
      setSelected(new Set());
    } catch (e) {
      toast.push({ kind: "error", title: "Payout held", detail: (e as Error).message });
    } finally {
      setPaying(null);
    }
  }

  const call = (fn: "approveContribution" | "rejectContribution", id: Hex) =>
    run(fn === "approveContribution" ? "Approve" : "Reject", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: fn, args: [id] }]);

  return (
    <Card className="overflow-hidden">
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
      {picked.length > 0 && (
        <div className="flex items-center justify-between border-b border-ink/15 bg-sun/25 px-5 py-2.5">
          <span className="text-sm font-semibold">{picked.length} selected · settles in one transaction</span>
          <Button size="sm" variant="sun" loading={paying === "batch"} onClick={() => pay(picked, "batch")}>Pay selected</Button>
        </div>
      )}
      {loading ? (
        <div className="p-10 text-center text-sm text-muted">Loading…</div>
      ) : shown.length === 0 ? (
        <div className="p-5"><Empty title="Nothing here yet" body="Record a contribution, connect a repo, or run payroll." /></div>
      ) : (
        <ul>
          {shown.map((r) => {
            const h = held.data?.held[r.id];
            const settling = r.status === "approved" && cfg.autopay && !h;
            const mine = r.client.toLowerCase() === client.toLowerCase();
            return (
              <li key={r.id} className="grid grid-cols-[auto_1fr_auto] gap-3 border-b border-ink/10 px-5 py-4 transition last:border-b-0 hover:bg-paper/50">
                <div className="pt-1">
                  {r.status === "approved" && mine ? (
                    <input
                      type="checkbox"
                      aria-label="Select for batch payout"
                      checked={selected.has(r.id)}
                      onChange={(e) => {
                        const n = new Set(selected);
                        if (e.target.checked) n.add(r.id);
                        else n.delete(r.id);
                        setSelected(n);
                      }}
                      className="h-4 w-4 accent-[var(--color-note)]"
                    />
                  ) : <span className="block h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={r.status} settling={settling} />
                    <span className="display truncate text-[20px] leading-tight">{r.description ?? <span className="num text-muted">{r.descriptionHash.slice(0, 18)}…</span>}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span>{r.contributor?.githubHandle ? `@${r.contributor.githubHandle}` : r.contributor?.selfAgentId}{r.contributor?.selfLinked ? " · Self ✓" : ""}</span>
                    <span>{timeAgo(r.createdAt)}</span>
                    {r.source?.kind === "github" && <a href={r.source.url} target="_blank" rel="noreferrer" className="label hover:!text-ink">PR {r.source.repo}#{r.source.number}</a>}
                    {r.source?.kind === "claim" && <span className="label">x402 agent claim</span>}
                    {r.source?.kind === "csv" && <span className="label">payroll</span>}
                    {r.payoutTx && <Link href={`/receipt/${r.id}`} className="font-semibold text-ink underline underline-offset-2">Receipt</Link>}
                  </div>
                  {h && <div className="mt-2 border-l-4 border-amber bg-amber-soft px-2.5 py-1.5 text-xs text-ink-2">Held: {h.reason}</div>}
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="text-right">
                    <div className="num text-[15px] font-semibold">{fmtAmount(r.amount, r.token)}</div>
                    <div className="num text-[11px] text-muted">{r.status === "paid" ? fmtUsdt(r.usdtIn) : tokenOf(r.token)?.symbol}</div>
                  </div>
                  {mine && (
                    <div className="flex gap-1.5">
                      {r.status === "pending" && (
                        <>
                          <Button size="sm" loading={busy === "Approve"} onClick={() => call("approveContribution", r.id)}>Approve</Button>
                          <Button size="sm" variant="ghost" onClick={() => call("rejectContribution", r.id)}>Reject</Button>
                        </>
                      )}
                      {r.status === "approved" && (
                        <>
                          <Button size="sm" variant="sun" loading={paying === r.id} onClick={() => pay([r.id], r.id)}>Pay now</Button>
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
        {cfg.autopay ? "Autopilot on — approved work is batched per client and settled within seconds." : "Autopilot off — use Pay now."} Converted on {cfg.providers.fx}, paid from your {cfg.providers.wallet}.
      </div>
    </Card>
  );
}
