"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useConfig, useConnection, useReadContract } from "wagmi";
import { getBytecode, readContract, sendTransaction, signMessage, waitForTransactionReceipt } from "wagmi/actions";
import { erc20Abi, formatUnits, isAddressEqual, parseUnits, zeroHash, type Address, type Hex } from "viem";
import {
  attributionSuffix,
  fmtUsdt,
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
import {
  createPasskeyWallet,
  fetchSessionKey,
  grantAgentSession,
  isKeyAlreadyRegistered,
  passkeysSupported,
  preloadAltana,
  quoteGrant,
  recoverPasskeyWallet,
  restorePasskey,
  revokeAgentSession,
  savePasskey,
  withdrawAll,
  type GrantInput,
  type GrantQuote,
  type PasskeyRecord,
  type SessionKeyInfo,
} from "@/lib/altana";
import { ensureCelo } from "@/lib/network";
import { explain, useTx } from "@/lib/tx";
import { signTakerProofs, type TakerProof } from "@/lib/taker-proof";
import { ConnectButton } from "@/components/header";
import { PayoutNote } from "@/components/payout-note";
import { useToast } from "@/components/toast";
import { Addr, Button, Card, CardHeader, Empty, Input, Meter, Select, StatusBadge, cx, timeAgo } from "@/components/ui";
import { GuillocheBand, Stamp } from "@/components/ornaments";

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
          <PageHead kicker="Automate · GitHub" title={<>Pay when the <em className="text-note">PR merges.</em></>} sub="Connect a repo and label pull requests with a bounty. On merge the agent records the work, checks the author, and pays contributors who proved their GitHub." />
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
            <AgentWalletCard key={client} client={client} cfg={cfg} />
            <WalletAside client={client} />
          </div>
        </>
      )}
    />
  );
}

