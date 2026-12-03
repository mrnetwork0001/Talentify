import { encodeFunctionData, formatUnits, keccak256, toHex, type Address, type Hex } from "viem";
import { mockTextileReactorAbi, type Token } from "@talentify/shared";
import type { Clients } from "../chain.ts";
import type { Config } from "../config.ts";

export interface TxRequest {
  to: Address;
  data: Hex;
  value?: bigint;
}

/** A firm, taker-bound quote: buy exactly `buyAmount` of `buyToken`, paying `takerPays` USD₮. */
export interface FxQuote {
  provider: string;
  rfqId?: string;
  claimToken?: string;
  taker: Address;
  buyToken: Address;
  buyAmount: bigint;
  sellAmount: bigint;
  takerPays: bigint;
  fee: bigint;
  rate: number;
  expiresAt: number;
  reactor: Address;
  swap: TxRequest;
}

/** Indicative price, no taker needed - for UI estimates and USD-denominated bounties. */
export interface FxPreview {
  buyAmount: bigint;
  takerPays: bigint;
  rate: number;
}

export interface FxProvider {
  readonly name: string;
  quote(req: { taker: Address; buyToken: Token; buyAmount: bigint; signTakerProof?: TakerProofSigner; takerProof?: TakerProof }): Promise<FxQuote>;
  preview(req: { buyToken: Token; buyAmount?: bigint; sellAmount?: bigint }): Promise<FxPreview>;
  /** Report the settlement tx (courtesy; Textile reconciles on-chain). */
  submit(q: FxQuote, txHash: Hex): Promise<void>;
}

/** Textile TakerControl proof: the taker wallet's owner signs {taker, chainId, nonce, issuedAt}. */
export interface TakerProof {
  nonce: Hex;
  issuedAt: number;
  signature: Hex;
}

export type TakerProofSigner = (typed: {
  domain: { name: string; version: string; chainId: number };
  types: Record<string, { name: string; type: string }[]>;
  primaryType: string;
  message: Record<string, unknown>;
}) => Promise<Hex>;

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

// ───────────────────────────────────────────────────────── Textile RFQ v2 (Celo mainnet)

export class TextileFx implements FxProvider {
  readonly name = "textile-fx";
  constructor(private cfg: Config, private usdt: Token) {}

  private async call<T>(path: string, init: RequestInit & { claim?: string } = {}): Promise<T> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.cfg.textile.apiKey) headers.authorization = `Bearer ${this.cfg.textile.apiKey}`;
    if (init.claim) headers["x-rfq-claim"] = init.claim;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 75_000); // /rfq/request blocks while makers price
    try {
      const res = await fetch(`${this.cfg.textile.apiUrl}${path}`, { ...init, headers, signal: ctrl.signal });
      const body = (await res.json().catch(() => ({}))) as { data?: T; error?: { code?: string; message?: string } | string };
      if (!res.ok) {
        const err = typeof body.error === "string" ? body.error : body.error?.message ?? body.error?.code;
        throw new Error(`Textile ${path} ${res.status}: ${err ?? res.statusText}`);
      }
      return (body.data ?? body) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async preview(req: { buyToken: Token; buyAmount?: bigint; sellAmount?: bigint }): Promise<FxPreview> {
    const d = await this.call<{ status: string; buyAmount: string; takerPays: string; sellAmount: string }>("/rfq/preview", {
      method: "POST",
      body: JSON.stringify({
        chainId: this.cfg.chainId,
        sellToken: this.usdt.address,
        buyToken: req.buyToken.address,
        ...(req.buyAmount !== undefined ? { buyAmount: req.buyAmount.toString() } : { sellAmount: req.sellAmount!.toString() }),
      }),
    });
    if (d.status === "no_quote" || d.status === "no_valid_quote") throw new Error(`Textile has no ${req.buyToken.symbol} quote for that size`);
    const buy = BigInt(d.buyAmount);
    const pays = BigInt(d.takerPays ?? d.sellAmount);
    return { buyAmount: buy, takerPays: pays, rate: rateOf(buy, req.buyToken, pays) };
  }

  async quote(req: { taker: Address; buyToken: Token; buyAmount: bigint; signTakerProof?: TakerProofSigner; takerProof?: TakerProof }): Promise<FxQuote> {
    const body: Record<string, unknown> = {
      chainId: this.cfg.chainId,
      sellToken: this.usdt.address,
      buyToken: req.buyToken.address,
      buyAmount: req.buyAmount.toString(), // exact-output: the contributor gets exactly this
      taker: req.taker,
      builderCodes: [this.cfg.attributionCode],
    };
    if (!this.cfg.textile.apiKey && req.takerProof) {
      body.takerProof = req.takerProof; // signed by the wallet's owner (client co-sign)
    } else if (!this.cfg.textile.apiKey) {
      if (!req.signTakerProof) throw new Error("Textile needs TEXTILE_API_KEY or a taker-proof signer for the payer wallet");
      const nonce = keccak256(toHex(`${req.taker}:${Date.now()}:${Math.random()}`));
      const issuedAt = Date.now();
      const signature = await req.signTakerProof({
        domain: { name: "Textile Taker Control", version: "1", chainId: this.cfg.chainId },
        types: {
          TakerControl: [
            { name: "taker", type: "address" },
            { name: "chainId", type: "uint256" },
            { name: "nonce", type: "bytes32" },
            { name: "issuedAt", type: "uint256" },
          ],
        },
        primaryType: "TakerControl",
        message: { taker: req.taker, chainId: BigInt(this.cfg.chainId), nonce, issuedAt: BigInt(issuedAt) },
      });
      body.takerProof = { nonce, issuedAt, signature };
    }

    type Resp = {
      rfqId: string;
      claimToken: string;
      status: string;
      quote: { sellAmount: string; buyAmount: string; feeAmount: string; takerPays: string; expiresAt: string; reactor: Address };
      transactions: { swap: { to: Address; data: Hex; value: string } };
    };
    const d = await this.call<Resp>("/rfq/request", { method: "POST", body: JSON.stringify(body) });
    if (d.status !== "quoted") throw new Error(`Textile returned ${d.status} for ${formatUnits(req.buyAmount, req.buyToken.decimals)} ${req.buyToken.symbol}`);
    const buy = BigInt(d.quote.buyAmount);
    if (buy < req.buyAmount) throw new Error(`Textile quoted ${buy} < requested ${req.buyAmount}`);
    const takerPays = BigInt(d.quote.takerPays);
    return {
      provider: this.name,
      rfqId: d.rfqId,
      claimToken: d.claimToken,
      taker: req.taker,
      buyToken: req.buyToken.address,
      buyAmount: buy,
      sellAmount: BigInt(d.quote.sellAmount),
      takerPays,
      fee: BigInt(d.quote.feeAmount),
      rate: rateOf(buy, req.buyToken, takerPays),
      expiresAt: Math.floor(new Date(d.quote.expiresAt).getTime() / 1000) || Math.floor(Date.now() / 1000) + 30,
      reactor: d.quote.reactor,
      swap: { to: d.transactions.swap.to, data: d.transactions.swap.data, value: BigInt(d.transactions.swap.value ?? "0") },
    };
  }

  async submit(q: FxQuote, txHash: Hex): Promise<void> {
    if (!q.rfqId) return;
    await this.call(`/rfq/${q.rfqId}/submit`, { method: "POST", claim: q.claimToken, body: JSON.stringify({ txHash }) }).catch(() => {});
  }
}

