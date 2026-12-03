/**
 * Offline check of "Prove your GitHub": gist link parsing, the gist fetch (mocked) and the owner + signature checks,
 * with a throwaway key. No network: the global fetch is replaced by one that fails the test.
 *
 *   cd agent && npx tsx scripts/test-github-proof.mts
 */
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  GistProofError,
  MAX_GIST_FILE_BYTES,
  fetchGist,
  findProofLines,
  githubProofMessage,
  noteRateLimit,
  parseGistId,
  verifyGistProof,
  type Gist,
} from "../src/providers/github.ts";

globalThis.fetch = (async (url: string) => {
  throw new Error(`network is off in this test (tried ${url})`);
}) as typeof fetch;

let passed = 0;
const test = async (name: string, fn: () => unknown) => {
  try {
    await fn();
    passed++;
    console.log(`ok    ${name}`);
  } catch (e) {
    console.error(`FAIL  ${name}\n      ${(e as Error).message}`);
    process.exitCode = 1;
  }
};
const rejects = async (p: Promise<unknown>, match: RegExp, status = 400) => {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof GistProofError, `expected GistProofError, got ${(e as Error)?.message}`);
    assert.match(e.message, match);
    assert.equal(e.status, status);
    return true;
  });
};

const me = privateKeyToAccount(generatePrivateKey());
const someoneElse = privateKeyToAccount(generatePrivateKey());
const handle = "Ada-Lovelace";
const message = githubProofMessage(handle, me.address.toLowerCase());
const signature = await me.signMessage({ message });
const gistId = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d";

const gist = (over: Partial<Gist> = {}, content = `${message}\nSignature: ${signature}\n`): Gist => ({
  id: gistId,
  html_url: `https://gist.github.com/${gistId}`,
  public: true,
  owner: { login: "ada-lovelace", id: 1 },
  fork_of: null,
  history: [{ user: { login: "ada-lovelace" } }],
  files: { "talentify.txt": { filename: "talentify.txt", size: content.length, truncated: false, content } },
  ...over,
});
const expect = { handle, address: me.address, message };

// ── message

await test("message uses the checksummed payout address and the handle without @", () => {
  assert.equal(message, `Talentify: my GitHub is @Ada-Lovelace, payouts to ${me.address}.`);
});

// ── gist links

await test("parses gist links", () => {
  assert.equal(parseGistId(`https://gist.github.com/ada-lovelace/${gistId}`), gistId);
  assert.equal(parseGistId(`https://gist.github.com/${gistId}`), gistId);
  assert.equal(parseGistId(`  https://gist.github.com/ada-lovelace/${gistId}/  `), gistId);
  assert.equal(parseGistId(`https://gist.github.com/ada-lovelace/${gistId}#file-talentify-txt`), gistId);
  assert.equal(parseGistId(`https://gist.github.com/ada-lovelace/${gistId}?permalink=1`), gistId);
  assert.equal(parseGistId(`gist.github.com/ada-lovelace/${gistId}`), gistId);
  assert.equal(parseGistId(`https://gist.github.com/${gistId}.git`), gistId);
  assert.equal(parseGistId(`https://gist.github.com/ada-lovelace/${gistId.toUpperCase()}`), gistId);
  assert.equal(parseGistId("https://gist.github.com/octocat/1"), "1");
});

await test("refuses links that are not gists", () => {
  for (const bad of [
    "",
    "not a link",
    `https://github.com/ada-lovelace/${gistId}`,
    `https://gist.github.com.evil.example/ada-lovelace/${gistId}`,
    `https://gist.github.com:8443/ada-lovelace/${gistId}`,
    `https://user:pass@gist.github.com/ada-lovelace/${gistId}`,
    "https://gist.github.com/ada-lovelace",
    "https://gist.github.com/ada-lovelace/not-hex",
    `https://gist.github.com/ada-lovelace/${"a".repeat(65)}`,
    `https://gist.github.com/bad_user!/${gistId}`,
    `ftp://gist.github.com/${gistId}`,
    `https://gist.github.com/${"a".repeat(300)}`,
  ]) {
    assert.throws(() => parseGistId(bad), GistProofError, `accepted ${JSON.stringify(bad)}`);
  }
});

