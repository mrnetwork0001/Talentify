import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { ContributionDTO, QuoteDTO } from "@talentify/shared";

type Hex = `0x${string}`;

/** Off-chain sidecar data. Nothing here is needed to verify a payout — it only enriches receipts and automation. */
export interface StoreData {
  /** descriptionHash -> plaintext the client chose to publish */
  descriptions: Record<string, string>;
  /** contributionId -> quote used at execution */
  quotes: Record<string, QuoteDTO>;
  /** contributionId -> payout tx hash */
  payoutTx: Record<string, Hex>;
  /** payout tx hash -> number of contributions settled in it */
  batchSize: Record<string, number>;
  /** contributionId -> where it came from */
  sources: Record<string, NonNullable<ContributionDTO["source"]>>;
  /** "owner/repo" -> client that pays its bounties */
  repos: Record<string, { client: Hex; connectedAt: number }>;
  /** clients accepting x402 claims from Self-verified agents */
  claimClients: Record<string, { enabled: boolean; updatedAt: number }>;
  /** human nullifier -> claim timestamps (rate limiting) */
  claimLog: Record<string, number[]>;
  /** github handle -> last signal check */
  signals: Record<string, GithubSignal>;
  /** Altana sessions by client: serialized session JSON + wallet */
  altana: Record<string, { wallet: Hex; session: unknown; grantedAt: number }>;
  agentRegistration?: { agentId: string; txHash: Hex; registry: Hex; agentURI: string };
}

export interface GithubSignal {
  handle: string;
  checkedAt: number;
  via: "x402" | "github-api";
  accountAgeDays?: number;
  publicRepos?: number;
  followers?: number;
  ok: boolean;
  reason?: string;
}

const empty = (): StoreData => ({
  descriptions: {},
  quotes: {},
  payoutTx: {},
  batchSize: {},
  sources: {},
  repos: {},
  claimClients: {},
  claimLog: {},
  signals: {},
  altana: {},
});

export class Store {
  private file: string;
  data: StoreData;

  constructor(dir: string, chainId: number) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, `store-${chainId}.json`);
    // A new host starts from STORE_SEED_B64 (base64 of a store file: no secrets, only public session data and
    // receipt enrichments). It is used once, when the volume has no store yet.
    if (!existsSync(this.file) && process.env.STORE_SEED_B64) {
      writeFileSync(this.file, Buffer.from(process.env.STORE_SEED_B64, "base64").toString("utf8"));
    }
    this.data = existsSync(this.file) ? { ...empty(), ...JSON.parse(readFileSync(this.file, "utf8")) } : empty();
  }

  save() {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file);
  }

  update(fn: (d: StoreData) => void) {
    fn(this.data);
    this.save();
  }
}
