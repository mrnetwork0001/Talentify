import { parseAbi, parseEventLogs, type Address, type Hex } from "viem";
import type { Clients } from "../chain.ts";
import type { Config } from "../config.ts";

/**
 * ERC-8004 ("Trustless Agents") Identity Registry — the ERC-721-based `register(tokenURI)` form.
 * VERIFY against the hackathon's deployed registry before mainnet registration; the address is
 * supplied via ERC8004_IDENTITY_REGISTRY and the ABI below is the only assumption.
 */
export const erc8004IdentityAbi = parseAbi([
  "function register(string tokenURI) returns (uint256 agentId)",
  "event Registered(uint256 indexed agentId, string tokenURI, address indexed owner)",
]);

/** ERC-8004 registration file, served at /.well-known/agent-registration.json */
export function registrationFile(cfg: Config, agentAddress?: Address) {
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: "Talentify",
    description:
      "Pays verified talent in cNGN via Textile after Self Agent ID check and contribution approval. " +
      "Clients fund a capped, revocable session; the agent settles approved contributions atomically " +
      "(USD₮ → cNGN → contributor) and publishes a tagged public receipt for every payout.",
    image: `${cfg.webUrl}/icon.png`,
    endpoints: [
      { name: "web", endpoint: cfg.webUrl },
      { name: "api", endpoint: `${cfg.publicUrl}/api` },
      ...(agentAddress ? [{ name: "agentWallet", endpoint: `eip155:${cfg.chainId}:${agentAddress}` }] : []),
    ],
    capabilities: [
      "verify-contributor:self",
      "record-contribution",
      "approve-contribution",
      "quote:textile-fx:usdt-cngn-exact-out",
      "execute-payout:atomic",
      "session:altana-capped-revocable",
      "receipts:public",
    ],
    supportedChains: [`eip155:${cfg.chainId}`],
    contracts: { talentifyRegistry: `eip155:${cfg.chainId}:${cfg.addresses.registry}` },
    attributionTag: cfg.attributionTag,
    registrations: cfg.erc8004.agentId && cfg.erc8004.identityRegistry
      ? [{ agentId: cfg.erc8004.agentId.toString(), agentRegistry: `eip155:${cfg.chainId}:${cfg.erc8004.identityRegistry}` }]
      : [],
    supportedTrust: ["reputation", "crypto-economic"],
  };
}

export async function registerAgent(
  clients: Clients,
  cfg: Config,
  tokenURI: string,
): Promise<{ agentId: bigint; txHash: Hex; registry: Address }> {
  const registry = cfg.erc8004.identityRegistry;
  if (!registry) throw new Error("Set ERC8004_IDENTITY_REGISTRY to the ERC-8004 Identity Registry address.");
  if (!clients.agent) throw new Error("AGENT_PRIVATE_KEY required to register the agent.");

  const txHash = await clients.agent.writeContract({
    address: registry,
    abi: erc8004IdentityAbi,
    functionName: "register",
    args: [tokenURI],
    dataSuffix: clients.dataSuffix,
  });
  const receipt = await clients.publicClient.waitForTransactionReceipt({ hash: txHash });
  const [ev] = parseEventLogs({ abi: erc8004IdentityAbi, logs: receipt.logs, eventName: "Registered" });
  if (!ev) throw new Error(`Registration tx ${txHash} emitted no Registered event — check the registry ABI.`);
  return { agentId: ev.args.agentId, txHash, registry };
}
