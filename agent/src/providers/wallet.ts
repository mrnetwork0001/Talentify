import { erc20Abi, getAddress, zeroAddress, type Address, type Hex } from "viem";
import {
  CELO,
  createClient,
  deserializeSession,
  serializeSession,
  signerFromPrivateKey,
  type Client as AltanaClient,
  type Session,
  type SerializedSession,
} from "@altananetwork/sdk";
import { mockAgentWalletAbi, talentifyRegistryAbi, type SessionDTO } from "@talentify/shared";
import type { Clients } from "../chain.ts";
import type { Config } from "../config.ts";
import type { Store } from "../store.ts";
import type { TakerProofSigner, TxRequest } from "./fx.ts";

/**
 * The client's agentic wallet: holds the client's USD₮, and lets the Talentify agent act only through
 * a session key with a spend cap, a contract allowlist and an expiry. Every payout is one batch from it.
 */
export interface AgentWallet {
  readonly name: string;
  /** The payer wallet the client registered in TalentifyRegistry (setPayer). */
  walletOf(client: Address): Promise<Address | null>;
  status(client: Address): Promise<SessionDTO>;
  /** Execute calls atomically through the session key. Returns the transaction hash. */
  execute(client: Address, calls: TxRequest[]): Promise<Hex>;
  /** Pay an x402 resource from the session, inside its cap (when the wallet supports it). */
  fetchPaid?(client: Address, url: string, init?: RequestInit): Promise<Response>;
  /** Sign Textile's keyless taker proof as the wallet (EIP-1271), when supported. */
  takerProofSigner?(client: Address): TakerProofSigner | undefined;
}

async function payerOf(clients: Clients, registry: Address, client: Address): Promise<Address | null> {
  const p = await clients.publicClient.readContract({ address: registry, abi: talentifyRegistryAbi, functionName: "payerOf", args: [client] });
  return p === zeroAddress ? null : p;
}

// ───────────────────────────────────────────────────────── local twin (MockAgentWallet)

export class LocalAgentWallet implements AgentWallet {
  readonly name = "agent-wallet-local";
  constructor(private clients: Clients, private cfg: Config, private usdt: Address) {}

  walletOf(client: Address) {
    return payerOf(this.clients, this.cfg.addresses.registry, client);
  }

  async status(client: Address): Promise<SessionDTO> {
    const pc = this.clients.publicClient;
    const operator = this.clients.agent?.account.address ?? zeroAddress;
    const wallet = await this.walletOf(client);
    const base: SessionDTO = {
      provider: this.name, client, wallet, operator, active: false, capUsdt: "0", remainingUsdt: "0", period: "week",
      resetsAt: 0, expiresAt: 0, allowlist: [], balanceUsdt: "0", reasons: [],
    };
    if (!wallet) return { ...base, reasons: ["No agent wallet yet — create one and grant the agent a session"] };
    const [s, st, allow, bal] = await Promise.all([
      pc.readContract({ address: wallet, abi: mockAgentWalletAbi, functionName: "session" }),
      pc.readContract({ address: wallet, abi: mockAgentWalletAbi, functionName: "sessionStatus" }),
      pc.readContract({ address: wallet, abi: mockAgentWalletAbi, functionName: "allowlist" }),
      pc.readContract({ address: this.usdt, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }),
    ]);
    const [key, expiry, , cap, period, , , revoked] = s;
    const [active, remaining, resetsAt] = st;
    const reasons: string[] = [];
    if (key === zeroAddress) reasons.push("No session granted to the agent");
    else if (revoked) reasons.push("Session revoked");
    else if (!active) reasons.push("Session expired");
    else if (key.toLowerCase() !== operator.toLowerCase()) reasons.push("Session is granted to a different key");
    if (active && remaining === 0n) reasons.push("Spend cap reached for this period");
    if (bal === 0n) reasons.push("Wallet has no USD₮");
    return {
      ...base,
      active: active && key.toLowerCase() === operator.toLowerCase(),
      capUsdt: cap.toString(),
      remainingUsdt: remaining.toString(),
      period: period === 86_400n ? "day" : period === 604_800n ? "week" : period === 0n ? "total" : `${period}s`,
      resetsAt: Number(resetsAt),
      expiresAt: Number(expiry),
      allowlist: [...allow],
      balanceUsdt: bal.toString(),
      reasons,
    };
  }

  async execute(client: Address, calls: TxRequest[]): Promise<Hex> {
    const agent = this.clients.agent;
    if (!agent) throw new Error("Agent key not configured");
    const wallet = await this.walletOf(client);
    if (!wallet) throw new Error("Client has no agent wallet");
    const args = [calls.map((c) => ({ to: c.to, value: c.value ?? 0n, data: c.data }))] as const;
    await this.clients.publicClient.simulateContract({ address: wallet, abi: mockAgentWalletAbi, functionName: "execute", args, account: agent.account });
    const hash = await agent.writeContract({ address: wallet, abi: mockAgentWalletAbi, functionName: "execute", args, dataSuffix: this.clients.dataSuffix });
    const r = await this.clients.publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`Agent wallet batch reverted (${hash})`);
    return hash;
  }
}

// ───────────────────────────────────────────────────────── Altana smart agentic wallet (Celo mainnet)

export interface AltanaSetup {
  capUsdt: bigint;
  period: "day" | "week" | "month";
  expiresAt: number;
  allowlist: Address[];
}

