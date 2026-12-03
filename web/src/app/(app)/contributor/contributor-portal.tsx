"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useConfig, useConnection, useReadContract } from "wagmi";
import { signMessage } from "wagmi/actions";
import { erc20Abi, type Address } from "viem";
import { fmtUsdt, shortAddr, talentifyRegistryAbi, type ContributorDTO } from "@talentify/shared";
import { useQueryClient } from "@tanstack/react-query";
import { fmtAmount, messageFor, post, tokenOf, useAgentConfig, useContributions, useGithubProof, useMe, useSelf, type AgentConfig } from "@/lib/api";
import { explain, useTx } from "@/lib/tx";
import { clearSelfSession, savedSelfSession, startSelfSession, useSelfAgent, useSelfStage, type SelfSession } from "@/lib/self-linked";
import { ConnectButton } from "@/components/header";
import { useToast } from "@/components/toast";
import { Addr, Button, Card, CardHeader, Empty, Input, Select, StatusBadge, cx, timeAgo } from "@/components/ui";
import { GuillocheBand, Microprint, Rosette, Seal, Stamp } from "@/components/ornaments";
import { AgentDown } from "@/app/(app)/client/client-dashboard";

/** A GitHub username: letters, digits and hyphens, at most 39 characters (the agent checks the same). */
const GITHUB_LOGIN = /^[A-Za-z0-9-]{1,39}$/;
const bareHandle = (h: string) => h.replace(/^@/, "").trim();

