import { defineChain } from "viem";

export const celoMainnet = defineChain({
  id: 42220,
  name: "Celo",
  nativeCurrency: { name: "CELO", symbol: "CELO", decimals: 18 },
  rpcUrls: { default: { http: ["https://forno.celo.org"] } },
  blockExplorers: { default: { name: "Celoscan", url: "https://celoscan.io" } },
});

export const celoSepolia = defineChain({
  id: 11142220,
  name: "Celo Sepolia",
  nativeCurrency: { name: "CELO", symbol: "CELO", decimals: 18 },
  rpcUrls: { default: { http: ["https://forno.celo-sepolia.celo-testnet.org"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://celo-sepolia.blockscout.com" } },
  testnet: true,
});

export const talentifyLocal = defineChain({
  id: 31337,
  name: "Talentify Local",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8555"] } },
  testnet: true,
});

export const supportedChains = [celoMainnet, celoSepolia, talentifyLocal] as const;

export function chainById(id: number) {
  const c = supportedChains.find((c) => c.id === id);
  if (!c) throw new Error(`Unsupported chain ${id}`);
  return c;
}

export function explorerTx(chainId: number, hash: string): string | undefined {
  const url = supportedChains.find((c) => c.id === chainId)?.blockExplorers?.default.url;
  return url ? `${url}/tx/${hash}` : undefined;
}

export function explorerAddress(chainId: number, addr: string): string | undefined {
  const url = supportedChains.find((c) => c.id === chainId)?.blockExplorers?.default.url;
  return url ? `${url}/address/${addr}` : undefined;
}
