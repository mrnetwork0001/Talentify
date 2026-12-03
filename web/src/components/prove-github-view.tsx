"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useConnection } from "wagmi";
import { shortAddr } from "@talentify/shared";
import { useAgentConfig, useHydrated, useMe } from "@/lib/api";
import { ConnectButton } from "@/components/connect-modal";
import { GithubProofCard, useGithubVerified } from "@/components/github-proof";
import { Card, CardHeader, Empty, cx } from "@/components/ui";
import { Stamp } from "@/components/ornaments";

const NUMERALS = ["i", "ii", "iii"];

const STEPS = [
  {
    title: "Sign a note with your payout wallet",
    body: "The note names your GitHub handle and your payout address. Signing it costs no gas and moves no money.",
  },
  {
    title: "Publish it as a public gist",
    body: "Signed in to GitHub as yourself, paste the note into a new public gist on gist.github.com. Any file name works.",
  },
  {
    title: "Paste the link",
    body: "Talentify checks the gist's owner, that it isn't a fork, and that the signature matches your payout wallet. You only do this once.",
  },
];

const CHECKS = [
  "The gist is public.",
  "It belongs to the GitHub handle you registered.",
  "It isn't a fork, and nobody else has edited it.",
  "One file holds only the note and its Signature line.",
  "The signature comes from your payout wallet.",
  "The handle isn't already proven for another payout wallet.",
];

/** Matches the "sun" Button, for a link that leads somewhere instead of acting. */
const linkBtn =
  "flex h-[52px] w-full items-center justify-center bg-note px-6 text-[15px] font-semibold text-paper shadow-[inset_0_-2px_0_rgba(0,0,0,.3)] transition-colors hover:bg-note-2";

/**
 * Prove your GitHub: why it matters and what is checked, then the step that fits the connected wallet: connect,
 * register on the Passbook first, or the proof card itself.
 */
export function ProveGithubView() {
  const hydrated = useHydrated();
  const { address, isConnected } = useConnection();
  const connected = hydrated && isConnected && !!address;
  const cfg = useAgentConfig();
  const me = useMe(connected ? address : undefined);
  const contributor = me.data ?? undefined;
  const gh = useGithubVerified(contributor?.payoutAddress);
  const proven = !!contributor && contributor.status === "active" && (gh.verified || contributor.githubVerified);

  let panel: ReactNode;
  if (!hydrated) panel = <PanelLoading />;
  else if (!connected) panel = <ConnectFirst />;
  else if (cfg.isError) panel = <Empty title="Talentify agent is offline" body={<>Start it with <code className="num">pnpm agent</code> and refresh.</>} />;
  else if (!cfg.data || me.isLoading) panel = <PanelLoading />;
  else if (!contributor) panel = <SignUpFirst address={address} />;
  else
    panel = (
      <div className="space-y-3">
        <GithubProofCard me={contributor} />
        <Link href="/contributor" className="label inline-block py-1.5 !text-ink underline underline-offset-4">Open your passbook</Link>
      </div>
    );

  return (
    <div>
      <PageHead
        kicker="Get paid · GitHub"
        title={<>Prove your GitHub. <em className="text-note">Once.</em></>}
        sub="Link your GitHub account to your payout wallet with one signed gist, so your merged bounty PRs pay you automatically and nobody else who signs up with your handle can collect them."
        right={proven ? <Stamp tone="green" rotate={-3} className="thunk text-[10px]">Proven</Stamp> : undefined}
      />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)] xl:gap-12 max-md:gap-8">
        {/* first on phones, so the next step sits under the headline; the right-hand column on wide screens */}
        <div className="min-w-0 xl:order-last">{panel}</div>

        <div className="min-w-0 space-y-10 max-md:space-y-8">
          <section aria-labelledby="prove-github-how">
            <h2 id="prove-github-how" className="label !text-ink">How it works</h2>
            <ol className="mt-3 border-t-2 border-ink">
              {STEPS.map((s, i) => (
                <li key={s.title} className="grid grid-cols-[48px_minmax(0,1fr)] gap-4 border-b border-ink/15 py-5 max-md:grid-cols-[38px_minmax(0,1fr)] max-md:gap-3 max-md:py-4">
                  <span aria-hidden className={cx("display text-[40px] italic leading-none max-md:text-[32px]", proven ? "text-note" : "text-ink/30")}>
                    {NUMERALS[i]}.
                  </span>
                  <div className="min-w-0">
                    <h3 className="display text-[24px] leading-tight max-md:text-[21px]">{s.title}</h3>
                    <p className="mt-1 text-sm text-muted">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <Card>
            <CardHeader kicker="The gist check" title="What Talentify checks" />
            <ul className="px-5 py-2">
              {CHECKS.map((c) => (
                <li key={c} className="flex items-start gap-3 border-b border-ink/10 py-2.5 text-sm text-ink-2 last:border-b-0">
                  <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 bg-note" />
                  <span className="min-w-0">{c}</span>
                </li>
              ))}
            </ul>
            <p className="border-t border-ink/15 px-5 py-4 text-xs leading-relaxed text-muted">
              Talentify keeps GitHub's account number with the proof, so it doesn't pass to whoever takes your username later. PRs merged before you
              prove, and PRs from very new GitHub accounts, still wait for the client's approval.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** The app pages' masthead (same markup as the client desk's). */
function PageHead({ kicker, title, sub, right }: { kicker: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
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

function PanelLoading() {
  return (
    <Card>
      <div role="status" className="py-16 text-center text-sm text-muted">Loading…</div>
    </Card>
  );
}

function ConnectFirst() {
  return (
    <Card>
      <CardHeader kicker="Start here" title="Connect your payout wallet" />
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-2">Use the wallet your bounties are paid to. It signs the note in step i. Nothing is sent and nothing costs gas.</p>
        <ConnectButton size="lg" />
        <p className="text-xs text-muted">
          Not a contributor yet?{" "}
          <Link href="/contributor" className="font-semibold text-ink underline underline-offset-4">Sign up on the Passbook</Link> first. Your GitHub
          handle is entered there.
        </p>
      </div>
    </Card>
  );
}

function SignUpFirst({ address }: { address: string }) {
  return (
    <Card>
      <CardHeader kicker={`Passbook · ${shortAddr(address)}`} title="Sign up on the Passbook first" />
      <div className="space-y-4 p-5 text-sm">
        <p className="text-ink-2">
          This wallet isn't a registered contributor yet, so there is no GitHub handle to prove. Register on the Passbook with a Self passport check,
          then come back here.
        </p>
        <div className="border-l-4 border-sun bg-paper px-3 py-2.5 text-[13px] text-ink-2">
          <b>Fill in your GitHub handle when you register.</b> It is set once at sign-up and can't be added or changed later.
        </div>
        <Link href="/contributor" className={linkBtn}>Sign up on the Passbook</Link>
        <p className="text-xs text-muted">Registered with another wallet? Connect that one instead. The proof is tied to your payout wallet.</p>
      </div>
    </Card>
  );
}
