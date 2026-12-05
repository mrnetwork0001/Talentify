import { keccak256, padHex, recoverMessageAddress, toHex, type Address, type Hex } from "viem";
import { computeSigningMessage } from "@selfxyz/agent-sdk";
import { mockSelfAgentRegistryAbi } from "@talentify/shared";
import type { Clients } from "../chain.ts";

/** The read side of Self's Agent ID registry, shared by mainnet and the local stand-in. */
const selfRegistryAbi = [
  { type: "function", name: "getAgentId", stateMutability: "view", inputs: [{ name: "agentKey", type: "bytes32" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "isVerifiedAgent", stateMutability: "view", inputs: [{ name: "agentKey", type: "bytes32" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "isProofFresh", stateMutability: "view", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "getHumanNullifier", stateMutability: "view", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ type: "uint256" }] },
] as const;

export interface SelfStatus {
  address: Address;
  agentKey: Hex;
  agentId: string;
  registered: boolean;
  verified: boolean;
  fresh: boolean;
  humanId: string;
}

/**
 * Self Agent ID, checked straight against the registry contract - the same check TalentifyRegistry makes
 * on-chain when a contributor self-registers and again at every payout.
 */
export class SelfAgentId {
  readonly name: string;
  /** Signatures of accepted Self-signed requests, with when they were first seen (replay protection). */
  private seenSignatures = new Map<string, number>();
  constructor(private clients: Clients, private registry: Address, private local: boolean) {
    this.name = local ? "self-agent-id-local" : "self-agent-id";
  }

  static agentKey(address: Address): Hex {
    return padHex(address.toLowerCase() as Hex, { size: 32 });
  }

  async status(address: Address): Promise<SelfStatus> {
    const pc = this.clients.publicClient;
    const agentKey = SelfAgentId.agentKey(address);
    const agentId = await pc.readContract({ address: this.registry, abi: selfRegistryAbi, functionName: "getAgentId", args: [agentKey] });
    if (agentId === 0n) return { address, agentKey, agentId: "0", registered: false, verified: false, fresh: false, humanId: "0" };
    const [verified, fresh, humanId] = await Promise.all([
      pc.readContract({ address: this.registry, abi: selfRegistryAbi, functionName: "isVerifiedAgent", args: [agentKey] }),
      pc.readContract({ address: this.registry, abi: selfRegistryAbi, functionName: "isProofFresh", args: [agentId] }),
      pc.readContract({ address: this.registry, abi: selfRegistryAbi, functionName: "getHumanNullifier", args: [agentId] }),
    ]);
    return { address, agentKey, agentId: agentId.toString(), registered: true, verified, fresh, humanId: humanId.toString() };
  }

  /** Proof freshness by agent number: works for every Self mode, including "linked" agents owned by a separate wallet. */
  isFresh(agentId: bigint): Promise<boolean> {
    return this.clients.publicClient.readContract({ address: this.registry, abi: selfRegistryAbi, functionName: "isProofFresh", args: [agentId] });
  }

  /**
   * Verify a request signed by a Self agent (x-self-agent-* headers), using the SDK's own signing message.
   * Returns the agent's on-chain status; the caller decides whether to serve, pay or limit it.
   */
  async verifyRequest(req: { address?: string; signature?: string; timestamp?: string; method: string; url: string; body?: string; paid?: boolean }) {
    if (!req.address || !req.signature || !req.timestamp) return { ok: false as const, error: "Missing x-self-agent-* headers" };
    const age = Date.now() - Number(req.timestamp);
    if (!Number.isFinite(age) || age > 5 * 60_000 || age < -60_000) return { ok: false as const, error: "Stale or future timestamp" };
    const message = computeSigningMessage(req.timestamp, req.method, req.url, req.body) as Hex;
    const signer = await recoverMessageAddress({ message: { raw: message }, signature: req.signature as Hex }).catch(() => null);
    if (!signer) return { ok: false as const, error: "Malformed signature" };
    if (signer.toLowerCase() !== req.address.toLowerCase()) return { ok: false as const, error: "Signature does not match agent address" };
    // Replay protection: a signed request is accepted once (once unpaid and once with its x402 payment, since x402
    // clients may resend the same signed request with the payment attached; a payment itself settles only once).
    // Signatures are kept for the timestamp window, after which the timestamp check above refuses them anyway.
    const now = Date.now();
    for (const [sig, at] of this.seenSignatures) if (now - at > 6 * 60_000) this.seenSignatures.delete(sig);
    const sigKey = `${req.signature.toLowerCase()}:${req.paid ? "paid" : "unpaid"}`;
    if (this.seenSignatures.has(sigKey)) return { ok: false as const, error: "Replayed request: this signature was already used" };
    const status = await this.status(signer);
    if (!status.verified) return { ok: false as const, error: "Not a Self-verified agent", status };
    if (!status.fresh) return { ok: false as const, error: "Self proof expired", status };
    // Only verified agents' signatures are remembered, so throwaway keys cannot fill the map. Checked again after the
    // registry read, with no await before the set, so two copies racing each other cannot both pass. The map lives
    // in memory: after a restart a captured signature is good again until its timestamp expires.
    if (this.seenSignatures.has(sigKey)) return { ok: false as const, error: "Replayed request: this signature was already used" };
    this.seenSignatures.set(sigKey, Date.now());
    return { ok: true as const, status };
  }

  /** Local only: stand in for the Self app, registering an agent with a human nullifier and a 90-day proof. */
  async simulateRegistration(agentAddress: Address, humanSeed?: string) {
    if (!this.local) throw new Error("Simulated Self registration is local-only - use the Self app on mainnet");
    const agent = this.clients.agent;
    if (!agent) throw new Error("Agent key not configured");
    const nullifier = BigInt(keccak256(toHex(`human:${humanSeed ?? agentAddress.toLowerCase()}`)));
    const hash = await agent.writeContract({
      address: this.registry,
      abi: mockSelfAgentRegistryAbi,
      functionName: "registerAgent",
      args: [agentAddress, nullifier, BigInt(Math.floor(Date.now() / 1000) + 90 * 86_400)],
    });
    await this.clients.publicClient.waitForTransactionReceipt({ hash });
    return this.status(agentAddress);
  }
}