// ───────────────────────────────────────────────────────── local twin (MockTextileReactor)

export class LocalTextile implements FxProvider {
  readonly name = "textile-local";
  constructor(private clients: Clients, private cfg: Config, private usdt: Token, private reactor: Address) {}

  private async rateWad(token: Token) {
    const r = await this.clients.publicClient.readContract({ address: this.reactor, abi: mockTextileReactorAbi, functionName: "rateWad", args: [token.address] });
    if (r === 0n) throw new Error(`No local maker price for ${token.symbol}`);
    return r;
  }

  private priceBuy(buyAmount: bigint, token: Token, rateWad: bigint) {
    // USD₮ (6 dp) needed for buyAmount at rate (token per USD₮, 1e18-scaled), plus a 2 bps taker fee
    const sell = ceilDiv(buyAmount * 10n ** 6n * 10n ** 18n, rateWad * 10n ** BigInt(token.decimals));
    const fee = ceilDiv(sell * 2n, 10_000n);
    return { sell, fee, takerPays: sell + fee };
  }

  async preview(req: { buyToken: Token; buyAmount?: bigint; sellAmount?: bigint }): Promise<FxPreview> {
    const rate = await this.rateWad(req.buyToken);
    let buyAmount = req.buyAmount;
    if (buyAmount === undefined) {
      const net = (req.sellAmount! * 10_000n) / 10_002n;
      buyAmount = (net * rate * 10n ** BigInt(req.buyToken.decimals)) / (10n ** 6n * 10n ** 18n);
    }
    const { takerPays } = this.priceBuy(buyAmount, req.buyToken, rate);
    return { buyAmount, takerPays, rate: rateOf(buyAmount, req.buyToken, takerPays) };
  }

  async quote(req: { taker: Address; buyToken: Token; buyAmount: bigint }): Promise<FxQuote> {
    const rate = await this.rateWad(req.buyToken);
    const { sell, fee, takerPays } = this.priceBuy(req.buyAmount, req.buyToken, rate);
    const expiresAt = Math.floor(Date.now() / 1000) + this.cfg.quoteTtlSeconds;
    const nonce = keccak256(toHex(`${req.taker}:${req.buyToken.address}:${Date.now()}:${Math.random()}`));
    const data = encodeFunctionData({
      abi: mockTextileReactorAbi,
      functionName: "fill",
      args: [{ taker: req.taker, sellToken: this.usdt.address, buyToken: req.buyToken.address, sellAmount: takerPays, buyAmount: req.buyAmount, deadline: BigInt(expiresAt + 600), nonce }],
    });
    return {
      provider: this.name,
      rfqId: `local_${nonce.slice(2, 14)}`,
      taker: req.taker,
      buyToken: req.buyToken.address,
      buyAmount: req.buyAmount,
      sellAmount: sell,
      takerPays,
      fee,
      rate: rateOf(req.buyAmount, req.buyToken, takerPays),
      expiresAt,
      reactor: this.reactor,
      swap: { to: this.reactor, data },
    };
  }

  async submit(): Promise<void> {}
}

function rateOf(buy: bigint, token: Token, takerPays: bigint) {
  const usd = Number(formatUnits(takerPays, 6));
  return usd > 0 ? Number(formatUnits(buy, token.decimals)) / usd : 0;
}