/** The guardrails, told for the kind of wallet the client pays from. */
function WalletAside({ client }: { client: Address }) {
  const s = useSession(client).data;
  const ownKey = !!s?.wallet && s.wallet.toLowerCase() === client.toLowerCase();
  return (
    <Aside
      title="What keeps your money safe"
      points={[
        ownKey
          ? ["Your key", "The wallet is your own address, so it answers only to your own key. Talentify never holds it."]
          : ["Your passkey", "The wallet answers to a passkey on your device: Face ID, Touch ID or your phone. Talentify never holds it."],
        ["Weekly cap", "The most the agent can spend in a week, counted on-chain by the wallet."],
        ["Allowlist", "Exactly the contracts a payout touches: USD₮, the Textile reactor, the payout tokens, the registry and ERC-8004 reputation."],
        ["Expiry", "The session ends on its own; renew it when you want to keep paying."],
        ownKey
          ? ["Revoke", "One transaction from your key stops the agent immediately."]
          : ["Revoke", "One passkey prompt stops the agent on-chain. Your connected wallet then signs a short note so Talentify stops trying to pay."],
      ]}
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
          <h1 className="display mt-2 text-[44px] leading-[1] sm:text-[56px]">{greeting} <em className="text-note">Welcome back.</em></h1>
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
                    {r.contributor?.githubHandle ? `@${r.contributor.githubHandle}` : r.contributor?.selfAgentId}{r.contributor?.githubVerified ? " · GitHub ✓" : ""} · {timeAgo(r.createdAt)}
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
  const qc = useQueryClient();
  const { run, busy } = useTx(cfg.attributionCode);
  const toast = useToast();
  const name = useAllowlistNames(cfg);
  const [fund, setFund] = useState("10");
  const [payerInput, setPayerInput] = useState("");
  const [showAllow, setShowAllow] = useState(false);
  const [changing, setChanging] = useState(false);
  const [finding, setFinding] = useState(false);
  const usdt = (v: string) => parseUnits(v || "0", 6);

  // Load the Altana SDK now: Safari only shows the passkey prompt if it opens straight from the click.
  useEffect(() => preloadAltana(), []);

  const ownAddress = !!s?.wallet && isAddressEqual(s.wallet, client);
  // The passkey of the payer wallet: this browser's copy, else the agent's. Looked up again when the payer changes.
  const payerPasskey = useQuery({
    queryKey: ["altana-passkey", client, "payer", s?.wallet],
    queryFn: () => restorePasskey(client, s?.wallet),
    enabled: !!s?.wallet && !ownAddress,
  });
  const passkey = payerPasskey.data ?? null;
  const byPasskey = !!s?.wallet && !!passkey && isAddressEqual(passkey.wallet, s.wallet);
  // The agent holds a session (live or expired) for the payer wallet.
  const hasSession = !!s?.wallet && !!s.sessionWallet && isAddressEqual(s.sessionWallet, s.wallet);
  const settingUp = !!s && (!s.wallet || changing);
  const approver = useReadContract({
    address: cfg.registry,
    abi: talentifyRegistryAbi,
    functionName: "isApprover",
    args: [client, cfg.agent ?? client],
    query: { enabled: !!cfg.agent && !!s?.wallet },
  });

  const topUp = () =>
    s?.wallet && !ownAddress &&
    run("Top up", [{ address: cfg.usdt.address, abi: erc20Abi, functionName: "transfer", args: [s.wallet, usdt(fund)] }], { success: `Added $${fund} USD₮ to the agent wallet` });
  const setPayer = async () => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(payerInput) || !cfg.agent) return toast.push({ kind: "error", title: "Enter your Altana wallet address" });
    // Only a wallet the agent holds a live session for: any other address would leave nothing to pay from.
    if (!s?.sessionWallet || !isAddressEqual(s.sessionWallet, payerInput as Address) || s.expiresAt <= Date.now() / 1000) {
      return toast.push({ kind: "error", title: "Talentify holds no live session for that wallet", detail: "Grant one first with a passkey, above." });
    }
    const done = await run("Set payer", [
      { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setPayer", args: [payerInput as Address] },
      { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setApprover", args: [cfg.agent, true] },
    ]);
    if (done) setChanging(false);
  };
  const makeApprover = () =>
    cfg.agent &&
    run("Set approver", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setApprover", args: [cfg.agent, true] }], {
      success: "The agent can now record work for you",
    });

  /** A passkey wallet this browser has no record of: the passkey on this device finds it. */
  async function findWithPasskey() {
    if (!s?.wallet) return;
    setFinding(true);
    try {
      const rec = await recoverPasskeyWallet(client, cfg.attributionCode);
      if (!isAddressEqual(rec.wallet, s.wallet)) throw new Error(`That passkey controls a different wallet (${shortAddr(rec.wallet)}).`);
      savePasskey(rec);
      qc.setQueryData(["altana-passkey", client, "payer", s.wallet], rec);
    } catch (e) {
      toast.push({ kind: "error", title: "Could not find the wallet", detail: explain(e) });
    } finally {
      setFinding(false);
    }
  }

  const spent = s ? BigInt(s.capUsdt) - BigInt(s.remainingUsdt) : 0n;

  return (
    <Card>
      <CardHeader
        kicker="Altana smart agentic wallet"
        title="Budget & guardrails"
        right={s && <Stamp tone={s.active ? "green" : "ochre"} rotate={-3} className="text-[10px]">{s.active ? "Session live" : s.wallet ? "Inactive" : "No wallet"}</Stamp>}
      />
      <div className="p-5">
        {!s ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : (
          <>
            {s.wallet && (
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
                  {s.expiresAt > 0 && (
                    <>
                      <div className="leaders"><dt className="text-muted">Session expires</dt><dd>{new Date(s.expiresAt * 1000).toLocaleDateString()}</dd></div>
                      <div className="leaders"><dt className="text-muted">Session key</dt><dd><Addr value={s.operator} /></dd></div>
                    </>
                  )}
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
                {approver.data === false && (
                  <div className="mt-4 space-y-2 border-l-4 border-amber bg-amber-soft px-3 py-2 text-xs text-ink-2">
                    <p>The agent cannot record GitHub bounties or agent claims for you yet.</p>
                    <Button variant="outline" size="sm" loading={busy === "Set approver"} onClick={makeApprover}>Let the agent record work</Button>
                  </div>
                )}
                <div className="mt-5 border-l-2 border-ink/30 pl-3 text-xs text-muted">
                  {ownAddress && hasSession ? (
                    <>
                      This is your own address, upgraded in place to an Altana smart wallet (EIP-7702) from the command line. Send USD₮ to it to add budget.
                      You can switch to a wallet controlled by a passkey with Change payer wallet.
                    </>
                  ) : byPasskey ? (
                    <>This wallet answers to your passkey. Add budget by sending USD₮ to it.</>
                  ) : hasSession ? (
                    <>Add budget by sending USD₮ to this wallet.</>
                  ) : (
                    <>Talentify holds no session for this wallet, so it cannot pay from it. Use Change payer wallet to set one up.</>
                  )}{" "}
                  {hasSession && (
                    <>
                      The cap, allowlist and expiry are enforced on-chain by Altana, and the session can be revoked in one transaction with{" "}
                      {byPasskey ? "your passkey" : ownAddress ? "your key" : "the key that controls the wallet"}.
                    </>
                  )}
                </div>
                {!ownAddress && payerPasskey.isError && (
                  <p className="mt-3 text-xs text-rose">
                    Could not reach Talentify to find this wallet&apos;s passkey.{" "}
                    <button type="button" className="underline underline-offset-2" onClick={() => payerPasskey.refetch()}>Try again</button>
                  </p>
                )}
                {!ownAddress && payerPasskey.isSuccess && !passkey && passkeysSupported() && (
                  <div className="mt-3 space-y-1 text-xs text-muted">
                    <p>If a passkey on this device controls this wallet, find it to manage the session here.</p>
                    <Button variant="outline" size="sm" loading={finding} onClick={findWithPasskey}>Find it with my passkey</Button>
                  </div>
                )}
                {!ownAddress && (byPasskey || hasSession) && (
                  <div className="mt-4 flex flex-wrap items-end gap-2">
                    <Input label="Top-up $" value={fund} inputMode="decimal" onChange={(e) => setFund(e.target.value.replace(/[^\d.]/g, ""))} />
                    <Button variant="ghost" size="sm" loading={busy === "Top up"} onClick={topUp}>Top up ${fund}</Button>
                  </div>
                )}
                {byPasskey && passkey && <PasskeyControls client={client} cfg={cfg} rec={passkey} s={s} />}
                {!changing && (!byPasskey || !s.active) && (
                  <Button variant="ghost" size="sm" className="mt-4" onClick={() => setChanging(true)}>Change payer wallet</Button>
                )}
              </>
            )}
            {settingUp && (
              <div className={s.wallet ? "mt-6 border-t border-ink/15 pt-4" : ""}>
                {s.wallet && (
                  <div className="mb-4 space-y-1 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="label !text-ink">Change payer wallet</div>
                      <button type="button" className="label underline underline-offset-4 hover:!text-ink" onClick={() => setChanging(false)}>Cancel</button>
                    </div>
                    <p className="text-xs text-muted">Talentify stops paying from the current wallet once the new one is the payer. Move what it holds first.</p>
                  </div>
                )}
                {cfg.takerProofRequired ? (
                  <p className="text-sm text-muted">
                    Passkey wallets need Talentify&apos;s Textile API key, which this agent does not have yet. Set up an Altana wallet from the command line instead.
                  </p>
                ) : (
                  <PasskeySetup client={client} cfg={cfg} s={s} onDone={() => setChanging(false)} />
                )}
                <div className="mt-6 space-y-3 border-t border-ink/15 pt-4 text-sm">
                  <div className="label !text-ink">Use an existing Altana wallet</div>
                  <p className="text-muted">Already granted a session to the Talentify agent? Point Talentify at that wallet:</p>
                  <Input label="Altana wallet address" value={payerInput} onChange={(e) => setPayerInput(e.target.value.trim())} placeholder="0x…" />
                  <Button variant="outline" className="w-full" loading={busy === "Set payer"} onClick={setPayer}>Use this wallet</Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

// ─── passkey wallets: setup, funding, grant, change cap, revoke, withdraw

const DEFAULT_CAP = "50";
const DEFAULT_DAYS = "14";

interface Terms {
  capUsdt: bigint;
  days: number;
}

/** The weekly cap (USD₮ units) and length of a session, or null while the inputs are incomplete. */
function parseTerms(cap: string, days: string): Terms | null {
  const d = Number(days);
  try {
    const capUsdt = parseUnits(cap, 6);
    return capUsdt > 0n && Number.isInteger(d) && d > 0 && d <= 365 ? { capUsdt, days: d } : null;
  } catch {
    return null;
  }
}

/** Whole days left until a session ends (at least 1), or null when it has ended. */
function daysLeft(expiresAt: number): string | null {
  const left = expiresAt - Date.now() / 1000;
  return left > 0 ? String(Math.min(365, Math.max(1, Math.ceil(left / 86_400)))) : null;
}

function grantInput(cfg: AgentConfig, rec: PasskeyRecord, key: SessionKeyInfo, terms: Terms, onStep?: (step: string) => void): GrantInput {
  return { rec, key, ...terms, allowlist: cfg.sessionAllowlist, usdt: cfg.usdt.address, attributionCode: cfg.attributionCode, onStep };
}

const fmtCelo = (wei: bigint) => `${Number(formatUnits(wei, 18)).toLocaleString(undefined, { maximumFractionDigits: 2 })} CELO`;

/** CELO to send so the wallet covers the setup fee, with 2% headroom since the fee follows the CELO price. */
function celoToSend(q: GrantQuote) {
  if (q.celoHeld >= q.celoNeeded) return 0n;
  const cent = 10n ** 16n;
  const x = q.celoNeeded - q.celoHeld + q.celoNeeded / 50n;
  return ((x + cent - 1n) / cent) * cent;
}

/** What granting the agent a session on this wallet costs, against what the wallet holds. Rechecks until it is funded. */
function useGrantQuote(cfg: AgentConfig, rec: PasskeyRecord | null, terms: Terms | null, epoch?: number) {
  return useQuery({
    queryKey: ["altana-quote", rec?.wallet, terms?.capUsdt.toString(), terms?.days, epoch],
    queryFn: async () => quoteGrant(grantInput(cfg, rec!, await fetchSessionKey(rec!.client, rec!.wallet, epoch), terms!)),
    enabled: !!rec && !!terms,
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (q.state.data?.sufficient ? false : 10_000),
  });
}

/** Why the grant button is off, while the inputs are complete. */
function GrantBlocked({ quote }: { quote: UseQueryResult<GrantQuote, Error> }) {
  if (quote.data?.sufficient) return null;
  return (
    <p className="text-xs text-muted">
      {quote.data ? "Add what the wallet still needs, above, to grant the session." : quote.isError ? "Fix the problem above to grant the session." : "Checking what the wallet needs…"}
    </p>
  );
}

/**
 * Grants the agent a session on a passkey wallet (one passkey prompt), hands it to the agent with a message
 * signed by the connected wallet and, for a new wallet, makes it the payer and the agent an approver.
 */
function usePasskeyGrant(client: Address, cfg: AgentConfig) {
  const wagmi = useConfig();
  const toast = useToast();
  const qc = useQueryClient();
  const { run } = useTx(cfg.attributionCode);
  const [step, setStep] = useState<string | null>(null);
  // How far the last attempt got: a retry after a dismissed wallet prompt does not ask for the passkey
  // (and pay the relay fee) again.
  const progress = useRef<{ wallet: Address; capUsdt: bigint; days: number; key: SessionKeyInfo; session: unknown; adopted: boolean } | null>(null);

  /** `epoch` pins the agent key (a cap change keeps the live session's key); omitted, the agent picks the wallet's current one. */
  async function grant(rec: PasskeyRecord, terms: Terms, opts: { makePayer: boolean; success: string; epoch?: number }) {
    if (opts.makePayer && !cfg.agent) {
      toast.push({ kind: "error", title: "The Talentify agent has no address configured" });
      return false;
    }
    try {
      let p = progress.current;
      if (!p || p.wallet !== rec.wallet || p.capUsdt !== terms.capUsdt || p.days !== terms.days) {
        setStep("Getting the agent's session key");
        let key = await fetchSessionKey(client, rec.wallet, opts.epoch);
        let granted: { session: unknown };
        try {
          granted = await grantAgentSession(grantInput(cfg, rec, key, terms, setStep));
        } catch (e) {
          if (!isKeyAlreadyRegistered(e)) throw e;
          // This key was granted before and has been revoked or has expired: the agent derives the next one.
          key = await fetchSessionKey(client, rec.wallet, key.epoch + 1);
          granted = await grantAgentSession(grantInput(cfg, rec, key, terms, setStep));
        }
        p = progress.current = { wallet: rec.wallet, ...terms, key, session: granted.session, adopted: false };
      }
      if (!p.adopted) {
        setStep("Sign the message in your wallet");
        const message = await messageFor({ type: "altana-session", client, wallet: rec.wallet, key: p.key.address });
        const signature = await signMessage(wagmi, { message });
        setStep("Handing the session to Talentify");
        await post<SessionDTO>("/api/altana/session", { client, epoch: p.key.epoch, session: p.session, passkey: rec.credential, signature });
        p.adopted = true;
      }
      if (opts.makePayer && cfg.agent) {
        setStep("Confirm two transactions in your wallet: one makes this wallet the payer, one lets the agent record work");
        const done = await run(
          "Set payer",
          [
            { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setPayer", args: [rec.wallet] },
            { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setApprover", args: [cfg.agent, true] },
          ],
          { success: opts.success },
        );
        if (!done) return false; // run() already showed the error
      } else {
        toast.push({ kind: "success", title: opts.success });
        await qc.invalidateQueries();
      }
      progress.current = null;
      return true;
    } catch (e) {
      toast.push({ kind: "error", title: "Could not grant the session", detail: explain(e) });
      return false;
    } finally {
      setStep(null);
    }
  }

  return { grant, step };
}

/**
 * Revokes the agent's session key on a passkey wallet (one passkey prompt), then tells Talentify with a note the
 * connected wallet signs. The key revoked is the one the agent reports for the live session, never a guess.
 */
function usePasskeyRevoke(client: Address, cfg: AgentConfig) {
  const wagmi = useConfig();
  const toast = useToast();
  const qc = useQueryClient();
  const [step, setStep] = useState<string | null>(null);
  // Revoked on-chain, but Talentify was not told yet: a retry only signs and sends the note.
  const [pending, setPending] = useState<{ wallet: Address; key: Address; txHash?: Hex } | null>(null);

  async function revoke(rec: PasskeyRecord, s: SessionDTO) {
    let done = pending;
    try {
      if (s.keyEpoch === undefined) throw new Error("Talentify holds no session granted with your passkey. Reload the page and try again.");
      setStep("Getting the agent's session key");
      const key = await fetchSessionKey(client, rec.wallet, s.keyEpoch);
      if (!isAddressEqual(key.address, s.operator)) throw new Error("The agent's session key changed. Reload the page and try again.");
      if (!done || !isAddressEqual(done.wallet, rec.wallet) || !isAddressEqual(done.key, key.address)) {
        const r = await revokeAgentSession({ rec, key, usdt: cfg.usdt.address, attributionCode: cfg.attributionCode, onStep: setStep });
        done = { wallet: rec.wallet, key: key.address, txHash: r.txHash };
        setPending(done);
      }
      setStep("Sign the note in your wallet");
      const message = await messageFor({ type: "altana-revoked", client, wallet: rec.wallet, key: key.address });
      const signature = await signMessage(wagmi, { message });
      setStep("Telling Talentify");
      await post("/api/altana/revoked", { client, signature });
      toast.push({ kind: "success", title: "Session revoked in one transaction", detail: done.txHash });
      setPending(null);
      await qc.invalidateQueries();
    } catch (e) {
      toast.push(
        done
          ? { kind: "error", title: "Revoked on-chain. Sign the note so Talentify stops trying to pay", detail: explain(e) }
          : { kind: "error", title: "Could not revoke the session", detail: explain(e) },
      );
    } finally {
      setStep(null);
    }
  }

  return { revoke, step, pending };
}

/**
 * Setup of a new passkey wallet: create it, have the agent keep its public details, fund it from the connected
 * wallet, and grant the agent a session. A wallet made earlier in any browser is picked up where it was left.
 */
function PasskeySetup({ client, cfg, s, onDone }: { client: Address; cfg: AgentConfig; s: SessionDTO; onDone: () => void }) {
  const wagmi = useConfig();
  const toast = useToast();
  const qc = useQueryClient();
  const { run, busy } = useTx(cfg.attributionCode);
  const latestKey = ["altana-passkey", client, "latest"];
  const latest = useQuery({ queryKey: latestKey, queryFn: () => restorePasskey(client) });
  // A wallet made earlier that is not the payer yet. Changing away from a passkey payer starts a new wallet.
  const rec = latest.data && !(s.wallet && isAddressEqual(latest.data.wallet, s.wallet)) ? latest.data : null;
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cap, setCap] = useState(DEFAULT_CAP);
  const [days, setDays] = useState(DEFAULT_DAYS);
  const terms = parseTerms(cap, days);
  // The agent already holds a live session for this wallet: only the payer transactions are left (a reload after the grant).
  const held = !!rec && !!s.sessionWallet && isAddressEqual(s.sessionWallet, rec.wallet) && s.expiresAt > Date.now() / 1000;
  const quote = useGrantQuote(cfg, rec?.backedUp && !held ? rec : null, terms);
  const { grant, step } = usePasskeyGrant(client, cfg);
  const { revoke, step: revoking, pending } = usePasskeyRevoke(client, cfg);

  /** The agent keeps the passkey's public details, so the wallet can be found from any browser before it holds money. */
  async function backup(r: PasskeyRecord) {
    setSaving(true);
    try {
      const message = await messageFor({ type: "altana-wallet", client, wallet: r.wallet, passkey: r.credential.publicKey });
      const signature = await signMessage(wagmi, { message });
      await post("/api/altana/passkey", { client, wallet: r.wallet, passkey: r.credential, signature });
      const saved = { ...r, backedUp: true };
      savePasskey(saved);
      qc.setQueryData(latestKey, saved);
    } catch (e) {
      toast.push({ kind: "error", title: "Could not save the backup", detail: explain(e) });
    } finally {
      setSaving(false);
    }
  }

  async function create() {
    setCreating(true);
    let created: PasskeyRecord;
    try {
      created = await createPasskeyWallet(client, cfg.attributionCode);
      qc.setQueryData(latestKey, created);
      toast.push({ kind: "success", title: "Altana wallet created", detail: created.wallet });
    } catch (e) {
      toast.push({ kind: "error", title: "Could not create the wallet", detail: explain(e) });
      return;
    } finally {
      setCreating(false);
    }
    await backup(created);
  }

  async function makePayer() {
    if (!rec || !cfg.agent) return;
    const done = await run(
      "Set payer",
      [
        { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setPayer", args: [rec.wallet] },
        { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setApprover", args: [cfg.agent, true] },
      ],
      { success: "Talentify can now pay from your Altana wallet" },
    );
    if (done) onDone();
  }

  return (
    <div className="text-sm">
      <div className="label !text-ink">Set up with a passkey</div>
      <p className="mt-2 text-muted">
        Talentify pays from an Altana smart wallet that only you control, with a passkey: Face ID, Touch ID or your phone. You then give
        the agent a session with a weekly USD₮ cap, an allowlist of exactly the contracts a payout touches, and an expiry.
      </p>
      <ol className="mt-4">
        <SetupStep n="i" title="Create your Altana wallet" done={!!rec}>
          {rec ? (
            <div className="leaders text-[13px]"><span className="text-muted">Your Altana wallet</span><Addr value={rec.wallet} n={6} /></div>
          ) : latest.isError ? (
            <p className="text-xs text-rose">
              Could not reach Talentify to check for a wallet you made before.{" "}
              <button type="button" className="underline underline-offset-2" onClick={() => latest.refetch()}>Try again</button>
            </p>
          ) : latest.isPending ? (
            <p className="text-xs text-muted">Checking for a wallet you made before…</p>
          ) : !passkeysSupported() ? (
            <p className="text-muted">This browser cannot use passkeys. Open this page in Safari or Chrome to create a passkey wallet.</p>
          ) : (
            <>
              <p className="text-muted">Your device makes a passkey that controls a new wallet. Nothing is sent on-chain yet.</p>
              <Button className="w-full" loading={creating || saving} onClick={create}>Create with a passkey</Button>
            </>
          )}
        </SetupStep>
        <SetupStep n="ii" title="Fund it" done={held || !!quote.data?.sufficient}>
          {rec && !held && (rec.backedUp ? (
            <>
              <FundWallet cfg={cfg} wallet={rec.wallet} quote={quote} />
              {quote.data && (quote.data.usdtHeld > 0n || quote.data.celoHeld > 0n) && <WithdrawFunds client={client} cfg={cfg} rec={rec} />}
            </>
          ) : (
            <>
              <p className="text-muted">
                Before you add money, let Talentify keep a copy of the passkey&apos;s public details, so you can find this wallet from any
                browser. Your wallet signs a short note; nothing is sent on-chain.
              </p>
              <Button variant="outline" className="w-full" loading={saving} onClick={() => backup(rec)}>Save a backup</Button>
            </>
          ))}
        </SetupStep>
        <SetupStep n="iii" title="Grant Talentify a session">
          {rec && (held ? (
            <>
              <p className="text-muted">Talentify already holds your session ({fmtUsdt(s.capUsdt)} a week). One step left: make this wallet the payer.</p>
              <Button variant="sun" className="w-full" loading={busy === "Set payer"} disabled={!!revoking} onClick={makePayer}>Make it the payer</Button>
              <Button variant="danger" size="sm" loading={!!revoking} disabled={!!busy} onClick={() => revoke(rec, s)}>
                {pending ? "Finish revoking" : "Revoke the session instead"}
              </Button>
              <StepNote step={revoking} />
            </>
          ) : (
            <>
              <TermsInputs cap={cap} days={days} onCap={setCap} onDays={setDays} />
              <Button
                variant="sun"
                className="w-full"
                loading={!!step}
                disabled={!terms || !rec.backedUp || quote.data?.sufficient !== true}
                onClick={async () => terms && (await grant(rec, terms, { makePayer: true, success: "Talentify can now pay from your Altana wallet" })) && onDone()}
              >
                Grant the session
              </Button>
              {!step && terms && rec.backedUp && <GrantBlocked quote={quote} />}
              <StepNote step={step} />
            </>
          ))}
        </SetupStep>
      </ol>
    </div>
  );
}

/** The client's passkey wallet is the payer: change the cap, revoke, withdraw, or grant a new session once it has ended. */
function PasskeyControls({ client, cfg, rec, s }: { client: Address; cfg: AgentConfig; rec: PasskeyRecord; s: SessionDTO }) {
  const { grant, step } = usePasskeyGrant(client, cfg);
  const { revoke, step: revoking, pending } = usePasskeyRevoke(client, cfg);
  const [editing, setEditing] = useState(false);
  const [cap, setCap] = useState(() => (BigInt(s.capUsdt) > 0n ? formatUnits(BigInt(s.capUsdt), 6) : DEFAULT_CAP));
  // A cap change grants the session again: start from the days it has left, so the expiry stays where it was.
  const [days, setDays] = useState(() => daysLeft(s.expiresAt) ?? DEFAULT_DAYS);
  const terms = parseTerms(cap, days);
  const renewing = !s.active;
  // Altana never widens a session key's permissions (cap, tokens), so a change grants the next key and then
  // revokes the current one. The new key is registered with Altana, which charges its key fee in CELO again.
  const nextEpoch = (s.keyEpoch ?? 0) + 1;
  const quote = useGrantQuote(cfg, renewing || editing ? rec : null, terms, renewing ? undefined : nextEpoch);
  const toast = useToast();
  const [retiring, setRetiring] = useState<string | null>(null);

  async function update() {
    if (!terms) return;
    if (renewing) {
      await grant(rec, terms, { makePayer: false, success: "New session granted" });
      return;
    }
    const oldEpoch = s.keyEpoch;
    const ok = await grant(rec, terms, { makePayer: false, epoch: nextEpoch, success: "New session granted with the new limits" });
    if (!ok) return;
    setEditing(false);
    if (oldEpoch === undefined) return;
    // The agent now signs with the new key. Revoke the old one on-chain so it can never be used again.
    try {
      setRetiring("Revoking the previous session key");
      const old = await fetchSessionKey(client, rec.wallet, oldEpoch);
      await revokeAgentSession({ rec, key: old, usdt: cfg.usdt.address, attributionCode: cfg.attributionCode, onStep: setRetiring });
      toast.push({ kind: "success", title: "Previous session key revoked" });
    } catch (e) {
      toast.push({ kind: "error", title: "The new session is live, but the previous key is still authorized", detail: `${explain(e)} Revoke it later from this page.` });
    } finally {
      setRetiring(null);
    }
  }

  if (renewing) {
    return (
      <div className="mt-5 space-y-3 border-t border-ink/15 pt-4 text-sm">
        <div className="label !text-ink">Grant a new session</div>
        <p className="text-muted">The agent cannot pay from this wallet until you grant it a new session. Your passkey approves it.</p>
        <TermsInputs cap={cap} days={days} onCap={setCap} onDays={setDays} />
        {quote.data?.sufficient !== true && <FundWallet cfg={cfg} wallet={rec.wallet} quote={quote} />}
        <Button variant="sun" className="w-full" loading={!!step} disabled={!terms || quote.data?.sufficient !== true} onClick={update}>
          Grant a new session
        </Button>
        {!step && terms && <GrantBlocked quote={quote} />}
        <StepNote step={step} />
        <WithdrawFunds client={client} cfg={cfg} rec={rec} />
      </div>
    );
  }

  return (
    <div className="mt-5 space-y-3 border-t border-ink/15 pt-4 text-sm">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!!step || !!revoking} onClick={() => setEditing((v) => !v)}>Change cap</Button>
        <Button variant="danger" size="sm" loading={!!revoking} disabled={!!step} onClick={() => revoke(rec, s)}>{pending ? "Finish revoking" : "Revoke now"}</Button>
      </div>
      {pending && <p className="text-xs text-ink-2">The session is revoked on-chain. Sign the note so Talentify stops trying to pay from it.</p>}
      {editing && (
        <div className="space-y-3">
          <TermsInputs cap={cap} days={days} onCap={setCap} onDays={setDays} />
          <p className="text-xs text-muted">
            Altana never widens an existing session, so new limits come with a new session key: Altana charges its key fee in CELO again
            (partly refunded), and your passkey approves twice, once for the new session and once to revoke the old key.
          </p>
          {quote.data?.sufficient !== true && <FundWallet cfg={cfg} wallet={rec.wallet} quote={quote} />}
          <Button className="w-full" loading={!!step || !!retiring} disabled={!terms || !!revoking || quote.data?.sufficient !== true} onClick={update}>Update the session</Button>
          {!step && terms && <GrantBlocked quote={quote} />}
        </div>
      )}
      <StepNote step={step ?? revoking ?? retiring} />
      <WithdrawFunds client={client} cfg={cfg} rec={rec} />
    </div>
  );
}

/** Sends everything in a passkey wallet back to the connected wallet: one passkey prompt. */
function WithdrawFunds({ client, cfg, rec }: { client: Address; cfg: AgentConfig; rec: PasskeyRecord }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<string | null>(null);

  async function withdraw() {
    try {
      const r = await withdrawAll({ rec, to: client, usdt: cfg.usdt.address, attributionCode: cfg.attributionCode, onStep: setStep });
      const sent = [r.usdt > 0n ? `${fmtUsdt(r.usdt)} of USD₮` : "", r.celo > 0n ? fmtCelo(r.celo) : ""].filter(Boolean).join(" and ");
      toast.push({ kind: "success", title: `Sent ${sent} to your wallet`, detail: r.txHash });
      setOpen(false);
      await qc.invalidateQueries();
    } catch (e) {
      toast.push({ kind: "error", title: "Could not withdraw", detail: explain(e) });
    } finally {
      setStep(null);
    }
  }

  return (
    <div className="border-t border-ink/10 pt-3 text-sm">
      {open ? (
        <div className="space-y-2">
          <p className="text-xs text-muted">
            Sends this wallet&apos;s USD₮ and CELO to your connected wallet, <Addr value={client} />. A little USD₮ stays behind to pay the network
            fee. Your passkey approves it.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={!!step} onClick={withdraw}>Withdraw to my wallet</Button>
            <Button size="sm" variant="ghost" disabled={!!step} onClick={() => setOpen(false)}>Cancel</Button>
          </div>
          <StepNote step={step} />
        </div>
      ) : (
        <button type="button" className="label underline underline-offset-4 hover:!text-ink" onClick={() => setOpen(true)}>Withdraw funds</button>
      )}
    </div>
  );
}

/** What the wallet needs before the grant, with buttons to send it from the connected wallet. */
function FundWallet({ cfg, wallet, quote }: { cfg: AgentConfig; wallet: Address; quote: UseQueryResult<GrantQuote, Error> }) {
  const wagmi = useConfig();
  const toast = useToast();
  const { run, busy } = useTx(cfg.attributionCode);
  const [sendingCelo, setSendingCelo] = useState(false);
  const [amount, setAmount] = useState("10");
  const q = quote.data;
  const celo = q ? celoToSend(q) : 0n;
  const usdtShort = q && q.usdtNeeded > q.usdtHeld ? q.usdtNeeded - q.usdtHeld : 0n;

  async function sendCelo() {
    setSendingCelo(true);
    try {
      await ensureCelo(wagmi);
      // The attribution tag rides in the calldata. Once the wallet is a smart account it runs that calldata
      // and rejects it, so the tag only goes along while the wallet is still a plain address.
      const code = await getBytecode(wagmi, { address: wallet });
      const hash = await sendTransaction(wagmi, { to: wallet, value: celo, dataSuffix: code ? undefined : attributionSuffix(cfg.attributionCode) });
      const r = await waitForTransactionReceipt(wagmi, { hash });
      if (r.status !== "success") throw new Error(`Transaction reverted (${hash})`);
      toast.push({ kind: "success", title: `Sent ${fmtCelo(celo)} to your Altana wallet`, detail: hash });
      await quote.refetch();
    } catch (e) {
      toast.push({ kind: "error", title: "Could not send CELO", detail: explain(e) });
    } finally {
      setSendingCelo(false);
    }
  }

  // Sending USD₮ needs no quote, so it stays available when the quote fails.
  const sendUsdt = () =>
    run("Send USD₮", [{ address: cfg.usdt.address, abi: erc20Abi, functionName: "transfer", args: [wallet, parseUnits(amount || "0", 6)] }], {
      success: `Sent $${amount} USD₮ to your Altana wallet`,
    });

  return (
    <div className="space-y-3">
      {q ? (
        <>
          <dl className="space-y-1.5 text-[13px]">
            {q.celoNeeded > 0n && (
              <>
                <div className="leaders"><dt className="text-muted">Setup fee in CELO</dt><dd className="num">{fmtCelo(q.celoNeeded)}</dd></div>
                <div className="leaders"><dt className="text-muted">CELO in the wallet</dt><dd className="num">{fmtCelo(q.celoHeld)}</dd></div>
              </>
            )}
            <div className="leaders">
              <dt className="text-muted">Fees in USD₮</dt>
              <dd className="num">{q.complete ? fmtUsdt(q.usdtNeeded) : "priced once USD₮ arrives"}</dd>
            </div>
            <div className="leaders"><dt className="text-muted">USD₮ in the wallet</dt><dd className="num">{fmtUsdt(q.usdtHeld)}</dd></div>
          </dl>
          <p className="text-xs text-muted">
            {q.celoNeeded > 0n && <>Altana charges this CELO fee each time it registers a new key on the wallet, and refunds part of it. </>}
            The USD₮ you add is also your payout budget; the agent can spend at most your weekly cap.
          </p>
        </>
      ) : quote.isError ? (
        <p className="text-xs text-rose">{quote.error.message}</p>
      ) : (
        <p className="text-xs text-muted">Checking what the wallet needs…</p>
      )}
      {celo > 0n && (
        <Button variant="outline" className="w-full" loading={sendingCelo} onClick={sendCelo}>Send {fmtCelo(celo)}</Button>
      )}
      <div className="flex items-end gap-2">
        <Input className="flex-1" label="USD₮ to add" value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
        <Button variant="outline" loading={busy === "Send USD₮"} disabled={!Number(amount)} onClick={sendUsdt}>Send USD₮</Button>
      </div>
      {usdtShort > 0n && <p className="text-xs text-muted">Send at least {fmtUsdt(usdtShort)} to cover the fees.</p>}
      {q && !q.complete && q.usdtHeld === 0n && <p className="text-xs text-muted">Add some USD₮: Altana&apos;s fee is paid in USD₮.</p>}
      <button type="button" className="label underline underline-offset-4 hover:!text-ink" disabled={quote.isFetching} onClick={() => quote.refetch()}>
        {quote.isFetching ? "Checking balances…" : "Refresh balances"}
      </button>
    </div>
  );
}

function SetupStep({ n, title, done, children }: { n: string; title: string; done?: boolean; children?: ReactNode }) {
  return (
    <li className="grid grid-cols-[2rem_1fr] gap-2 border-t border-ink/10 py-4 first:border-t-0 first:pt-0">
      <span className="display text-[22px] leading-none text-note">{n}</span>
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold">{title}</span>
          {done && <Stamp tone="green" rotate={-3} className="text-[9px]">Done</Stamp>}
        </div>
        {children && <div className="mt-2 space-y-3">{children}</div>}
      </div>
    </li>
  );
}

function TermsInputs({ cap, days, onCap, onDays }: { cap: string; days: string; onCap: (v: string) => void; onDays: (v: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Input label="Cap $ / week" value={cap} inputMode="decimal" onChange={(e) => onCap(e.target.value.replace(/[^\d.]/g, ""))} />
      <Input label="Session lasts (days)" value={days} inputMode="numeric" onChange={(e) => onDays(e.target.value.replace(/\D/g, ""))} />
    </div>
  );
}

function StepNote({ step }: { step: string | null }) {
  return step ? <p className="text-xs text-muted" aria-live="polite">{step}</p> : null;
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
                  {c.githubHandle ? `@${c.githubHandle}` : c.selfAgentId} · paid in {tokenOf(c.payoutToken)?.symbol}{c.githubVerified ? " · GitHub ✓" : ""}{c.selfLinked ? " · Self ✓" : ""}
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
  const bounties = (useContributions({ client }).data ?? []).filter((r) => r.source?.kind === "github").slice(0, 5);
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
      toast.push({ kind: "success", title: `Connected ${full}`, detail: "Merged bounty PRs from contributors who proved their GitHub now pay out automatically" });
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
          <code className="num bg-ink/[0.06] px-1">bounty:$25</code>. When it merges, the agent records the work and checks the author.
        </p>
        <p className="border-l-2 border-note pl-3 text-ink-2">
          Bounties pay automatically only to contributors who proved their GitHub; others wait for your approval. Contributors prove it from
          their passbook with a public gist signed by their payout wallet.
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
        {bounties.length > 0 && (
          <div>
            <div className="label mb-1">Recent bounties</div>
            <ul className="divide-y divide-ink/10 border-y border-ink/15">
              {bounties.map((r) => {
                const src = r.source as GithubSource;
                return (
                  <li key={r.id} className="flex items-center gap-3 py-2">
                    <span className="w-[84px] shrink-0"><StatusBadge status={r.status} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="num block truncate text-[13px]">
                        @{r.contributor?.githubHandle || src.author}
                        {r.contributor?.githubVerified ? " · GitHub ✓" : <span className="text-muted"> · not proven</span>}
                        {r.status === "pending" && r.contributor && <span className="text-muted"> · pays {shortAddr(r.contributor.payoutAddress)}</span>}
                      </span>
                      <a href={src.url} target="_blank" rel="noreferrer" className="label hover:!text-ink">PR {src.repo}#{src.number}</a>
                    </span>
                    <span className="num shrink-0 font-semibold">{fmtAmount(r.amount, r.token)}</span>
                  </li>
                );
              })}
            </ul>
            {bounties.some((r) => r.status === "pending") && (
              <Link href="/client/contributions?status=pending" className="mt-2 inline-block text-xs font-semibold underline underline-offset-4">Review pending bounties</Link>
            )}
          </div>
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

type GithubSource = Extract<NonNullable<ContributionDTO["source"]>, { kind: "github" }>;

/** Why a merged bounty waits for the client (saved when it merged), and whose wallet approving it pays. */
function GithubPendingNote({ r }: { r: ContributionDTO }) {
  const src = r.source as GithubSource;
  const c = r.contributor;
  const handle = c?.githubHandle || src.author;
  // Records from before the reason was saved fall back to the contributor's proof today.
  const wasProven = src.proven ?? !!c?.githubVerified;
  const reason = src.reason ?? (wasProven ? undefined : "GitHub handle not proven");
  if (!reason) return null;
  return (
    <div className="mt-2 space-y-1 border-l-4 border-ink/25 bg-paper px-2.5 py-1.5 text-xs text-ink-2">
      <div>Waiting for your approval: {reason}.</div>
      {c && (
        <div>
          Approving pays <Addr value={c.payoutAddress} className="text-ink" /> ({c.selfAgentId})
          {src.claimants && src.claimants > 1 ? `, the first of ${src.claimants} contributors who registered @${handle}` : ""}.
        </div>
      )}
      {c?.githubVerified ? (
        !wasProven && <div>@{handle} has since proven their GitHub with this payout wallet.</div>
      ) : (
        <div>Anyone can register a handle. Approve only if you know this payout wallet belongs to @{handle}, or ask them to prove their GitHub from their passbook.</div>
      )}
    </div>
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
  const [csv, setCsv] = useState("");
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
          One line per person: <code className="num">recipient,amount,description</code>. Recipient is <code className="num">@github</code> (only for
          contributors who proved their GitHub), an address or a Self ID; amount is in their currency, or <code className="num">$12</code> for US dollars. One Textile quote per currency, one signed transaction for everyone.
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
  const session = useSession(client);
  const wagmi = useConfig();
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const approvedIds = rows.filter((r) => r.status === "approved").map((r) => r.id as string);
  const picked = [...selected].filter((id) => approvedIds.includes(id));

  async function pay(ids: string[], key: string) {
    setPaying(key);
    try {
      let takerProofs: Record<string, TakerProof> | undefined;
      // Without Textile's API key, the paying wallet's owner co-signs each quote. Only a wallet at the client's own
      // address (Altana, EIP-7702) can: Textile does not accept a passkey wallet's session signature.
      if (cfg.takerProofRequired) {
        const payer = session.data?.wallet ?? (await session.refetch()).data?.wallet;
        if (!payer) throw new Error("Set up your agent wallet first.");
        if (!isAddressEqual(payer, client)) {
          throw new Error("Paying from a passkey wallet needs Talentify's Textile API key, which this agent does not have. Contact the Talentify team.");
        }
        const tokens = rows.filter((r) => ids.includes(r.id)).map((r) => r.token as Address);
        toast.push({ kind: "info", title: "Sign the quote request", detail: "Your wallet signs Textile's 'I control this wallet' message. No money moves, no gas." });
        takerProofs = await signTakerProofs(wagmi, payer, tokens);
      }
      const r = await post<{ txHash: Hex }>(ids.length === 1 ? `/api/payouts/${ids[0]}/execute` : "/api/payroll", ids.length === 1 ? { takerProofs } : { ids, takerProofs });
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
                    <span>{r.contributor?.githubHandle ? `@${r.contributor.githubHandle}` : r.contributor?.selfAgentId}{r.contributor?.githubVerified ? " · GitHub ✓" : ""}{r.contributor?.selfLinked ? " · Self ✓" : ""}</span>
                    <span>{timeAgo(r.createdAt)}</span>
                    {r.source?.kind === "github" && <a href={r.source.url} target="_blank" rel="noreferrer" className="label hover:!text-ink">PR {r.source.repo}#{r.source.number}</a>}
                    {r.source?.kind === "claim" && <span className="label">x402 agent claim</span>}
                    {r.source?.kind === "csv" && <span className="label">payroll</span>}
                    {r.payoutTx && <Link href={`/receipt/${r.id}`} className="font-semibold text-ink underline underline-offset-2">Receipt</Link>}
                  </div>
                  {h && <div className="mt-2 border-l-4 border-amber bg-amber-soft px-2.5 py-1.5 text-xs text-ink-2">Held: {h.reason}</div>}
                  {r.status === "pending" && r.source?.kind === "github" && <GithubPendingNote r={r} />}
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
