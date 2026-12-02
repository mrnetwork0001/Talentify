import { createConfig, http, injected } from "wagmi";
import { celoMainnet } from "@talentify/shared";
import type { Chain } from "viem";

/** Talentify runs on Celo mainnet only. */
export const CHAIN_ID = 42220;
export const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "http://localhost:8787";

const rpc = process.env.NEXT_PUBLIC_RPC_URL ?? "https://forno.celo.org";
export const chain: Chain = { ...celoMainnet, rpcUrls: { default: { http: [rpc] } } };

export const wagmiConfig = createConfig({
  chains: [chain],
  ssr: true,
  connectors: [injected()],
  transports: { [chain.id]: http(rpc) },
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
