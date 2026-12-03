"use client";

import {
  BaseError,
  createPublicClient,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  http,
  isAddress,
  isAddressEqual,
  isHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { publicKeyToAddress } from "viem/accounts";
import type { Client, ClientGrantSessionOptions, GrantLeg, GrantSessionStatus, PasskeyCredential, RevokeSessionStatus, Signer } from "@altananetwork/sdk";
import { ApiError, api } from "./api";
import { chain } from "./wagmi";

/**
 * The client's Altana payer wallet, controlled by a passkey on their device. The browser creates the wallet,
 * grants the Talentify agent a capped session key and revokes it; the agent only ever holds the session key.
 * The SDK is loaded on demand so it never runs on the server and stays out of the first page load.
 */

export interface PasskeyCredentialJson {
  kind: "webauthn";
  id: string;
  publicKey: Hex;
  rpId?: string;
}

export interface PasskeyRecord {
  client: Address;
  wallet: Address;
  credential: PasskeyCredentialJson;
  createdAt: number;
  /** The agent keeps a copy, so the wallet can be found from any browser. Set before the wallet is funded. */
  backedUp?: boolean;
}

export interface SessionKeyInfo {
  wallet: Address;
  epoch: number;
  address: Address;
  publicKey: Hex;
}

export interface GrantInput {
  rec: PasskeyRecord;
  key: SessionKeyInfo;
  capUsdt: bigint;
  days: number;
  allowlist: Address[];
  usdt: Address;
  attributionCode: string;
  onStep?: (step: string) => void;
  /** Weekly limits for the payout stablecoins; fetched from the agent when omitted. */
  tokenLimits?: TokenLimit[];
}

/** A weekly spend limit for one payout stablecoin. A payout approves the bought stablecoin to the registry, and
 *  Altana refuses to spend a token the session has no limit for. The USD₮ cap still bounds what can be bought. */
export interface TokenLimit {
  token: Address;
  limit: bigint;
}

/** The agent's limits for the payout stablecoins at this weekly USD₮ cap (Textile's live price plus headroom). */
export async function fetchTokenLimits(capUsdt: bigint): Promise<TokenLimit[]> {
  const rows = await api<{ token: Address; limit: string }[]>(`/api/altana/spend-limits?capUsdt=${capUsdt}`);
  return rows.map((r) => ({ token: r.token, limit: BigInt(r.limit) }));
}

export interface GrantQuote {
  celoNeeded: bigint;
  celoHeld: bigint;
  usdtNeeded: bigint;
  usdtHeld: bigint;
  sufficient: boolean;
  /** False when the relay could not price its USD₮ fee yet (an empty new wallet): usdtNeeded is then 0. */
  complete: boolean;
}

type Sdk = typeof import("@altananetwork/sdk");

let sdkP: Promise<Sdk> | undefined;
const sdk = () =>
  (sdkP ??= import("@altananetwork/sdk").catch((e) => {
    sdkP = undefined; // let the next click try again
    throw new Error("Could not load the wallet code. Check your connection and try again.", { cause: e });
  }));

/** Starts loading the SDK early, so the passkey prompt opens straight from the click (Safari needs that). */
export function preloadAltana(): void {
  void sdk().catch(() => {});
}

const clients = new Map<string, Client>();

async function altana(attributionCode: string) {
  const s = await sdk();
  let client = clients.get(attributionCode);
  if (!client) {
    client = s.createClient({ chains: [s.CELO], appCode: attributionCode, agentIdentity: false });
    clients.set(attributionCode, client);
  }
  return { sdk: s, client };
}

const reader = createPublicClient({ chain, transport: http() });

// ───────────────────────────────────────────────────────── passkey records

const storageKey = (client: Address) => `talentify.altana.${client.toLowerCase()}`;

function isPasskeyRecord(x: unknown): x is PasskeyRecord {
  const r = x as PasskeyRecord | null;
  return (
    !!r &&
    isAddress(r.client) &&
    isAddress(r.wallet) &&
    r.credential?.kind === "webauthn" &&
    typeof r.credential.id === "string" &&
    isHex(r.credential.publicKey)
  );
}

export function loadPasskey(client: Address): PasskeyRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const rec: unknown = JSON.parse(window.localStorage.getItem(storageKey(client)) ?? "null");
    return isPasskeyRecord(rec) && isAddressEqual(rec.client, client) ? rec : null;
  } catch {
    return null;
  }
}

