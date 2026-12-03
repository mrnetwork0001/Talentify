import { createHmac, timingSafeEqual } from "node:crypto";
import { getAddress, verifyMessage, type Address, type Hex } from "viem";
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
 *   `bounty:50000`        - 50,000 in the contributor's own payout currency
 *   `bounty:50000 cngn`   - 50,000 cNGN (must match the contributor's currency)
 *   `bounty:$25`          - US$25, converted to the contributor's currency at Textile's price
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
    /** `id` is GitHub's account number, which a rename does not change */
    user: { login: string; id?: number };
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
      if (quotaWait(0)) throw new Error("github rate limit");
      const res = await fetch(`https://api.github.com/users/${encodeURIComponent(handle)}`, {
        headers: { "user-agent": "talentify-agent", accept: "application/vnd.github+json", ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
      });
      noteRateLimit(res.headers);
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

/** GitHub's REST quota as its last answer reported it. Gist checks leave a share of it for account signals. */
const quota = { limit: 0, remaining: Number.POSITIVE_INFINITY, resetAt: 0 };

/** Record GitHub's x-ratelimit-* headers (answers without them change nothing). */
export function noteRateLimit(headers: Headers) {
  const remaining = headers.get("x-ratelimit-remaining");
  if (remaining === null || !Number.isFinite(Number(remaining))) return;
  quota.remaining = Number(remaining);
  quota.limit = Number(headers.get("x-ratelimit-limit")) || quota.limit;
  quota.resetAt = (Number(headers.get("x-ratelimit-reset")) || 0) * 1000;
}

/** When GitHub's quota resets, if no more than `reserve` requests are left before then (ms since epoch). */
function quotaWait(reserve: number): number | undefined {
  return quota.resetAt > Date.now() && quota.remaining <= reserve ? quota.resetAt : undefined;
}

/** "in about 14 minutes", or "within the hour" when GitHub did not say. */
function retryWhen(at?: number) {
  if (!at || !Number.isFinite(at)) return "within the hour";
  const min = Math.ceil((at - Date.now()) / 60_000);
  return min <= 1 ? "in a minute" : `in about ${min} minutes`;
}

// ───────────────────────────────────────────── Prove your GitHub

/**
 * A contributor proves they own the GitHub account they registered: they sign `githubProofMessage` with their
 * payout wallet and publish it, with the signature, in a public gist on that account. The agent reads the gist
 * through GitHub's public API and checks the owner and the signature. Only proven handles are paid on merge
 * without the client's approval.
 */

/** A GitHub username: letters, digits and hyphens, at most 39 characters. */
export const GITHUB_LOGIN = /^[A-Za-z0-9-]{1,39}$/;

/** The line the contributor signs; the handle is the registered one, without the @. */
export const githubProofMessage = (handle: string, address: string) => `Talentify: my GitHub is @${handle}, payouts to ${getAddress(address)}.`;

/** A gist proof that failed a check, with the HTTP status the API should answer. */
export class GistProofError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Fields of GitHub's `GET /gists/{id}` answer the proof uses. */
export interface GistFile {
  filename?: string;
  size?: number;
  truncated?: boolean;
  content?: string;
  raw_url?: string;
}
export interface Gist {
  id: string;
  html_url: string;
  public: boolean;
  /** `id` is GitHub's account number, which a rename does not change */
  owner: { login: string; id?: number } | null;
  /** set when the gist is a fork of someone else's gist */
  fork_of: { id?: string } | null;
  /** who made each revision (most recent first) */
  history: { user: { login: string } | null }[];
  files: Record<string, GistFile | null>;
}

export interface VerifiedGistProof {
  gistId: string;
  gistUrl: string;
  owner: string;
  /** the owner's GitHub account number */
  ownerId: number;
  filename: string;
  signature: Hex;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
type GistFetchOptions = { token?: string; fetch?: FetchLike; timeoutMs?: number };

const GIST_TIMEOUT_MS = 8_000;
/** The API's JSON for a gist made only for the proof is a few kilobytes. */
const MAX_GIST_JSON_BYTES = 1_000_000;
/** Files larger than this are not read: the proof is two short lines. */
export const MAX_GIST_FILE_BYTES = 64 * 1024;
const MAX_FILES_CHECKED = 20;
const MAX_RAW_FETCHES = 3;
const MAX_HISTORY = 100;
const SIGNATURE_LINE = /^Signature:\s*(0x[0-9a-fA-F]{128,1024})$/i;
const GIST_ID = /^[0-9a-fA-F]{1,64}$/;

/** The gist id in https://gist.github.com/<user>/<id> or https://gist.github.com/<id>. */
export function parseGistId(link: string): string {
  const bad = new GistProofError("That is not a gist link. Paste the address of your gist, like https://gist.github.com/your-handle/1a2b3c…");
  const raw = link.trim();
  if (!raw || raw.length > 300) throw bad;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw bad;
  }
  if (url.hostname.toLowerCase() !== "gist.github.com" || url.port || url.username || url.password) throw bad;
  const parts = url.pathname.split("/").filter(Boolean);
  const candidate = parts.length === 1 ? parts[0] : parts.length >= 2 && GITHUB_LOGIN.test(parts[0]) ? parts[1] : undefined;
  const id = candidate?.replace(/\.git$/i, "");
  if (!id || !GIST_ID.test(id)) throw bad;
  return id.toLowerCase();
}

/** Read a response body as text, giving up past `max` bytes. */
async function readCapped(res: Response, max: number, tooLarge: string): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => {});
    throw new GistProofError(tooLarge);
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      throw new GistProofError(tooLarge);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** GET a GitHub URL with a timeout and a size cap; network failures become a 502. */
async function githubGet(url: string, headers: Record<string, string>, opts: GistFetchOptions, max: number, tooLarge: string) {
  try {
    const res = await (opts.fetch ?? fetch)(url, { headers: { "user-agent": "talentify-agent", ...headers }, signal: AbortSignal.timeout(opts.timeoutMs ?? GIST_TIMEOUT_MS) });
    noteRateLimit(res.headers);
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { status: res.status, text: "", headers: res.headers };
    }
    return { status: res.status, text: await readCapped(res, max, tooLarge), headers: res.headers };
  } catch (e) {
    if (e instanceof GistProofError) throw e;
    const timedOut = (e as Error).name === "TimeoutError" || (e as Error).name === "AbortError";
    throw new GistProofError(timedOut ? "GitHub took too long to answer. Try again in a moment." : `GitHub could not be reached: ${(e as Error).message}`, 502);
  }
}

