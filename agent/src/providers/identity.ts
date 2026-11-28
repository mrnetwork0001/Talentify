import { keccak256, toHex, type Address } from "viem";
import type { Config } from "../config.ts";

export interface VerificationStart {
  sessionId: string;
  /** Data the web app needs to render the verification step (e.g. Self QR config). */
  client: Record<string, unknown>;
}

export interface VerifiedIdentity {
  selfAgentId: string;
  address: Address;
}

export interface IdentityProvider {
  readonly name: string;
  start(address: Address): Promise<VerificationStart>;
  /** Validate a completed verification. Only the resulting ID is kept — never document data. */
  complete(sessionId: string, address: Address, proof?: unknown): Promise<VerifiedIdentity>;
  /** Re-check an ID is still valid right before paying it. */
  isValid(selfAgentId: string): Promise<boolean>;
}

/** Local/demo identity: every address that completes the flow gets a deterministic mock Self ID. */
export class MockIdentity implements IdentityProvider {
  readonly name = "mock-self";

  async start(address: Address): Promise<VerificationStart> {
    const sessionId = keccak256(toHex(`${address}:${Date.now()}:${Math.random()}`)).slice(0, 18);
    return { sessionId, client: { mode: "mock", note: "Simulated Self verification — local only" } };
  }

  async complete(_sessionId: string, address: Address): Promise<VerifiedIdentity> {
    const id = keccak256(toHex(address.toLowerCase())).slice(2, 14);
    return { selfAgentId: `self:mock-${id}`, address };
  }

  async isValid(selfAgentId: string): Promise<boolean> {
    return selfAgentId.length > 0;
  }
}

/**
 * Self.xyz verification.
 *
 * PENDING SPONSOR DOCS: confirm whether contributors use Self passport verification
 * (@selfxyz/qrcode + backend verifier) or Self Agent ID, and its exact verification API.
 * `start` will return the QR / deep-link config, `complete` will verify the proof server-side
 * and derive the stable ID (nullifier / agent id), `isValid` will check revocation.
 */
export class SelfIdentity implements IdentityProvider {
  readonly name = "self";
  constructor(private cfg: Config) {}

  async start(_address: Address): Promise<VerificationStart> {
    throw new Error("Self verification pending sponsor docs — see agent/src/providers/identity.ts");
  }
  async complete(): Promise<VerifiedIdentity> {
    throw new Error("Self verification pending sponsor docs — see agent/src/providers/identity.ts");
  }
  async isValid(): Promise<boolean> {
    throw new Error("Self verification pending sponsor docs — see agent/src/providers/identity.ts");
  }
}
