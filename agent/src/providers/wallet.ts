import { encodePacked, erc20Abi, getAddress, keccak256, toHex, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  CELO,
  accountHasKey,
  createClient,
  deserializeSession,
  getKey,
  keyHashForSessionOrKey,
  serializeSession,
  signerFromPrivateKey,
  startOfSpendPeriod,
  type Client as AltanaClient,
  type Session,
  type SerializedSession,
} from "@altananetwork/sdk";
import { mockAgentWalletAbi, talentifyRegistryAbi, type SessionDTO } from "@talentify/shared";
import type { Clients } from "../chain.ts";
import type { Config } from "../config.ts";
import type { AltanaRecord, PasskeyCredentialJson, Store, StoreData } from "../store.ts";
import type { TakerProofSigner, TxRequest } from "./fx.ts";

/** The Altana account's per-key spend record (`GuardedExecutor.spendInfos`), as Altana's SDK reads it. */
const SPEND_INFOS_ABI = [
  {
    type: "function",
    name: "spendInfos",
    stateMutability: "view",
    inputs: [{ name: "keyHash", type: "bytes32" }],
    outputs: [
      {
        name: "results",
        type: "tuple[]",
        components: [
          { name: "token", type: "address" },
          { name: "period", type: "uint8" },
          { name: "limit", type: "uint256" },
          { name: "spent", type: "uint256" },
          { name: "lastUpdated", type: "uint256" },
          { name: "currentSpent", type: "uint256" },
          { name: "current", type: "uint256" },
        ],
      },
    ],
  },
] as const;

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
    if (!wallet) return { ...base, reasons: ["No agent wallet yet - create one and grant the agent a session"] };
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

const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const SESSION_KEY_DOMAIN = keccak256(toHex("talentify:altana-session:v1"));

/**
 * The agent's session key for one client's Altana wallet. Bound to the client as well as the wallet, so a
 * session granted for one client can never be claimed by another. A revoked key can never be registered
 * again on that wallet, so each new grant after a revoke uses the next epoch. Derived from the master
 * session key: nothing new to keep secret.
 */
export function deriveSessionKey(master: Hex, client: Address, wallet: Address, epoch: number): Hex {
  if (!Number.isSafeInteger(epoch) || epoch < 0) throw new Error(`Invalid session key epoch ${epoch}`);
  let k = keccak256(
    encodePacked(["bytes32", "bytes32", "address", "address", "uint256"], [master, SESSION_KEY_DOMAIN, getAddress(client), getAddress(wallet), BigInt(epoch)]),
  );
  while (BigInt(k) === 0n || BigInt(k) >= SECP256K1_N) k = keccak256(k);
  return k;
}

/** A session the client sent that the agent will not use. The message says why. */
export class SessionRejected extends Error {}

/** Only the public fields of a WebAuthn credential, whatever else the request carried. */
function cleanPasskey(p: PasskeyCredentialJson): PasskeyCredentialJson {
  return { kind: "webauthn", id: p.id, publicKey: p.publicKey, ...(p.rpId ? { rpId: p.rpId } : {}) };
}

/** Saves a passkey wallet as the client's latest, and in its list of wallets (never dropping an older one). */
function keepPasskey(d: StoreData, client: Address, wallet: Address, passkey: PasskeyCredentialJson) {
  const c = client.toLowerCase();
  const savedAt = Date.now();
  d.altanaPasskeys[c] = { wallet, passkey, savedAt };
  d.altanaWallets[c] = { ...d.altanaWallets[c], [wallet.toLowerCase()]: { passkey, savedAt } };
}

export interface SessionKeyInfo {
  wallet: Address;
  epoch: number;
  address: Address;
  /** SEC1 uncompressed (0x04 || x || y) */
  publicKey: Hex;
}

export interface AltanaSetup {
  capUsdt: bigint;
  period: "day" | "week" | "month";
  expiresAt: number;
  allowlist: Address[];
  /** Weekly limits for the payout stablecoins (Talentify.sessionSpendLimits). */
  tokenLimits?: { token: Address; limit: bigint; period: "week" }[];
}

export class AltanaWallet implements AgentWallet {
  readonly name = "altana";
  private client: AltanaClient;

  constructor(private clients: Clients, private cfg: Config, private store: Store, private usdt: Address, private payoutTokens: Address[] = []) {
    // Every Altana transaction carries the ERC-8021 tag `altana,<our code>`.
    this.client = createClient({ chains: [CELO], appCode: cfg.attributionCode, agentIdentity: false });
  }