export function savePasskey(rec: PasskeyRecord): void {
  try {
    window.localStorage.setItem(storageKey(rec.client), JSON.stringify(rec));
  } catch {
    // Storage can be off (private browsing). That is safe: the wallet cannot be funded until the agent keeps a copy.
  }
}

/**
 * The client's passkey wallet: `wallet` (the payer) when given, else the one made last. This browser's copy first,
 * else the copy the agent keeps (a new browser, cleared storage). Throws when the agent cannot be reached and this
 * browser has no usable copy, so the page can retry instead of offering to make a second wallet.
 */
export async function restorePasskey(client: Address, wallet?: Address | null): Promise<PasskeyRecord | null> {
  const local = loadPasskey(client);
  if (local && (wallet ? isAddressEqual(local.wallet, wallet) : local.backedUp)) return local;
  let backup: { wallet: Address; passkey: PasskeyCredentialJson } | null;
  try {
    backup = await api<{ wallet: Address; passkey: PasskeyCredentialJson }>(`/api/altana/passkey/${client}${wallet ? `?wallet=${wallet}` : ""}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) backup = null;
    else if (local && !wallet) return local; // the agent is unreachable: this browser's copy, not saved with it yet
    else throw e;
  }
  const rec = backup && {
    client: getAddress(client),
    wallet: backup.wallet,
    credential: backup.passkey,
    createdAt: local && isAddressEqual(local.wallet, backup.wallet) ? local.createdAt : Date.now(),
    backedUp: true,
  };
  if (!isPasskeyRecord(rec)) return wallet ? null : local;
  const restored = { ...rec, wallet: getAddress(rec.wallet) };
  // This browser keeps one wallet, the latest: looking up the payer must not replace a newer one.
  if (!wallet || !local) savePasskey(restored);
  return restored;
}

/** The record to keep for a wallet and the passkey that controls it. */
function recordOf(client: Address, wallet: Address, cred: PasskeyCredential): PasskeyRecord {
  if (cred.kind !== "webauthn") throw new Error("This device did not create a passkey. Try again in a browser that supports passkeys.");
  return {
    client: getAddress(client),
    wallet: getAddress(wallet),
    credential: { kind: "webauthn", id: cred.id, publicKey: cred.publicKey, ...(cred.rpId ? { rpId: cred.rpId } : {}) },
    createdAt: Date.now(),
  };
}

/** True when this browser can make and use passkeys. In-app wallet browsers often cannot. */
export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function" && !!window.navigator.credentials?.create;
}

/** The passkey's site, kept on the record so every later prompt asks for the same passkey. */
const rpId = () => process.env.NEXT_PUBLIC_PASSKEY_RP_ID || window.location.hostname;

/**
 * Creates the wallet: one Face ID / Touch ID / phone prompt. Saved in this browser before it returns; the caller
 * has the agent keep a copy before the wallet is funded.
 */
export async function createPasskeyWallet(client: Address, attributionCode: string): Promise<PasskeyRecord> {
  const { client: wallets } = await altana(attributionCode);
  const created = await wallets.createPasskeyWallet({ name: "Talentify payouts", rpId: rpId() }).catch((e) => {
    throw readable(e);
  });
  const rec = recordOf(client, created.address, created.signer.credential);
  savePasskey(rec);
  return rec;
}

/** Finds the wallet a passkey on this device controls, once a session was granted from it: one passkey prompt. */
export async function recoverPasskeyWallet(client: Address, attributionCode: string): Promise<PasskeyRecord> {
  const { client: wallets } = await altana(attributionCode);
  const found = await wallets.recoverFromPasskey({ rpId: rpId() }).catch((e) => {
    throw readable(e);
  });
  return recordOf(client, found.address, found.signer.credential);
}

// ───────────────────────────────────────────────────────── the agent's session key

/** The agent's session key for this client's wallet (public half only). The agent derives one per client and wallet. */
export async function fetchSessionKey(client: Address, wallet: Address, epoch?: number): Promise<SessionKeyInfo> {
  const q = new URLSearchParams({ client, ...(epoch === undefined ? {} : { epoch: String(epoch) }) });
  const key = await api<SessionKeyInfo>(`/api/altana/session-key/${wallet}?${q}`);
  checkKey(key, wallet);
  return key;
}

function checkKey(key: SessionKeyInfo, wallet: Address) {
  if (!isAddressEqual(key.wallet, wallet)) throw new Error("The agent's key is for a different wallet. Reload the page and try again.");
  if (!isAddressEqual(addressOf(key.publicKey), key.address)) throw new Error("The agent's key does not match its address. Reload the page and try again.");
}

function addressOf(publicKey: Hex): Address {
  try {
    return publicKeyToAddress(publicKey);
  } catch {
    return zeroAddress;
  }
}

/** The session key as the SDK sees it: public only. Granting and revoking never sign with it. */
function agentKeySigner(key: SessionKeyInfo): Signer {
  return {
    type: "privateKey",
    address: key.address,
    publicKey: key.publicKey,
    signDigest: async () => {
      throw new Error("The session key lives on the Talentify agent");
    },
  };
}

const keyStoreAbi = [
  { type: "function", name: "getKeys", stateMutability: "view", inputs: [{ name: "user", type: "address" }], outputs: [{ type: "bytes32[]" }] },
  {
    type: "function",
    name: "getPublicKey",
    stateMutability: "view",
    inputs: [{ name: "user", type: "address" }, { name: "keyId", type: "bytes32" }],
    outputs: [{ type: "bytes" }],
  },
  {
    type: "function",
    name: "isValidKey",
    stateMutability: "view",
    inputs: [{ name: "user", type: "address" }, { name: "keyId", type: "bytes32" }],
    outputs: [{ type: "bool" }],
  },
] as const;

const controllerAbi = [
  { type: "function", name: "getRegistrationFeeInWei", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

/** What Altana's KeyStore holds for this wallet: its passkey (root) key, and the agent's key. */
async function keyStoreState(s: Sdk, wallet: Address, publicKey: Hex) {
  const keyId = s.keyIdForSessionOrKey(publicKey);
  const [keys, stored, valid] = await Promise.all([
    reader.readContract({ address: s.CELO.keyStore, abi: keyStoreAbi, functionName: "getKeys", args: [wallet] }),
    reader
      .readContract({ address: s.CELO.keyStore, abi: keyStoreAbi, functionName: "getPublicKey", args: [wallet, keyId] })
      .catch((): Hex => "0x"),
    reader.readContract({ address: s.CELO.keyStore, abi: keyStoreAbi, functionName: "isValidKey", args: [wallet, keyId] }),
  ]);
  return {
    hasRoot: keys.length > 0,
    keyValid: valid,
    // Registered once and now revoked or expired: the KeyStore never takes the same key again.
    keyUsed: stored !== "0x" && !valid,
  };
}

/** The agent's key can no longer be granted on this wallet: the next epoch's key can. */
class SessionKeyUsedError extends Error {
  constructor(cause?: unknown) {
    super("This agent key is already registered on your wallet and was revoked or expired, so it cannot be granted again.", { cause });
    this.name = "SessionKeyUsedError";
  }
}

// ───────────────────────────────────────────────────────── grant, quote, revoke

function grantArgs(s: Sdk, input: GrantInput, tokenLimits: TokenLimit[]) {
  const { rec, key, capUsdt, days, allowlist, usdt } = input;
  checkKey(key, rec.wallet);
  if (capUsdt <= 0n) throw new Error("Set a weekly cap above $0.");
  if (!Number.isInteger(days) || days < 1) throw new Error("Choose a whole number of days, at least 1.");
  if (allowlist.length === 0) throw new Error("The agent listed no contracts for the session. Reload the page and try again.");
  return {
    wallet: { address: rec.wallet },
    signer: s.signerFromPasskey(rec.credential),
    sessionSigner: agentKeySigner(key),
    feeToken: usdt,
    expiry: Math.floor(Date.now() / 1000) + days * 86_400,
    permissions: {
      calls: allowlist.map((to) => ({ to })),
      spend: [{ token: usdt, limit: capUsdt, period: "week" as const }, ...tokenLimits.map((l) => ({ token: l.token, limit: l.limit, period: "week" as const }))],
    },
  } satisfies ClientGrantSessionOptions;
}

/** CELO the KeyStore registrations will take, read on-chain: the relay's quote may not price a wallet it can't simulate yet. */
async function registrationFloor(s: Sdk, wallet: Address, publicKey: Hex): Promise<bigint> {
  const state = await keyStoreState(s, wallet, publicKey);
  const keys = (state.hasRoot ? 0n : 1n) + (state.keyValid ? 0n : 1n);
  if (keys === 0n) return 0n;
  const fee = await reader.readContract({ address: s.CELO.keyStoreController, abi: controllerAbi, functionName: "getRegistrationFeeInWei" });
  return s.registrationValueFor(fee) * keys;
}

/** What the grant needs in the wallet (CELO for each new key Altana registers, USD₮ for the relay fee) against what it holds. */
export async function quoteGrant(input: GrantInput): Promise<GrantQuote> {
  const { sdk: s, client } = await altana(input.attributionCode);
  const wallet = input.rec.wallet;
  const tokenLimits = input.tokenLimits ?? (await fetchTokenLimits(input.capUsdt));
  const [quote, celoHeld, usdtHeld, floor] = await Promise.all([
    client.quoteGrantSession(grantArgs(s, input, tokenLimits)),
    reader.getBalance({ address: wallet }),
    reader.readContract({ address: input.usdt, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }),
    registrationFloor(s, wallet, input.key.publicKey).catch(() => 0n),
  ]).catch((e) => {
    throw readable(e);
  });
  const needed = (token: Address) =>
    quote.balances
      .filter((b) => b.chainId === s.CELO.chainId && isAddressEqual(b.address, wallet) && isAddressEqual(b.token, token))
      .reduce((sum, b) => sum + b.needed, 0n);
  const quotedCelo = needed(s.NATIVE_TOKEN);
  const celoNeeded = quotedCelo > floor ? quotedCelo : floor;
  const usdtNeeded = needed(input.usdt);
  return {
    celoNeeded,
    celoHeld,
    usdtNeeded,
    usdtHeld,
    // An unpriced relay fee is still paid in USD₮, so the wallet needs some.
    sufficient: celoHeld >= celoNeeded && usdtHeld >= usdtNeeded && (quote.complete || usdtHeld > 0n),
    complete: quote.complete,
  };
}

const GRANT_STEPS: Record<GrantSessionStatus, string> = {
  "registry-write": "Registering the agent's key",
  "registry-write-pending": "Still waiting for the key registration",
  "registry-write-failed": "The public record of the key did not confirm",
  "account-authorization": "Confirm with your passkey",
  "cache-sync": "Finishing up",
  done: "Checking the result", // the SDK says "done" whether or not every step went through
};

const REVOKE_STEPS: Record<RevokeSessionStatus, string> = {
  discovery: "Finding the agent's key on your wallet",
  "registry-write": "Removing the public record of the key",
  "registry-write-pending": "Still waiting for the record to update",
  "account-revoke": "Confirm with your passkey",
  "cache-sync": "Finishing up",
  done: "Checking the result",
};

const failedReasons = (legs: readonly GrantLeg[]) =>
  legs
    .filter((l) => l.status === "FAILED")
    .map((l) => l.reason ?? `the ${l.kind} step failed`)
    .join("; ") || "no reason given";

/** Grants the agent's key a capped session: one passkey prompt. Returns the session to hand to the agent. */
export async function grantAgentSession(input: GrantInput): Promise<{ session: unknown; txHash?: Hex }> {
  const step = input.onStep ?? (() => {});
  step("Getting ready");
  const tokenLimits = input.tokenLimits ?? (await fetchTokenLimits(input.capUsdt));
  const { sdk: s, client } = await altana(input.attributionCode);
  const args = grantArgs(s, input, tokenLimits);
  try {
    const granted = await client.grantSession({ ...args, onStatus: (status) => step(GRANT_STEPS[status]) });
    if (granted.status !== "granted") {
      throw new Error(`The session was only partly set up (${failedReasons(granted.legs)}). Try again: only the missing steps run.`);
    }
    step("Session granted");
    // The granted permissions, not ours: the SDK adds the fee token's cap.
    return { session: s.serializeSession(granted), txHash: granted.transactionHash };
  } catch (e) {
    // The KeyStore refuses a key it saw before, often with no reason given. Checked after the fact so the
    // passkey prompt is not delayed by extra reads.
    const used = await keyStoreState(s, input.rec.wallet, input.key.publicKey).then((st) => st.keyUsed, () => false);
    throw used ? new SessionKeyUsedError(e) : readable(e);
  }
}

/** Revokes the agent's key on the wallet in one transaction: one passkey prompt. */
export async function revokeAgentSession(input: {
  rec: PasskeyRecord;
  key: SessionKeyInfo;
  usdt: Address;
  attributionCode: string;
  onStep?: (step: string) => void;
}): Promise<{ txHash?: Hex }> {
  const { rec, key, usdt } = input;
  const step = input.onStep ?? (() => {});
  step("Getting ready");
  const { sdk: s, client } = await altana(input.attributionCode);
  checkKey(key, rec.wallet);
  try {
    const r = await client.revokeSession({
      wallet: { address: rec.wallet },
      signer: s.signerFromPasskey(rec.credential),
      session: key.publicKey,
      feeToken: usdt,
      onStatus: (status) => step(REVOKE_STEPS[status]),
    });
    if (r.status !== "revoked") throw new Error(`The revoke did not finish (${failedReasons(r.legs)}). Try again.`);
    step("Session revoked");
    return { txHash: r.transactionHash };
  } catch (e) {
    throw readable(e);
  }
}

// ───────────────────────────────────────────────────────── withdraw

const transferCall = (token: Address, to: Address, amount: bigint) => ({
  to: token,
  data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] }),
});

/**
 * Sends what the wallet holds back to `to`: one passkey prompt. The relay fee is paid in USD₮ from the wallet, so a
 * little USD₮ stays behind for it, and so does any CELO Altana still needs to register the passkey the first time.
 */
export async function withdrawAll(input: {
  rec: PasskeyRecord;
  to: Address;
  usdt: Address;
  attributionCode: string;
  onStep?: (step: string) => void;
}): Promise<{ txHash?: Hex; usdt: bigint; celo: bigint }> {
  const { rec, to, usdt } = input;
  const step = input.onStep ?? (() => {});
  step("Checking the wallet's balance");
  const { sdk: s, client } = await altana(input.attributionCode);
  const wallet = { address: rec.wallet };
  const signer = s.signerFromPasskey(rec.credential);
  const [usdtHeld, celoHeld] = await Promise.all([
    reader.readContract({ address: usdt, abi: erc20Abi, functionName: "balanceOf", args: [rec.wallet] }),
    reader.getBalance({ address: rec.wallet }),
  ]);
  if (usdtHeld === 0n) throw new Error("The wallet needs a little USD₮ to pay the network fee. Send it $1 of USD₮, then try again.");
  try {
    step("Pricing the network fee");
    // Priced on a transfer of one unit: the fee does not depend on the amount.
    const probe = await client.quoteExecute({ wallet, signer, calls: [transferCall(usdt, to, 1n)], feeToken: usdt });
    const fee = probe.fee + probe.fee / 4n; // room for the fee to move before the transaction lands
    const keepCelo = probe.value + probe.value / 20n; // the probe sends no CELO: any value is Altana's key registration
    const sendUsdt = usdtHeld > fee ? usdtHeld - fee : 0n;
    const sendCelo = celoHeld > keepCelo ? celoHeld - keepCelo : 0n;
    if (sendUsdt === 0n && sendCelo === 0n) throw new Error("Nothing is left to withdraw once the network fee is paid.");
    const calls = [...(sendUsdt > 0n ? [transferCall(usdt, to, sendUsdt)] : []), ...(sendCelo > 0n ? [{ to, value: sendCelo }] : [])];
    step("Confirm with your passkey");
    const r = await client.execute({ wallet, signer, calls, feeToken: usdt });
    if (r.status !== "CONFIRMED") throw new Error(`The withdrawal did not confirm (${r.status}). Check the wallet's balance before you try again.`);
    return { txHash: r.transactionHash, usdt: sendUsdt, celo: sendCelo };
  } catch (e) {
    throw readable(e);
  }
}

// ───────────────────────────────────────────────────────── errors

function causes(e: unknown): unknown[] {
  const out: unknown[] = [];
  for (let x = e; x && out.length < 8; x = (x as { cause?: unknown }).cause) out.push(x);
  return out;
}

function textOf(x: unknown): string {
  if (typeof x === "string") return x;
  if (!x || typeof x !== "object") return "";
  const o = x as Record<string, unknown>;
  return [o.name, o.message, o.shortMessage, o.details, o.relayMessage].filter((v) => typeof v === "string").join(" ");
}

const PASSKEY_DISMISSED = /NotAllowedError|timed out or was not allowed|Failed to (create|request) credential/i;
const PASSKEY_UNSUPPORTED = new Set(["NotSupportedError", "SecurityError"]);
const KEY_TAKEN = /already registered|already exists|key exists|KeyExists|KeyAlready|revoked/i;

/** One sentence a person can act on; the original error stays as the cause. */
function readable(e: unknown): Error {
  // Checked first: the passkey library wraps every browser refusal in the same "Failed to create credential".
  const unsupported = causes(e).some(
    (x) => PASSKEY_UNSUPPORTED.has(String((x as { name?: unknown } | null)?.name)) || /needs the WebAuthn API/.test(textOf(x)),
  );
  if (unsupported) return new Error("This browser cannot use passkeys here. Open this page in Safari or Chrome to use a passkey wallet.", { cause: e });
  if (causes(e).some((x) => PASSKEY_DISMISSED.test(textOf(x)))) {
    return new Error("The passkey prompt was closed or timed out, so nothing was sent. Try again.", { cause: e });
  }
  // The SDK's own errors (AltanaError) already read as one sentence with the next step.
  const message = e instanceof BaseError ? e.shortMessage : e instanceof Error ? e.message : String(e);
  return new Error(message, { cause: e });
}

/** True when the grant failed because this key was used on the wallet before: retry with the next epoch's key. */
export function isKeyAlreadyRegistered(e: unknown): boolean {
  return causes(e).some((x) => x instanceof SessionKeyUsedError || KEY_TAKEN.test(textOf(x)));
}
