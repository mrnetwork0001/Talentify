import { serve } from "@hono/node-server";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import type { SerializedSession } from "@altananetwork/sdk";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { loadConfig } from "./config.ts";
import { AgentError, SIGNED_MESSAGES, Talentify, explain } from "./talentify.ts";
import { GITHUB_LOGIN, verifyGithubSignature, type PullRequestEvent } from "./providers/github.ts";
import type { SelfStatus } from "./providers/identity.ts";

const cfg = loadConfig();
const tf = await Talentify.create(cfg);

const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
const sig = z.string().regex(/^0x[0-9a-fA-F]+$/);
const passkeyPublicKey = z.string().regex(/^0x[0-9a-fA-F]{128}$/, "flat P256 public key (x || y)").transform((k) => k as Hex);
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform((a) => getAddress(a));

const app = new Hono<{ Variables: { selfAgent: SelfStatus } }>();

app.use("*", cors({ origin: (o) => o ?? "*", allowMethods: ["GET", "POST"], allowHeaders: ["content-type", "x-self-agent-address", "x-self-agent-signature", "x-self-agent-timestamp", "payment-signature", "x-payment"], exposeHeaders: ["payment-required", "payment-response"] }));

const hits = new Map<string, number[]>();
const rateLimit: MiddlewareHandler = async (c, next) => {
  const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= cfg.httpRateLimitPerMin) return c.json({ error: "Too many requests" }, 429);
  list.push(now);
  hits.set(ip, list);
  await next();
};
app.use("/api/*", rateLimit);
app.use("/x402/*", rateLimit); // the claim endpoint reads Self's registry per request: same per-IP limit