const limited = (at?: number) => new GistProofError(`GitHub is limiting requests from the agent right now. Try again ${retryWhen(at)}.`, 503);

/**
 * The gist from GitHub's public API (Authorization only when the agent has a token). Gist checks stop while a
 * quarter of GitHub's quota is left, so merged bounties can still check their authors.
 */
export async function fetchGist(id: string, opts: GistFetchOptions = {}): Promise<Gist> {
  if (!GIST_ID.test(id)) throw new GistProofError("That is not a gist id");
  const waitUntil = quotaWait(Math.max(5, Math.ceil(quota.limit / 4)));
  if (waitUntil) throw limited(waitUntil);
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) };
  const res = await githubGet(`https://api.github.com/gists/${id}`, headers, opts, MAX_GIST_JSON_BYTES, "That gist is too large to check. Put the proof in a new gist on its own.");
  if (res.status === 404) throw new GistProofError("Gist not found. Check the link, and that the gist still exists.", 404);
  if (res.status === 403 || res.status === 429) {
    const retryAfter = Number(res.headers.get("retry-after"));
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const at = retryAfter > 0 ? Date.now() + retryAfter * 1000 : res.headers.get("x-ratelimit-remaining") === "0" && reset > 0 ? reset * 1000 : undefined;
    if (at) Object.assign(quota, { remaining: 0, resetAt: at });
    throw limited(at);
  }
  if (res.status !== 200) throw new GistProofError(`GitHub answered ${res.status} for that gist. Try again in a moment.`, 502);
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(res.text) as Record<string, unknown>;
  } catch {
    throw new GistProofError("GitHub sent an answer the agent could not read. Try again in a moment.", 502);
  }
  const owner = j.owner as { login?: unknown; id?: unknown } | null | undefined;
  const forkOf = j.fork_of as { id?: unknown } | null | undefined;
  const history = Array.isArray(j.history) ? (j.history as { user?: { login?: unknown } | null }[]).slice(0, MAX_HISTORY) : [];
  return {
    id: typeof j.id === "string" ? j.id : id,
    html_url: typeof j.html_url === "string" ? j.html_url : "",
    public: j.public === true,
    owner: owner && typeof owner.login === "string" ? { login: owner.login, ...(typeof owner.id === "number" ? { id: owner.id } : {}) } : null,
    // Anything but null or absent counts as a fork.
    fork_of: forkOf == null ? null : { id: typeof forkOf === "object" && typeof forkOf.id === "string" ? forkOf.id : undefined },
    history: history.map((h) => ({ user: h && h.user && typeof h.user.login === "string" ? { login: h.user.login } : null })),
    files: j.files && typeof j.files === "object" ? (j.files as Record<string, GistFile | null>) : {},
  };
}

/** A truncated file's full text, from GitHub's raw host only. */
async function fetchRawFile(rawUrl: string, opts: GistFetchOptions): Promise<string | undefined> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.hostname !== "gist.githubusercontent.com" || url.port) return undefined;
  const res = await githubGet(url.toString(), {}, { fetch: opts.fetch, timeoutMs: opts.timeoutMs }, MAX_GIST_FILE_BYTES, "A file in that gist is too large to check. Put the proof in a new gist on its own.");
  if (res.status !== 200) throw new GistProofError(`GitHub answered ${res.status} for a file in that gist. Try again in a moment.`, 502);
  return res.text;
}