  private master(): Hex {
    if (!this.cfg.sessionKey) throw new Error("AGENT_SESSION_PRIVATE_KEY (or AGENT_PRIVATE_KEY) required");
    return this.cfg.sessionKey;
  }

  /** Records made in the browser carry a key epoch and use a per-client, per-wallet key; CLI-made records use the master key. */
  private signerFor(client: Address, rec: AltanaRecord) {
    if (!this.cfg.sessionKey) return undefined;
    return signerFromPrivateKey(
      rec.keyEpoch !== undefined ? deriveSessionKey(this.cfg.sessionKey, client, rec.wallet, rec.keyEpoch) : this.cfg.sessionKey,
    );
  }

  private session(client: Address): Session | undefined {
    const rec = this.store.data.altana[client.toLowerCase()];
    const signer = rec && this.signerFor(client, rec);
    if (!rec || !signer) return undefined;
    return deserializeSession(rec.session as SerializedSession, signer);
  }

  /** Address of the master session key (CLI-made sessions). Never the key itself. */
  legacySessionKey(): Address | null {
    return this.cfg.sessionKey ? privateKeyToAccount(this.cfg.sessionKey).address : null;
  }

  walletOf(client: Address) {
    return payerOf(this.clients, this.cfg.addresses.registry, client);
  }

  async status(client: Address): Promise<SessionDTO> {
    const wallet = await this.walletOf(client);
    const rec = this.store.data.altana[client.toLowerCase()];
    const s = this.session(client);
    const operator = (s?.signer.address ?? this.legacySessionKey() ?? zeroAddress) as Hex;
    const bal = wallet
      ? await this.clients.publicClient.readContract({ address: this.usdt, abi: erc20Abi, functionName: "balanceOf", args: [wallet] })
      : 0n;
    const spend = s?.permissions.spend?.find((p) => p.token?.toLowerCase() === this.usdt.toLowerCase());
    const now = Math.floor(Date.now() / 1000);
    const reasons: string[] = [];
    if (!wallet) reasons.push("Client has not set an Altana wallet as payer");
    if (!s) reasons.push("No Altana session for this wallet: grant one with your passkey, or change the payer wallet");
    else if (s.expiry <= now) reasons.push("Altana session expired");
    else if (wallet && getAddress(s.walletAddress) !== getAddress(wallet)) reasons.push(`The Altana session is for wallet ${getAddress(s.walletAddress)}, not the payer wallet`);
    // A payout approves the bought local stablecoin to the registry; Altana refuses tokens the session has no limit for.
    if (s && this.payoutTokens.length && !this.payoutTokens.every((t) => (s.permissions.spend ?? []).some((p) => p.token?.toLowerCase() === t.toLowerCase()))) {
      reasons.push("The session has no limit for the payout currencies, so payouts are held. Update it with Change cap (a new session key, so Altana charges its key fee again).");
    }
    if (wallet && bal === 0n) reasons.push("Wallet has no USD₮");
    // Read the key's state from the wallet itself, so a revoke is seen before the next payout, not only when the
    // client's notice arrives, and the cap check uses what is left this period, not the full limit.
    let keyOnWallet = true;
    let remaining = spend?.limit ?? 0n;
    if (s && wallet) {
      const keyHash = keyHashForSessionOrKey(s);
      keyOnWallet = await accountHasKey(this.clients.publicClient, wallet, keyHash).catch(() => true);
      if (!keyOnWallet) reasons.push("The agent's session key is no longer on the wallet (revoked): payouts are held until a new session is granted");
      if (spend) remaining = await this.remainingThisPeriod(wallet, keyHash, spend, now);
    }
    return {
      provider: this.name,
      client,
      wallet,
      operator,
      active: !!s && !!wallet && keyOnWallet && s.expiry > now && getAddress(s.walletAddress) === getAddress(wallet),
      capUsdt: (spend?.limit ?? 0n).toString(),
      // What the wallet has left for this key in the cap's current period. The wallet still enforces the cap on-chain.
      remainingUsdt: remaining.toString(),
      period: spend?.period ?? "week",
      resetsAt: 0,
      expiresAt: s?.expiry ?? 0,
      allowlist: (s?.permissions.calls ?? []).flatMap((c) => ("to" in c && c.to ? [c.to as Hex] : [])),
      balanceUsdt: bal.toString(),
      reasons,
      sessionWallet: s ? getAddress(s.walletAddress) : null,
      ...(rec?.keyEpoch !== undefined ? { keyEpoch: rec.keyEpoch } : {}),
    };
  }