app.onError((e, c) => {
  if (e instanceof z.ZodError) return c.json({ error: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, 400);
  const status = e instanceof AgentError ? e.status : 500;
  if (status >= 500) console.error(e);
  return c.json({ error: explain(e) }, status as 400);
});

const body = async <T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> => schema.parse(await c.req.json().catch(() => ({})));

// ───────────────────────────────────────────── meta

app.get("/health", (c) => c.json({ ok: true, chainId: cfg.chainId }));
app.get("/.well-known/agent-registration.json", (c) => c.json(tf.registrationFile()));

app.get("/api/config", (c) =>
  c.json({
    chainId: cfg.chainId,
    local: cfg.local,
    registry: tf.registry,
    agent: tf.agentAddress,
    usdt: tf.usdt,
    tokens: tf.tokens,
    addresses: cfg.addresses,
    attributionCode: cfg.attributionCode,
    autopay: cfg.autopay,
    // Without a Textile live key the client's wallet co-signs each quote's taker proof when paying.
    takerProofRequired: cfg.providers.fx === "textile" && !cfg.textile.apiKey,
    providers: { fx: tf.fx.name, wallet: tf.wallet.name, identity: tf.self.name },
    erc8004: { agentId: tf.agentId()?.toString() ?? null, scanUrl: cfg.erc8004.scanUrl, registration: tf.store.data.agentRegistration ?? null },
    x402: { enabled: cfg.x402.enabled, claimPrice: cfg.x402.claimPrice, lookup: !!cfg.x402.lookupUrl },
    github: { webhookUrl: `${cfg.publicUrl}/webhooks/github`, secretConfigured: !!cfg.github.webhookSecret },
    sessionAllowlist: tf.sessionAllowlist(),
    altana: tf.altanaConfig(),
  }),
);

/** Exact text a client signs for repo links, claim settings, CSV payroll and Altana sessions, and a contributor signs to prove their GitHub. */
app.get("/api/messages", (c) => {
  const q = z.object({
    type: z.enum(["connectRepo", "claims", "payroll", "altana-session", "altana-revoked", "altana-wallet", "github-proof"]),
    client: address.optional(),
    repo: z.string().optional(),
    enabled: z.string().optional(),
    csv: z.string().optional(),
    wallet: address.optional(),
    key: address.optional(),
    passkey: passkeyPublicKey.optional(),
    handle: z.string().transform((h) => h.replace(/^@/, "").trim()).pipe(z.string().regex(GITHUB_LOGIN, "a GitHub username")).optional(),
    address: address.optional(),
  }).parse(c.req.query());
  const need = <T,>(v: T | undefined, name: string): T => {
    if (v === undefined) throw new AgentError(`${name} is required for ${q.type}`);
    return v;
  };
  if (q.type === "github-proof") return c.json({ message: SIGNED_MESSAGES.githubProof(need(q.handle, "handle"), need(q.address, "address")) });
  const client = need(q.client, "client");
  const message =
    q.type === "connectRepo" ? SIGNED_MESSAGES.connectRepo(q.repo ?? "", client)
    : q.type === "claims" ? SIGNED_MESSAGES.claims(q.enabled === "true", client)
    : q.type === "altana-session" ? SIGNED_MESSAGES.altanaSession(client, need(q.wallet, "wallet"), need(q.key, "key"))
    : q.type === "altana-revoked" ? SIGNED_MESSAGES.altanaRevoked(client, need(q.wallet, "wallet"), need(q.key, "key"))
    : q.type === "altana-wallet" ? SIGNED_MESSAGES.altanaWallet(client, need(q.wallet, "wallet"), need(q.passkey, "passkey"))
    : SIGNED_MESSAGES.payroll(client, keccak256(toHex(q.csv ?? "")));
  return c.json({ message });
});

app.get("/api/stats", async (c) => c.json(await tf.stats()));

/** Indicative Textile price for $1 in every corridor, cached for a minute (landing-page rate board). */
let ratesCache: { at: number; data: unknown } | undefined;
/** Weekly spend limits a session needs for the payout stablecoins at a given USD₮ cap (see Talentify.sessionSpendLimits). */
app.get("/api/altana/spend-limits", async (c) => {
  const cap = z.string().regex(/^\d{1,15}$/).parse(c.req.query("capUsdt") ?? "");
  const limits = await tf.sessionSpendLimits(BigInt(cap));
  return c.json(limits.map((l) => ({ token: l.token, limit: l.limit.toString(), period: l.period })));
});

app.get("/api/rates", async (c) => {
  if (ratesCache && Date.now() - ratesCache.at < 60_000) return c.json(ratesCache.data);
  const data = await Promise.all(
    tf.tokens.map(async (t) => {
      try {
        const p = await tf.fx.preview({ buyToken: t, sellAmount: 1_000_000n });
        return { token: t.address, symbol: t.symbol, country: t.country, currency: t.currency, prefix: t.prefix, perUsd: Number(p.buyAmount) / 10 ** t.decimals, provider: tf.fx.name };
      } catch {
        return { token: t.address, symbol: t.symbol, country: t.country, currency: t.currency, prefix: t.prefix, perUsd: null, provider: tf.fx.name };
      }
    }),
  );
  ratesCache = { at: Date.now(), data };
  return c.json(data);
});

// ───────────────────────────────────────────── contributors & Self Agent ID

app.get("/api/contributors", async (c) => c.json(await tf.listContributors()));
app.get("/api/contributors/by-address/:address", async (c) => {
  const found = await tf.contributorByAddress(address.parse(c.req.param("address")));
  return found ? c.json(found) : c.json({ error: "Not a verified contributor" }, 404);
});
app.get("/api/self/:address", async (c) => c.json(await tf.selfStatus(address.parse(c.req.param("address")))));
// Local test chain only: never exposed on Celo mainnet.
if (cfg.local) {
  app.post("/api/self/simulate", async (c) => {
    const { address: a } = await body(c, z.object({ address }));
    return c.json(await tf.self.simulateRegistration(a));
  });
}

// ───────────────────────────────────────────── contributions

app.get("/api/contributions", async (c) => {
  const q = z.object({ client: address.optional(), contributor: address.optional(), status: z.enum(["pending", "approved", "paid", "rejected"]).optional() }).parse(c.req.query());
  return c.json(await tf.listContributions(q));
});
app.get("/api/contributions/:id", async (c) => c.json(await tf.getContribution(hex32.parse(c.req.param("id")) as Hex)));
app.post("/api/descriptions", async (c) => {
  const { text } = await body(c, z.object({ text: z.string().min(1).max(500) }));
  return c.json({ hash: tf.saveDescription(text) });
});
app.get("/api/pending", async (c) => {
  const client = c.req.query("client");
  return c.json({ pending: await tf.listPending(client ? address.parse(client) : undefined), held: tf.heldPayouts() });
});

// ───────────────────────────────────────────── wallet, quotes, payouts

app.get("/api/session/:client", async (c) => c.json(await tf.sessionStatus(address.parse(c.req.param("client")) as Address)));

/** Altana passkey wallets: the client grants a session in the browser to a key the agent derives per client and wallet. */
app.get("/api/altana/session-key/:wallet", (c) => {
  const q = z.object({ client: address, epoch: z.coerce.number().int().min(0).optional() }).parse(c.req.query());
  return c.json(tf.altanaSessionKey(q.client, address.parse(c.req.param("wallet")), q.epoch));
});
app.get("/api/altana/passkey/:client", (c) => {
  const q = z.object({ wallet: address.optional() }).parse(c.req.query());
  const found = tf.altanaPasskey(address.parse(c.req.param("client")), q.wallet);
  return found ? c.json(found) : c.json({ error: "No passkey wallet saved for this client" }, 404);
});
const passkeyCredential = z.object({
  kind: z.literal("webauthn"),
  id: z.string().regex(/^[A-Za-z0-9_-]{1,1024}$/, "base64url credential id"),
  publicKey: passkeyPublicKey,
  rpId: z.string().min(1).max(253).optional(),
});
/** Saved right after the wallet is created, before the client funds it. */
app.post("/api/altana/passkey", async (c) => {
  const b = await body(c, z.object({ client: address, wallet: address, passkey: passkeyCredential, signature: sig }));
  return c.json(await tf.saveAltanaPasskey(b.client, { wallet: b.wallet, passkey: b.passkey, signature: b.signature as Hex }));
});
const serializedSession = z.object({
  walletAddress: address,
  publicKey: z.string().regex(/^0x04[0-9a-fA-F]{128}$/, "uncompressed secp256k1 public key"),
  permissions: z.object({
    calls: z.array(z.object({ to: address.optional(), signature: z.string().min(1).max(200).optional() }).refine((p) => p.to || p.signature, "a call rule needs to or signature")).max(64).optional(),
    spend: z.array(z.object({ limit: z.string().regex(/^\d+$/), period: z.enum(["minute", "hour", "day", "week", "month", "year"]), token: address.optional() })).max(16).optional(),
  }),
  expiry: z.number().int().positive(),
});
app.post("/api/altana/session", async (c) => {
  const b = await body(c, z.object({ client: address, epoch: z.number().int().min(0), session: serializedSession, passkey: passkeyCredential.optional(), signature: sig }));
  return c.json(await tf.adoptAltanaSession(b.client, { epoch: b.epoch, session: b.session as SerializedSession, passkey: b.passkey, signature: b.signature as Hex }));
});
app.post("/api/altana/revoked", async (c) => {
  const b = await body(c, z.object({ client: address, signature: sig }));
  return c.json(await tf.forgetAltanaSession(b.client, b.signature as Hex));
});

app.get("/api/quote", async (c) => {
  const q = z.object({ token: address, amount: z.string().regex(/^[1-9]\d{0,59}$/, "amount in token units, above zero") }).parse(c.req.query());
  try {
    return c.json(await tf.quote(tf.token(q.token), BigInt(q.amount)));
  } catch (e) {
    if (e instanceof AgentError) throw e;
    // Textile turning a quote down is an answer, not a server fault: bad input is 400, no maker for the size is 409
    const msg = e instanceof Error ? e.message : String(e);
    throw new AgentError(msg, / 400: /.test(msg) ? 400 : /has no .* quote/.test(msg) ? 409 : 502);
  }
});

/** Anyone may nudge the agent; it only ever pays approved work, within the client's wallet session. */
const takerProof = z.object({ nonce: hex32, issuedAt: z.number().int().positive(), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) });
const takerProofs = z.record(z.string(), takerProof).optional();
app.post("/api/payouts/:id/execute", async (c) => {
  const { takerProofs: proofs } = await body(c, z.object({ takerProofs }));
  return c.json(await tf.pay([hex32.parse(c.req.param("id")) as Hex], { takerProofs: proofs as never }));
});
app.post("/api/payroll", async (c) => {
  const { ids, takerProofs: proofs } = await body(c, z.object({ ids: z.array(hex32).min(1).max(25), takerProofs }));
  return c.json(await tf.pay(ids as Hex[], { takerProofs: proofs as never }));
});
app.post("/api/payroll/csv", async (c) => {
  const b = await body(c, z.object({ client: address, csv: z.string().min(3).max(20_000), signature: sig }));
  return c.json(await tf.payrollFromCsv(b.client, b.csv, b.signature as Hex));
});

