// Read-only: run Celo's own attribution verifier over transaction hashes. Usage: tsx scripts/verify-tags.ts <hash>...
import { verifyTx } from "@celo/attribution-tags";
import { createPublicClient, http } from "viem";
import { celo } from "viem/chains";

const client = createPublicClient({ chain: celo, transport: http(process.env.RPC_URL ?? "https://forno.celo.org") });
for (const hash of process.argv.slice(2)) {
  const r = await verifyTx({ client, hash: hash as `0x${string}` });
  console.log(hash.slice(0, 12), JSON.stringify(r, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
}
