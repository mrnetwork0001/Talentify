"use client";

import { useSyncExternalStore } from "react";
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import type { ContributionDTO, ContributorDTO, QuoteDTO, ReceiptDTO, SessionDTO, StatsDTO, Token } from "@talentify/shared";
import { tokenByAddress, fmtToken } from "@talentify/shared";
import type { Address, Hex } from "viem";
import { AGENT_URL, CHAIN_ID } from "./wagmi";

export interface AgentConfig {
  chainId: number;
  local: boolean;
  registry: Address;
  agent?: Address;
  usdt: Token;
  tokens: Token[];
  addresses: { registry: Address; usdt: Address; textileReactor: Address; selfRegistry: Address; erc8004Identity: Address; erc8004Reputation: Address; walletFactory: Address | null };
  attributionCode: string;
  autopay: boolean;
  /** No Textile live key: the client co-signs each quote when paying. */
  takerProofRequired?: boolean;
  providers: { fx: string; wallet: string; identity: string };
  erc8004: { agentId: string | null; scanUrl: string; registration: { txHash: Hex } | null };
  x402: { enabled: boolean; claimPrice: string; lookup: boolean };
  github: { webhookUrl: string; secretConfigured: boolean };
  sessionAllowlist: Address[];
  /** The agent's original Altana session key, used by wallets set up before per-wallet keys. */
  altana?: { legacySessionKey: Address };
}

export interface SelfStatus {
  address: Address;
  agentId: string;
  registered: boolean;
  verified: boolean;
  fresh: boolean;
  humanId: string;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${AGENT_URL}${path}`, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  } catch {
    throw new Error(`Talentify agent unreachable at ${AGENT_URL}`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? body.reason ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

/** The agent answered with an error status. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

export const post = <T>(path: string, data: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(data) });

/** Format token units by token address: "₦31,000", "ARS 25,000", "Rp 246,701". */
export function fmtAmount(units: string | bigint, token?: string) {
  return fmtToken(units, tokenByAddress(CHAIN_ID, token));
}

export function tokenOf(address?: string) {
  return tokenByAddress(CHAIN_ID, address);
}


const noop = () => () => {};
/** False on the server and during hydration, true afterwards. */
export function useHydrated() {
  return useSyncExternalStore(noop, () => true, () => false);
}

/**
 * useQuery that renders "no data yet" until hydration completes. Other components (the header) may have
 * already fetched a query by the time a later Suspense segment hydrates; without this the first client
 * render would differ from the server HTML.
 */
function useQ<T>(opts: UseQueryOptions<T, Error, T, readonly unknown[]>) {
  const q = useQuery(opts);
  const hydrated = useHydrated();
  return hydrated ? q : ({ ...q, data: undefined, isLoading: true, isError: false } as typeof q);
}

const live = { refetchInterval: 4000 };

export const useAgentConfig = () => useQ({ queryKey: ["config"], queryFn: () => api<AgentConfig>("/api/config"), staleTime: 30_000 });
export const useStats = () => useQ({ queryKey: ["stats"], queryFn: () => api<StatsDTO>("/api/stats"), ...live });
export const useContributors = () => useQ({ queryKey: ["contributors"], queryFn: () => api<ContributorDTO[]>("/api/contributors"), ...live });

export const useContributions = (filter: { client?: string; contributor?: string } = {}, enabled = true) => {
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString();
  return useQ({ queryKey: ["contributions", qs], queryFn: () => api<ContributionDTO[]>(`/api/contributions${qs ? `?${qs}` : ""}`), enabled, ...live });
};

export const useLedger = () => useQ({ queryKey: ["ledger"], queryFn: () => api<ContributionDTO[]>("/api/ledger"), ...live });

/** An indicative Textile price for one payout currency; perUsd is null when no maker quotes it. */
export type Rate = { token: string; symbol: string; country: string; currency: string; prefix: string; perUsd: number | null; provider: string };

export const useRates = () => useQ({ queryKey: ["rates"], queryFn: () => api<Rate[]>("/api/rates"), refetchInterval: 30_000 });

export const useSession = (client?: string) =>
  useQ({ queryKey: ["session", client], queryFn: () => api<SessionDTO>(`/api/session/${client}`), enabled: !!client, ...live });

export const useQuote = (token?: string, amountUnits?: bigint) =>
  useQ({
    queryKey: ["quote", token, amountUnits?.toString()],
    queryFn: () => api<QuoteDTO>(`/api/quote?token=${token}&amount=${amountUnits}`),
    enabled: !!token && !!amountUnits && amountUnits > 0n,
    staleTime: 10_000,
  });

export const useReceipt = (ref?: string) =>
  useQ({ queryKey: ["receipt", ref], queryFn: () => api<ReceiptDTO>(`/api/receipts/${ref}`), enabled: !!ref, retry: false });

export const useMe = (address?: string) =>
  useQ({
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

export const useSelf = (address?: string) =>
  useQ({ queryKey: ["self", address], queryFn: () => api<SelfStatus>(`/api/self/${address}`), enabled: !!address, ...live });

export const usePendingHeld = () =>
  useQ({ queryKey: ["pending"], queryFn: () => api<{ pending: ContributionDTO[]; held: Record<string, { reason: string; retryAt: number }> }>("/api/pending"), ...live });

export const useRepos = (client?: string) =>
  useQ({ queryKey: ["repos", client], queryFn: () => api<{ repo: string; connectedAt: number }[]>(`/api/github/repos?client=${client}`), enabled: !!client });

/** A contributor's GitHub proof: a public gist, signed by their payout wallet, on the registered handle's account. */
export interface GithubProof {
  handle: string;
  verified: boolean;
  gistUrl?: string;
  /** ms since epoch */
  verifiedAt?: number;
}

export const useGithubProof = (address?: string) =>
  useQ({ queryKey: ["github-proof", address], queryFn: () => api<GithubProof>(`/api/github/proof/${address}`), enabled: !!address, retry: false });

export const useClaims = (client?: string) =>
  useQ({ queryKey: ["claims", client], queryFn: () => api<{ enabled: boolean }>(`/api/claims/${client}`), enabled: !!client });

/** The exact message the agent expects the client to sign for an action. */
export async function messageFor(params: Record<string, string>) {
  return (await api<{ message: string }>(`/api/messages?${new URLSearchParams(params)}`)).message;
}
