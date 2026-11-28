"use client";

import { useQuery } from "@tanstack/react-query";
import type {
  ContributionDTO,
  ContributorDTO,
  QuoteDTO,
  ReceiptDTO,
  SessionDTO,
  StatsDTO,
} from "@talentify/shared";
import type { Address, Hex } from "viem";
import { AGENT_URL } from "./wagmi";

export interface AgentConfig {
  chainId: number;
  registry: Address;
  usdt: Address;
  cngn: Address;
  fxAdapter: Address;
  agent?: Address;
  attributionTag: string;
  decimals: { usdt: number; cngn: number };
  maxSlippageBps: number;
  autopay: boolean;
  providers: { fx: string; session: string; identity: string };
  erc8004: { agentId: string; txHash: Hex; registry: Address; tokenURI: string } | null;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${AGENT_URL}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...init?.headers },
    });
  } catch {
    throw new Error(`Talentify agent unreachable at ${AGENT_URL}`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export const post = <T>(path: string, data: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(data) });

const live = { refetchInterval: 4000 };

export const useAgentConfig = () =>
  useQuery({ queryKey: ["config"], queryFn: () => api<AgentConfig>("/api/config"), staleTime: 60_000 });

export const useStats = () => useQuery({ queryKey: ["stats"], queryFn: () => api<StatsDTO>("/api/stats"), ...live });

export const useContributors = () =>
  useQuery({ queryKey: ["contributors"], queryFn: () => api<ContributorDTO[]>("/api/contributors"), ...live });

export const useContributions = (filter: { client?: string; contributor?: string } = {}, enabled = true) => {
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString();
  return useQuery({
    queryKey: ["contributions", qs],
    queryFn: () => api<ContributionDTO[]>(`/api/contributions${qs ? `?${qs}` : ""}`),
    enabled,
    ...live,
  });
};

export const useLedger = () =>
  useQuery({ queryKey: ["ledger"], queryFn: () => api<ContributionDTO[]>("/api/ledger"), ...live });

export const useSession = (client?: string) =>
  useQuery({
    queryKey: ["session", client],
    queryFn: () => api<SessionDTO>(`/api/session/${client}`),
    enabled: !!client,
    ...live,
  });

export const useQuote = (amountUnits?: bigint) =>
  useQuery({
    queryKey: ["quote", amountUnits?.toString()],
    queryFn: () => api<QuoteDTO>(`/api/quote?amountCngn=${amountUnits}`),
    enabled: !!amountUnits && amountUnits > 0n,
    staleTime: 10_000,
  });

export const useReceipt = (ref?: string) =>
  useQuery({
    queryKey: ["receipt", ref],
    queryFn: () => api<ReceiptDTO>(`/api/receipts/${ref}`),
    enabled: !!ref,
    retry: false,
  });

export const useMe = (address?: string) =>
  useQuery({
    queryKey: ["me", address],
    queryFn: async () => {
      try {
        return await api<ContributorDTO>(`/api/contributors/by-address/${address}`);
      } catch {
        return null;
      }
    },
    enabled: !!address,
    ...live,
  });

export const usePendingHeld = () =>
  useQuery({
    queryKey: ["pending"],
    queryFn: () => api<{ pending: ContributionDTO[]; held: Record<string, { reason: string; retryAt: number }> }>("/api/pending"),
    ...live,
  });