  /**
   * The USD₮ the key may still spend in the cap's current period, from the wallet's own `spendInfos` (the figure
   * the account checks at execute). Periods are fixed UTC periods, as the account computes them. If the read
   * fails, the full limit is returned and the wallet's own check still applies.
   */
  private async remainingThisPeriod(wallet: Address, keyHash: Hex, spend: { limit: bigint; period: string }, now: number): Promise<bigint> {
    const PERIODS = ["minute", "hour", "day", "week", "month", "year"];
    try {
      const infos = (await this.clients.publicClient.readContract({ address: wallet, abi: SPEND_INFOS_ABI, functionName: "spendInfos", args: [keyHash] })) as readonly { token: Address; period: number; limit: bigint; currentSpent: bigint; current: bigint }[];
      const info = infos.find((i) => i.token.toLowerCase() === this.usdt.toLowerCase() && PERIODS[Number(i.period)] === spend.period);
      const periodStart = startOfSpendPeriod(now, spend.period as Parameters<typeof startOfSpendPeriod>[1]);
      const spent = info && Number(info.current) === periodStart ? info.currentSpent : 0n;
      return spend.limit > spent ? spend.limit - spent : 0n;
    } catch {
      return spend.limit;
    }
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

  // ─────────────── sessions granted in the browser (passkey wallets), one derived key per client, wallet and epoch

  /** The public half of the agent's session key for a client's wallet: what the client grants a session to. */
  sessionKeyFor(client: Address, wallet: Address, epoch?: number): SessionKeyInfo {
    const w = getAddress(wallet);
    const e = epoch ?? this.store.data.altanaEpochs[w.toLowerCase()] ?? 0;
    const account = privateKeyToAccount(deriveSessionKey(this.master(), client, w, e));
    return { wallet: w, epoch: e, address: account.address, publicKey: account.publicKey };
  }

  /**
   * Take over a session the client granted in the browser. It must be for this wallet's derived key at the wallet's
   * current epoch or later, allow every contract a payout calls, and the key must be on the wallet on-chain as a
   * plain session key that has not expired. The expiry kept is the wallet's own, never later than the one posted.
   */
  async adopt(client: Address, args: { epoch: number; session: SerializedSession; passkey?: PasskeyCredentialJson; allowlist: readonly Address[] }) {
    const wallet = getAddress(args.session.walletAddress);
    const current = this.store.data.altanaEpochs[wallet.toLowerCase()];
    if (current !== undefined && args.epoch < current) {
      throw new SessionRejected(`Key epoch ${args.epoch} is older than this wallet's current one (${current}) - grant the session again`);
    }
    const signer = signerFromPrivateKey(deriveSessionKey(this.master(), client, wallet, args.epoch));
    let session: Session;
    try {
      session = deserializeSession(args.session, signer);
    } catch {
      throw new SessionRejected(`This session is not for the agent's session key for this client on wallet ${wallet} (key epoch ${args.epoch})`);
    }
    const allowed = new Set((session.permissions.calls ?? []).flatMap((c) => ("to" in c && c.to ? [c.to.toLowerCase()] : [])));
    const missing = args.allowlist.filter((a) => !allowed.has(a.toLowerCase()));
    if (missing.length) throw new SessionRejected(`The session must allow calls to ${missing.map((a) => getAddress(a)).join(", ")}`);
    const now = Math.floor(Date.now() / 1000);
    if (session.expiry <= now) throw new SessionRejected("This session has already expired");
    const keyHash = keyHashForSessionOrKey(session);
    if (!(await accountHasKey(this.clients.publicClient, wallet, keyHash))) {
      throw new SessionRejected(`The agent's session key is not on wallet ${wallet} yet - grant the session first`);
    }
    // The account keeps an expired key until it is revoked, so holding the key is not enough: read its terms.
    const onChain = await getKey(this.clients.publicClient, wallet, keyHash);
    if (onChain.keyType !== 2 || onChain.isSuperAdmin) throw new SessionRejected(`The agent's key on wallet ${wallet} is not a plain session key`);
    if (onChain.expiry !== 0 && onChain.expiry <= now) throw new SessionRejected(`The agent's key on wallet ${wallet} has expired - grant a new session`);
    if (onChain.expiry !== 0 && onChain.expiry < session.expiry) session = { ...session, expiry: onChain.expiry };
    // A cap change may not resend the passkey: keep the one already saved for this wallet.
    const passkey: PasskeyCredentialJson | undefined = args.passkey ? cleanPasskey(args.passkey) : this.savedPasskey(client, wallet);
    this.store.update((d) => {
      d.altana[client.toLowerCase()] = { wallet, session: serializeSession(session), grantedAt: Date.now(), keyEpoch: args.epoch, admin: "passkey", ...(passkey ? { passkey } : {}) };
      d.altanaEpochs[wallet.toLowerCase()] = args.epoch;
      if (passkey) keepPasskey(d, client, wallet, passkey);
    });
    return { wallet, epoch: args.epoch };
  }

  /** The wallet and key address of the session the agent holds for a client, or null. */
  storedSessionKey(client: Address): { wallet: Address; address: Address } | null {
    const rec = this.store.data.altana[client.toLowerCase()];
    const signer = rec && this.signerFor(client, rec);
    return rec && signer ? { wallet: getAddress(rec.wallet), address: getAddress(signer.address) } : null;
  }

  /**
   * The client revoked the session: stop using it, and move this wallet to a fresh key for the next grant.
   * Only once the key is gone from the wallet on-chain, so a stale notice can never drop a live session.
   */
  async forget(client: Address) {
    const rec = this.store.data.altana[client.toLowerCase()];
    const session = this.session(client);
    if (!rec || !session) throw new SessionRejected("No Altana session stored for this client");
    if (await accountHasKey(this.clients.publicClient, rec.wallet, keyHashForSessionOrKey(session))) {
      throw new SessionRejected(`The agent's session key is still on your wallet ${getAddress(rec.wallet)} - revoke it there first`);
    }
    const w = rec.wallet.toLowerCase();
    const nextEpoch = Math.max(rec.keyEpoch ?? 0, this.store.data.altanaEpochs[w] ?? 0) + 1;
    this.store.update((d) => {
      d.altanaEpochs[w] = nextEpoch;
      delete d.altana[client.toLowerCase()];
    });
    return { wallet: getAddress(rec.wallet), nextEpoch };
  }

  /** Keep a passkey wallet's public credential before it is funded, so the client can find it from any browser. */
  savePasskey(client: Address, wallet: Address, passkey: PasskeyCredentialJson) {
    this.store.update((d) => keepPasskey(d, client, getAddress(wallet), cleanPasskey(passkey)));
    return this.passkeyOf(client, wallet);
  }

  private savedPasskey(client: Address, wallet: Address): PasskeyCredentialJson | undefined {
    const c = client.toLowerCase();
    const latest = this.store.data.altanaPasskeys[c];
    return (
      this.store.data.altanaWallets[c]?.[wallet.toLowerCase()]?.passkey ??
      (latest && getAddress(latest.wallet) === getAddress(wallet) ? latest.passkey : undefined)
    );
  }

  /**
   * A passkey wallet of the client (public credential only), so a new browser can find it again: the given wallet,
   * or else the one saved last.
   */
  passkeyOf(client: Address, wallet?: Address): { wallet: Address; passkey: PasskeyCredentialJson; epoch: number } | null {
    const rec = this.store.data.altana[client.toLowerCase()];
    let saved: { wallet: Hex; passkey: PasskeyCredentialJson } | undefined;
    if (wallet) {
      const passkey = rec?.passkey && getAddress(rec.wallet) === getAddress(wallet) ? rec.passkey : this.savedPasskey(client, wallet);
      saved = passkey && { wallet: getAddress(wallet), passkey };
    } else {
      saved = this.store.data.altanaPasskeys[client.toLowerCase()] ?? (rec?.passkey ? { wallet: rec.wallet, passkey: rec.passkey } : undefined);
    }
    if (!saved) return null;
    // The epoch of the key to grant to now: the live session's, or the next one after a revoke.
    const sameWallet = rec && getAddress(rec.wallet) === getAddress(saved.wallet);
    return { wallet: getAddress(saved.wallet), passkey: saved.passkey, epoch: this.store.data.altanaEpochs[saved.wallet.toLowerCase()] ?? (sameWallet ? rec.keyEpoch : undefined) ?? 0 };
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
        spend: [{ token: this.usdt, limit: opts.capUsdt, period: opts.period }, ...(opts.tokenLimits ?? [])],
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
