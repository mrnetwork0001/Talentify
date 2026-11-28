import { z } from "zod";
import { deployments } from "@talentify/shared";
import type { Address, Hex } from "viem";

const hexKey = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "must be a 0x-prefixed 32-byte hex private key");
const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x address");
const bool = z
  .string()
  .optional()
  .transform((v) => v === undefined || v === "" ? undefined : ["1", "true", "yes", "on"].includes(v.toLowerCase()));

/** Anvil's well-known dev keys. Public — only ever used on chain 31337. */
export const ANVIL_KEYS = {
  deployer: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  agent: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  client: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  contributors: [
    "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
    "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
    "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
  ],
} as const;

const Env = z.object({
  CHAIN_ID: z.coerce.number().default(31337),
  RPC_URL: z.string().url().optional(),
  AGENT_PRIVATE_KEY: hexKey.optional(),
  /** Local/demo only: lets the CLI sign client-side actions (create-session). */
  CLIENT_PRIVATE_KEY: hexKey.optional(),

  REGISTRY_ADDRESS: addr.optional(),
  USDT_ADDRESS: addr.optional(),
  CNGN_ADDRESS: addr.optional(),
  FX_ADAPTER_ADDRESS: addr.optional(),
  DEPLOYED_AT_BLOCK: z.coerce.bigint().optional(),
  ATTRIBUTION_TAG: z.string().max(32).default("celo_talentify_v1"),

  FX_PROVIDER: z.enum(["mock", "textile"]).default("mock"),
  SESSION_PROVIDER: z.enum(["registry", "altana"]).default("registry"),
  IDENTITY_PROVIDER: z.enum(["mock", "self"]).default("mock"),
  ALLOW_MOCKS_ON_MAINNET: bool,

  MAX_SLIPPAGE_BPS: z.coerce.number().int().min(0).max(500).default(100),
  QUOTE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  AUTOPAY: bool,
  POLL_INTERVAL_MS: z.coerce.number().int().positive().default(4000),
  MAX_PAYOUTS_PER_MINUTE: z.coerce.number().int().positive().default(10),
  HTTP_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(120),

  PORT: z.coerce.number().int().default(8787),
  PUBLIC_URL: z.string().url().default("http://localhost:8787"),
  WEB_URL: z.string().url().default("http://localhost:3100"),
  DATA_DIR: z.string().default("./data"),

  TEXTILE_API_URL: z.string().url().optional(),
  TEXTILE_API_KEY: z.string().optional(),
  ALTANA_API_URL: z.string().url().optional(),
  ALTANA_API_KEY: z.string().optional(),
  SELF_SCOPE: z.string().default("talentify"),
  SELF_ENDPOINT: z.string().url().optional(),

  ERC8004_IDENTITY_REGISTRY: addr.optional(),
  ERC8004_AGENT_ID: z.coerce.bigint().optional(),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const e = Env.parse(env);
  const local = e.CHAIN_ID === 31337;
  const dep = deployments[e.CHAIN_ID];

  const registry = (e.REGISTRY_ADDRESS ?? dep?.registry) as Address | undefined;
  if (!registry) {
    throw new Error(
      `No registry for chain ${e.CHAIN_ID}. Deploy (pnpm deploy:local) or set REGISTRY_ADDRESS.`,
    );
  }

  const agentKey = (e.AGENT_PRIVATE_KEY ?? (local ? ANVIL_KEYS.agent : undefined)) as Hex | undefined;
  const clientKey = (e.CLIENT_PRIVATE_KEY ?? (local ? ANVIL_KEYS.client : undefined)) as Hex | undefined;

  if (e.CHAIN_ID === 42220 && !e.ALLOW_MOCKS_ON_MAINNET) {
    const mocks = [
      e.FX_PROVIDER === "mock" && "FX_PROVIDER=mock",
      e.IDENTITY_PROVIDER === "mock" && "IDENTITY_PROVIDER=mock",
    ].filter(Boolean);
    if (mocks.length) {
      throw new Error(`Refusing to run on Celo mainnet with ${mocks.join(", ")}. Configure real providers.`);
    }
  }

  return {
    chainId: e.CHAIN_ID,
    local,
    rpcUrl: e.RPC_URL,
    agentKey,
    clientKey,
    addresses: {
      registry,
      usdt: (e.USDT_ADDRESS ?? dep?.usdt) as Address | undefined,
      cngn: (e.CNGN_ADDRESS ?? dep?.cngn) as Address | undefined,
      fxAdapter: (e.FX_ADAPTER_ADDRESS ?? dep?.fxAdapter) as Address | undefined,
    },
    deployedAtBlock: e.DEPLOYED_AT_BLOCK ?? BigInt(dep?.deployedAtBlock ?? 0),
    attributionTag: e.ATTRIBUTION_TAG,
    providers: { fx: e.FX_PROVIDER, session: e.SESSION_PROVIDER, identity: e.IDENTITY_PROVIDER },
    maxSlippageBps: e.MAX_SLIPPAGE_BPS,
    quoteTtlSeconds: e.QUOTE_TTL_SECONDS,
    autopay: e.AUTOPAY ?? true,
    pollIntervalMs: e.POLL_INTERVAL_MS,
    maxPayoutsPerMinute: e.MAX_PAYOUTS_PER_MINUTE,
    httpRateLimitPerMin: e.HTTP_RATE_LIMIT_PER_MIN,
    port: e.PORT,
    publicUrl: e.PUBLIC_URL,
    webUrl: e.WEB_URL,
    dataDir: e.DATA_DIR,
    textile: { apiUrl: e.TEXTILE_API_URL, apiKey: e.TEXTILE_API_KEY },
    altana: { apiUrl: e.ALTANA_API_URL, apiKey: e.ALTANA_API_KEY },
    self: { scope: e.SELF_SCOPE, endpoint: e.SELF_ENDPOINT },
    erc8004: { identityRegistry: e.ERC8004_IDENTITY_REGISTRY as Address | undefined, agentId: e.ERC8004_AGENT_ID },
  };
}
