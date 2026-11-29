import { formatUnits, getAddress, parseUnits, type Address } from "viem";
import { deployments } from "./generated";

/** The local-currency stablecoins Talentify pays out in — every Textile FX corridor against USD₮. */
export const CORRIDORS = [
  { key: "cngn", symbol: "cNGN", currency: "NGN", country: "Nigeria", prefix: "₦", decimals: 6 },
  { key: "idrx", symbol: "IDRX", currency: "IDR", country: "Indonesia", prefix: "Rp ", decimals: 2 },
  { key: "wars", symbol: "wARS", currency: "ARS", country: "Argentina", prefix: "ARS ", decimals: 18 },
  { key: "wbrl", symbol: "wBRL", currency: "BRL", country: "Brazil", prefix: "R$ ", decimals: 18 },
  { key: "wmxn", symbol: "wMXN", currency: "MXN", country: "Mexico", prefix: "MX$ ", decimals: 18 },
  { key: "wcop", symbol: "wCOP", currency: "COP", country: "Colombia", prefix: "COP ", decimals: 18 },
] as const;

export type CorridorKey = (typeof CORRIDORS)[number]["key"];
export type Token = { key: CorridorKey | "usdt"; symbol: string; currency: string; country: string; prefix: string; decimals: number; address: Address };

/** Celo mainnet addresses (docs.celo.org, docs.textilecredit.com, docs.self.xyz; decimals read on-chain). */
export const CELO_MAINNET = {
  usdt: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
  usdtFeeAdapter: "0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72",
  cngn: "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f",
  idrx: "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22",
  wars: "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D",
  wbrl: "0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0",
  wmxn: "0x337E7456B420bD3481e7FA61fA9850343d610d34",
  wcop: "0x8a1D45e102e886510e891d2Ec656a708991e2D76",
  textileReactor: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3",
  selfRegistry: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944",
  erc8004Identity: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  erc8004Reputation: "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63",
} as const satisfies Record<string, Address>;

const USDT_META = { key: "usdt", symbol: "USD₮", currency: "USD", country: "", prefix: "$", decimals: 6 } as const;

/** Addresses for a chain: the deployment manifest when present, mainnet constants otherwise. */
export function chainAddresses(chainId: number): Record<string, Address> {
  const dep = deployments[chainId] as unknown as Record<string, Address> | undefined;
  if (chainId === 42220) return { ...CELO_MAINNET, ...(dep ?? {}) };
  if (!dep) throw new Error(`No deployment for chain ${chainId}`);
  return dep;
}

export function corridorTokens(chainId: number): Token[] {
  const a = chainAddresses(chainId);
  return CORRIDORS.map((c) => ({ ...c, address: getAddress(a[c.key]) }));
}

export function usdtToken(chainId: number): Token {
  return { ...USDT_META, address: getAddress(chainAddresses(chainId).usdt) };
}

export function tokenByAddress(chainId: number, address?: string): Token | undefined {
  if (!address) return undefined;
  const a = address.toLowerCase();
  const all = [usdtToken(chainId), ...corridorTokens(chainId)];
  return all.find((t) => t.address.toLowerCase() === a);
}

const nf = (max: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: max, minimumFractionDigits: 0 });

/** "₦31,000", "Rp 520,000", "ARS 25,000.5" — amounts in a token's own units. */
export function fmtToken(units: bigint | string, token?: Pick<Token, "prefix" | "decimals">): string {
  const t = token ?? { prefix: "", decimals: 18 };
  const n = Number(formatUnits(BigInt(units), t.decimals));
  return `${t.prefix}${nf(n >= 1000 ? 0 : 2).format(n)}`;
}

export function toUnits(human: string, token: Pick<Token, "decimals">): bigint {
  return parseUnits(human, token.decimals);
}

export function toNumber(units: bigint | string, token: Pick<Token, "decimals">): number {
  return Number(formatUnits(BigInt(units), token.decimals));
}