export class AltanaWallet implements AgentWallet {
  readonly name = "altana";
  private client: AltanaClient;

  constructor(private clients: Clients, private cfg: Config, private store: Store, private usdt: Address) {
    // Every Altana transaction carries the ERC-8021 tag `altana,<our code>`.
    this.client = createClient({ chains: [CELO], appCode: cfg.attributionCode, agentIdentity: false });
  }

  private session(client: Address): Session | undefined {
    const rec = this.store.data.altana[client.toLowerCase()];
    if (!rec || !this.cfg.sessionKey) return undefined;
    return deserializeSession(rec.session as SerializedSession, signerFromPrivateKey(this.cfg.sessionKey));
  }

  walletOf(client: Address) {
    return payerOf(this.clients, this.cfg.addresses.registry, client);
  }

  async status(client: Address): Promise<SessionDTO> {
    const wallet = await this.walletOf(client);
    const s = this.session(client);
    const operator = (this.cfg.sessionKey ? signerFromPrivateKey(this.cfg.sessionKey).address : zeroAddress) as Hex;
    const bal = wallet
      ? await this.clients.publicClient.readContract({ address: this.usdt, abi: erc20Abi, functionName: "balanceOf", args: [wallet] })
      : 0n;
    const spend = s?.permissions.spend?.find((p) => p.token?.toLowerCase() === this.usdt.toLowerCase());
    const now = Math.floor(Date.now() / 1000);
    const reasons: string[] = [];
    if (!wallet) reasons.push("Client has not set an Altana wallet as payer");
    if (!s) reasons.push("No Altana session stored for this client — run `talentify altana-setup`");
    else if (s.expiry <= now) reasons.push("Altana session expired");
    if (wallet && bal === 0n) reasons.push("Wallet has no USD₮");
    return {
      provider: this.name,
      client,
      wallet,
      operator,
      active: !!s && !!wallet && s.expiry > now && getAddress(s.walletAddress) === getAddress(wallet),
      capUsdt: (spend?.limit ?? 0n).toString(),
      // The wallet enforces the remaining cap on-chain; the SDK refuses calls that would exceed it.
      remainingUsdt: (spend?.limit ?? 0n).toString(),
      period: spend?.period ?? "week",
      resetsAt: 0,
      expiresAt: s?.expiry ?? 0,
      allowlist: (s?.permissions.calls ?? []).flatMap((c) => ("to" in c && c.to ? [c.to as Hex] : [])),
      balanceUsdt: bal.toString(),
      reasons,
    };
  }

  async execute(client: Address, calls: TxRequest[]): Promise<Hex> {
    const session = this.session(client);
    if (!session) throw new Error("No Altana session for this client");
    const r = await this.client.execute({ session, calls: calls.map((c) => ({ to: c.to, data: c.data, value: c.value ?? 0n })), feeToken: this.usdt });
    if (r.status !== "CONFIRMED" || !r.transactionHash) throw new Error(`Altana execute ${r.status}${r.statusCode ? ` (${r.statusCode})` : ""}`);
    return r.transactionHash;
  }

  fetchPaid(client: Address, url: string, init?: RequestInit) {
    const session = this.session(client);
    if (!session) throw new Error("No Altana session for this client");
    return this.client.fetchWithX402({ session, url, init });
  }

  takerProofSigner(client: Address): TakerProofSigner | undefined {
    const session = this.session(client);
    if (!session) return undefined;
    return (typed) => this.client.signOrderTypedData({ session, typedData: typed as never });
  }

  /** Client-side setup (CLI): create or reuse the wallet, grant the agent's session key, persist it. */
  async setup(clientKey: Hex, opts: AltanaSetup) {
    if (!this.cfg.sessionKey) throw new Error("AGENT_SESSION_PRIVATE_KEY (or AGENT_PRIVATE_KEY) required");
    const admin = signerFromPrivateKey(clientKey);
    const client = admin.address as Address;
    const existing = this.store.data.altana[client.toLowerCase()]?.wallet;
    const wallet = existing ? { address: existing } : await this.client.createWallet({ signer: admin });
    const granted = await this.client.grantSession({
      wallet,
      signer: admin,
      feeToken: this.usdt,
      sessionSigner: signerFromPrivateKey(this.cfg.sessionKey),
      expiry: opts.expiresAt,
      permissions: {
        calls: opts.allowlist.map((to) => ({ to })),
        spend: [{ token: this.usdt, limit: opts.capUsdt, period: opts.period }],
      },
    });
    if (granted.status !== "granted") throw new Error(`Altana grant failed: ${granted.legs.map((l) => l.reason).filter(Boolean).join("; ")}`);
    this.store.update((d) => (d.altana[client.toLowerCase()] = { wallet: wallet.address as Hex, session: serializeSession(granted), grantedAt: Date.now() }));
    return { client, wallet: wallet.address as Address, grantTx: granted.transactionHash };
  }

  async revoke(clientKey: Hex) {
    const admin = signerFromPrivateKey(clientKey);
    const client = admin.address as Address;
    const session = this.session(client);
    const rec = this.store.data.altana[client.toLowerCase()];
    if (!session || !rec) throw new Error("No Altana session to revoke");
    const r = await this.client.revokeSession({ wallet: { address: rec.wallet }, signer: admin, session });
    this.store.update((d) => delete d.altana[client.toLowerCase()]);
    return { status: r.status, txHash: r.transactionHash };
  }
}
