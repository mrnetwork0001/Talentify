"use client";

import { useEffect, useRef, useState } from "react";
import { useConfig, useConnection } from "wagmi";
import { getConnection, switchChain } from "wagmi/actions";
import type { Config } from "wagmi";
import { chain } from "./wagmi";

/** What the wallet is asked to add when it doesn't know Celo yet (public RPC, never a private one). */
const ADD_CELO = {
  chainName: "Celo",
  nativeCurrency: { name: "CELO", symbol: "CELO", decimals: 18 },
  rpcUrls: ["https://forno.celo.org"],
  blockExplorerUrls: ["https://celoscan.io"],
};

/** Switches the connected wallet to Celo, adding the network first if the wallet doesn't have it. */
export async function ensureCelo(config: Config) {
  const { chainId, isConnected } = getConnection(config);
  if (!isConnected || chainId === chain.id) return;
  await switchChain(config, { chainId: chain.id, addEthereumChainParameter: ADD_CELO });
}

/**
 * Wallet network state. Asks once per connection to move the wallet to Celo, and exposes a manual retry
 * for when the person dismissed the prompt.
 */
export function useCeloNetwork() {
  const config = useConfig();
  const { isConnected, chainId, address } = useConnection();
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef<string | null>(null);
  const wrong = isConnected && chainId !== undefined && chainId !== chain.id;

  async function toCelo() {
    setSwitching(true);
    setError(null);
    try {
      await ensureCelo(config);
    } catch (e) {
      setError((e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? "Switch rejected");
    } finally {
      setSwitching(false);
    }
  }

  useEffect(() => {
    if (!wrong || !address || asked.current === address) return;
    asked.current = address;
    void toCelo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wrong, address]);

  return { wrong, switching, error, toCelo };
}
