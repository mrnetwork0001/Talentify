import { erc20Abi, type Address } from "viem";
import { talentifyRegistryAbi, type SessionDTO } from "@talentify/shared";
import type { Clients } from "../chain.ts";
import type { Config } from "../config.ts";

export interface SessionProvider {
  readonly name: string;
  /** Is the agent currently allowed to spend `client`'s budget, and how much is left? */
  check(client: Address): Promise<SessionDTO>;
}

/**
 * On-chain operator grant in TalentifyRegistry: cap per period, expiry, instant revoke.
 * This is enforced by the registry itself, so it is a hard guardrail even when an Altana
 * session key is also in use.
 */
export class RegistrySession implements SessionProvider {
  readonly name = "registry-grant";
  constructor(
    private clients: Clients,
    private registry: Address,
    private usdt: Address,
    private operator: Address,
  ) {}

  async check(client: Address): Promise<SessionDTO> {
    const pc = this.clients.publicClient;
    const [grant, allowanceRes, allowance, balance] = await Promise.all([
      pc.readContract({ address: this.registry, abi: talentifyRegistryAbi, functionName: "getOperator", args: [client, this.operator] }),
      pc.readContract({ address: this.registry, abi: talentifyRegistryAbi, functionName: "operatorAllowance", args: [client, this.operator] }),
      pc.readContract({ address: this.usdt, abi: erc20Abi, functionName: "allowance", args: [client, this.registry] }),
      pc.readContract({ address: this.usdt, abi: erc20Abi, functionName: "balanceOf", args: [client] }),
    ]);
    const [active, remaining, resetsAt] = allowanceRes;
    const reasons: string[] = [];
    if (grant.expiry === 0n) reasons.push("No active grant — client has not created a session or has revoked it");
    else if (!active) reasons.push("Session expired");
    if (active && remaining === 0n) reasons.push("Spend cap reached for this period");
    if (allowance === 0n) reasons.push("Client has not approved USDT spending by the registry");
    if (balance === 0n) reasons.push("Client USDT balance is zero");

    return {
      provider: this.name,
      client,
      operator: this.operator,
      active,
      capUsdt: grant.cap.toString(),
      remainingUsdt: remaining.toString(),
      periodSeconds: Number(grant.period),
      resetsAt: Number(resetsAt),
      expiresAt: Number(grant.expiry),
      allowanceUsdt: allowance.toString(),
      balanceUsdt: balance.toString(),
      reasons,
    };
  }
}

/**
 * Altana session-key wallet.
 *
 * PENDING SPONSOR DOCS: once we have the Altana SDK, the client's Altana smart account becomes
 * `client`, the agent holds only the session key, and payouts are sent as session-key intents
 * targeting TalentifyRegistry.executePayout (+ USDT.approve). The registry grant above still applies.
 */
export class AltanaSession implements SessionProvider {
  readonly name = "altana";
  constructor(private cfg: Config, private fallback: RegistrySession) {}

  async check(client: Address): Promise<SessionDTO> {
    if (!this.cfg.altana.apiUrl) {
      throw new Error("Altana is not configured (ALTANA_API_URL). Use SESSION_PROVIDER=registry locally.");
    }
    const onchain = await this.fallback.check(client);
    return { ...onchain, provider: this.name, reasons: [...onchain.reasons, "Altana session-key check pending SDK docs"] };
  }
}
