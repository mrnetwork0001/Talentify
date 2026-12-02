"use client";

import { useEffect, useState } from "react";
import { useReadContracts } from "wagmi";
import { pad, parseAbi, type Address } from "viem";

/** Self Agent ID registration in "linked" mode: Self generates the agent key, the person's own wallet owns it. */
const SELF_API = "https://agent-api.self.xyz";
export const selfRegistryAbi = parseAbi([
  "function getAgentId(bytes32 agentKey) view returns (uint256)",
  "function ownerOf(uint256 agentId) view returns (address)",
  "function hasHumanProof(uint256 agentId) view returns (bool)",
  "function isProofFresh(uint256 agentId) view returns (bool)",
]);

export type SelfSession = { agentAddress: Address; sessionToken: string; qrImageBase64?: string; deepLink?: string; expiresAt: string };

const storeKey = (owner: Address) => `talentify.self.${owner.toLowerCase()}`;

/** Starts a Self registration session for `owner` and remembers it across reloads. */
export async function startSelfSession(owner: Address, network: "mainnet" | "testnet" = "mainnet"): Promise<SelfSession> {
  const res = await fetch(`${SELF_API}/api/agent/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "linked", network, humanAddress: owner, disclosures: { minimumAge: 18 } }),
  });
  const j = await res.json();
  if (!res.ok || !j.agentAddress) throw new Error(j.error ?? `Self returned ${res.status}`);
  const s: SelfSession = { agentAddress: j.agentAddress, sessionToken: j.sessionToken, qrImageBase64: j.qrImageBase64, deepLink: j.deepLink, expiresAt: j.expiresAt };
  localStorage.setItem(storeKey(owner), JSON.stringify({ ...s, qrImageBase64: undefined }));
  return s;
}

export function savedSelfSession(owner: Address): SelfSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(storeKey(owner)) ?? "null") as SelfSession | null;
    return s && new Date(s.expiresAt).getTime() > Date.now() - 6 * 3600_000 ? s : null;
  } catch {
    return null;
  }
}

export function clearSelfSession(owner: Address) {
  localStorage.removeItem(storeKey(owner));
}

/** Self's own progress for a session (qr-ready, proving, completed, …). Informational; the chain is the source of truth. */
export function useSelfStage(session: SelfSession | null) {
  const [stage, setStage] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    let token = session.sessionToken;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(`${SELF_API}/api/agent/register/status`, { headers: { Authorization: `Bearer ${token}` } });
        const j = await r.json();
        if (j.sessionToken) token = j.sessionToken;
        if (!stop && j.stage) setStage(j.stage);
      } catch {
        /* keep polling */
      }
    };
    tick();
    const t = setInterval(tick, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [session]);
  return stage;
}

/** Reads a Self agent from the on-chain registry, by agent address (new session) or by number (existing agent). */
export function useSelfAgent(registry: Address, owner: Address, by: { agentAddress?: Address; agentId?: bigint }) {
  const lookup = useReadContracts({
    contracts: by.agentAddress ? [{ address: registry, abi: selfRegistryAbi, functionName: "getAgentId", args: [pad(by.agentAddress, { size: 32 })] }] : [],
    query: { enabled: !!by.agentAddress && by.agentId === undefined, refetchInterval: 4000 },
  });
  const found = lookup.data?.[0]?.result as bigint | undefined;
  const id = by.agentId ?? (found && found > 0n ? found : undefined);
  const info = useReadContracts({
    contracts: id
      ? [
          { address: registry, abi: selfRegistryAbi, functionName: "ownerOf", args: [id] },
          { address: registry, abi: selfRegistryAbi, functionName: "hasHumanProof", args: [id] },
          { address: registry, abi: selfRegistryAbi, functionName: "isProofFresh", args: [id] },
        ]
      : [],
    query: { enabled: !!id, refetchInterval: 6000 },
  });
  const [o, h, f] = info.data ?? [];
  const ownerOk = typeof o?.result === "string" && o.result.toLowerCase() === owner.toLowerCase();
  return {
    agentId: id,
    exists: !!id && o?.status === "success",
    ownerOk,
    human: h?.result === true,
    fresh: f?.result === true,
    ready: !!id && ownerOk && h?.result === true && f?.result === true,
    loading: info.isLoading || lookup.isLoading,
  };
}