// ── proof lines

await test("reads a file holding only the message and its signature (CRLF, spaces, blank lines)", () => {
  const r = findProofLines(`\r\n  ${message}  \r\n\r\nSignature: ${signature}\r\n\r\n`, message);
  assert.equal(r.message, true);
  assert.equal(r.signature, signature);
  assert.equal(findProofLines(`Talentify: my GitHub is @mallory, payouts to ${me.address}.`, message).otherProofLine?.startsWith("Talentify: my GitHub is @mallory"), true);
});

await test("a file with any other text, or the lines in the wrong order, holds no proof", () => {
  for (const text of [
    `# Talentify\n${message}\nSignature: ${signature}\n`,
    `${message}\nSignature: ${signature}\nthanks`,
    `Signature: ${signature}\n${message}\n`,
    `${message}\nSignature: ${signature}\nSignature: ${signature}\n`,
    `\`\`\`\n${message}\nSignature: ${signature}\n\`\`\``,
  ]) {
    const r = findProofLines(text, message);
    assert.equal(r.signature, undefined, `accepted ${JSON.stringify(text)}`);
    assert.equal(r.problem, "extra-text");
  }
  assert.equal(findProofLines(`${message}\n`, message).problem, "no-signature");
  assert.equal(findProofLines(`${message}\nSignature: 0x12\n`, message).problem, "no-signature");
});

// ── verification

await test("accepts a public gist on the handle's account signed by the payout wallet", async () => {
  const r = await verifyGistProof(gist(), expect);
  assert.equal(r.gistId, gistId);
  assert.equal(r.gistUrl, `https://gist.github.com/${gistId}`);
  assert.equal(r.owner, "ada-lovelace");
  assert.equal(r.ownerId, 1);
  assert.equal(r.signature, signature);
});

await test("accepts the proof file among other files", async () => {
  const notes = "my notes\n";
  const proof = `\n${message}\n\nSignature: ${signature}\n`;
  const r = await verifyGistProof(gist({ files: { "notes.md": { size: notes.length, content: notes }, "proof.md": { filename: "proof.md", size: proof.length, content: proof } } }), expect);
  assert.equal(r.filename, "proof.md");
});

await test("refuses the proof quoted inside a larger file", async () => {
  const readme = `# My project\n\n${"Some text.\n".repeat(100)}\n    ${message}\n    Signature: ${signature}\n\n${"More text.\n".repeat(100)}`;
  await rejects(verifyGistProof(gist({}, readme), expect), /must hold only the two lines/);
});

await test("refuses a gist owned by someone else", () =>
  rejects(verifyGistProof(gist({ owner: { login: "mallory", id: 2 } }), expect), /^That gist belongs to @mallory, not @Ada-Lovelace\. Sign in to GitHub as @Ada-Lovelace and create the gist there\.$/));
await test("refuses a gist with no owner", () => rejects(verifyGistProof(gist({ owner: null }), expect), /no owner/));
await test("refuses a gist whose owner has no account number", () => rejects(verifyGistProof(gist({ owner: { login: "ada-lovelace" } }), expect), /no owner/));
await test("refuses a fork, even of a gist with a valid proof", () => rejects(verifyGistProof(gist({ fork_of: { id: "abc123" } }), expect), /fork/));
await test("refuses a gist with revisions by someone else", () =>
  rejects(verifyGistProof(gist({ history: [{ user: { login: "ada-lovelace" } }, { user: { login: "mallory" } }] }), expect), /changes by someone other than @ada-lovelace/));
await test("refuses a secret gist", () => rejects(verifyGistProof(gist({ public: false }), expect), /secret/));

await test("refuses a signature from another wallet", async () => {
  const forged = await someoneElse.signMessage({ message });
  await rejects(verifyGistProof(gist({}, `${message}\nSignature: ${forged}\n`), expect), /^The signature does not match your payout wallet$/);
});

