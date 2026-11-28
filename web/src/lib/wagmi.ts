import { createConfig, createConnector, http, injected, mock, type CreateConnectorFn } from "wagmi";
import { celoMainnet, celoSepolia, talentifyLocal } from "@talentify/shared";
import type { Address, Chain } from "viem";

export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);
export const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "http://localhost:8787";
export const IS_LOCAL = CHAIN_ID === 31337;

const base: Chain = CHAIN_ID === 42220 ? celoMainnet : CHAIN_ID === 11142220 ? celoSepolia : talentifyLocal;
const rpc = process.env.NEXT_PUBLIC_RPC_URL ?? base.rpcUrls.default.http[0];
export const chain: Chain = { ...base, rpcUrls: { default: { http: [rpc] } } };

/**
 * Local demo personas — anvil's public dev accounts, which anvil signs for (no extension needed).
 * They exist only on chain 31337.
 */
export const PERSONAS: { name: string; role: "client" | "contributor" | "newcomer"; address: Address }[] = [
  { name: "Demo client · Lagos DAO", role: "client", address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC" },
  { name: "Contributor · Adaeze", role: "contributor", address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906" },
  { name: "Contributor · Tunde", role: "contributor", address: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65" },
  { name: "Newcomer · unverified", role: "newcomer", address: "0x976EA74026E726554dB657fA54763abd0C3a0aa9" },
];

function persona(name: string, address: Address): CreateConnectorFn {
  const inner = mock({ accounts: [address], features: { reconnect: true } });
  return createConnector((config) => ({ ...inner(config), id: `demo-${address.toLowerCase()}`, name }));
}

export const wagmiConfig = createConfig({
  chains: [chain],
  ssr: true,
  connectors: [
    injected(),
    ...(IS_LOCAL ? PERSONAS.map((p) => persona(p.name, p.address)) : []),
  ],
  transports: { [chain.id]: http(rpc) },
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
