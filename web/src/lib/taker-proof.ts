"use client";

import { keccak256, toHex, type Address, type Hex } from "viem";
import { signTypedData } from "wagmi/actions";
import type { Config } from "wagmi";
import { chain } from "./wagmi";
import { ensureCelo } from "./network";

export interface TakerProof {
  nonce: Hex;
  issuedAt: number;
  signature: Hex;
}

/**
 * Textile's TakerControl proof, signed by the paying wallet's owner: "I control this taker wallet".
 * It moves no money and costs no gas; the agent uses it to request an exact-output quote bound to the wallet.
 * One proof per currency in the batch (each quote consumes its own nonce).
 */
export async function signTakerProofs(config: Config, taker: Address, tokens: Address[]): Promise<Record<string, TakerProof>> {
  await ensureCelo(config);
  const out: Record<string, TakerProof> = {};
  for (const token of [...new Set(tokens.map((t) => t.toLowerCase() as Address))]) {
    const issuedAt = Date.now();
    const nonce = keccak256(toHex(`${taker}:${token}:${issuedAt}:${Math.random()}`));
    const signature = await signTypedData(config, {
      domain: { name: "Textile Taker Control", version: "1", chainId: chain.id },
      types: {
        TakerControl: [
          { name: "taker", type: "address" },
          { name: "chainId", type: "uint256" },
          { name: "nonce", type: "bytes32" },
          { name: "issuedAt", type: "uint256" },
        ],
      },
      primaryType: "TakerControl",
      message: { taker, chainId: BigInt(chain.id), nonce, issuedAt: BigInt(issuedAt) },
    });
    out[token] = { nonce, issuedAt, signature };
  }
  return out;
}
