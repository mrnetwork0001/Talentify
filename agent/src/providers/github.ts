import { createHmac, timingSafeEqual } from "node:crypto";
import type { GithubSignal } from "../store.ts";

/** Verify GitHub's X-Hub-Signature-256 over the raw body. */
export function verifyGithubSignature(secret: string, rawBody: string, header: string | undefined): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const got = Buffer.from(header);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export function signGithubBody(secret: string, rawBody: string) {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

/**
 * Bounty labels:
 *   `bounty:50000`        — 50,000 in the contributor's own payout currency
 *   `bounty:50000 cngn`   — 50,000 cNGN (must match the contributor's currency)
 *   `bounty:$25`          — US$25, converted to the contributor's currency at Textile's price
 */
export type Bounty = { kind: "usd"; usd: number } | { kind: "local"; amount: string; symbol?: string };

export function parseBounty(labels: { name: string }[]): Bounty | undefined {
  for (const l of labels) {
    const m = /^bounty[:\s]\s*(\$)?\s*([\d][\d_,]*(?:\.\d+)?)\s*([a-z]{3,5})?$/i.exec(l.name.trim());
    if (!m) continue;
    const n = m[2].replace(/[_,]/g, "");
    if (m[1]) return { kind: "usd", usd: Number(n) };
    return { kind: "local", amount: n, symbol: m[3]?.toLowerCase() };
  }
  return undefined;
}

export interface PullRequestEvent {
  action: string;
  pull_request: {
    number: number;
    title: string;
    html_url: string;
    merged: boolean;
    merged_at: string | null;
    user: { login: string };
    labels: { name: string }[];
  };
  repository: { full_name: string };
}

/**
 * Light anti-abuse signal before the agent approves a bounty. When an x402 lookup is configured the agent
 * buys it from the client's wallet session (pays its own way, inside the cap); otherwise it reads GitHub's
 * free public API.
 */
export async function githubSignal(
  handle: string,
  opts: { minAccountAgeDays: number; token?: string; paidFetch?: (url: string) => Promise<Response>; lookupUrl?: string },
): Promise<GithubSignal> {
  const base: GithubSignal = { handle, checkedAt: Date.now(), via: "github-api", ok: false };
  try {
    let profile: { created_at?: string; public_repos?: number; followers?: number } | undefined;
    if (opts.paidFetch && opts.lookupUrl) {
      const res = await opts.paidFetch(opts.lookupUrl.replace("{handle}", encodeURIComponent(handle)));
      if (!res.ok) throw new Error(`paid lookup ${res.status}`);
      const j = (await res.json()) as Record<string, unknown>;
      const p = (j.data ?? j.profile ?? j) as Record<string, unknown>;
      profile = { created_at: p.created_at as string, public_repos: p.public_repos as number, followers: p.followers as number };
      base.via = "x402";
    } else {
      const res = await fetch(`https://api.github.com/users/${encodeURIComponent(handle)}`, {
        headers: { "user-agent": "talentify-agent", accept: "application/vnd.github+json", ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
      });
      if (res.status === 404) return { ...base, reason: "GitHub user not found" };
      if (!res.ok) throw new Error(`github ${res.status}`);
      profile = (await res.json()) as typeof profile;
    }
    const ageDays = profile?.created_at ? Math.floor((Date.now() - Date.parse(profile.created_at)) / 86_400_000) : undefined;
    const ok = ageDays === undefined || ageDays >= opts.minAccountAgeDays;
    return {
      ...base,
      accountAgeDays: ageDays,
      publicRepos: profile?.public_repos,
      followers: profile?.followers,
      ok,
      reason: ok ? undefined : `Account is ${ageDays} days old (minimum ${opts.minAccountAgeDays})`,
    };
  } catch (e) {
    // Signal lookups never block a payout outright; an unreachable lookup leaves the bounty for a human.
    return { ...base, ok: false, reason: `Signal lookup unavailable: ${(e as Error).message}` };
  }
}
