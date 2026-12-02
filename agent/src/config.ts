import { z } from "zod";
import { chainAddresses, deployments } from "@talentify/shared";
import type { Address, Hex } from "viem";

const hexKey = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "must be a 0x-prefixed 32-byte hex private key");
const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x address");
const bool = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v === "" ? undefined : ["1", "true", "yes", "on"].includes(v.toLowerCase())));

/** Anvil's well-known dev keys. Public — only ever used on chain 31337. */
export const ANVIL_KEYS = {
  deployer: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  agent: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  client: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  adaeze: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  tunde: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
  valentina: "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
  bola: "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e",
  putri: "0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356",
} as const;

const Env = z.object({
  CHAIN_ID: z.coerce.number().default(31337),
  RPC_URL: z.string().url().optional(),
  AGENT_PRIVATE_KEY: hexKey.optional(),
  /** Altana session key the agent signs with. Defaults to the agent key. */
  AGENT_SESSION_PRIVATE_KEY: hexKey.optional(),
  /** Client admin key — local demo and `altana-setup` only. Never needed by the running agent. */
  CLIENT_PRIVATE_KEY: hexKey.optional(),

  REGISTRY_ADDRESS: addr.optional(),
  DEPLOYED_AT_BLOCK: z.coerce.bigint().optional(),
  /** ERC-8021 attribution code — use the one issued when you enrolled in the hackathon. */
  ATTRIBUTION_CODE: z.string().regex(/^[a-z0-9_]{1,32}$/).default("celo_talentify"),

  FX_PROVIDER: z.enum(["local", "textile"]).optional(),
  WALLET_PROVIDER: z.enum(["local", "altana"]).optional(),
  ALLOW_MOCKS_ON_MAINNET: bool,

  TEXTILE_API_URL: z.string().url().default("https://api.textilecredit.com/v2"),
  TEXTILE_API_KEY: z.string().optional(),

  ERC8004_AGENT_ID: z.coerce.bigint().optional(),
  REPUTATION_FEEDBACK: bool,
  ERC8004_SCAN_URL: z.string().default("https://8004scan.io"),

  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_TOKEN: z.string().optional(),
  MIN_GITHUB_ACCOUNT_AGE_DAYS: z.coerce.number().int().min(0).default(14),

  X402_ENABLED: bool,
  X402_FACILITATOR_URL: z.string().url().default("https://api.x402.celo.org"),
  X402_API_KEY: z.string().optional(),
  /** Claim fee in USD₮ base units (6 decimals). 10000 = $0.01 */
  X402_CLAIM_PRICE: z.string().regex(/^\d+$/).default("10000"),
  /** Paid lookup the agent buys over x402 before approving GitHub bounties; `{handle}` is substituted. */
  X402_LOOKUP_URL: z.string().optional(),

  QUOTE_TTL_SECONDS: z.coerce.number().int().positive().default(90),
  AUTOPAY: bool,
  POLL_INTERVAL_MS: z.coerce.number().int().positive().default(4000),
  MAX_PAYOUTS_PER_MINUTE: z.coerce.number().int().positive().default(10),
  HTTP_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(240),
  CLAIMS_PER_HUMAN_PER_DAY: z.coerce.number().int().positive().default(5),

  PORT: z.coerce.number().int().default(8787),
  PUBLIC_URL: z.string().url().default("http://localhost:8787"),
  WEB_URL: z.string().url().default("http://localhost:3100"),
  DATA_DIR: z.string().default("./data"),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const e = Env.parse(env);
  const local = e.CHAIN_ID === 31337;
  const a = chainAddresses(e.CHAIN_ID);
  const registry = (e.REGISTRY_ADDRESS ?? a.registry) as Address | undefined;
  if (!registry) throw new Error(`No registry for chain ${e.CHAIN_ID}. Deploy it or set REGISTRY_ADDRESS.`);

  const fx = e.FX_PROVIDER ?? (local ? "local" : "textile");
  const wallet = e.WALLET_PROVIDER ?? (local ? "local" : "altana");
  if (!local && !e.ALLOW_MOCKS_ON_MAINNET && (fx === "local" || wallet === "local")) {
    throw new Error("Refusing to run on a public chain with local FX or wallet stand-ins. Use textile + altana.");
  }

  const agentKey = (e.AGENT_PRIVATE_KEY ?? (local ? ANVIL_KEYS.agent : undefined)) as Hex | undefined;

  return {
    chainId: e.CHAIN_ID,
    local,
    rpcUrl: e.RPC_URL,
    agentKey,
    sessionKey: (e.AGENT_SESSION_PRIVATE_KEY ?? agentKey) as Hex | undefined,
    clientKey: (e.CLIENT_PRIVATE_KEY ?? (local ? ANVIL_KEYS.client : undefined)) as Hex | undefined,
    addresses: {
      registry,
      usdt: a.usdt as Address,
      textileReactor: a.textileReactor as Address,
      selfRegistry: a.selfRegistry as Address,
      erc8004Identity: a.erc8004Identity as Address,
      erc8004Reputation: a.erc8004Reputation as Address,
      walletFactory: (a.walletFactory ?? null) as Address | null,
    },
    deployedAtBlock: e.DEPLOYED_AT_BLOCK ?? BigInt(deployments[e.CHAIN_ID]?.deployedAtBlock ?? 0),
    attributionCode: e.ATTRIBUTION_CODE,
    providers: { fx, wallet },
    textile: { apiUrl: e.TEXTILE_API_URL, apiKey: e.TEXTILE_API_KEY },
    erc8004: { agentId: e.ERC8004_AGENT_ID, feedback: e.REPUTATION_FEEDBACK ?? true, scanUrl: e.ERC8004_SCAN_URL },
    github: { webhookSecret: e.GITHUB_WEBHOOK_SECRET, token: e.GITHUB_TOKEN, minAccountAgeDays: e.MIN_GITHUB_ACCOUNT_AGE_DAYS },
    x402: {
      enabled: e.X402_ENABLED ?? e.CHAIN_ID === 42220,
      facilitatorUrl: e.X402_FACILITATOR_URL,
      apiKey: e.X402_API_KEY,
      claimPrice: e.X402_CLAIM_PRICE,
      lookupUrl: e.X402_LOOKUP_URL,
    },
    quoteTtlSeconds: e.QUOTE_TTL_SECONDS,
    // Autopay needs quotes without a human: a Textile live key on mainnet (else the client co-signs at Pay).
    autopay: e.AUTOPAY ?? (fx !== "textile" || !!e.TEXTILE_API_KEY),
    pollIntervalMs: e.POLL_INTERVAL_MS,
    maxPayoutsPerMinute: e.MAX_PAYOUTS_PER_MINUTE,
    httpRateLimitPerMin: e.HTTP_RATE_LIMIT_PER_MIN,
    claimsPerHumanPerDay: e.CLAIMS_PER_HUMAN_PER_DAY,
    port: e.PORT,
    publicUrl: e.PUBLIC_URL,
    webUrl: e.WEB_URL,
    dataDir: e.DATA_DIR,
  };
}