app.get("/api/receipts/:ref", async (c) => c.json(await tf.receipt(hex32.parse(c.req.param("ref")) as Hex)));
app.get("/api/ledger", async (c) => c.json((await tf.listContributions({ status: "paid" })).sort((a, b) => b.paidAt - a.paidAt)));

// ───────────────────────────────────────────── GitHub: pay on merge

app.get("/api/github/repos", async (c) => c.json(tf.reposOf(address.parse(c.req.query("client")))));
app.post("/api/github/repos", async (c) => {
  const b = await body(c, z.object({ client: address, repo: z.string().min(3).max(140), signature: sig }));
  return c.json(await tf.connectRepo(b.client, b.repo, b.signature as Hex));
});
/** Prove your GitHub: the contributor publishes MESSAGES.githubProof and its signature in a public gist; the agent checks it. */
app.post("/api/github/prove", async (c) => {
  const b = await body(c, z.object({ address, gistUrl: z.string().min(1).max(300) }));
  return c.json(await tf.proveGithub(b.address, b.gistUrl));
});
/** { handle, verified, gistUrl?, verifiedAt? } - verifiedAt in ms; handle "" when the wallet registered none. */
app.get("/api/github/proof/:address", async (c) => c.json(await tf.githubProof(address.parse(c.req.param("address")))));
/** The agent's last account check for a handle. Cached only: a lookup spends GitHub's quota (or the client's x402 budget). */
app.get("/api/signals/:handle", (c) => {
  const handle = c.req.param("handle").replace(/^@/, "");
  const signal = tf.cachedSignal(handle);
  if (!signal) throw new AgentError(`No recent check for @${handle}. The agent checks an author when their bounty PR merges.`, 404);
  return c.json(signal);
});

