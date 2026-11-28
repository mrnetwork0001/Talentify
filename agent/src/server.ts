import { serve } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { getAddress, type Address, type Hex } from "viem";
import { loadConfig } from "./config.ts";
import { AgentError, Talentify, explain } from "./talentify.ts";

const cfg = loadConfig();
const tf = await Talentify.create(cfg);

const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform((a) => getAddress(a));

const app = new Hono();

app.use("*", cors({ origin: (o) => o ?? "*", allowMethods: ["GET", "POST"], allowHeaders: ["content-type"] }));

// simple per-IP rate limit
const hits = new Map<string, number[]>();
app.use("/api/*", async (c, next) => {
  const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= cfg.httpRateLimitPerMin) return c.json({ error: "Too many requests" }, 429);
  list.push(now);
  hits.set(ip, list);
  await next();
});

app.onError((e, c) => {
  if (e instanceof z.ZodError) return c.json({ error: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, 400);
  const status = e instanceof AgentError ? e.status : 500;
  if (status >= 500) console.error(e);
  return c.json({ error: explain(e) }, status as 400);
});

const body = async <T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> =>
  schema.parse(await c.req.json().catch(() => ({})));

// ───────────────────────────────────────────── meta

app.get("/health", (c) => c.json({ ok: true, chainId: cfg.chainId }));

app.get("/.well-known/agent-registration.json", (c) => c.json(tf.registrationFile()));

app.get("/api/config", (c) =>
  c.json({
    chainId: cfg.chainId,
    registry: tf.registry,
    usdt: tf.usdt,
    cngn: tf.cngn,
    fxAdapter: tf.fxAdapter,
    agent: tf.agentAddress,
    attributionTag: cfg.attributionTag,
    decimals: tf.decimals,
    maxSlippageBps: cfg.maxSlippageBps,
    autopay: cfg.autopay,
    providers: { fx: tf.fx.name, session: tf.session.name, identity: tf.identity.name },
    erc8004: tf.store.data.agentRegistration ?? null,
  }),
);

app.get("/api/stats", async (c) => c.json(await tf.stats()));

// ───────────────────────────────────────────── contributors

app.get("/api/contributors", async (c) => c.json(await tf.listContributors()));

app.get("/api/contributors/by-address/:address", async (c) => {
  const a = address.parse(c.req.param("address"));
  const found = await tf.contributorByAddress(a);
  return found ? c.json(found) : c.json({ error: "Not a verified contributor" }, 404);
});

app.post("/api/verify/start", async (c) => {
  const { address: a } = await body(c, z.object({ address }));
  return c.json(await tf.startVerification(a));
});

app.post("/api/verify/complete", async (c) => {
  const b = await body(c, z.object({
    sessionId: z.string().min(4),
    address,
    githubHandle: z.string().max(40).optional(),
    proof: z.unknown().optional(),
  }));
  return c.json(await tf.completeVerification(b.sessionId, b.address, b.githubHandle ?? "", b.proof));
});

// ───────────────────────────────────────────── contributions

app.get("/api/contributions", async (c) => {
  const q = z.object({
    client: address.optional(),
    contributor: address.optional(),
    status: z.enum(["pending", "approved", "paid", "rejected"]).optional(),
  }).parse(c.req.query());
  return c.json(await tf.listContributions(q));
});

app.get("/api/contributions/:id", async (c) => c.json(await tf.getContribution(hex32.parse(c.req.param("id")) as Hex)));

/** Store a description off-chain; the client then signs createContribution with the returned hash. */
app.post("/api/descriptions", async (c) => {
  const { text } = await body(c, z.object({ text: z.string().min(1).max(500) }));
  return c.json({ hash: tf.saveDescription(text) });
});

app.get("/api/pending", async (c) => {
  const client = c.req.query("client");
  return c.json({ pending: await tf.listPending(client ? address.parse(client) : undefined), held: tf.heldPayouts() });
});

// ───────────────────────────────────────────── session, quotes, payouts

app.get("/api/session/:client", async (c) => c.json(await tf.checkSession(address.parse(c.req.param("client")) as Address)));

app.get("/api/quote", async (c) => {
  const { amountCngn } = z.object({ amountCngn: z.string().regex(/^\d+$/, "amount in token units") }).parse(c.req.query());
  return c.json(await tf.quote(BigInt(amountCngn)));
});

/** Anyone may nudge the agent; it only ever pays approved contributions within the client's session. */
app.post("/api/payouts/:id/execute", async (c) => c.json(await tf.executePayout(hex32.parse(c.req.param("id")) as Hex)));

app.get("/api/receipts/:ref", async (c) => c.json(await tf.receipt(hex32.parse(c.req.param("ref")) as Hex)));

app.get("/api/ledger", async (c) => {
  const rows = await tf.listContributions({ status: "paid" });
  return c.json(rows.sort((a, b) => b.paidAt - a.paidAt));
});

// ───────────────────────────────────────────── boot

serve({ fetch: app.fetch, port: cfg.port }, () => {
  console.log(`Talentify agent on :${cfg.port} · chain ${cfg.chainId} · registry ${tf.registry}`);
  console.log(`  agent ${tf.agentAddress ?? "(read-only)"} · fx=${tf.fx.name} session=${tf.session.name} identity=${tf.identity.name} · autopay=${cfg.autopay}`);
});

tf.startAutopilot((m) => console.log(`[autopilot] ${m}`));
