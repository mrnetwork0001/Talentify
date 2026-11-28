import { formatUnits, parseUnits, stringToHex, hexToString, type Hex } from "viem";

export const USDT_DECIMALS = 6;
export const CNGN_DECIMALS = 6;

const nf = (max: number) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: max, minimumFractionDigits: 0 });

export function fmtCngn(units: bigint | string, decimals = CNGN_DECIMALS): string {
  return `₦${nf(2).format(Number(formatUnits(BigInt(units), decimals)))}`;
}

export function fmtUsdt(units: bigint | string, decimals = USDT_DECIMALS): string {
  return `$${nf(4).format(Number(formatUnits(BigInt(units), decimals)))}`;
}

export function parseCngn(human: string, decimals = CNGN_DECIMALS): bigint {
  return parseUnits(human, decimals);
}

export function parseUsdt(human: string, decimals = USDT_DECIMALS): bigint {
  return parseUnits(human, decimals);
}

export function shortAddr(a?: string, n = 4): string {
  if (!a) return "";
  return `${a.slice(0, 2 + n)}…${a.slice(-n)}`;
}

/** Attribution tag as bytes32 (right-padded), matching the registry's immutable tag. */
export function tagToBytes32(tag: string): Hex {
  return stringToHex(tag, { size: 32 });
}

export function bytes32ToTag(b: Hex): string {
  return hexToString(b, { size: 32 }).replace(/\u0000+$/, "");
}
