import {
  BaseError,
  ContractFunctionRevertedError,
  erc20Abi,
  formatUnits,
  getAddress,
  keccak256,
  maxUint256,
  parseEventLogs,
  toHex,
  type Address,
  type Hex,
} from "viem";
import {
  ContributionStatus,
  ContributorStatus,
  bytes32ToTag,
  explorerTx,
  mockErc20Abi,
  talentifyRegistryAbi,
  type ContributionDTO,
  type ContributorDTO,
  type QuoteDTO,
  type ReceiptDTO,
  type SessionDTO,
  type StatsDTO,
} from "@talentify/shared";
import { ANVIL_KEYS, type Config } from "./config.ts";
import { makeClients, type Clients, type Wallet } from "./chain.ts";
import { Store } from "./store.ts";
import { MockFx, TextileFx, type FxProvider } from "./providers/fx.ts";
import { AltanaSession, RegistrySession, type SessionProvider } from "./providers/session.ts";
import { MockIdentity, SelfIdentity, type IdentityProvider } from "./providers/identity.ts";
import { registerAgent, registrationFile } from "./providers/erc8004.ts";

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
  id: Hex; client: Address; contributorKey: Hex; amountCngn: bigint; descriptionHash: Hex;
  status: number; approver: Address; createdAt: bigint; paidAt: bigint; usdtPaid: bigint;
};

class RateLimiter {
  private hits: number[] = [];
  constructor(private perMinute: number) {}
  take() {
    const now = Date.now();
    this.hits = this.hits.filter((t) => now - t < 60_000);
    if (this.hits.length >= this.perMinute) {
      throw new AgentError(`Payout rate limit reached (${this.perMinute}/min). Try again shortly.`, 429);
    }
    this.hits.push(now);
  }
}

export class Talentify {
  readonly registry: Address;
  readonly agentAddress?: Address;
  private inflight = new Set<Hex>();
  private limiter: RateLimiter;
  private failures = new Map<Hex, { count: number; nextAt: number; reason: string }>();
  private lastScannedBlock: bigint;

  private constructor(
    readonly cfg: Config,
    readonly clients: Clients,
    readonly store: Store,
    readonly usdt: Address,
    readonly cngn: Address,
    readonly fxAdapter: Address,
    readonly decimals: { usdt: number; cngn: number },
    readonly fx: FxProvider,
    readonly session: SessionProvider,
    readonly identity: IdentityProvider,
  ) {
    this.registry = cfg.addresses.registry;
    this.agentAddress = clients.agent?.account.address;
    this.limiter = new RateLimiter(cfg.maxPayoutsPerMinute);
    this.lastScannedBlock = cfg.deployedAtBlock - 1n;
  }

  static async create(cfg: Config): Promise<Talentify> {
    const clients = makeClients(cfg);
    const pc = clients.publicClient;
    const reg = { address: cfg.addresses.registry, abi: talentifyRegistryAbi } as const;
    const [usdt, cngn, fxAdapter] = await Promise.all([
      cfg.addresses.usdt ?? pc.readContract({ ...reg, functionName: "usdt" }),
      cfg.addresses.cngn ?? pc.readContract({ ...reg, functionName: "cngn" }),
      pc.readContract({ ...reg, functionName: "fxAdapter" }),
    ]);
    const [dUsdt, dCngn] = await Promise.all([
      pc.readContract({ address: usdt, abi: erc20Abi, functionName: "decimals" }),
      pc.readContract({ address: cngn, abi: erc20Abi, functionName: "decimals" }),
    ]);
    const store = new Store(cfg.dataDir, cfg.chainId);
    const operator = clients.agent?.account.address ?? "0x0000000000000000000000000000000000000000";

    const fx: FxProvider =
      cfg.providers.fx === "textile" ? new TextileFx(cfg) : new MockFx(clients, cfg, fxAdapter, usdt, cngn);
    const registrySession = new RegistrySession(clients, cfg.addresses.registry, usdt, operator);
    const session: SessionProvider =
      cfg.providers.session === "altana" ? new AltanaSession(cfg, registrySession) : registrySession;
    const identity: IdentityProvider =
      cfg.providers.identity === "self" ? new SelfIdentity(cfg) : new MockIdentity();

    return new Talentify(cfg, clients, store, usdt, cngn, fxAdapter, { usdt: dUsdt, cngn: dCngn }, fx, session, identity);
  }