await test("refuses a proof made for another payout wallet", async () => {
  const theirs = githubProofMessage(handle, someoneElse.address);
  const sig = await someoneElse.signMessage({ message: theirs });
  await rejects(verifyGistProof(gist({}, `${theirs}\nSignature: ${sig}\n`), expect), /different handle or wallet/);
});

await test("refuses the message without a signature line", () => rejects(verifyGistProof(gist({}, `${message}\n`), expect), /no 'Signature: 0x…' line/));
await test("refuses a gist without the proof", () => rejects(verifyGistProof(gist({}, "hello\n"), expect), /no file in that gist has the proof text/i));

await test("ignores files over 64 KB", async () => {
  const big = `${message}\nSignature: ${signature}\n${"x".repeat(MAX_GIST_FILE_BYTES)}`;
  await rejects(verifyGistProof(gist({ files: { "big.txt": { size: big.length, truncated: false, content: big } } }), expect), /no file in that gist has the proof text/i);
});

await test("reads a truncated file from its raw URL (mocked), only on gist.githubusercontent.com", async () => {
  const content = `${message}\nSignature: ${signature}\n`;
  const seen: string[] = [];
  const fakeFetch = async (url: string) => {
    seen.push(url);
    return new Response(content, { status: 200 });
  };
  const raw = `https://gist.githubusercontent.com/ada-lovelace/${gistId}/raw/abc/talentify.txt`;
  const r = await verifyGistProof(gist({ files: { "talentify.txt": { size: content.length, truncated: true, content: content.slice(0, 10), raw_url: raw } } }), expect, { fetch: fakeFetch });
  assert.equal(r.signature, signature);
  assert.deepEqual(seen, [raw]);

  seen.length = 0;
  await rejects(
    verifyGistProof(gist({ files: { "talentify.txt": { size: content.length, truncated: true, raw_url: "https://evil.example/raw.txt" } } }), expect, { fetch: fakeFetch }),
    /no file in that gist has the proof text/i,
  );
  assert.deepEqual(seen, []);
});

await test("stops reading a raw file past 64 KB", async () => {
  const fakeFetch = async () => new Response(`${message}\nSignature: ${signature}\n${"x".repeat(MAX_GIST_FILE_BYTES)}`, { status: 200 });
  await rejects(
    verifyGistProof(gist({ files: { "talentify.txt": { size: 100, truncated: true, raw_url: `https://gist.githubusercontent.com/a/${gistId}/raw/x` } } }), expect, { fetch: fakeFetch }),
    /too large/,
  );
});

// ── fetching the gist (mocked GitHub API)

const apiJson = (over: Record<string, unknown> = {}) => {
  const g = gist();
  return {
    url: `https://api.github.com/gists/${gistId}`,
    id: g.id,
    html_url: g.html_url,
    public: true,
    owner: { login: "ada-lovelace", id: 1 },
    fork_of: null,
    history: [{ user: { login: "ada-lovelace", id: 1 }, version: "abc" }],
    files: g.files,
    truncated: false,
    ...over,
  };
};

await test("fetches the gist from api.github.com with the token when configured", async () => {
  let call: { url: string; headers: Record<string, string> } | undefined;
  const fakeFetch = async (url: string, init?: RequestInit) => {
    call = { url, headers: init?.headers as Record<string, string> };
    assert.ok(init?.signal, "a timeout signal");
    return new Response(JSON.stringify(apiJson()), { status: 200, headers: { "content-type": "application/json" } });
  };
  const g = await fetchGist(gistId, { token: "test-token", fetch: fakeFetch });
  assert.equal(call?.url, `https://api.github.com/gists/${gistId}`);
  assert.equal(call?.headers.authorization, "Bearer test-token");
  assert.equal(call?.headers.accept, "application/vnd.github+json");
  assert.equal(g.owner?.login, "ada-lovelace");
  assert.equal(g.owner?.id, 1);
  assert.equal(g.public, true);
  assert.equal(g.fork_of, null);
  const r = await verifyGistProof(g, expect);
  assert.equal(r.gistId, gistId);

  await fetchGist(gistId, { fetch: fakeFetch });
  assert.equal(call?.headers.authorization, undefined);
});