/**
 * The proof in a file. The file must hold only the exact message line and then one `Signature: 0x…` line (blank
 * lines and surrounding spaces ignored), so a proof quoted inside a larger file does not count.
 */
export function findProofLines(
  text: string,
  message: string,
): { message: boolean; signature?: Hex; problem?: "no-signature" | "extra-text"; otherProofLine?: string } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.includes(message)) return { message: false, otherProofLine: lines.find((l) => l.startsWith("Talentify: my GitHub is")) };
  const sig = lines.length === 2 && lines[0] === message ? SIGNATURE_LINE.exec(lines[1]) : null;
  if (sig) return { message: true, signature: sig[1] as Hex };
  const noSignature = !lines.some((l) => SIGNATURE_LINE.test(l)) && lines.every((l) => l === message || /^signature:/i.test(l));
  return { message: true, problem: noSignature ? "no-signature" : "extra-text" };
}

/**
 * Check a gist proves `handle` for `address`: public, owned by the handle (any case), written by that account (not
 * a fork, no revisions by anyone else), and a file holding only the exact message and a signature of it by the
 * payout wallet. Large files are skipped; truncated ones are fetched raw.
 */
export async function verifyGistProof(gist: Gist, expect: { handle: string; address: Address; message: string }, opts: GistFetchOptions = {}): Promise<VerifiedGistProof> {
  if (gist.public !== true) throw new GistProofError("That gist is secret. Make it public from its page on GitHub, or create a new public gist with the proof.");
  const owner = gist.owner?.login;
  const ownerId = gist.owner?.id;
  if (!owner || typeof ownerId !== "number") throw new GistProofError(`That gist has no owner. Create it while signed in to GitHub as @${expect.handle}.`);
  if (owner.toLowerCase() !== expect.handle.toLowerCase()) {
    throw new GistProofError(`That gist belongs to @${owner}, not @${expect.handle}. Sign in to GitHub as @${expect.handle} and create the gist there.`);
  }
  // A fork, or a gist someone else edited, may carry another person's proof: only text the owner wrote counts.
  if (gist.fork_of) throw new GistProofError("That gist is a fork of someone else's gist. Create a new public gist of your own with the proof.");
  if (gist.history.some((h) => h.user && h.user.login.toLowerCase() !== owner.toLowerCase())) {
    throw new GistProofError(`That gist has changes by someone other than @${owner}. Create a new public gist of your own with the proof.`);
  }

  let messageSeen = false;
  let signatureSeen = false;
  let problem: "no-signature" | "extra-text" | undefined;
  let otherProofLine: string | undefined;
  let rawFetches = 0;
  for (const [name, file] of Object.entries(gist.files).slice(0, MAX_FILES_CHECKED)) {
    if (!file || (typeof file.size === "number" && file.size > MAX_GIST_FILE_BYTES)) continue;
    let text: string | undefined;
    if (!file.truncated && typeof file.content === "string") text = file.content;
    else if (typeof file.raw_url === "string" && rawFetches < MAX_RAW_FETCHES) {
      rawFetches++;
      text = await fetchRawFile(file.raw_url, opts);
    }
    if (text === undefined || Buffer.byteLength(text, "utf8") > MAX_GIST_FILE_BYTES) continue;
    const found = findProofLines(text, expect.message);
    otherProofLine ??= found.otherProofLine;
    if (!found.message) continue;
    messageSeen = true;
    if (!found.signature) {
      problem = problem === "extra-text" ? problem : found.problem;
      continue;
    }
    signatureSeen = true;
    const signature = found.signature;
    const ok = await verifyMessage({ address: expect.address, message: expect.message, signature }).catch(() => false);
    if (ok) {
      const gistUrl = /^https:\/\/gist\.github\.com\//.test(gist.html_url) ? gist.html_url : `https://gist.github.com/${owner}/${gist.id}`;
      return { gistId: gist.id, gistUrl, owner, ownerId, filename: file.filename ?? name, signature };
    }
  }
  if (!messageSeen) {
    throw new GistProofError(
      otherProofLine
        ? `The proof text in that gist is for a different handle or wallet. It must read exactly: ${expect.message}`
        : "No file in that gist has the proof text. Copy both lines from Talentify into the gist.",
    );
  }
  if (!signatureSeen) {
    throw new GistProofError(
      problem === "extra-text"
        ? "The file with the proof must hold only the two lines from Talentify: the message, then the Signature line. Remove any other text, or put the proof in a gist of its own."
        : "The gist has the proof text but no 'Signature: 0x…' line under it.",
    );
  }
  throw new GistProofError("The signature does not match your payout wallet");
}
