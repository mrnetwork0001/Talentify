"use client";

import { useState } from "react";
import { useConfig } from "wagmi";
import { signMessage } from "wagmi/actions";
import { type ContributorDTO } from "@talentify/shared";
import { useQueryClient } from "@tanstack/react-query";
import { messageFor, post, useGithubProof } from "@/lib/api";
import { explain } from "@/lib/tx";
import { useToast } from "@/components/toast";
import { Button, Card, CardHeader, Input } from "@/components/ui";
import { Stamp } from "@/components/ornaments";

/** A GitHub username: letters, digits and hyphens, at most 39 characters (the agent checks the same). */
export const GITHUB_LOGIN = /^[A-Za-z0-9-]{1,39}$/;
export const bareHandle = (h: string) => h.replace(/^@/, "").trim();

/**
 * Whether a wallet's registered GitHub handle is proven. A thin wrapper over useGithubProof: the agent answers
 * `{ handle: "", verified: false }` for a wallet that isn't a contributor, so `handle` is undefined then.
 */
export function useGithubVerified(address?: string): { handle?: string; verified: boolean; loading: boolean } {
  const proof = useGithubProof(address);
  return { handle: proof.data?.handle || undefined, verified: !!proof.data?.verified, loading: !!address && proof.isLoading };
}

/** `verifiedAt` from the agent is in ms. */
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Prove your GitHub: the payout wallet signs a note naming the handle, the contributor publishes it as a public
 * gist on that GitHub account, and the agent checks both. Merged bounty PRs pay out automatically only once proven.
 */
export function GithubProofCard({ me }: { me: ContributorDTO }) {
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
      // Every ["github-proof", …] entry, not just this card's: the sidebar and More screen ask under the connected wallet's address.
      await Promise.all([qc.invalidateQueries({ queryKey: ["github-proof"] }), qc.invalidateQueries({ queryKey: ["me"] }), qc.invalidateQueries({ queryKey: ["contributors"] })]);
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