export function ContributorPortal() {
  const { address, isConnected } = useConnection();
  const cfg = useAgentConfig();
  const me = useMe(address);

  return (
    <div>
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
        <h1 className="display mt-3 text-[56px] sm:text-[72px]">Get paid in your currency. <em className="text-note">No bank form.</em></h1>
        <p className="mt-5 max-w-md text-[16px] leading-relaxed text-ink-2">
          Prove you're a real person once with a Self Agent ID, pick how you're paid — cNGN, IDRX, wARS, wBRL, wMXN or wCOP — and
          receive the exact amount whenever a client approves your work or merges your PR.
        </p>
        <div className="mt-8"><ConnectButton size="lg" /></div>
      </div>
      <div className="relative mx-auto hidden aspect-square w-full max-w-sm md:block">
        <Rosette size={380} rings={7} strokeWidth={0.45} className="spin-slow absolute inset-0 h-full w-full text-note opacity-60" />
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
  const self = useSelf(address);
  const s = self.data;
  const [token, setToken] = useState<string>(cfg.tokens[0]?.address ?? "");
  const [gh, setGh] = useState("");
  const { run, busy } = useTx(cfg.attributionCode);
  const toast = useToast();
  const qc = useQueryClient();
  // Self "linked" mode: Self generates the agent key and this wallet owns it (the real-world path).
  const [session, setSession] = useState<SelfSession | null>(null);
  const [manualId, setManualId] = useState("");
  const [starting, setStarting] = useState(false);
  useEffect(() => setSession(savedSelfSession(address)), [address]);
  const stage = useSelfStage(session);
  const linked = useSelfAgent(cfg.addresses.selfRegistry, address, {
    agentAddress: session?.agentAddress,
    agentId: /^\d+$/.test(manualId.trim()) ? BigInt(manualId.trim()) : undefined,
  });
  const direct = !!s?.verified && !!s?.fresh;
  const ready = direct || linked.ready;

  async function startSelf() {
    setStarting(true);
    try {
      setManualId("");
      setSession(await startSelfSession(address));
    } catch (e) {
      toast.push({ kind: "error", title: "Couldn't reach Self", detail: (e as Error).message });
    } finally {
      setStarting(false);
    }
  }

  const handle = bareHandle(gh);
  const handleBad = !!handle && !GITHUB_LOGIN.test(handle);

  async function register() {
    if (handleBad) return;
    const call = direct
      ? { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "registerSelfAgent" as const, args: [token as Address, handle] as const }
      : { address: cfg.registry, abi: talentifyRegistryAbi, functionName: "registerSelfOwner" as const, args: [linked.agentId!, token as Address, handle] as const };
    const ok = await run("Register", [call], { success: "You're a verified Talentify contributor" });
    if (ok) {
      clearSelfSession(address);
      await qc.invalidateQueries();
    }
  }

  const steps = [
    ["Get a Self Agent ID", linked.ready ? `Agent #${linked.agentId} · owned by this wallet · proof fresh` : s?.registered ? (s.fresh ? `Agent #${s.agentId} · proof fresh` : `Agent #${s.agentId} · proof expired — refresh it in Self`) : "Scan a QR code with the Self app — a zero-knowledge passport check. Nothing personal is shared, and your wallet stays yours."],
    ["Choose how you're paid", "cNGN, IDRX, wARS, wBRL, wMXN or wCOP — change it any time."],
    ["Get approved, get paid", "Approved work arrives as the exact amount, atomically. A merged bounty PR pays automatically once you prove your GitHub from your passbook; until then the client approves it."],
  ];

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_440px]">
      <div className="pt-2">
        <div className="label">Contributor onboarding</div>
        <h1 className="display mt-3 text-[56px] sm:text-[68px]">Prove you're you. <em className="text-note">Once.</em></h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-2">
          Talentify reads your Self Agent ID straight from Self's registry on Celo. One person, one contributor — and your proof is
          re-checked at every payout.
        </p>
        <ol className="mt-10 border-t-2 border-ink">
          {steps.map(([t, b], i) => {
            const done = (i === 0 && ready) || false;
            return (
              <li key={t} className="grid grid-cols-[56px_1fr] gap-4 border-b border-ink/15 py-5">
                <span className={cx("display text-[44px] italic leading-none", done ? "text-note" : "text-ink/30")}>{["i", "ii", "iii"][i]}.</span>
                <div>
                  <div className="display flex items-center gap-3 text-[24px] leading-tight">{t}{done && <Stamp tone="green" rotate={-4} className="thunk text-[9px]">Done</Stamp>}</div>
                  <div className="mt-1 text-sm text-muted">{b}</div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      <Card className="self-start">
        <CardHeader kicker={`Self Agent ID · ${shortAddr(address)}`} title={ready ? "Finish registration" : "Verify with Self"} />
        <div className="space-y-5 p-5">
          {!ready ? (
            <>
              {session?.qrImageBase64 && !linked.exists ? (
                <div className="space-y-3">
                  <img src={`data:image/png;base64,${session.qrImageBase64}`} alt="Scan with the Self app" className="mx-auto aspect-square w-full max-w-[280px] border border-ink/15 bg-white p-2" />
                  {session.deepLink && <a href={session.deepLink} className="block border border-ink bg-ink px-4 py-3 text-center text-sm font-semibold text-paper md:hidden">Open in the Self app</a>}
                  <ol className="list-decimal space-y-1 pl-5 text-[13px] text-ink-2">
                    <li>Open the Self app (<a className="underline" href="https://self.xyz" target="_blank" rel="noreferrer">get it</a>) and scan this code.</li>
                    <li>Scan your passport or ID card when it asks.</li>
                    <li>Keep this page open: it finishes by itself once Self writes the proof on Celo.</li>
                  </ol>
                  <div className="label flex items-center gap-2"><span className="pulse-dot h-1.5 w-1.5 rounded-full bg-brand-2" />Self status: {stage ?? "waiting for scan"}</div>
                </div>
              ) : session && !linked.exists ? (
                <div className="border border-ink/15 bg-paper px-3 py-3 text-sm text-ink-2">
                  <span className="label mb-1 flex items-center gap-2"><span className="pulse-dot h-1.5 w-1.5 rounded-full bg-brand-2" />Waiting for Self · {stage ?? "pending"}</span>
                  Finish the passport check in the Self app. This page picks it up from Celo automatically.
                </div>
              ) : linked.agentId !== undefined ? (
                <div className="border border-ink/15 bg-paper px-3 py-3 text-sm">
                  <b>Self agent #{linked.agentId.toString()}</b>
                  <div className="mt-1 text-muted">
                    {linked.loading ? "Checking Celo…"
                      : !linked.exists ? "No Self agent with that number."
                      : !linked.ownerOk ? "That agent isn't owned by this wallet. Connect the wallet you used with Self."
                      : !linked.human ? "That agent has no human proof."
                      : !linked.fresh ? "Its proof has expired. Refresh it in the Self app."
                      : "Ready."}
                  </div>
                </div>
              ) : (
                <div className="text-sm text-muted">
                  One passport check in the Self app proves you're a real, unique person. Self creates an agent owned by <b>this wallet</b>; your payouts still arrive here.
                </div>
              )}
              <Button variant="sun" className="w-full" size="lg" loading={starting} onClick={startSelf}>{session ? "Start a new Self session" : "Verify with Self"}</Button>
              <Input label="Already have a Self Agent ID? Its number" inputMode="numeric" value={manualId} onChange={(e) => setManualId(e.target.value.replace(/[^\d]/g, ""))} placeholder="e.g. 142" />
            </>
          ) : (
            <>
              <div className="flex items-center justify-between border border-note/30 bg-brand-soft/50 px-3 py-2.5 text-sm">
                <span>Self agent <b>#{direct ? s!.agentId : linked.agentId?.toString()}</b> · proof fresh</span>
                <Stamp tone="green" rotate={-3} className="text-[9px]">Verified</Stamp>
              </div>
              <Select label="Get paid in" value={token} onChange={(e) => setToken(e.target.value)}>
                {cfg.tokens.map((t) => <option key={t.address} value={t.address}>{t.symbol} — {t.country}</option>)}
              </Select>
              <Input
                label="GitHub handle — needed for pay-on-merge bounties"
                value={gh}
                onChange={(e) => setGh(e.target.value)}
                placeholder="your-handle"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={handleBad}
                hint={
                  handleBad ? (
                    <span className="text-rose">Not a GitHub username. Use only the letters, digits and hyphens of your username, not a link.</span>
                  ) : (
                    "Your exact GitHub username. It is set once and can't be changed later; you prove it from your passbook with a signed public gist."
                  )
                }
              />
              <Button className="w-full" size="lg" variant="sun" loading={busy === "Register"} disabled={handleBad} onClick={register}>Register as a contributor</Button>
              <div className="text-xs text-muted">Signs one transaction: the registry re-checks your Self proof on-chain and links your human ID, so you can only register once.</div>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}

function Profile({ me, cfg }: { me: ContributorDTO; cfg: AgentConfig }) {
  const rows = useContributions({ contributor: me.payoutAddress }).data ?? [];
  const token = tokenOf(me.payoutToken);
  const self = useSelf(me.selfLinked ? me.payoutAddress : undefined);
  const bal = useReadContract({ address: me.payoutToken, abi: erc20Abi, functionName: "balanceOf", args: [me.payoutAddress], query: { refetchInterval: 4000 } });
  const { run, busy } = useTx(cfg.attributionCode);
  const [pick, setPick] = useState(me.payoutToken as string);
  const paid = rows.filter((r) => r.status === "paid");
  const upcoming = rows.filter((r) => r.status === "pending" || r.status === "approved");
  const usd = paid.reduce((s, r) => s + BigInt(r.usdtIn), 0n);

  return (
    <div className="space-y-10">
      {/* passbook */}
      <div className="relative overflow-hidden bg-note text-paper shadow-[var(--shadow-note)]">
        <GuillocheBand className="flow absolute inset-0 h-full w-full text-sun" lines={20} opacity={0.14} />
        <div className="pointer-events-none absolute inset-2.5 border border-sun/40" />
        <div className="relative px-8 pb-7 pt-6">
          <Microprint text="TALENTIFY CONTRIBUTOR PASSBOOK · SELF AGENT ID · " className="text-[5.5px] text-sun/55" />
          <div className="mt-5 grid items-center gap-8 md:grid-cols-[auto_minmax(0,1fr)_auto]">
            <Seal text={me.status === "suspended" ? "SUSPENDED" : me.selfLinked ? "SELF AGENT ID" : "VERIFIED"} size={108} className="text-sun">
              <span className="display text-3xl text-paper">✓</span>
            </Seal>
            <div className="min-w-0">
              <div className="label !text-sun/80">Contributor passbook · paid in {token?.symbol}</div>
              <h1 className="display mt-1 truncate text-[48px] italic leading-none">{me.githubHandle ? `@${me.githubHandle}` : "Verified contributor"}</h1>
              <div className="num mt-2 text-[12.5px] text-paper/60">
                {me.selfAgentId}
                {me.selfLinked && self.data && <> · proof {self.data.fresh ? "fresh" : "expired"}</>} · since {new Date(me.verifiedAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
              </div>
            </div>
            <div className="border border-sun/50 bg-ink/25 px-5 py-3 text-right">
              <div className="label !text-sun/80">{token?.symbol} balance</div>
              <div className="display mt-1 text-[44px] leading-none text-sun">{bal.data !== undefined ? fmtAmount(bal.data as bigint, me.payoutToken) : "—"}</div>
              <Addr value={me.payoutAddress} n={6} className="mt-1 text-paper/65" />
            </div>
          </div>
          <div className="mt-7 grid grid-cols-3 border-t border-sun/30">
            {[["Payouts received", String(paid.length)], ["On the way", String(upcoming.length)], ["Converted for you", fmtUsdt(usd)]].map(([k, v], i) => (
              <div key={k} className={`pt-4 ${i ? "border-l border-sun/30 pl-6" : ""}`}>
                <div className="label !text-paper/50">{k}</div>
                <div className="num mt-1 text-[22px] font-medium">{v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader kicker="Entries" title="Your work & payouts" />
          {rows.length === 0 ? (
            <div className="p-5"><Empty title="No entries yet" body="When a client records your work or merges your bounty PR, it appears here, and lands in your wallet once approved." /></div>
          ) : (
            <ul>
              {rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-6 border-b border-ink/10 px-5 py-4 last:border-b-0">
                  <div className="min-w-0">
                    <div className="display truncate text-[21px] leading-tight">{r.description ?? "Contribution"}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                      <span>from <Addr value={r.client} /></span>
                      <span>{timeAgo(r.paidAt || r.createdAt)}</span>
                      {r.source?.kind === "github" && <a className="label hover:!text-ink" href={r.source.url} target="_blank" rel="noreferrer">PR #{r.source.number}</a>}
                      {r.status === "paid" && <Link href={`/receipt/${r.id}`} className="font-semibold text-ink underline underline-offset-4">Receipt</Link>}
                    </div>
                    {r.status === "pending" && r.source?.kind === "github" && (
                      <div className="mt-1.5 text-xs text-ink-2">
                        Waiting for the client's approval{r.source.reason ? `: ${r.source.reason}` : ""}.
                        {!me.githubVerified && " Prove your GitHub in the GitHub card so future merged PRs can pay without it."}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-5">
                    <StatusBadge status={r.status} settling={r.status === "approved"} />
                    <div className="w-32 text-right">
                      <div className="num text-[16px] font-semibold">{fmtAmount(r.amount, r.token)}</div>
                      <div className="num text-[11px] text-muted">{r.status === "paid" ? `${fmtUsdt(r.usdtIn)} converted` : tokenOf(r.token)?.symbol}</div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-8 self-start">
          <Card>
            <CardHeader kicker="Settings" title="How you're paid" />
            <div className="space-y-4 p-5">
              <Select label="Currency for new work" value={pick} onChange={(e) => setPick(e.target.value)}>
                {cfg.tokens.map((t) => <option key={t.address} value={t.address}>{t.symbol} — {t.country}</option>)}
              </Select>
              <Button
                className="w-full"
                variant="outline"
                disabled={pick.toLowerCase() === me.payoutToken.toLowerCase()}
                loading={busy === "Switch currency"}
                onClick={() => run("Switch currency", [{ address: cfg.registry, abi: talentifyRegistryAbi, functionName: "setMyPayoutToken", args: [pick as Address] }], { success: `New work will be paid in ${tokenOf(pick)?.symbol}` })}
              >
                Switch to {tokenOf(pick)?.symbol}
              </Button>
              <p className="text-xs text-muted">Work already recorded keeps its currency. Textile FX converts the client's USD₮ into whatever you choose.</p>
            </div>
          </Card>

          <GithubProofCard me={me} />
        </div>
      </div>
    </div>
  );
}

/** `verifiedAt` from the agent is in ms. */
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Prove your GitHub: the payout wallet signs a note naming the handle, the contributor publishes it as a public
 * gist on that GitHub account, and the agent checks both. Merged bounty PRs pay out automatically only once proven.
 */
function GithubProofCard({ me }: { me: ContributorDTO }) {
  const handle = bareHandle(me.githubHandle);
  const handleOk = GITHUB_LOGIN.test(handle);
  const proof = useGithubProof(handleOk ? me.payoutAddress : undefined);
  const wagmi = useConfig();
  const toast = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [gist, setGist] = useState("");
  const [busy, setBusy] = useState<"sign" | "check" | null>(null);
  const [copied, setCopied] = useState(false);
  // The last reason a gist was refused, kept under the link field until the link changes.
  const [checkError, setCheckError] = useState("");
  const verified = proof.data ? proof.data.verified : !!me.githubVerified;

  async function sign() {
    setBusy("sign");
    try {
      const message = await messageFor({ type: "github-proof", handle, address: me.payoutAddress });
      const signature = await signMessage(wagmi, { message });
      setText(`${message}\nSignature: ${signature}`);
      setCopied(false);
    } catch (e) {
      toast.push({ kind: "error", title: "Could not sign the proof", detail: explain(e) });
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.push({ kind: "error", title: "Could not copy", detail: "Select the text and copy it by hand." });
    }
  }

  async function check() {
    setBusy("check");
    setCheckError("");
    try {
      const r = await post<{ handle: string; verified: boolean; gistUrl: string }>("/api/github/prove", { address: me.payoutAddress, gistUrl: gist.trim() });
      toast.push({ kind: "success", title: `@${r.handle} is proven`, detail: "From now on, merged bounty PRs don't need the client's approval. Bounties already waiting still do." });
      setText("");
      setGist("");
      await Promise.all([proof.refetch(), qc.invalidateQueries({ queryKey: ["me"] }), qc.invalidateQueries({ queryKey: ["contributors"] })]);
    } catch (e) {
      setCheckError(explain(e));
      toast.push({ kind: "error", title: "Gist not accepted", detail: explain(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader kicker="Pay on merge" title="GitHub" />
      <div className="space-y-4 p-5 text-sm">
        {!handle ? (
          <>
            <div className="border border-ink/15 bg-paper px-3 py-2.5 text-muted">No GitHub handle registered</div>
            <p className="text-xs text-muted">
              You registered without a GitHub handle, and one can't be added later, so merged bounty PRs can't be matched to you. Clients can still
              record your work directly.
            </p>
          </>
        ) : !handleOk ? (
          <>
            <div className="num border border-ink/15 bg-paper px-3 py-2.5 break-all text-muted">@{handle}</div>
            <p className="text-xs text-muted">
              @{handle} is not a valid GitHub username, so it can't be proven or matched to your merged PRs. Clients can still record your work directly.
            </p>
          </>
        ) : me.status !== "active" ? (
          <>
            <div className="flex items-center justify-between gap-3 border border-ink/15 bg-paper px-3 py-2.5">
              <span className="num min-w-0 truncate">@{handle}</span>
              <span className="label shrink-0">Suspended</span>
            </div>
            <p className="text-xs text-muted">Your contributor record is suspended, so merged bounty PRs are not recorded for you and your GitHub can't be proven.</p>
          </>
        ) : verified ? (
          <>
            <div className="flex items-center justify-between gap-3 border border-note/30 bg-brand-soft/50 px-3 py-2.5">
              <span className="num min-w-0 truncate">@{handle}</span>
              <Stamp tone="green" rotate={-3} className="shrink-0 text-[9px]">Verified</Stamp>
            </div>
            <p className="text-muted">
              Merged bounty PRs by @{handle} don't need the client's approval (new GitHub accounts still do).
              {proof.data?.verifiedAt ? ` Proven on ${fmtDay(proof.data.verifiedAt)}.` : ""}
            </p>
            {proof.data?.gistUrl && (
              <a href={proof.data.gistUrl} target="_blank" rel="noreferrer" className="inline-block font-semibold underline underline-offset-4">View the gist</a>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 border border-ink/15 bg-paper px-3 py-2.5">
              <span className="num min-w-0 truncate">@{handle}</span>
              <span className="label shrink-0">Not proven yet</span>
            </div>
            <p className="text-muted">
              Prove that @{handle} is yours and merged bounty PRs won't need the client's approval (new GitHub accounts still do). Until then, the
              client approves each one by hand.
            </p>
            <ol className="space-y-5 border-t border-ink/15 pt-4">
              <li className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2">
                <span className="display text-[22px] italic leading-none text-note">i.</span>
                <div className="space-y-3">
                  <div className="text-xs text-muted">This wallet signs a short note naming your handle and payout address. No gas, nothing moves.</div>
                  <Button variant="outline" className="w-full" loading={busy === "sign"} disabled={busy === "check"} onClick={sign}>
                    {text ? "Sign again" : "Sign the proof"}
                  </Button>
                  {text && (
                    <div className="space-y-2">
                      <textarea
                        readOnly
                        value={text}
                        rows={7}
                        aria-label="Signed proof"
                        onFocus={(e) => e.currentTarget.select()}
                        className="num block w-full resize-none break-all border border-ink/15 bg-paper px-3 py-2 text-[12px] leading-relaxed outline-none focus:border-ink"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
                        <a
                          href="https://gist.github.com"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center border border-ink/70 px-3 text-[12.5px] font-semibold transition-colors hover:bg-ink hover:text-paper max-md:h-10"
                        >
                          Open gist.github.com
                        </a>
                      </div>
                      <div className="text-xs text-muted">
                        Create a gist with only this text, signed in to GitHub as @{handle}. Any file name works. Make it public: open the menu on the
                        green button and choose Create public gist.
                      </div>
                    </div>
                  )}
                </div>
              </li>
              <li className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2">
                <span className="display text-[22px] italic leading-none text-note">ii.</span>
                <div className="space-y-2">
                  <div className="flex items-end gap-2">
                    <Input
                      className="min-w-0 flex-1"
                      label="Gist link"
                      value={gist}
                      onChange={(e) => {
                        setGist(e.target.value);
                        setCheckError("");
                      }}
                      placeholder={`https://gist.github.com/${handle}/…`}
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={!!checkError}
                    />
                    <Button variant="sun" loading={busy === "check"} disabled={!gist.trim() || busy === "sign"} onClick={check}>Check</Button>
                  </div>
                  {checkError && <div role="alert" className="break-words border-l-4 border-rose/60 bg-rose-soft px-2.5 py-1.5 text-xs text-rose">{checkError}</div>}
                </div>
              </li>
            </ol>
          </>
        )}
      </div>
    </Card>
  );
}
