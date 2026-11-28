import {
  createPublicClient,
  createWalletClient,
  http,
  stringToHex,
  type Account,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chainById } from "@talentify/shared";
import type { Config } from "./config.ts";

export type Wallet = WalletClient<Transport, Chain, Account>;

export interface Clients {
  chain: Chain;
  publicClient: PublicClient<Transport, Chain>;
  agent?: Wallet;
  makeWallet(key: Hex): Wallet;
  /** Appended to every agent transaction's calldata so all Talentify txs are attributable on-chain. */
  dataSuffix: Hex;
}

export function makeClients(cfg: Config): Clients {
  const base = chainById(cfg.chainId);
  const rpc = cfg.rpcUrl ?? base.rpcUrls.default.http[0];
  const chain: Chain = { ...base, rpcUrls: { default: { http: [rpc] } } };
  const transport = http(rpc);
  const publicClient = createPublicClient({ chain, transport }) as PublicClient<Transport, Chain>;
  const makeWallet = (key: Hex) => createWalletClient({ account: privateKeyToAccount(key), chain, transport });
  return {
    chain,
    publicClient,
    agent: cfg.agentKey ? makeWallet(cfg.agentKey) : undefined,
    makeWallet,
    dataSuffix: stringToHex(cfg.attributionTag),
  };
}
