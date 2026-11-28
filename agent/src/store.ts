import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { QuoteDTO } from "@talentify/shared";

/** Off-chain sidecar data. Nothing here is needed to verify a payout — it only enriches receipts. */
export interface StoreData {
  /** descriptionHash -> plaintext the client chose to publish */
  descriptions: Record<string, string>;
  /** contributionId -> quote used at execution */
  quotes: Record<string, QuoteDTO>;
  /** contributionId -> payout tx hash */
  payoutTx: Record<string, `0x${string}`>;
  /** identity verification sessions */
  verifications: Record<string, { address: `0x${string}`; createdAt: number; selfAgentId?: string; done?: boolean }>;
  agentRegistration?: { agentId: string; txHash: `0x${string}`; registry: `0x${string}`; tokenURI: string };
}

const empty = (): StoreData => ({ descriptions: {}, quotes: {}, payoutTx: {}, verifications: {} });

export class Store {
  private file: string;
  data: StoreData;

  constructor(dir: string, chainId: number) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, `store-${chainId}.json`);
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
