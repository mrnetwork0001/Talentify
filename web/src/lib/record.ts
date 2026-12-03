/**
 * Fixed on-chain records, checked 3 Dec 2026.
 * Optional: expose them from /api/config later.
 */
export const RECORD = {
  /** Self Agent ID owned by the Talentify agent wallet */
  selfAgentId: 250,
  /** The first client; its passkey Altana wallet's session (cap, expiry) is read live from /api/session/<client> */
  client: "0xCc4c18c8474326801412241dba0d6f83a38bF0B1",
  /** First x402 claim settled on mainnet, by a claimer agent with its own Self Agent ID */
  x402: { tx: "0x2e90982090d4b0f75d909cbe3f8cb7f61d2f9011046878555ee06e003208e683", fee: "$0.01 USD₮", claimerSelfId: 251 },
} as const;

const CELOSCAN = "https://celoscan.io";

export const celoscanAddress = (address: string) => `${CELOSCAN}/address/${address}`;
export const celoscanTx = (hash: string) => `${CELOSCAN}/tx/${hash}`;

/** The agent's own Self Agent ID, an NFT on the Self registry. */
export const selfIdUrl = (selfRegistry: string) => `${CELOSCAN}/nft/${selfRegistry}/${RECORD.selfAgentId}`;

/** The agent's page on 8004scan (the config's scanUrl is the bare homepage). */
export const agentScanUrl = (scanUrl: string, agentId: string) => `${scanUrl.replace(/\/$/, "")}/agents/celo/${agentId}`;
