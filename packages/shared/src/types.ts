export const ContributionStatus = ["none", "pending", "approved", "paid", "rejected"] as const;
export type ContributionStatus = (typeof ContributionStatus)[number];

export const ContributorStatus = ["none", "active", "suspended"] as const;
export type ContributorStatus = (typeof ContributorStatus)[number];

/** JSON-safe shapes returned by the agent API (bigints as decimal strings). */
export interface ContributorDTO {
  key: `0x${string}`;
  selfAgentId: string;
  payoutAddress: `0x${string}`;
  githubHandle: string;
  status: ContributorStatus;
  verifiedAt: number;
}

export interface ContributionDTO {
  id: `0x${string}`;
  client: `0x${string}`;
  contributorKey: `0x${string}`;
  contributor?: ContributorDTO;
  amountCngn: string;
  descriptionHash: `0x${string}`;
  description?: string;
  status: ContributionStatus;
  approver: `0x${string}`;
  createdAt: number;
  paidAt: number;
  usdtPaid: string;
  payoutTx?: `0x${string}`;
}

export interface QuoteDTO {
  provider: string;
  amountOutCngn: string;
  amountInUsdt: string;
  maxAmountInUsdt: string;
  feeUsdt: string;
  /** cNGN per 1 USDT, human units */
  rate: number;
  slippageBps: number;
  expiresAt: number;
  fxData: `0x${string}`;
}

export interface ReceiptDTO {
  contributionId: `0x${string}`;
  txHash: `0x${string}`;
  explorerUrl?: string;
  chainId: number;
  blockNumber: string;
  timestamp: number;
  client: `0x${string}`;
  executor: `0x${string}`;
  contributor: { selfAgentId: string; payoutAddress: `0x${string}`; githubHandle: string };
  amountCngn: string;
  usdtSpent: string;
  /** effective cNGN per 1 USDT, fee included */
  effectiveRate: number;
  quote?: QuoteDTO;
  attributionTag: string;
  description?: string;
}

export interface SessionDTO {
  provider: string;
  client: `0x${string}`;
  operator: `0x${string}`;
  active: boolean;
  capUsdt: string;
  remainingUsdt: string;
  periodSeconds: number;
  resetsAt: number;
  expiresAt: number;
  allowanceUsdt: string;
  balanceUsdt: string;
  reasons: string[];
}

export interface StatsDTO {
  chainId: number;
  registry: `0x${string}`;
  agent: `0x${string}`;
  contributors: number;
  contributions: number;
  paidCount: number;
  totalCngnPaid: string;
  totalUsdtConverted: string;
  uniqueRecipients: number;
  providers: { fx: string; session: string; identity: string };
}
