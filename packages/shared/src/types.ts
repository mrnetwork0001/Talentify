export const ContributionStatus = ["none", "pending", "approved", "paid", "rejected"] as const;
export type ContributionStatus = (typeof ContributionStatus)[number];

export const ContributorStatus = ["none", "active", "suspended"] as const;
export type ContributorStatus = (typeof ContributorStatus)[number];

type Hex = `0x${string}`;

/** JSON-safe shapes returned by the agent API (bigints as decimal strings). */
export interface ContributorDTO {
  key: Hex;
  selfAgentId: string;
  payoutAddress: Hex;
  payoutToken: Hex;
  githubHandle: string;
  status: ContributorStatus;
  verifiedAt: number;
  /** verified on-chain via the Self Agent ID registry */
  selfLinked: boolean;
  selfAgentNumericId: string;
  /** Self human nullifier ("0" when unknown) */
  humanId: string;
  /** proved the GitHub handle: a public gist on that account, signed by this payout wallet */
  githubVerified: boolean;
}

export interface ContributionDTO {
  id: Hex;
  client: Hex;
  contributorKey: Hex;
  contributor?: ContributorDTO;
  token: Hex;
  amount: string;
  descriptionHash: Hex;
  description?: string;
  externalRef: Hex;
  source?:
    | {
        kind: "github";
        repo: string;
        number: number;
        url: string;
        author: string;
        /** set when the PR merged: whether the contributor it pays had proven the handle */
        proven?: boolean;
        /** active contributors registered with the author's handle when the PR merged (set when more than one) */
        claimants?: number;
        /** why the agent left it for the client's approval (absent when the agent approved it) */
        reason?: string;
      }
    | { kind: "claim"; agent: string }
    | { kind: "csv" };
  status: ContributionStatus;
  approver: Hex;
  createdAt: number;
  paidAt: number;
  usdtIn: string;
  payer: Hex;
  payoutTx?: Hex;
}

export interface QuoteDTO {
  provider: string;
  rfqId?: string;
  taker: Hex;
  buyToken: Hex;
  buyAmount: string;
  /** USD₮ leaving the taker, fee included */
  takerPays: string;
  feeUsdt: string;
  /** buy-token units per 1 USD₮, human units */
  rate: number;
  expiresAt: number;
  reactor: Hex;
}

export interface ReceiptDTO {
  contributionId: Hex;
  txHash: Hex;
  explorerUrl?: string;
  chainId: number;
  blockNumber: string;
  timestamp: number;
  client: Hex;
  payer: Hex;
  contributor: { selfAgentId: string; payoutAddress: Hex; githubHandle: string; selfLinked: boolean };
  token: Hex;
  amount: string;
  usdtIn: string;
  /** buy-token units per 1 USD₮, fees included */
  effectiveRate: number;
  quote?: QuoteDTO;
  batchSize: number;
  reputation?: { agentId: string; value: number };
  attributionTag: string;
  description?: string;
  source?: ContributionDTO["source"];
}

export interface SessionDTO {
  provider: string;
  client: Hex;
  /** the client's agentic wallet (payer) */
  wallet: Hex | null;
  operator: Hex;
  active: boolean;
  capUsdt: string;
  remainingUsdt: string;
  period: string;
  resetsAt: number;
  expiresAt: number;
  allowlist: Hex[];
  balanceUsdt: string;
  reasons: string[];
  /** Altana: the wallet of the session the agent holds, even before that wallet is the payer */
  sessionWallet?: Hex | null;
  /** Altana: the key epoch of a session granted in the browser (absent for CLI-made sessions) */
  keyEpoch?: number;
}

export interface StatsDTO {
  chainId: number;
  registry: Hex;
  agent: Hex;
  contributors: number;
  selfLinkedContributors: number;
  contributions: number;
  paidCount: number;
  totalUsdtConverted: string;
  /** per payout token: units paid and count */
  byToken: { token: Hex; amount: string; count: number }[];
  uniqueRecipients: number;
  reputation: { agentId: string | null; feedbackCount: number };
  providers: { fx: string; wallet: string; identity: string };
}
