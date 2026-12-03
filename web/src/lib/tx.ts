"use client";

import { useState } from "react";
import { useConfig } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useQueryClient } from "@tanstack/react-query";
import { BaseError, type Abi, type Address, type Hex } from "viem";
import { attributionSuffix } from "@talentify/shared";
import { useToast } from "@/components/toast";
import { ensureCelo } from "./network";

export function explain(e: unknown): string {
  if (e instanceof BaseError) {
    const name = (e.walk((x) => (x as { data?: { errorName?: string } }).data?.errorName !== undefined) as
      | { data?: { errorName?: string } }
      | null)?.data?.errorName;
    if (name) return `Contract rejected: ${name}`;
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

export interface Call {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
}

/** Sends one or more contract calls in order, tagging calldata with the attribution suffix. */
export function useTx(code = "celo_talentify") {
  const config = useConfig();
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function run(label: string, calls: Call[], opts: { success?: string } = {}): Promise<Hex[] | undefined> {
    setBusy(label);
    const hashes: Hex[] = [];
    try {
      await ensureCelo(config); // never sign on the wrong network
      for (const call of calls) {
        const hash = await writeContract(config, { ...call, dataSuffix: attributionSuffix(code) } as never);
        const r = await waitForTransactionReceipt(config, { hash });
        if (r.status !== "success") throw new Error(`Transaction reverted (${hash})`);
        hashes.push(hash);
      }
      toast.push({ kind: "success", title: opts.success ?? `${label} - done`, detail: hashes.at(-1) });
      await qc.invalidateQueries();
      return hashes;
    } catch (e) {
      toast.push({ kind: "error", title: `${label} failed`, detail: explain(e) });
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  return { run, busy };
}
