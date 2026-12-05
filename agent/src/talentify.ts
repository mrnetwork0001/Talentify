import {
  BaseError,
  ContractFunctionRevertedError,
  concatHex,
  encodeFunctionData,
  erc20Abi,
  formatUnits,
  getAddress,
  keccak256,

  parseEventLogs,
  parseUnits,
  toHex,
  verifyMessage,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import {
  ContributionStatus,
  ContributorStatus,
  bytes32ToTag,
  corridorTokens,
  explorerTx,
  mockAgentWalletAbi,
  mockAgentWalletFactoryAbi,
  mockErc20Abi,
  talentifyRegistryAbi,
  tokenByAddress,
  usdtToken,
  type ContributionDTO,
  type ContributorDTO,
  type QuoteDTO,
  type ReceiptDTO,
  type SessionDTO,
  type StatsDTO,
  type Token,
} from "@talentify/shared";
import type { SerializedSession } from "@altananetwork/sdk";
import { ERC_8021_MARKER } from "@celo/attribution-tags";
import { ANVIL_KEYS, type Config } from "./config.ts";
import { makeClients, type Clients, type Wallet } from "./chain.ts";
import { Store, type GithubProof, type PasskeyCredentialJson } from "./store.ts";
import { LocalTextile, TextileFx, type FxProvider, type FxQuote, type TxRequest, type TakerProof } from "./providers/fx.ts";
import { AltanaWallet, LocalAgentWallet, SessionRejected, type AgentWallet } from "./providers/wallet.ts";
import { SelfAgentId, type SelfStatus } from "./providers/identity.ts";
import { erc8004Abi, feedbackCall, registerAgent, registrationFile, reputationSummary, setAgentURI } from "./providers/erc8004.ts";
import {
  GITHUB_LOGIN,
  GistProofError,
  fetchGist,
  githubProofMessage,
  githubSignal,
  parseBounty,
  parseGistId,
  verifyGistProof,
  type PullRequestEvent,
} from "./providers/github.ts";

export class AgentError extends Error {
  constructor(message: string, public status = 400, public details?: unknown) {
    super(message);
  }
}

/** Turn viem/contract errors into a one-line reason a human can act on. */
export function explain(e: unknown): string {
  if (e instanceof AgentError) return e.message;
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert?.data?.errorName) {
      const args = revert.data.args?.length ? `(${revert.data.args.map(String).join(", ")})` : "";
      return `Contract rejected: ${revert.data.errorName}${args}`;
    }
    if (revert?.reason) return `Contract rejected: ${revert.reason}`;
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

type RawContribution = {
  id: Hex; client: Address; contributorKey: Hex; token: Address; amount: bigint; descriptionHash: Hex; externalRef: Hex;
  status: number; approver: Address; createdAt: bigint; paidAt: bigint; usdtIn: bigint; payer: Address;
};

class RateLimiter {
  private hits: number[] = [];
  constructor(private perMinute: number) {}
  take(n = 1) {
    const now = Date.now();
    this.hits = this.hits.filter((t) => now - t < 60_000);
    if (this.hits.length + n > this.perMinute) throw new AgentError(`Payout rate limit reached (${this.perMinute}/min). Try again shortly.`, 429);
    for (let i = 0; i < n; i++) this.hits.push(now);
  }
}

const MESSAGES = {
  connectRepo: (repo: string, client: string) => `Talentify: pay bounties for GitHub repo ${repo} from client ${getAddress(client)}`,
  claims: (enabled: boolean, client: string) => `Talentify: ${enabled ? "accept" : "stop accepting"} work claims from Self-verified agents for client ${getAddress(client)}`,
  payroll: (client: string, csvHash: Hex) => `Talentify payroll for client ${getAddress(client)}\n${csvHash}`,
  altanaSession: (client: string, wallet: string, sessionKey: string) =>
    `Talentify: pay my contributors from Altana wallet ${getAddress(wallet)}, through the agent session key ${getAddress(sessionKey)}.\nClient: ${getAddress(client)}`,
  altanaRevoked: (client: string, wallet: string, sessionKey: string) =>
    `Talentify: I revoked the agent's session key ${getAddress(sessionKey)} on Altana wallet ${getAddress(wallet)}.\nClient: ${getAddress(client)}`,
  altanaWallet: (client: string, wallet: string, passkeyPublicKey: Hex) =>
    `Talentify: keep a copy of the public passkey details of my Altana wallet ${getAddress(wallet)}, so I can find it from any browser.\nPasskey: ${keccak256(passkeyPublicKey)}\nClient: ${getAddress(client)}`,
  /** Signed by the contributor's payout wallet and published in a public gist on their GitHub account. */
  githubProof: (handle: string, address: string) => githubProofMessage(handle, address),
};
export { MESSAGES as SIGNED_MESSAGES };

export class Talentify {
  readonly registry: Address;
  readonly agentAddress?: Address;
  private inflight = new Set<Hex>();
  private limiter: RateLimiter;
  private failures = new Map<Hex, { count: number; nextAt: number; reason: string }>();
  /** "Prove your GitHub": when each payout address last asked the agent to check a gist (ms, past hour) */
  private proveChecks = new Map<Address, number[]>();
  private lastScannedBlock: bigint;

  private constructor(
    readonly cfg: Config,
    readonly clients: Clients,
    readonly store: Store,
    readonly usdt: Token,
    readonly tokens: Token[],
    readonly fx: FxProvider,
    readonly wallet: AgentWallet,
    readonly self: SelfAgentId,
  ) {
    this.registry = cfg.addresses.registry;
    this.agentAddress = clients.agent?.account.address;
    this.limiter = new RateLimiter(cfg.maxPayoutsPerMinute);
    this.lastScannedBlock = cfg.deployedAtBlock - 1n;
  }

  static async create(cfg: Config): Promise<Talentify> {
    const clients = makeClients(cfg);
    const store = new Store(cfg.dataDir, cfg.chainId);
    const usdt = usdtToken(cfg.chainId);
    const tokens = corridorTokens(cfg.chainId);
    const fx: FxProvider = cfg.providers.fx === "textile" ? new TextileFx(cfg, usdt) : new LocalTextile(clients, cfg, usdt, cfg.addresses.textileReactor);
    const wallet: AgentWallet =
      cfg.providers.wallet === "altana" ? new AltanaWallet(clients, cfg, store, usdt.address, tokens.map((t) => t.address as Address)) : new LocalAgentWallet(clients, cfg, usdt.address);
    const self = new SelfAgentId(clients, cfg.addresses.selfRegistry, cfg.local);
    return new Talentify(cfg, clients, store, usdt, tokens, fx, wallet, self);
  }

  private get agent(): Wallet {
    if (!this.clients.agent) throw new AgentError("Agent wallet not configured (AGENT_PRIVATE_KEY).", 503);
    return this.clients.agent;
  }

  token(address: string): Token {
    const t = tokenByAddress(this.cfg.chainId, address);
    if (!t) throw new AgentError(`Unsupported token ${address}`);
    return t;
  }

  tokenBySymbol(sym: string): Token | undefined {
    return this.tokens.find((t) => t.symbol.toLowerCase() === sym.toLowerCase() || t.key === sym.toLowerCase());
  }

  private read(functionName: string, args: readonly unknown[] = []) {
    return this.clients.publicClient.readContract({ address: this.registry, abi: talentifyRegistryAbi, functionName: functionName as never, args: args as never }) as Promise<any>;
  }

  /** Send a registry tx with the ERC-8021 tag; simulate first so failures explain themselves. */
  private async send(wallet: Wallet, functionName: string, args: readonly unknown[]): Promise<{ hash: Hex; logs: any[] }> {
    const params = { address: this.registry, abi: talentifyRegistryAbi, functionName: functionName as never, args: args as never, account: wallet.account, dataSuffix: this.clients.dataSuffix };
    await this.clients.publicClient.simulateContract(params as never);
    const hash = await wallet.writeContract(params as never);
    const receipt = await this.clients.publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new AgentError(`Transaction ${hash} reverted`, 502);
    return { hash, logs: receipt.logs };
  }

  // ───────────────────────────────────────────────────────── reads

  private toContributor(key: Hex, c: any): ContributorDTO {
    return {
      key,
      selfAgentId: c.selfAgentId,
      payoutAddress: c.payoutAddress,
      payoutToken: c.payoutToken,
      githubHandle: c.githubHandle,
      status: ContributorStatus[c.status] ?? "none",
      verifiedAt: Number(c.verifiedAt),
      selfLinked: c.selfLinked,
      selfAgentNumericId: c.selfAgentNumericId.toString(),
      humanId: c.humanId.toString(),
      githubVerified: !!this.githubProofOf(c.githubHandle, c.payoutAddress),
    };
  }

  /** The stored gist proof for a handle, only while it names this payout wallet. */
  private githubProofOf(handle: string, payoutAddress: string): GithubProof | undefined {
    const h = bareHandle(handle).toLowerCase();
    const p = h ? this.store.data.githubProofs[h] : undefined;
    return p && p.address.toLowerCase() === payoutAddress.toLowerCase() ? p : undefined;
  }

  async getContributor(key: Hex): Promise<ContributorDTO | undefined> {
    const c = await this.read("getContributor", [key]);
    return c.status === 0 ? undefined : this.toContributor(key, c);
  }

  async contributorByAddress(address: Address): Promise<ContributorDTO | undefined> {
    const key: Hex = await this.read("contributorKeyOf", [getAddress(address)]);
    return key === zeroHash ? undefined : this.getContributor(key);
  }

  /** The contributor a verified human registered, whatever the Self mode (a "linked" agent is paid at its owner's wallet). */
  async contributorByHuman(humanId: string | bigint): Promise<ContributorDTO | undefined> {
    const id = BigInt(humanId);
    if (id === 0n) return undefined;
    const key: Hex = await this.read("contributorKeyOfHuman", [id]);
    return key === zeroHash ? undefined : this.getContributor(key);
  }

  async listContributors(): Promise<ContributorDTO[]> {
    const n = Number(await this.read("contributorCount"));
    const keys: Hex[] = await Promise.all(Array.from({ length: n }, (_, i) => this.read("contributorKeyAt", [BigInt(i)])));
    return (await Promise.all(keys.map((k) => this.getContributor(k)))).filter((r): r is ContributorDTO => !!r);
  }

  /** Active contributors registered with a handle: the one who proved it first, then the rest in registration order. */
  private async githubClaimants(handle: string): Promise<ContributorDTO[]> {
    const h = bareHandle(handle).toLowerCase();
    if (!h) return [];
    const matches = (await this.listContributors()).filter((c) => bareHandle(c.githubHandle).toLowerCase() === h && c.status === "active");
    return matches.sort((a, b) => Number(b.githubVerified) - Number(a.githubVerified));
  }

  /** The active contributor registered with a handle; the one who proved it, when several registered the same handle. */
  async contributorByGithub(handle: string): Promise<ContributorDTO | undefined> {
    return (await this.githubClaimants(handle))[0];
  }

  private async rawContributions(): Promise<RawContribution[]> {
    const n = Number(await this.read("contributionCount"));
    const pages: Promise<RawContribution[]>[] = [];
    for (let off = 0; off < n; off += 100) pages.push(this.read("getContributions", [BigInt(off), 100n]));
    return (await Promise.all(pages)).flat();
  }

  private toContribution(c: RawContribution, contributor?: ContributorDTO): ContributionDTO {
    return {
      id: c.id,
      client: c.client,
      contributorKey: c.contributorKey,
      contributor,
      token: c.token,
      amount: c.amount.toString(),
      descriptionHash: c.descriptionHash,
      description: this.store.data.descriptions[c.descriptionHash],
      externalRef: c.externalRef,
      source: this.store.data.sources[c.id],
      status: ContributionStatus[c.status] ?? "none",
      approver: c.approver,
      createdAt: Number(c.createdAt),
      paidAt: Number(c.paidAt),
      usdtIn: c.usdtIn.toString(),
      payer: c.payer,
      payoutTx: this.store.data.payoutTx[c.id],
    };
  }

  async listContributions(filter: { client?: Address; status?: string; contributor?: Address } = {}) {
    await this.syncPayouts().catch(() => {});
    const [raw, contributors] = await Promise.all([this.rawContributions(), this.listContributors()]);
    const byKey = new Map(contributors.map((c) => [c.key, c]));
    let rows = raw.map((r) => this.toContribution(r, byKey.get(r.contributorKey)));
    if (filter.client) rows = rows.filter((r) => r.client.toLowerCase() === filter.client!.toLowerCase());
    if (filter.status) rows = rows.filter((r) => r.status === filter.status);
    if (filter.contributor) rows = rows.filter((r) => r.contributor?.payoutAddress.toLowerCase() === filter.contributor!.toLowerCase());
    return rows;
  }

  async getContribution(id: Hex): Promise<ContributionDTO> {
    const raw: RawContribution = await this.read("getContribution", [id]);
    if (raw.status === 0) throw new AgentError(`Unknown contribution ${id}`, 404);
    if (raw.status === 3 && !this.store.data.payoutTx[id]) await this.syncPayouts().catch(() => {});
    return this.toContribution(raw, await this.getContributor(raw.contributorKey));
  }

  listPending(client?: Address) {
    return this.listContributions({ client, status: "approved" });
  }

  agentId(): bigint | null {
    if (this.cfg.erc8004.agentId !== undefined) return this.cfg.erc8004.agentId;
    const r = this.store.data.agentRegistration;
    return r ? BigInt(r.agentId) : null;
  }

  async stats(): Promise<StatsDTO> {
    const [rows, contributors] = await Promise.all([this.listContributions(), this.listContributors()]);
    const paid = rows.filter((r) => r.status === "paid");
    const byToken = new Map<string, { token: Hex; amount: bigint; count: number }>();
    for (const r of paid) {
      const e = byToken.get(r.token) ?? { token: r.token, amount: 0n, count: 0 };
      e.amount += BigInt(r.amount);
      e.count++;
      byToken.set(r.token, e);
    }
    const id = this.agentId();
    const rep = id !== null ? await reputationSummary(this.clients, this.cfg, id).catch(() => ({ count: 0, clients: 0 })) : { count: 0, clients: 0 };
    return {
      chainId: this.cfg.chainId,
      registry: this.registry,
      agent: this.agentAddress ?? zeroAddress,
      contributors: contributors.length,
      selfLinkedContributors: contributors.filter((c) => c.selfLinked).length,
      contributions: rows.length,
      paidCount: paid.length,
      totalUsdtConverted: paid.reduce((s, r) => s + BigInt(r.usdtIn), 0n).toString(),
      byToken: [...byToken.values()].map((e) => ({ token: e.token, amount: e.amount.toString(), count: e.count })),
      uniqueRecipients: new Set(paid.map((r) => r.contributorKey)).size,
      reputation: { agentId: id?.toString() ?? null, feedbackCount: rep.count },
      providers: { fx: this.fx.name, wallet: this.wallet.name, identity: this.self.name },
    };
  }

  /** Incrementally index PayoutSettled events so every paid contribution maps to its tx. */
  async syncPayouts(chunk = 10_000n) {
    const pc = this.clients.publicClient;
    const latest = await pc.getBlockNumber();
    let from = this.lastScannedBlock + 1n < 0n ? 0n : this.lastScannedBlock + 1n;
    const found: Record<string, Hex> = {};
    while (from <= latest) {
      const to = from + chunk - 1n > latest ? latest : from + chunk - 1n;
      const logs = await pc.getContractEvents({ address: this.registry, abi: talentifyRegistryAbi, eventName: "PayoutSettled", fromBlock: from, toBlock: to });
      for (const l of logs) found[(l.args as any).id] = l.transactionHash;
      this.lastScannedBlock = to;
      from = to + 1n;
    }
    if (Object.keys(found).length) this.store.update((d) => Object.assign(d.payoutTx, found));
  }

  // ───────────────────────────────────────────────────────── contributors & Self Agent ID

  selfStatus(address: Address): Promise<SelfStatus> {
    return this.self.status(getAddress(address));
  }

  /** Verifier path (CLI): register someone whose identity the operator checked out-of-band. */
  async addContributor(selfAgentId: string, address: Address, token: Token, githubHandle = "") {
    // On a public chain every payee comes in through Self (registerSelfOwner / registerSelfAgent), so settle() re-checks
    // their proof at each payout. This operator path skips that check, so it is for the local chain only.
    if (!this.cfg.local) throw new AgentError("On mainnet contributors register with Self Agent ID; the operator path is local-only", 403);
    const handle = cleanHandle(githubHandle);
    const humanId = BigInt(keccak256(toHex(`verifier:${selfAgentId}`)));
    const { hash } = await this.send(this.agent, "registerContributor", [selfAgentId, getAddress(address), token.address, handle, humanId]);
    return { txHash: hash, contributor: (await this.contributorByAddress(address))! };
  }

  // ───────────────────────────────────────────────────────── contributions

  saveDescription(text: string): Hex {
    const clean = text.trim().slice(0, 500);
    if (!clean) throw new AgentError("Description is required");
    const hash = keccak256(toHex(clean));
    this.store.update((d) => (d.descriptions[hash] = clean));
    return hash;
  }

  async resolveContributor(ref: string): Promise<ContributorDTO> {
    let c: ContributorDTO | undefined;
    if (/^0x[0-9a-fA-F]{40}$/.test(ref)) c = await this.contributorByAddress(ref as Address);
    else if (/^0x[0-9a-fA-F]{64}$/.test(ref)) c = await this.getContributor(ref as Hex);
    else if (ref.startsWith("@")) c = await this.contributorByGithub(ref.slice(1));
    else c = await this.getContributor(keccak256(toHex(ref)));
    if (!c) throw new AgentError(`No verified contributor matches ${ref}`, 404);
    return c;
  }

  /** Agent records work on the client's behalf (agent must be one of the client's approvers). */
  async createContribution(
    client: Address,
    contributor: ContributorDTO,
    amount: bigint,
    description: string,
    opts: { externalRef?: Hex; source?: NonNullable<ContributionDTO["source"]>; approve?: boolean } = {},
  ) {
    const descHash = this.saveDescription(description);
    const { hash, logs } = await this.send(this.agent, "createContribution", [getAddress(client), contributor.key, amount, descHash, opts.externalRef ?? zeroHash]);
    const [ev] = parseEventLogs({ abi: talentifyRegistryAbi, logs, eventName: "ContributionCreated" });
    const id = (ev.args as any).id as Hex;
    if (opts.source) this.store.update((d) => (d.sources[id] = opts.source!));
    if (opts.approve) await this.send(this.agent, "approveContribution", [id]);
    return { txHash: hash, id };
  }

  async approveContribution(id: Hex, wallet = this.agent) {
    return { txHash: (await this.send(wallet, "approveContribution", [id])).hash };
  }

  async rejectContribution(id: Hex, wallet = this.agent) {
    return { txHash: (await this.send(wallet, "rejectContribution", [id])).hash };
  }

  // ───────────────────────────────────────────────────────── quotes & sessions

  /** Indicative Textile price for paying `amount` of `token` - for previews and USD-denominated bounties. */
  async quote(token: Token, amount: bigint): Promise<QuoteDTO> {
    const p = await this.fx.preview({ buyToken: token, buyAmount: amount });
    return {
      provider: this.fx.name,
      taker: zeroAddress,
      buyToken: token.address,
      buyAmount: p.buyAmount.toString(),
      takerPays: p.takerPays.toString(),
      feeUsdt: ((p.takerPays * 2n + 9_999n) / 10_002n).toString(),
      rate: p.rate,
      expiresAt: Math.floor(Date.now() / 1000) + 30,
      reactor: this.cfg.addresses.textileReactor,
    };
  }

  async usdToLocal(token: Token, usd: number): Promise<bigint> {
    const p = await this.fx.preview({ buyToken: token, sellAmount: parseUnits(usd.toFixed(6), 6) });
    return p.buyAmount;
  }

  sessionStatus(client: Address): Promise<SessionDTO> {
    return this.wallet.status(getAddress(client));
  }

  // ───────────────────────────────────────────────────────── Altana sessions granted in the browser

  private get altana(): AltanaWallet {
    if (!(this.wallet instanceof AltanaWallet)) throw new AgentError("This agent does not use Altana wallets", 409);
    if (!this.cfg.sessionKey) throw new AgentError("Agent session key not configured (AGENT_SESSION_PRIVATE_KEY).", 503);
    return this.wallet;
  }

  /** Public settings the website needs for Altana (addresses only). */
  altanaConfig(): { legacySessionKey: Address } | undefined {
    const key = this.wallet instanceof AltanaWallet ? this.wallet.legacySessionKey() : null;
    return key ? { legacySessionKey: key } : undefined;
  }

  private async requireClientSignature(client: Address, message: string, signature: Hex) {
    const ok = await verifyMessage({ address: client, message, signature }).catch(() => false);
    if (!ok) throw new AgentError("Signature does not match the client wallet", 401);
  }

  /** The agent's session key for a client's Altana wallet: the client grants its session to this address. */
  altanaSessionKey(client: Address, wallet: Address, epoch?: number) {
    return this.altana.sessionKeyFor(getAddress(client), getAddress(wallet), epoch);
  }

  /** The client granted the agent a session from its passkey wallet and signed that it wants payouts from it. */
  async adoptAltanaSession(client: Address, body: { epoch: number; session: SerializedSession; passkey?: PasskeyCredentialJson; signature: Hex }) {
    const altana = this.altana;
    const c = getAddress(client);
    const key = altana.sessionKeyFor(c, body.session.walletAddress, body.epoch);
    await this.requireClientSignature(c, MESSAGES.altanaSession(c, key.wallet, key.address), body.signature);
    try {
      await altana.adopt(c, { epoch: body.epoch, session: body.session, passkey: body.passkey, allowlist: this.sessionAllowlist() });
    } catch (e) {
      if (e instanceof SessionRejected) throw new AgentError(e.message, 400);
      throw e;
    }
    return this.sessionStatus(c);
  }

  /**
   * The client revoked the agent's session on-chain: stop using it. The next grant uses a new key. The notice names
   * the key it is about, and the agent checks the wallet no longer holds it.
   */
  async forgetAltanaSession(client: Address, signature: Hex) {
    const altana = this.altana;
    const c = getAddress(client);
    const key = altana.storedSessionKey(c);
    if (!key) throw new AgentError("No Altana session stored for this client", 404);
    await this.requireClientSignature(c, MESSAGES.altanaRevoked(c, key.wallet, key.address), signature);
    try {
      return await altana.forget(c);
    } catch (e) {
      if (e instanceof SessionRejected) throw new AgentError(e.message, 409);
      throw e;
    }
  }

  /** The client made a passkey wallet in the browser: keep its public credential before any money goes in. */
  async saveAltanaPasskey(client: Address, body: { wallet: Address; passkey: PasskeyCredentialJson; signature: Hex }) {
    const altana = this.altana;
    const c = getAddress(client);
    await this.requireClientSignature(c, MESSAGES.altanaWallet(c, body.wallet, body.passkey.publicKey), body.signature);
    return altana.savePasskey(c, body.wallet, body.passkey);
  }

  altanaPasskey(client: Address, wallet?: Address) {
    return this.altana.passkeyOf(getAddress(client), wallet && getAddress(wallet));
  }

  // ───────────────────────────────────────────────────────── payouts

  /**
   * Settle one or more approved contributions for a client in ONE transaction from the client's agent wallet:
   * one Textile quote per currency (taker = the wallet), approve → swap → approve → settle × n → ERC-8004 feedback.
   * Every guardrail is checked here first; the registry and the wallet re-check them on-chain.
   */
  async pay(ids: Hex[], opts: { takerProofs?: Record<string, TakerProof> } = {}): Promise<{ txHash: Hex; receipts: ReceiptDTO[] }> {
    const unique = [...new Set(ids.map((i) => i.toLowerCase() as Hex))];
    if (!unique.length) throw new AgentError("Nothing to pay");
    for (const id of unique) if (this.inflight.has(id)) throw new AgentError("A payout is already in progress for one of these contributions", 409);
    unique.forEach((id) => this.inflight.add(id));
    try {
      const rows = await Promise.all(unique.map((id) => this.getContribution(id)));
      const client = rows[0].client;
      if (rows.some((r) => r.client.toLowerCase() !== client.toLowerCase())) throw new AgentError("A batch can only pay one client's contributions");

      // conditions i & ii: verified human, approved work
      for (const r of rows) {
        if (r.status === "paid") throw new AgentError(`${short(r.id)} is already paid - double payouts are impossible`, 409);
        if (r.status !== "approved") throw new AgentError(`${short(r.id)} is ${r.status}; only approved work is paid`, 409);
        const who = r.contributor;
        if (!who || who.status !== "active") throw new AgentError(`${short(r.id)}: contributor is not active`, 409);
        if (who.selfLinked) {
          const fresh = BigInt(who.selfAgentNumericId || "0") > 0n
            ? await this.self.isFresh(BigInt(who.selfAgentNumericId))
            : (await this.self.status(who.payoutAddress)).fresh;
          if (!fresh) throw new AgentError(`${who.githubHandle || who.selfAgentId}: Self proof has expired - they must refresh it in the Self app`, 409);
        }
      }

      // Count against the per-minute payout limit only once the work is known to be approved and payable to a
      // verified person, so requests for unknown or already-paid ids cannot use up the limit.
      this.limiter.take(unique.length);

      // condition iii: the budget allows it
      const session = await this.wallet.status(client);
      if (!session.active || !session.wallet) throw new AgentError(`Client agent wallet unavailable: ${session.reasons.join("; ") || "no active session"}`, 403);
      const payer = session.wallet;

      // condition iv: firm, taker-bound quotes - one per currency
      const groups = new Map<string, { token: Token; rows: ContributionDTO[]; total: bigint; quote?: FxQuote }>();
      for (const r of rows) {
        const g = groups.get(r.token) ?? { token: this.token(r.token), rows: [], total: 0n };
        g.rows.push(r);
        g.total += BigInt(r.amount);
        groups.set(r.token, g);
      }
      const signTakerProof = this.wallet.takerProofSigner?.(client);
      const proofs = Object.fromEntries(Object.entries(opts.takerProofs ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      for (const g of groups.values()) {
        g.quote = await this.fx.quote({ taker: payer, buyToken: g.token, buyAmount: g.total, signTakerProof, takerProof: proofs[g.token.address.toLowerCase()] });
      }
      const totalPays = [...groups.values()].reduce((s, g) => s + g.quote!.takerPays, 0n);
      if (BigInt(session.remainingUsdt) < totalPays) {
        throw new AgentError(`Needs ${formatUnits(totalPays, 6)} USD₮ but only ${formatUnits(BigInt(session.remainingUsdt), 6)} remains under the session cap`, 403);
      }
      if (BigInt(session.balanceUsdt) < totalPays) throw new AgentError("Agent wallet USD₮ balance is too low for this payout", 402);

      // split each quote's USD₮ across its contributions (for receipts and the per-human cap)
      const usdtIn = new Map<string, bigint>();
      for (const g of groups.values()) {
        let left = g.quote!.takerPays;
        g.rows.forEach((r, i) => {
          const share = i === g.rows.length - 1 ? left : (g.quote!.takerPays * BigInt(r.amount)) / g.total;
          usdtIn.set(r.id, share);
          left -= share;
        });
      }
      const cap = (await this.read("humanWeeklyCapUsdt")) as bigint;
      if (cap > 0n) {
        const perHuman = new Map<string, bigint>();
        for (const r of rows) if (r.contributor!.humanId !== "0") perHuman.set(r.contributor!.humanId, (perHuman.get(r.contributor!.humanId) ?? 0n) + usdtIn.get(r.id)!);
        for (const [human, need] of perHuman) {
          const left = (await this.read("humanRemainingThisWeek", [BigInt(human)])) as bigint;
          if (need > left) throw new AgentError(`A contributor would exceed the weekly per-person limit (${formatUnits(left, 6)} USD₮ left this week)`, 403);
        }
      }

      // the batch
      const calls: TxRequest[] = [];
      const reactors = new Map<Address, bigint>();
      for (const g of groups.values()) reactors.set(g.quote!.reactor, (reactors.get(g.quote!.reactor) ?? 0n) + g.quote!.takerPays);
      for (const [reactor, amount] of reactors) {
        const current = await this.clients.publicClient.readContract({ address: this.usdt.address, abi: erc20Abi, functionName: "allowance", args: [payer, reactor] });
        if (current > 0n) calls.push(erc20Call(this.usdt.address, "approve", reactor, 0n)); // USD₮ requires reset-to-zero
        calls.push(erc20Call(this.usdt.address, "approve", reactor, amount));
      }
      for (const g of groups.values()) calls.push(tagCall(g.quote!.swap, this.clients.dataSuffix)); // the swap itself carries our ERC-8021 tag
      for (const g of groups.values()) calls.push(erc20Call(g.token.address, "approve", this.registry, g.total));
      for (const r of rows) calls.push({ to: this.registry, data: encodeFunctionData({ abi: talentifyRegistryAbi, functionName: "settle", args: [r.id, usdtIn.get(r.id)!] }) });
      const agentId = this.agentId();
      if (agentId !== null && this.cfg.erc8004.feedback) {
        calls.push(feedbackCall(this.cfg, agentId, {
          token: [...groups.values()].map((g) => g.token.symbol).join("+"),
          receiptUrl: `${this.cfg.webUrl}/receipt/${rows[0].id}`,
          contributionIds: rows.map((r) => r.id),
        }));
      }

      const expiry = Math.min(...[...groups.values()].map((g) => g.quote!.expiresAt));
      if (expiry * 1000 < Date.now()) throw new AgentError("Quote expired before execution - retry", 409);

      const txHash = await this.wallet.execute(client, calls);
      await Promise.all([...groups.values()].map((g) => this.fx.submit(g.quote!, txHash)));
      this.store.update((d) => {
        for (const g of groups.values()) {
          const q = toQuoteDTO(g.quote!);
          for (const r of g.rows) {
            d.quotes[r.id] = q;
            d.payoutTx[r.id] = txHash;
          }
        }
        d.batchSize[txHash] = rows.length;
      });
      rows.forEach((r) => this.failures.delete(r.id));
      const receipts = await Promise.all(rows.map((r) => this.receipt(r.id)));
      return { txHash, receipts };
    } finally {
      unique.forEach((id) => this.inflight.delete(id));
    }
  }

  /** Receipt by payout tx hash or contribution id. */
  async receipt(ref: Hex): Promise<ReceiptDTO> {
    const key = ref.toLowerCase();
    let txHash = this.store.data.payoutTx[key] ?? this.store.data.payoutTx[ref];
    if (!txHash) {
      await this.syncPayouts().catch(() => {});
      txHash = this.store.data.payoutTx[key] ?? this.store.data.payoutTx[ref] ?? ref;
    }
    const pc = this.clients.publicClient;
    const r = await pc.getTransactionReceipt({ hash: txHash }).catch(() => null);
    if (!r) throw new AgentError(`No payout found for ${ref}`, 404);
    const events = parseEventLogs({ abi: talentifyRegistryAbi, logs: r.logs, eventName: "PayoutSettled" });
    const ev = events.find((e) => (e.args as any).id.toLowerCase() === key) ?? events[0];
    if (!ev) throw new AgentError(`Transaction ${txHash} is not a Talentify payout`, 404);
    const a = ev.args as any;
    const [block, contributor, raw] = await Promise.all([pc.getBlock({ blockNumber: r.blockNumber }), this.getContributor(a.contributorKey), this.read("getContribution", [a.id])]);
    const token = this.token(a.token);
    const usdtIn = a.usdtIn as bigint;
    const feedback = parseEventLogs({ abi: erc8004Abi, logs: r.logs }).length > 0 || r.logs.some((l) => l.address.toLowerCase() === this.cfg.addresses.erc8004Reputation.toLowerCase());
    const agentId = this.agentId();
    return {
      contributionId: a.id,
      txHash,
      explorerUrl: explorerTx(this.cfg.chainId, txHash),
      chainId: this.cfg.chainId,
      blockNumber: r.blockNumber.toString(),
      timestamp: Number(block.timestamp),
      client: a.client,
      payer: a.payer,
      contributor: {
        selfAgentId: contributor?.selfAgentId ?? "",
        payoutAddress: a.payoutAddress,
        githubHandle: contributor?.githubHandle ?? "",
        selfLinked: contributor?.selfLinked ?? false,
      },
      token: a.token,
      amount: (a.amount as bigint).toString(),
      usdtIn: usdtIn.toString(),
      effectiveRate: usdtIn > 0n ? Number(formatUnits(a.amount, token.decimals)) / Number(formatUnits(usdtIn, 6)) : 0,
      quote: this.store.data.quotes[a.id.toLowerCase()] ?? this.store.data.quotes[a.id],
      batchSize: events.length,
      reputation: feedback && agentId !== null ? { agentId: agentId.toString(), value: 100 } : undefined,
      attributionTag: bytes32ToTag(a.attributionTag),
      description: this.store.data.descriptions[raw.descriptionHash],
      source: this.store.data.sources[a.id.toLowerCase()] ?? this.store.data.sources[a.id],
    };
  }

  // ───────────────────────────────────────────────────────── autopilot

  /** Settle approved work: one batch per client (payroll), falling back to one-by-one if a batch fails. */
  startAutopilot(log: (msg: string) => void = console.log) {
    if (!this.cfg.autopay || !this.clients.agent) return () => {};
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        const approved = (await this.listContributions({ status: "approved" })).filter((c) => {
          const f = this.failures.get(c.id);
          return !f || f.nextAt <= Date.now();
        });
        const byClient = new Map<string, ContributionDTO[]>();
        for (const c of approved) byClient.set(c.client, [...(byClient.get(c.client) ?? []), c]);
        for (const rows of byClient.values()) {
          const batch = rows.slice(0, 10);
          try {
            const r = await this.pay(batch.map((b) => b.id));
            log(`✓ settled ${batch.length} payout(s) in one tx ${r.txHash}`);
          } catch (e) {
            if (batch.length === 1) this.hold(batch[0].id, explain(e), log);
            else {
              for (const b of batch) {
                try {
                  const r = await this.pay([b.id]);
                  log(`✓ settled ${short(b.id)} (${r.txHash})`);
                } catch (e2) {
                  this.hold(b.id, explain(e2), log);
                }
              }
            }
          }
        }
      } catch (e) {
        log(`autopilot error: ${explain(e)}`);
      } finally {
        running = false;
      }
    };
    const timer = setInterval(tick, this.cfg.pollIntervalMs);
    void tick();
    return () => clearInterval(timer);
  }

  private hold(id: Hex, reason: string, log: (m: string) => void) {
    const f = this.failures.get(id);
    const count = (f?.count ?? 0) + 1;
    this.failures.set(id, { count, reason, nextAt: Date.now() + Math.min(300_000, 5_000 * 2 ** count) });
    if (!f || f.reason !== reason) log(`… holding ${short(id)}: ${reason}`);
  }

  heldPayouts() {
    return Object.fromEntries([...this.failures].map(([id, f]) => [id, { reason: f.reason, retryAt: f.nextAt }]));
  }

  // ───────────────────────────────────────────────────────── GitHub: pay on merge

  async connectRepo(client: Address, repo: string, signature: Hex) {
    const full = repo.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");
    if (!/^[\w.-]+\/[\w.-]+$/.test(full)) throw new AgentError("Repo must look like owner/name");
    const ok = await verifyMessage({ address: getAddress(client), message: MESSAGES.connectRepo(full, client), signature }).catch(() => false); // a malformed signature is a refusal, not a server error
    if (!ok) throw new AgentError("Signature does not match the client wallet", 401);
    if (!(await this.read("isApprover", [getAddress(client), this.agentAddress]))) {
      throw new AgentError("Make the Talentify agent an approver first (it records bounties on merge)", 409);
    }
    this.store.update((d) => (d.repos[full.toLowerCase()] = { client: getAddress(client), connectedAt: Date.now() }));
    return { repo: full, client: getAddress(client), webhookUrl: `${this.cfg.publicUrl}/webhooks/github`, secretConfigured: !!this.cfg.github.webhookSecret };
  }

  reposOf(client: Address) {
    return Object.entries(this.store.data.repos)
      .filter(([, v]) => v.client.toLowerCase() === client.toLowerCase())
      .map(([repo, v]) => ({ repo, connectedAt: v.connectedAt }));
  }

  /**
   * A merged PR with a `bounty:` label becomes a contribution. It is approved (and autopilot pays it) only when the
   * author proved their GitHub handle and passes the account signal; otherwise it waits for the client's approval.
   */
  async handlePullRequest(ev: PullRequestEvent) {
    const pr = ev.pull_request;
    if (ev.action !== "closed" || !pr.merged) return { handled: false, reason: "not a merge" };
    const repo = ev.repository.full_name.toLowerCase();
    const link = this.store.data.repos[repo];
    if (!link) return { handled: false, reason: `repo ${repo} is not connected to a client` };
    const bounty = parseBounty(pr.labels);
    if (!bounty) return { handled: false, reason: "no bounty label" };
    const claimants = await this.githubClaimants(pr.user.login);
    const contributor = claimants[0];
    if (!contributor) return { handled: false, reason: `@${pr.user.login} is not a verified Talentify contributor` };

    const externalRef = keccak256(toHex(`github:${repo}#${pr.number}`));
    const existing = (await this.read("contributionByRef", [link.client, externalRef])) as Hex;
    if (existing !== zeroHash) return { handled: false, reason: "already recorded", id: existing };

    const token = this.token(contributor.payoutToken);
    let amount: bigint;
    if (bounty.kind === "usd") amount = await this.usdToLocal(token, bounty.usd);
    else {
      if (bounty.symbol && this.tokenBySymbol(bounty.symbol)?.address !== token.address) {
        return { handled: false, reason: `bounty is in ${bounty.symbol}, but @${pr.user.login} is paid in ${token.symbol} - use a $ amount` };
      }
      amount = parseUnits(bounty.amount, token.decimals);
    }

    const signal = await this.signalFor(pr.user.login, link.client);
    // The proof names GitHub's account number, which a rename does not change: a login someone else took over is not proven.
    const proof = this.githubProofOf(contributor.githubHandle, contributor.payoutAddress);
    const sameAccount = proof?.githubId !== undefined && proof.githubId === pr.user.id;
    const approve = signal.ok && !!proof && sameAccount;
    const reasons = [
      ...(!proof ? ["GitHub handle not proven"] : sameAccount ? [] : ["The PR author is not the GitHub account that proved this handle"]),
      ...(!proof && claimants.length > 1 ? [`${claimants.length} contributors registered @${bareHandle(contributor.githubHandle)}`] : []),
      ...(signal.ok ? [] : [signal.reason ?? "GitHub account check failed"]),
    ];
    const reason = approve ? undefined : reasons.join("; ");
    const created = await this.createContribution(link.client, contributor, amount, `${pr.title} (${ev.repository.full_name}#${pr.number})`, {
      externalRef,
      source: {
        kind: "github",
        repo: ev.repository.full_name,
        number: pr.number,
        url: pr.html_url,
        author: pr.user.login,
        proven: !!proof,
        ...(!proof && claimants.length > 1 ? { claimants: claimants.length } : {}),
        ...(reason ? { reason } : {}),
      },
      approve,
    });
    return {
      handled: true,
      id: created.id,
      approved: approve,
      amount: amount.toString(),
      token: token.symbol,
      githubVerified: contributor.githubVerified,
      signal,
      reason,
    };
  }

  /** Whether the contributor at `address` proved their GitHub handle, and where. */
  async githubProof(address: Address): Promise<{ handle: string; verified: boolean; gistUrl?: string; verifiedAt?: number }> {
    const me = await this.contributorByAddress(getAddress(address));
    const handle = bareHandle(me?.githubHandle ?? "");
    const proof = me && handle ? this.githubProofOf(handle, me.payoutAddress) : undefined;
    return proof ? { handle, verified: true, gistUrl: proof.gistUrl, verifiedAt: proof.verifiedAt } : { handle, verified: false };
  }

  /**
   * Prove your GitHub: the contributor signed MESSAGES.githubProof with their payout wallet and published it, with the
   * signature, in a public gist on their GitHub account. The agent reads the gist through GitHub's public API.
   */
  async proveGithub(address: Address, gistUrl: string): Promise<{ handle: string; verified: true; gistUrl: string }> {
    const a = getAddress(address);
    const me = await this.contributorByAddress(a);
    if (!me) throw new AgentError("That wallet is not a registered contributor", 404);
    if (me.status !== "active") throw new AgentError("This contributor is not active", 409);
    const handle = bareHandle(me.githubHandle);
    if (!handle) throw new AgentError("No GitHub handle is registered for this wallet", 409);
    if (!GITHUB_LOGIN.test(handle)) throw new AgentError(`The registered handle @${handle} is not a valid GitHub username`, 409);

    // One proof per handle. It stays with its wallet while that wallet is an active contributor registered with the handle.
    const key = handle.toLowerCase();
    const prev = this.store.data.githubProofs[key];
    if (prev && prev.address.toLowerCase() !== a.toLowerCase()) {
      const holder = await this.contributorByAddress(prev.address);
      if (holder?.status === "active" && bareHandle(holder.githubHandle).toLowerCase() === key) {
        throw new AgentError(`@${handle} is already proven for another payout wallet`, 409);
      }
    }

    let gistId: string;
    try {
      gistId = parseGistId(gistUrl);
    } catch (e) {
      throw e instanceof GistProofError ? new AgentError(e.message, e.status) : e;
    }

    // GitHub's quota is shared with the account checks on merged bounties: each wallet gets a few gist checks.
    const now = Date.now();
    const recent = (this.proveChecks.get(a) ?? []).filter((t) => now - t < 3_600_000);
    const last = recent.at(-1);
    if (last !== undefined && now - last < PROVE_COOLDOWN_MS) throw new AgentError(`Wait ${Math.ceil((PROVE_COOLDOWN_MS - (now - last)) / 1000)} seconds before checking again`, 429);
    if (recent.length >= PROVE_CHECKS_PER_HOUR) throw new AgentError(`That is ${PROVE_CHECKS_PER_HOUR} checks for this wallet in the last hour. Try again later.`, 429);
    this.proveChecks.set(a, [...recent, now]);

    let proof;
    try {
      const gist = await fetchGist(gistId, { token: this.cfg.github.token });
      proof = await verifyGistProof(gist, { handle, address: a, message: MESSAGES.githubProof(handle, a) });
    } catch (e) {
      if (e instanceof GistProofError) throw new AgentError(e.message, e.status);
      throw e;
    }
    const latest = this.store.data.githubProofs[key];
    if (latest && latest !== prev && latest.address.toLowerCase() !== a.toLowerCase()) throw new AgentError(`@${handle} was just proven for another payout wallet`, 409);
    const record: GithubProof = { handle, address: a, githubId: proof.ownerId, gistId: proof.gistId, gistUrl: proof.gistUrl, verifiedAt: Date.now() };
    this.store.update((d) => (d.githubProofs[key] = record));
    return { handle, verified: true, gistUrl: record.gistUrl };
  }

  /** Contributor signal (#7): bought over x402 from the client's wallet session when configured. */
  async signalFor(handle: string, client?: Address) {
    const cached = this.cachedSignal(handle);
    if (cached) return cached;
    const paidFetch =
      this.cfg.x402.lookupUrl && client && this.wallet.fetchPaid ? (url: string) => this.wallet.fetchPaid!(client, url) : undefined;
    const signal = await githubSignal(handle, { minAccountAgeDays: this.cfg.github.minAccountAgeDays, token: this.cfg.github.token, paidFetch, lookupUrl: this.cfg.x402.lookupUrl });
    this.store.update((d) => (d.signals[handle.toLowerCase()] = signal));
    return signal;
  }

  /** The last signal for a handle while it is fresh: 6 hours, or 5 minutes when the lookup itself failed. */
  cachedSignal(handle: string) {
    const cached = this.store.data.signals[handle.toLowerCase()];
    const ttl = cached?.reason?.startsWith("Signal lookup unavailable") ? 5 * 60_000 : 6 * 3_600_000;
    return cached && Date.now() - cached.checkedAt < ttl ? cached : undefined;
  }

  // ───────────────────────────────────────────────────────── x402 claims from Self-verified agents

  async setClaims(client: Address, enabled: boolean, signature: Hex) {
    const ok = await verifyMessage({ address: getAddress(client), message: MESSAGES.claims(enabled, client), signature }).catch(() => false); // a malformed signature is a refusal, not a server error
    if (!ok) throw new AgentError("Signature does not match the client wallet", 401);
    this.store.update((d) => (d.claimClients[client.toLowerCase()] = { enabled, updatedAt: Date.now() }));
    return { client, enabled };
  }

  claimsEnabled(client: Address) {
    return !!this.store.data.claimClients[client.toLowerCase()]?.enabled;
  }

  /**
   * A Self-verified agent (already paid its x402 fee) submits work for a client. Self decides who is served
   * (verified, fresh proof, registered contributor) and limits it (claims per human per day).
   */
  async claim(agent: SelfStatus, body: { client: string; amount: string; description: string; ref?: string }) {
    const client = getAddress(body.client);
    if (!this.claimsEnabled(client)) throw new AgentError("This client is not accepting agent claims", 403);
    const contributor = (await this.contributorByHuman(agent.humanId)) ?? (await this.contributorByAddress(agent.address));
    if (!contributor || !contributor.selfLinked) throw new AgentError("Register as a Talentify contributor with this Self agent first", 403);
    const day = Date.now() - 86_400_000;
    const log = (this.store.data.claimLog[agent.humanId] ?? []).filter((t) => t > day);
    if (log.length >= this.cfg.claimsPerHumanPerDay) throw new AgentError(`Limit reached: ${this.cfg.claimsPerHumanPerDay} claims per person per day`, 429);
    const token = this.token(contributor.payoutToken);
    const amount = parseUnits(body.amount, token.decimals);
    const created = await this.createContribution(client, contributor, amount, body.description, {
      externalRef: body.ref ? keccak256(toHex(`claim:${body.ref}`)) : undefined,
      source: { kind: "claim", agent: agent.address },
    });
    this.store.update((d) => (d.claimLog[agent.humanId] = [...log, Date.now()]));
    return { id: created.id, status: "pending", token: token.symbol, amount: amount.toString() };
  }

  // ───────────────────────────────────────────────────────── CSV payroll

  /**
   * `recipient,amount,description` per line. recipient: @github, 0xaddress or Self ID. amount: in the
   * contributor's currency, or `$25` for USD at Textile's price. Signed by the client; one batch tx.
   */
  async payrollFromCsv(client: Address, csv: string, signature: Hex) {
    const ok = await verifyMessage({ address: getAddress(client), message: MESSAGES.payroll(client, keccak256(toHex(csv))), signature }).catch(() => false); // a malformed signature is a refusal, not a server error
    if (!ok) throw new AgentError("Signature does not match the client wallet", 401);
    const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^recipient\s*,/i.test(l));
    if (!lines.length || lines.length > 25) throw new AgentError("CSV must have 1–25 rows");
    const parsed = await Promise.all(
      lines.map(async (line, i) => {
        const [who, amt, ...rest] = line.split(",").map((s) => s.trim());
        if (!who || !amt) throw new AgentError(`Row ${i + 1}: expected recipient,amount,description`);
        const contributor = await this.resolveContributor(who);
        // Anyone can register a handle, so a row pays an @handle only once its owner proved it with their payout wallet.
        if (who.startsWith("@") && !contributor.githubVerified) {
          throw new AgentError(`Row ${i + 1}: ${who} has not proven their GitHub, so the agent can't be sure whose wallet that is. Use their payout address or Self ID instead.`);
        }
        const token = this.token(contributor.payoutToken);
        const amount = amt.startsWith("$") ? await this.usdToLocal(token, Number(amt.slice(1))) : parseUnits(amt.replace(/[_,\s]/g, ""), token.decimals);
        return { contributor, amount, description: rest.join(",") || "Payroll" };
      }),
    );
    const ids: Hex[] = [];
    for (const p of parsed) ids.push((await this.createContribution(client, p.contributor, p.amount, p.description, { source: { kind: "csv" }, approve: true })).id);
    const paid = await this.pay(ids);
    return { ids, txHash: paid.txHash, receipts: paid.receipts };
  }

  // ───────────────────────────────────────────────────────── ERC-8004

  registrationFile() {
    return registrationFile(this.cfg, this.agentAddress, this.agentId()?.toString() ?? null);
  }

  /** Where the registration file lives: the public URL once hosted, else the file itself as a data: URI. */
  agentURI(agentId: string | null = this.agentId()?.toString() ?? null) {
    const hosted = !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(this.cfg.publicUrl);
    if (hosted || this.cfg.local) return `${this.cfg.publicUrl}/.well-known/agent-registration.json`;
    const json = JSON.stringify(registrationFile(this.cfg, this.agentAddress, agentId));
    return `data:application/json;base64,${Buffer.from(json).toString("base64")}`;
  }

  async setAgentURI(agentURI?: string) {
    const id = this.agentId();
    if (id === undefined || id === null) throw new AgentError("No ERC-8004 agent id yet: run register-agent first", 409);
    const uri = agentURI ?? this.agentURI(id.toString());
    const txHash = await setAgentURI(this.clients, this.cfg, id, uri);
    this.store.update((d) => d.agentRegistration && (d.agentRegistration.agentURI = uri));
    return { agentId: id, txHash, agentURI: uri };
  }

  async registerAgent(agentURI = this.agentURI(null)) {
    const r = await registerAgent(this.clients, this.cfg, agentURI);
    this.store.update((d) => (d.agentRegistration = { agentId: r.agentId.toString(), txHash: r.txHash, registry: r.registry, agentURI }));
    return r;
  }

  // ───────────────────────────────────────────────────────── local demo

  /** Local only: the client-side wallet setup a real client does with Altana (create, grant, fund, set payer). */
  async setupLocalClient(clientKey: Hex, opts: { capUsdt: bigint; fundUsdt: bigint; days: number }) {
    if (!this.cfg.local || !this.cfg.addresses.walletFactory) throw new AgentError("Local wallets exist only on the local chain");
    const c = this.clients.makeWallet(clientKey);
    const pc = this.clients.publicClient;
    const tx = async (p: Promise<Hex>) => pc.waitForTransactionReceipt({ hash: await p });
    const factory = this.cfg.addresses.walletFactory;
    await tx(c.writeContract({ address: factory, abi: mockAgentWalletFactoryAbi, functionName: "create", dataSuffix: this.clients.dataSuffix }));
    const wallet = await pc.readContract({ address: factory, abi: mockAgentWalletFactoryAbi, functionName: "walletOf", args: [c.account.address] });
    await tx(c.writeContract({
      address: wallet, abi: mockAgentWalletAbi, functionName: "grantSession", dataSuffix: this.clients.dataSuffix,
      args: [this.agent.account.address, BigInt(Math.floor(Date.now() / 1000) + opts.days * 86_400), this.sessionAllowlist(), this.usdt.address, opts.capUsdt, 7n * 86_400n],
    }));
    await tx(c.writeContract({ address: this.usdt.address, abi: mockErc20Abi, functionName: "mint", args: [wallet, opts.fundUsdt] }));
    await this.send(c, "setPayer", [wallet]);
    await this.send(c, "setApprover", [this.agent.account.address, true]);
    return { client: c.account.address, wallet };
  }

  /**
   * Weekly spend limits for the payout stablecoins, sized to a USD₮ cap. A payout batch approves the local stablecoin it
   * just bought to the registry, and Altana refuses to spend any token the session has no limit for. Each limit is the
   * cap at Textile's live price with 50% headroom (3x on a reference price when Textile has none). The USD₮ cap still
   * bounds what can be bought, so these only let the bought amount through.
   */
  async sessionSpendLimits(capUsdt: bigint): Promise<{ token: Address; limit: bigint; period: "week" }[]> {
    const REFERENCE_PER_USD: Record<string, number> = { cNGN: 1_450, IDRX: 18_500, wARS: 1_750, wBRL: 5.6, wMXN: 18.5, wCOP: 3_500 };
    return Promise.all(
      this.tokens.map(async (t) => {
        let perUsdUnits: bigint;
        let headroom: [bigint, bigint];
        try {
          perUsdUnits = (await this.fx.preview({ buyToken: t, sellAmount: 1_000_000n })).buyAmount;
          headroom = [3n, 2n];
        } catch {
          perUsdUnits = parseUnits(String(REFERENCE_PER_USD[t.symbol] ?? 100_000), t.decimals);
          headroom = [3n, 1n];
        }
        const limit = (capUsdt * perUsdUnits * headroom[0]) / (headroom[1] * 1_000_000n) + 1n;
        return { token: t.address, limit, period: "week" as const };
      }),
    );
  }

  /** Contracts the agent's session may call: USD₮, the Textile reactor, the payout stablecoins, the registry, ERC-8004 reputation. */
  sessionAllowlist(): Address[] {
    return [this.usdt.address, this.cfg.addresses.textileReactor, ...this.tokens.map((t) => t.address), this.registry, this.cfg.addresses.erc8004Reputation];
  }

  /** Seeds a fresh local chain: client + agent wallet, ERC-8004 identity, Self-verified contributors in four currencies,
   *  a connected GitHub repo with a merged bounty, a payroll batch and contributions in every state. */
  async seedLocal(log: (m: string) => void = console.log) {
    if (!this.cfg.local) throw new AgentError("seed-local only runs against the local chain (31337)");
    const usd = (n: number) => BigInt(Math.round(n * 1e6));

    const { client, wallet } = await this.setupLocalClient(ANVIL_KEYS.client, { capUsdt: usd(500), fundUsdt: usd(2_000), days: 30 });
    log(`client ${client} · agent wallet ${wallet} · $500/week session · funded $2,000`);

    if (this.agentId() === null) {
      const r = await this.registerAgent();
      log(`ERC-8004 agent #${r.agentId} registered`);
    }

    const people = [
      { key: ANVIL_KEYS.adaeze, gh: "demo-adaeze", token: "cngn" },
      { key: ANVIL_KEYS.tunde, gh: "demo-tunde", token: "cngn" },
      { key: ANVIL_KEYS.valentina, gh: "demo-valentina", token: "wars" },
      { key: ANVIL_KEYS.putri, gh: "demo-putri", token: "idrx" },
    ] as const;
    const byGh: Record<string, ContributorDTO> = {};
    for (const p of people) {
      const w = this.clients.makeWallet(p.key);
      let c = await this.contributorByAddress(w.account.address);
      if (!c) {
        await this.self.simulateRegistration(w.account.address);
        await this.send(w, "registerSelfAgent", [this.tokenBySymbol(p.token)!.address, p.gh]);
        c = (await this.contributorByAddress(w.account.address))!;
        log(`Self-verified ${p.gh} (${c.selfAgentId}) · paid in ${this.tokenBySymbol(p.token)!.symbol}`);
      }
      byGh[p.gh] = c;
    }

    const ngn = (n: number) => parseUnits(String(n), 6);
    await this.createContribution(client, byGh["demo-adaeze"], ngn(45_000), "Translate onboarding docs to Yoruba");
    const rej = await this.createContribution(client, byGh["demo-tunde"], ngn(12_000), "Duplicate bounty submission");
    await this.rejectContribution(rej.id);

    const single = await this.createContribution(client, byGh["demo-adaeze"], ngn(31_000), "Landing page copy review", { approve: true });
    const s = await this.pay([single.id]);
    log(`paid ₦31,000 → demo-adaeze (${s.txHash})`);

    const a = await this.createContribution(client, byGh["demo-tunde"], ngn(77_500), "Fix WalletConnect reconnect bug", { approve: true });
    const b = await this.createContribution(client, byGh["demo-valentina"], parseUnits("25000", 18), "Spanish localisation of the dashboard", { approve: true });
    const batch = await this.pay([a.id, b.id]);
    log(`payroll: ₦77,500 + ARS 25,000 in one tx (${batch.txHash})`);

    const repo = "talentify-demo/website";
    const c = this.clients.makeWallet(ANVIL_KEYS.client);
    const sig = await c.signMessage({ message: MESSAGES.connectRepo(repo, client) });
    await this.connectRepo(client, repo, sig);
    const gh = await this.handlePullRequest({
      action: "closed",
      repository: { full_name: repo },
      pull_request: { number: 7, title: "Add Bahasa Indonesia translations", html_url: `https://github.com/${repo}/pull/7`, merged: true, merged_at: new Date().toISOString(), user: { login: "demo-putri" }, labels: [{ name: "bounty:$15" }] },
    });
    log(`GitHub ${repo}#7 merged with bounty:$15 → ${gh.handled ? `contribution ${short(gh.id as Hex)} (${gh.approved ? "approved" : "pending: " + gh.reason})` : gh.reason}`);
    if (gh.handled && !gh.approved) {
      await this.approveContribution(gh.id as Hex);
      log("client approved it (demo handles have no GitHub proof)");
    }
    if (gh.handled) {
      const p = await this.pay([gh.id as Hex]);
      log(`paid demo-putri in IDRX for the merged PR (${p.txHash})`);
    }

    const sig2 = await c.signMessage({ message: MESSAGES.claims(true, client) });
    await this.setClaims(client, true, sig2);
    log("client accepts x402 claims from Self-verified agents");
    return { client, wallet };
  }
}

