import type { Address, Hex } from "viem";
import { mockFxAdapterAbi } from "@talentify/shared";
import type { Clients } from "../chain.ts";
import type { Config } from "../config.ts";

export interface FxQuote {
  amountOut: bigint;
  amountIn: bigint;
  fee: bigint;
  expiresAt: number;
  /** Opaque payload forwarded to the on-chain FX adapter (e.g. a signed Textile RFQ). */
  fxData: Hex;
}

export interface FxProvider {
  readonly name: string;
  /** Firm exact-output quote: how much USDT buys exactly `amountOutCngn` cNGN. */
  quoteExactOut(amountOutCngn: bigint): Promise<FxQuote>;
}

/** Quotes from the MockFxAdapter deployed on local/test chains. */
export class MockFx implements FxProvider {
  readonly name = "mock-fx";
  constructor(
    private clients: Clients,
    private cfg: Config,
    private adapter: Address,
    private usdt: Address,
    private cngn: Address,
  ) {}

  async quoteExactOut(amountOut: bigint): Promise<FxQuote> {
    const [amountIn, fee] = await this.clients.publicClient.readContract({
      address: this.adapter,
      abi: mockFxAdapterAbi,
      functionName: "quoteExactOut",
      args: [this.usdt, this.cngn, amountOut],
    });
    return {
      amountOut,
      amountIn,
      fee,
      expiresAt: Math.floor(Date.now() / 1000) + this.cfg.quoteTtlSeconds,
      fxData: "0x",
    };
  }
}

/**
 * Textile FX RFQ client.
 *
 * PENDING SPONSOR DOCS: the RFQ endpoint, auth scheme, request/response shape and the on-chain
 * settlement contract are not wired yet. Once we have them:
 *   1. request an exact-output quote (want `amountOut` cNGN, pay USDT)
 *   2. return amountIn/fee/expiry and the signed quote bytes as `fxData`
 *   3. deploy a TextileFxAdapter implementing IFxAdapter that submits `fxData` to Textile
 */
export class TextileFx implements FxProvider {
  readonly name = "textile-fx";
  constructor(private cfg: Config) {}

  async quoteExactOut(_amountOut: bigint): Promise<FxQuote> {
    if (!this.cfg.textile.apiUrl) {
      throw new Error("Textile FX is not configured (TEXTILE_API_URL). Use FX_PROVIDER=mock locally.");
    }
    throw new Error("Textile FX RFQ integration pending sponsor API docs — see agent/src/providers/fx.ts");
  }
}