await test("keeps fork_of, so a fork (owned by the victim) of an attacker's proof is refused", async () => {
  const fork = apiJson({ fork_of: { id: "f00d", owner: { login: "mallory", id: 2 } }, history: [{ user: { login: "mallory", id: 2 } }] });
  const g = await fetchGist(gistId, { fetch: async () => new Response(JSON.stringify(fork), { status: 200 }) });
  assert.deepEqual(g.fork_of, { id: "f00d" });
  await rejects(verifyGistProof(g, expect), /fork/);
});

await test("maps GitHub answers to plain errors", async () => {
  await rejects(fetchGist(gistId, { fetch: async () => new Response("{}", { status: 404 }) }), /Gist not found/, 404);
  await rejects(fetchGist(gistId, { fetch: async () => new Response("{}", { status: 403 }) }), /limiting requests.*within the hour/, 503);
  await rejects(fetchGist(gistId, { fetch: async () => new Response("{}", { status: 500 }) }), /answered 500/, 502);
  await rejects(fetchGist(gistId, { fetch: async () => new Response("not json", { status: 200 }) }), /could not read/, 502);
  await rejects(fetchGist(gistId, { fetch: async () => { throw new Error("ECONNRESET"); } }), /could not be reached/, 502);
  await rejects(fetchGist(gistId, { fetch: async () => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); } }), /too long/, 502);
  await rejects(fetchGist(gistId, { fetch: async () => new Response("x".repeat(1_000_001), { status: 200 }) }), /too large/);
  await assert.rejects(fetchGist("../users/x", { fetch: async () => new Response("{}") }), GistProofError);
});

await test("says when GitHub's limit resets, and stops checking gists while a quarter of the quota is left", async () => {
  const reset = String(Math.floor(Date.now() / 1000) + 14 * 60);
  const limited = new Response("{}", { status: 403, headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } });
  await rejects(fetchGist(gistId, { fetch: async () => limited }), /Try again in about 14 minutes/, 503);
  // Nothing is sent while the quota is spent.
  let calls = 0;
  const counting = async () => (calls++, new Response(JSON.stringify(apiJson()), { status: 200 }));
  await rejects(fetchGist(gistId, { fetch: counting }), /Try again in about 14 minutes/, 503);
  assert.equal(calls, 0);
  // 15 of 60 left: gist checks wait; 16 left: they go ahead.
  noteRateLimit(new Headers({ "x-ratelimit-limit": "60", "x-ratelimit-remaining": "15", "x-ratelimit-reset": reset }));
  await rejects(fetchGist(gistId, { fetch: counting }), /limiting requests/, 503);
  noteRateLimit(new Headers({ "x-ratelimit-limit": "60", "x-ratelimit-remaining": "16", "x-ratelimit-reset": reset }));
  await fetchGist(gistId, { fetch: counting });
  assert.equal(calls, 1);
  const retry = new Response("{}", { status: 429, headers: { "retry-after": "60" } });
  await rejects(fetchGist(gistId, { fetch: async () => retry }), /Try again in a minute/, 503);
  noteRateLimit(new Headers({ "x-ratelimit-limit": "60", "x-ratelimit-remaining": "60", "x-ratelimit-reset": reset }));
});

await test("a gist JSON missing fields reads as secret and ownerless", async () => {
  const g = await fetchGist(gistId, { fetch: async () => new Response(JSON.stringify({ id: gistId }), { status: 200 }) });
  assert.equal(g.public, false);
  assert.equal(g.owner, null);
  assert.deepEqual(g.files, {});
  await rejects(verifyGistProof(g, expect), /secret/);
});

console.log(`\n${passed} passed${process.exitCode ? ", some failed" : ""}`);
