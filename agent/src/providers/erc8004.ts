import { encodeFunctionData, keccak256, parseAbi, parseEventLogs, toHex, type Address, type Hex } from "viem";
import type { Clients } from "../chain.ts";
import type { Config } from "../config.ts";
import type { TxRequest } from "./fx.ts";

/** ERC-8004 Identity + Reputation registries (Celo mainnet 0x8004A169… / 0x8004BAa1…; same ABI locally). */
export const erc8004Abi = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
  "function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)",
  "function getClients(uint256 agentId) view returns (address[])",
  "function getSummary(uint256 agentId, address[] clientAddresses, string tag1, string tag2) view returns (uint64 count, int128 value, uint8 valueDecimals)",
]);

/** ERC-8004 registration file, served at /.well-known/agent-registration.json */
export function registrationFile(cfg: Config, agentAddress: Address | undefined, agentId: string | null) {
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: "Talentify",
    description:
      "Pays verified talent in local stablecoins (cNGN, IDRX, wARS, wBRL, wMXN, wCOP). Contributors are Self Agent ID–verified " +
      "humans; clients approve work (or merge a labelled PR); the agent converts USD₮ on Textile FX and settles from the client's " +
      "Altana smart agentic wallet in one tagged transaction, under a capped, revocable session key.",
    image: `${cfg.webUrl}/icon.png`,
    services: [
      { name: "web", endpoint: cfg.webUrl },
      { name: "api", endpoint: `${cfg.publicUrl}/api` },
      { name: "x402-claims", endpoint: `${cfg.publicUrl}/x402/claims` },
      { name: "github-webhook", endpoint: `${cfg.publicUrl}/webhooks/github` },
      ...(agentAddress ? [{ name: "agentWallet", endpoint: `eip155:${cfg.chainId}:${agentAddress}` }] : []),
    ],
    x402Support: true,
    active: true,
    capabilities: [
      "verify-contributor:self-agent-id",
      "pay-on-merge:github",
      "payroll:batch",
      "fx:textile-rfq:usdt-to-local-stablecoin",
      "wallet:altana-session-key",
      "x402:seller:claims",
      "x402:buyer:lookups",
      "reputation:erc8004-feedback",
      "receipts:public",
    ],
    supportedChains: [`eip155:${cfg.chainId}`],
    contracts: { talentifyRegistry: `eip155:${cfg.chainId}:${cfg.addresses.registry}` },
    attributionCode: cfg.attributionCode,
    registrations: agentId ? [{ agentId, agentRegistry: `eip155:${cfg.chainId}:${cfg.addresses.erc8004Identity}` }] : [],
    supportedTrust: ["reputation", "crypto-economic"],
  };
}

/** Points an existing ERC-8004 identity at a new registration file (owner only: the agent wallet). */
export async function setAgentURI(clients: Clients, cfg: Config, agentId: bigint, agentURI: string): Promise<Hex> {
  if (!clients.agent) throw new Error("AGENT_PRIVATE_KEY required.");
  const hash = await clients.agent.writeContract({ address: cfg.addresses.erc8004Identity, abi: erc8004Abi, functionName: "setAgentURI", args: [agentId, agentURI], dataSuffix: clients.dataSuffix });
  const r = await clients.publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`setAgentURI reverted: ${hash}`);
  return hash;
}

export async function registerAgent(clients: Clients, cfg: Config, agentURI: string): Promise<{ agentId: bigint; txHash: Hex; registry: Address }> {
  if (!clients.agent) throw new Error("AGENT_PRIVATE_KEY required to register the agent.");
  const registry = cfg.addresses.erc8004Identity;
  const txHash = await clients.agent.writeContract({ address: registry, abi: erc8004Abi, functionName: "register", args: [agentURI], dataSuffix: clients.dataSuffix });
  const receipt = await clients.publicClient.waitForTransactionReceipt({ hash: txHash });
  const [ev] = parseEventLogs({ abi: erc8004Abi, logs: receipt.logs, eventName: "Registered" });
  if (!ev) throw new Error(`Registration tx ${txHash} emitted no Registered event`);
  return { agentId: ev.args.agentId, txHash, registry };
}

/** The feedback call a client's wallet adds to its payout batch: one point of reputation per settled payout. */
export function feedbackCall(cfg: Config, agentId: bigint, opts: { token: string; receiptUrl: string; contributionIds: Hex[] }): TxRequest {
  return {
    to: cfg.addresses.erc8004Reputation,
    data: encodeFunctionData({
      abi: erc8004Abi,
      functionName: "giveFeedback",
      args: [agentId, 100n, 0, "payout", opts.token, `${cfg.publicUrl}/api`, opts.receiptUrl, keccak256(toHex(opts.contributionIds.join(",")))],
    }),
  };
}

export async function reputationSummary(clients: Clients, cfg: Config, agentId: bigint) {
  const pc = clients.publicClient;
  const list = await pc.readContract({ address: cfg.addresses.erc8004Reputation, abi: erc8004Abi, functionName: "getClients", args: [agentId] });
  if (!list.length) return { count: 0, clients: 0 };
  const [count] = await pc.readContract({ address: cfg.addresses.erc8004Reputation, abi: erc8004Abi, functionName: "getSummary", args: [agentId, list, "", ""] });
  return { count: Number(count), clients: list.length };
}