app.post("/webhooks/github", async (c) => {
  const raw = await c.req.text();
  if (cfg.github.webhookSecret) {
    if (!verifyGithubSignature(cfg.github.webhookSecret, raw, c.req.header("x-hub-signature-256"))) return c.json({ error: "Bad signature" }, 401);
  } else if (!cfg.local) {
    return c.json({ error: "GITHUB_WEBHOOK_SECRET not configured" }, 503);
  }
  const event = c.req.header("x-github-event");
  if (event === "ping") return c.json({ ok: true });
  if (event !== "pull_request") return c.json({ ignored: event }, 202);
  const result = await tf.handlePullRequest(JSON.parse(raw) as PullRequestEvent);
  return c.json(result, result.handled ? 200 : 202);
});

// ───────────────────────────────────────────── x402 claims from Self-verified agents

app.get("/api/claims/:client", (c) => c.json({ enabled: tf.claimsEnabled(address.parse(c.req.param("client"))) }));
app.post("/api/claims/settings", async (c) => {
  const b = await body(c, z.object({ client: address, enabled: z.boolean(), signature: sig }));
  return c.json(await tf.setClaims(b.client, b.enabled, b.signature as Hex));
});

/** Self decides who is served: verified, fresh proof - checked before the agent is asked to pay. */
const requireSelfAgent: MiddlewareHandler<{ Variables: { selfAgent: SelfStatus } }> = async (c, next) => {
  const raw = await c.req.text();
  const v = await tf.self.verifyRequest({
    address: c.req.header("x-self-agent-address"),
    signature: c.req.header("x-self-agent-signature"),
    timestamp: c.req.header("x-self-agent-timestamp"),
    method: c.req.method,
    url: c.req.url,
    body: raw || undefined,
    // x402 clients may resend the same signed request with the payment attached: that retry is its own attempt
    paid: cfg.x402.enabled && !!tf.agentAddress && !!(c.req.header("payment-signature") || c.req.header("x-payment")),
  });
  if (!v.ok) return c.json({ error: v.error, selfAgentId: "required: sign with @selfxyz/agent-sdk" }, 403);
  c.set("selfAgent", v.status);
  await next();
};

app.use("/x402/claims", requireSelfAgent);
if (cfg.x402.enabled && tf.agentAddress) {
  const facilitator = new HTTPFacilitatorClient({
    url: cfg.x402.facilitatorUrl,
    createAuthHeaders: async () => {
      const h = cfg.x402.apiKey ? { "X-API-Key": cfg.x402.apiKey } : {};
      return { verify: h, settle: h, supported: h };
    },
  } as never);
  const server = new x402ResourceServer(facilitator);
  server.register("eip155:*", new ExactEvmScheme());
  app.use(
    paymentMiddleware(
      {
        "POST /x402/claims": {
          accepts: [{ scheme: "exact", network: `eip155:${cfg.chainId}`, payTo: tf.agentAddress, price: { amount: cfg.x402.claimPrice, asset: tf.usdt.address, extra: { name: "Tether USD", version: "1" } } }],
          description: "Submit a work claim to a Talentify client - Self Agent ID–verified agents only",
          mimeType: "application/json",
        },
      } as never,
      server,
    ),
  );
}
app.post("/x402/claims", async (c) => {
  const b = z.object({ client: address, amount: z.string().regex(/^\d+(\.\d+)?$/), description: z.string().min(3).max(500), ref: z.string().max(120).optional() }).parse(JSON.parse(await c.req.text()));
  return c.json(await tf.claim(c.get("selfAgent"), b));
});

// ───────────────────────────────────────────── boot

serve({ fetch: app.fetch, port: cfg.port }, () => {
  console.log(`Talentify agent on :${cfg.port} · chain ${cfg.chainId} · registry ${tf.registry}`);
  console.log(`  agent ${tf.agentAddress ?? "(read-only)"} · fx=${tf.fx.name} wallet=${tf.wallet.name} identity=${tf.self.name} · x402=${cfg.x402.enabled} · tag=${cfg.attributionCode}`);
});

tf.startAutopilot((m) => console.log(`[autopilot] ${m}`));