  private get agent(): Wallet {
    if (!this.clients.agent) throw new AgentError("Agent wallet not configured (AGENT_PRIVATE_KEY).", 503);
    return this.clients.agent;
  }

  private read<const F extends string>(functionName: F, args: readonly unknown[] = []) {
    return this.clients.publicClient.readContract({
      address: this.registry,
      abi: talentifyRegistryAbi,
      functionName: functionName as never,
      args: args as never,
    }) as Promise<any>;
  }

  /** Send a registry tx from `wallet` with the attribution suffix, simulate first, wait for success. */
  private async send(wallet: Wallet, functionName: string, args: readonly unknown[]): Promise<{ hash: Hex; logs: any[] }> {
    const params = {
      address: this.registry,
      abi: talentifyRegistryAbi,
      functionName: functionName as never,
      args: args as never,
      account: wallet.account,
      dataSuffix: this.clients.dataSuffix,
    };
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
      githubHandle: c.githubHandle,
      status: ContributorStatus[c.status] ?? "none",
      verifiedAt: Number(c.verifiedAt),
    };
  }

  async getContributor(key: Hex): Promise<ContributorDTO | undefined> {
    const c = await this.read("getContributor", [key]);
    return c.status === 0 ? undefined : this.toContributor(key, c);
  }

  async contributorByAddress(address: Address): Promise<ContributorDTO | undefined> {
    const key: Hex = await this.read("contributorKeyOf", [getAddress(address)]);
    return /^0x0+$/.test(key) ? undefined : this.getContributor(key);
  }

  async contributorBySelfId(selfAgentId: string): Promise<ContributorDTO | undefined> {
    return this.getContributor(keccak256(toHex(selfAgentId)));
  }

  async listContributors(): Promise<ContributorDTO[]> {
    const n = Number(await this.read("contributorCount"));
    const keys: Hex[] = await Promise.all(Array.from({ length: n }, (_, i) => this.read("contributorKeyAt", [BigInt(i)])));
    const rows = await Promise.all(keys.map((k) => this.getContributor(k)));
    return rows.filter((r): r is ContributorDTO => !!r);
  }

  private async rawContributions(): Promise<RawContribution[]> {
    const n = Number(await this.read("contributionCount"));
    const pages: Promise<RawContribution[]>[] = [];
    for (let off = 0; off < n; off += 100) pages.push(this.read("getContributions", [BigInt(off), 100n]));
    return (await Promise.all(pages)).flat();
  }

  private async toContribution(c: RawContribution, contributors?: Map<Hex, ContributorDTO>): Promise<ContributionDTO> {
    const contributor = contributors?.get(c.contributorKey) ?? (await this.getContributor(c.contributorKey));
    return {
      id: c.id,
      client: c.client,
      contributorKey: c.contributorKey,
      contributor,
      amountCngn: c.amountCngn.toString(),
      descriptionHash: c.descriptionHash,
      description: this.store.data.descriptions[c.descriptionHash],
      status: ContributionStatus[c.status] ?? "none",
      approver: c.approver,
      createdAt: Number(c.createdAt),
      paidAt: Number(c.paidAt),
      usdtPaid: c.usdtPaid.toString(),
      payoutTx: this.store.data.payoutTx[c.id],
    };
  }

  async listContributions(filter: { client?: Address; status?: string; contributor?: Address } = {}) {
    await this.syncPayouts().catch(() => {});
    const [raw, contributors] = await Promise.all([this.rawContributions(), this.listContributors()]);
    const byKey = new Map(contributors.map((c) => [c.key, c]));
    let rows = await Promise.all(raw.map((r) => this.toContribution(r, byKey)));
    if (filter.client) rows = rows.filter((r) => r.client.toLowerCase() === filter.client!.toLowerCase());
    if (filter.status) rows = rows.filter((r) => r.status === filter.status);
    if (filter.contributor) {
      const a = filter.contributor.toLowerCase();
      rows = rows.filter((r) => r.contributor?.payoutAddress.toLowerCase() === a);
    }
    return rows;
  }

  async getContribution(id: Hex): Promise<ContributionDTO> {
    const raw: RawContribution = await this.read("getContribution", [id]);
    if (raw.status === 0) throw new AgentError(`Unknown contribution ${id}`, 404);
    if (raw.status === 3 && !this.store.data.payoutTx[id]) await this.syncPayouts().catch(() => {});
    return this.toContribution(raw);
  }

  async listPending(client?: Address) {
    return this.listContributions({ client, status: "approved" });
  }

  async stats(): Promise<StatsDTO> {
    const [rows, contributors] = await Promise.all([this.listContributions(), this.listContributors()]);
    const paid = rows.filter((r) => r.status === "paid");
    return {
      chainId: this.cfg.chainId,
      registry: this.registry,
      agent: this.agentAddress ?? "0x0000000000000000000000000000000000000000",
      contributors: contributors.length,
      contributions: rows.length,
      paidCount: paid.length,
      totalCngnPaid: paid.reduce((s, r) => s + BigInt(r.amountCngn), 0n).toString(),
      totalUsdtConverted: paid.reduce((s, r) => s + BigInt(r.usdtPaid), 0n).toString(),
      uniqueRecipients: new Set(paid.map((r) => r.contributorKey)).size,
      providers: { fx: this.fx.name, session: this.session.name, identity: this.identity.name },
    };
  }

  /** Incrementally index PayoutExecuted events so every paid contribution maps to its tx. */
  async syncPayouts(chunk = 10_000n) {
    const pc = this.clients.publicClient;
    const latest = await pc.getBlockNumber();
    let from = this.lastScannedBlock + 1n;
    if (from < 0n) from = 0n;
    const found: Record<string, Hex> = {};
    while (from <= latest) {
      const to = from + chunk - 1n > latest ? latest : from + chunk - 1n;
      const logs = await pc.getContractEvents({
        address: this.registry,
        abi: talentifyRegistryAbi,
        eventName: "PayoutExecuted",
        fromBlock: from,
        toBlock: to,
      });
      for (const l of logs) found[(l.args as any).id] = l.transactionHash;
      this.lastScannedBlock = to;
      from = to + 1n;
    }
    if (Object.keys(found).length) this.store.update((d) => Object.assign(d.payoutTx, found));
  }

  // ───────────────────────────────────────────────────────── contributors

  async startVerification(address: Address) {
    const existing = await this.contributorByAddress(address);
    if (existing) return { alreadyVerified: true as const, contributor: existing };
    const v = await this.identity.start(getAddress(address));
    this.store.update((d) => (d.verifications[v.sessionId] = { address: getAddress(address), createdAt: Date.now() }));
    return { alreadyVerified: false as const, provider: this.identity.name, ...v };
  }

  async completeVerification(sessionId: string, address: Address, githubHandle = "", proof?: unknown) {
    const s = this.store.data.verifications[sessionId];
    if (!s || s.address.toLowerCase() !== address.toLowerCase()) throw new AgentError("Unknown verification session", 404);
    if (Date.now() - s.createdAt > 30 * 60_000) throw new AgentError("Verification session expired — start again", 410);
    const id = await this.identity.complete(sessionId, getAddress(address), proof);
    const result = await this.addContributor(id.selfAgentId, id.address, githubHandle);
    this.store.update((d) => Object.assign(d.verifications[sessionId], { done: true, selfAgentId: id.selfAgentId }));
    return result;
  }

  /** Register a contributor whose Self identity has been verified. */
  async addContributor(selfAgentId: string, address: Address, githubHandle = "") {
    if (!(await this.identity.isValid(selfAgentId))) throw new AgentError(`Self ID ${selfAgentId} is not valid`);
    const handle = githubHandle.replace(/^@/, "").trim();
    if (handle && !/^[a-zA-Z0-9-]{1,39}$/.test(handle)) throw new AgentError("Invalid GitHub handle");
    const { hash } = await this.send(this.agent, "registerContributor", [selfAgentId, getAddress(address), handle]);
    const contributor = await this.contributorBySelfId(selfAgentId);
    return { txHash: hash, contributor: contributor! };
  }

  // ───────────────────────────────────────────────────────── contributions

  saveDescription(text: string): Hex {
    const clean = text.trim().slice(0, 500);
    if (!clean) throw new AgentError("Description is required");
    const hash = keccak256(toHex(clean));
    this.store.update((d) => (d.descriptions[hash] = clean));
    return hash;
  }

  async resolveContributorKey(ref: string): Promise<Hex> {
    if (/^0x[0-9a-fA-F]{40}$/.test(ref)) {
      const c = await this.contributorByAddress(ref as Address);
      if (!c) throw new AgentError(`No verified contributor with payout address ${ref}`, 404);
      return c.key;
    }
    if (/^0x[0-9a-fA-F]{64}$/.test(ref)) return ref as Hex;
    return keccak256(toHex(ref));
  }

  /** Agent creates a contribution on the client's behalf (agent must be one of the client's approvers). */
  async createContribution(client: Address, contributorRef: string, amountCngn: bigint, description: string, wallet = this.agent) {
    const key = await this.resolveContributorKey(contributorRef);
    const descHash = this.saveDescription(description);
    const { hash, logs } = await this.send(wallet, "createContribution", [getAddress(client), key, amountCngn, descHash]);
    const [ev] = parseEventLogs({ abi: talentifyRegistryAbi, logs, eventName: "ContributionCreated" });
    return { txHash: hash, id: ev.args.id as Hex };
  }

  async approveContribution(id: Hex, wallet = this.agent) {
    const { hash } = await this.send(wallet, "approveContribution", [id]);
    return { txHash: hash };
  }

  async rejectContribution(id: Hex, wallet = this.agent) {
    const { hash } = await this.send(wallet, "rejectContribution", [id]);
    return { txHash: hash };
  }

  // ───────────────────────────────────────────────────────── session & quotes

  checkSession(client: Address): Promise<SessionDTO> {
    return this.session.check(getAddress(client));
  }

  async quote(amountCngn: bigint): Promise<QuoteDTO> {
    if (amountCngn <= 0n) throw new AgentError("Amount must be positive");
    const q = await this.fx.quoteExactOut(amountCngn);
    const maxIn = q.amountIn + (q.amountIn * BigInt(this.cfg.maxSlippageBps) + 9_999n) / 10_000n;
    const rate =
      Number(formatUnits(q.amountOut, this.decimals.cngn)) / Number(formatUnits(q.amountIn - q.fee, this.decimals.usdt));
    return {
      provider: this.fx.name,
      amountOutCngn: q.amountOut.toString(),
      amountInUsdt: q.amountIn.toString(),
      maxAmountInUsdt: maxIn.toString(),
      feeUsdt: q.fee.toString(),
      rate,
      slippageBps: this.cfg.maxSlippageBps,
      expiresAt: q.expiresAt,
      fxData: q.fxData,
    };
  }

  /**
   * Client-side session setup for local/demo use (on mainnet the client signs this from the dashboard
   * or via Altana): approve USDT, grant the agent a capped operator session, and make it an approver.
   */
  async createSession(clientWallet: Wallet, opts: { capUsdt: bigint; periodSeconds: number; expiresAt: number }) {
    const pc = this.clients.publicClient;
    const approveHash = await clientWallet.writeContract({
      address: this.usdt, abi: erc20Abi, functionName: "approve", args: [this.registry, maxUint256],
      dataSuffix: this.clients.dataSuffix,
    });
    await pc.waitForTransactionReceipt({ hash: approveHash });
    const operator = this.agent.account.address;
    const g = await this.send(clientWallet, "grantOperator", [operator, opts.capUsdt, BigInt(opts.periodSeconds), BigInt(opts.expiresAt)]);
    const a = await this.send(clientWallet, "setApprover", [operator, true]);
    return { approveTx: approveHash, grantTx: g.hash, approverTx: a.hash };
  }

  // ───────────────────────────────────────────────────────── payouts

  /**
   * Pre-flight every guardrail off-chain, then settle atomically on-chain. The registry re-checks
   * status, verification, cap/expiry and exact delivery, so a stale off-chain view can only fail safe.
   */
  async executePayout(id: Hex): Promise<ReceiptDTO> {
    if (this.inflight.has(id)) throw new AgentError("Payout already in progress for this contribution", 409);
    this.limiter.take();
    this.inflight.add(id);
    try {
      const c = await this.getContribution(id);
      if (c.status === "paid") throw new AgentError("Already paid — double payouts are impossible", 409);
      if (c.status !== "approved") throw new AgentError(`Contribution is ${c.status}; only approved contributions are paid`, 409);
      const who = c.contributor;
      if (!who || who.status !== "active") throw new AgentError("Contributor is not an active verified contributor", 409);
      if (!(await this.identity.isValid(who.selfAgentId))) throw new AgentError("Contributor's Self ID is no longer valid", 409);

      const [q, s] = await Promise.all([this.quote(BigInt(c.amountCngn)), this.checkSession(c.client)]);
      const maxIn = BigInt(q.maxAmountInUsdt);
      if (!s.active) throw new AgentError(`Client session inactive: ${s.reasons.join("; ") || "revoked or expired"}`, 403);
      if (BigInt(s.remainingUsdt) < maxIn) {
        throw new AgentError(`Payout needs up to ${formatUnits(maxIn, this.decimals.usdt)} USDT but only ${formatUnits(BigInt(s.remainingUsdt), this.decimals.usdt)} remains under the session cap`, 403);
      }
      if (BigInt(s.allowanceUsdt) < maxIn) throw new AgentError("Client USDT allowance to the registry is too low", 403);
      if (BigInt(s.balanceUsdt) < maxIn) throw new AgentError("Client USDT balance is too low for this payout", 402);
      if (q.expiresAt * 1000 < Date.now()) throw new AgentError("Quote expired before execution — retry", 409);

      const { hash } = await this.send(this.agent, "executePayout", [id, maxIn, q.fxData]);
      this.store.update((d) => {
        d.quotes[id] = q;
        d.payoutTx[id] = hash;
      });
      this.failures.delete(id);
      return await this.receipt(hash);
    } finally {
      this.inflight.delete(id);
    }
  }

  /** Receipt by payout tx hash or contribution id. */
  async receipt(ref: Hex): Promise<ReceiptDTO> {
    let txHash = this.store.data.payoutTx[ref];
    if (!txHash) {
      await this.syncPayouts().catch(() => {});
      txHash = this.store.data.payoutTx[ref] ?? ref;
    }
    const pc = this.clients.publicClient;
    const r = await pc.getTransactionReceipt({ hash: txHash }).catch(() => null);
    if (!r) throw new AgentError(`No payout found for ${ref}`, 404);
    const [ev] = parseEventLogs({ abi: talentifyRegistryAbi, logs: r.logs, eventName: "PayoutExecuted" });
    if (!ev) throw new AgentError(`Transaction ${txHash} is not a Talentify payout`, 404);
    const a = ev.args as any;
    const [block, contributor] = await Promise.all([
      pc.getBlock({ blockNumber: r.blockNumber }),
      this.getContributor(a.contributorKey),
    ]);
    const raw: RawContribution = await this.read("getContribution", [a.id]);
    const usdtSpent = a.usdtSpent as bigint;
    return {
      contributionId: a.id,
      txHash,
      explorerUrl: explorerTx(this.cfg.chainId, txHash),
      chainId: this.cfg.chainId,
      blockNumber: r.blockNumber.toString(),
      timestamp: Number(block.timestamp),
      client: a.client,
      executor: a.executor,
      contributor: {
        selfAgentId: contributor?.selfAgentId ?? "",
        payoutAddress: a.payoutAddress,
        githubHandle: contributor?.githubHandle ?? "",
      },
      amountCngn: (a.amountCngn as bigint).toString(),
      usdtSpent: usdtSpent.toString(),
      effectiveRate:
        Number(formatUnits(a.amountCngn, this.decimals.cngn)) / Number(formatUnits(usdtSpent, this.decimals.usdt)),
      quote: this.store.data.quotes[a.id],
      attributionTag: bytes32ToTag(a.attributionTag),
      description: this.store.data.descriptions[raw.descriptionHash],
    };
  }

  // ───────────────────────────────────────────────────────── autopilot

  /** Poll for approved contributions and settle them, with per-id exponential backoff on failure. */
  startAutopilot(log: (msg: string) => void = console.log) {
    if (!this.cfg.autopay || !this.clients.agent) return () => {};
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        const approved = await this.listContributions({ status: "approved" });
        for (const c of approved) {
          const f = this.failures.get(c.id);
          if (f && f.nextAt > Date.now()) continue;
          try {
            const r = await this.executePayout(c.id);
            log(`✓ paid ${formatUnits(BigInt(r.amountCngn), this.decimals.cngn)} cNGN → ${r.contributor.selfAgentId} (${r.txHash})`);
          } catch (e) {
            const count = (f?.count ?? 0) + 1;
            const reason = explain(e);
            this.failures.set(c.id, { count, reason, nextAt: Date.now() + Math.min(300_000, 5_000 * 2 ** count) });
            if (!f || f.reason !== reason) log(`… holding ${c.id.slice(0, 10)}: ${reason}`);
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

  heldPayouts() {
    return Object.fromEntries([...this.failures].map(([id, f]) => [id, { reason: f.reason, retryAt: f.nextAt }]));
  }

  // ───────────────────────────────────────────────────────── ERC-8004

  registrationFile() {
    return registrationFile(this.cfg, this.agentAddress);
  }

  async registerAgent(tokenURI = `${this.cfg.publicUrl}/.well-known/agent-registration.json`) {
    const r = await registerAgent(this.clients, this.cfg, tokenURI);
    this.store.update((d) => (d.agentRegistration = { agentId: r.agentId.toString(), txHash: r.txHash, registry: r.registry, tokenURI }));
    return r;
  }

  // ───────────────────────────────────────────────────────── local demo

  /** Seeds a fresh local chain with a funded client, three verified contributors and contributions in every state. */
  async seedLocal(log: (m: string) => void = console.log) {
    if (!this.cfg.local) throw new AgentError("seed-local only runs against the local chain (31337)");
    const client = this.clients.makeWallet(ANVIL_KEYS.client);
    const pc = this.clients.publicClient;

    const mint = await client.writeContract({
      address: this.usdt, abi: mockErc20Abi, functionName: "mint",
      args: [client.account.address, 5_000n * 10n ** BigInt(this.decimals.usdt)],
    });
    await pc.waitForTransactionReceipt({ hash: mint });
    log(`client ${client.account.address} funded with 5,000 mock USDT`);

    await this.createSession(client, {
      capUsdt: 500n * 10n ** BigInt(this.decimals.usdt),
      periodSeconds: 7 * 86_400,
      expiresAt: Math.floor(Date.now() / 1000) + 30 * 86_400,
    });
    log("session granted: $500/week cap, 30-day expiry, agent set as approver");

    const people = [
      { key: ANVIL_KEYS.contributors[0], gh: "demo-adaeze" },
      { key: ANVIL_KEYS.contributors[1], gh: "demo-tunde" },
      { key: ANVIL_KEYS.contributors[2], gh: "" },
    ];
    const keys: Hex[] = [];
    for (const p of people) {
      const addr = this.clients.makeWallet(p.key).account.address;
      const existing = await this.contributorByAddress(addr);
      if (existing) { keys.push(existing.key); continue; }
      const v = await this.startVerification(addr);
      if (v.alreadyVerified) continue;
      const { contributor } = await this.completeVerification(v.sessionId, addr, p.gh);
      keys.push(contributor.key);
      log(`verified contributor ${contributor.selfAgentId} → ${addr}`);
    }

    const ngn = (n: number) => BigInt(n) * 10n ** BigInt(this.decimals.cngn);
    const c = client.account.address;
    await this.createContribution(c, keys[0], ngn(45_000), "Translate onboarding docs to Yoruba");
    const r = await this.createContribution(c, keys[2], ngn(12_000), "Duplicate bounty submission");
    await this.rejectContribution(r.id);
    const p1 = await this.createContribution(c, keys[1], ngn(77_500), "Fix WalletConnect reconnect bug (#42)");
    await this.approveContribution(p1.id);
    const p2 = await this.createContribution(c, keys[0], ngn(31_000), "Landing page copy review");
    await this.approveContribution(p2.id);
    log("contributions: 1 pending, 1 rejected, 2 approved");

    const receipt = await this.executePayout(p2.id);
    log(`paid ₦31,000 → ${receipt.contributor.selfAgentId} for $${formatUnits(BigInt(receipt.usdtSpent), this.decimals.usdt)} (tx ${receipt.txHash})`);
    return { client: c };
  }
}
