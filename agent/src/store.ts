import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { ContributionDTO, QuoteDTO } from "@talentify/shared";

type Hex = `0x${string}`;

/** Off-chain sidecar data. Nothing here is needed to verify a payout - it only enriches receipts and automation. */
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
  /** github handle (lowercase) -> the public gist that ties it to a payout wallet ("Prove your GitHub") */
  githubProofs: Record<string, GithubProof>;
  /** Altana sessions by client: serialized session JSON + wallet */
  altana: Record<string, AltanaRecord>;
  /** Altana wallet (lowercase) -> epoch of the agent's session key to use for it (bumped after each revoke) */
  altanaEpochs: Record<string, number>;
  /** client -> its latest passkey wallet's public credential, kept after a revoke so a new browser can find the wallet */
  altanaPasskeys: Record<string, { wallet: Hex; passkey: PasskeyCredentialJson; savedAt: number }>;
  /** client -> every passkey wallet it saved (wallet lowercase -> public credential): a newer wallet never hides an older one */
  altanaWallets: Record<string, Record<string, { passkey: PasskeyCredentialJson; savedAt: number }>>;
  agentRegistration?: { agentId: string; txHash: Hex; registry: Hex; agentURI: string };
}

/** Public WebAuthn credential of a passkey wallet's admin key (no secret in it). */
export interface PasskeyCredentialJson {
  kind: "webauthn";
  /** base64url credential id */
  id: string;
  /** flat P256 public key, x || y */
  publicKey: Hex;
  rpId?: string;
}

export interface AltanaRecord {
  wallet: Hex;
  session: unknown;
  grantedAt: number;
  /** Set for sessions granted in the browser: the agent signs with the key derived for (wallet, epoch).
   *  Absent on CLI-made sessions, which use the master session key. */
  keyEpoch?: number;
  admin?: "privateKey" | "passkey";
  passkey?: PasskeyCredentialJson;
}

/** A contributor signed "my GitHub is @handle, payouts to 0x…" with their payout wallet and published it in a public gist on that account. */
export interface GithubProof {
  /** as registered, without the @ */
  handle: string;
  /** the payout wallet that signed the proof */
  address: Hex;
  /** GitHub's account number for the gist's owner: a merged PR pays without approval only when its author has this id */
  githubId?: number;
  gistId: string;
  gistUrl: string;
  /** ms since epoch */
  verifiedAt: number;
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
  githubProofs: {},
  altana: {},
  altanaEpochs: {},
  altanaPasskeys: {},
  altanaWallets: {},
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