function erc20Call(token: Address, fn: "approve", spender: Address, amount: bigint): TxRequest {
  return { to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: fn, args: [spender, amount] }) };
}

/** Append the ERC-8021 attribution suffix to a call's data, once. ABI decoding ignores trailing calldata. */
function tagCall(call: TxRequest, suffix: Hex): TxRequest {
  if (call.data.toLowerCase().endsWith(ERC_8021_MARKER.slice(2))) return call;
  return { ...call, data: concatHex([call.data, suffix]) };
}

function toQuoteDTO(q: FxQuote): QuoteDTO {
  return {
    provider: q.provider,
    rfqId: q.rfqId,
    taker: q.taker,
    buyToken: q.buyToken,
    buyAmount: q.buyAmount.toString(),
    takerPays: q.takerPays.toString(),
    feeUsdt: q.fee.toString(),
    rate: q.rate,
    expiresAt: q.expiresAt,
    reactor: q.reactor,
  };
}

/** "Prove your GitHub": time between gist checks for one wallet, and checks per wallet per hour. */
const PROVE_COOLDOWN_MS = 20_000;
const PROVE_CHECKS_PER_HOUR = 10;

/** A registered handle without the @ or spaces ("" when none). */
const bareHandle = (h: string) => h.replace(/^@/, "").trim();

function cleanHandle(h: string) {
  const handle = h.replace(/^@/, "").trim();
  if (handle && !/^[a-zA-Z0-9-]{1,39}$/.test(handle)) throw new AgentError("Invalid GitHub handle");
  return handle;
}

const short = (id: string) => `${id.slice(0, 10)}…`;
