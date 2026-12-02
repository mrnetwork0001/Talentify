"use client";

import { useHydrated } from "@/lib/api";
import { useCeloNetwork } from "@/lib/network";
import { Button } from "./ui";

/** Shown while the connected wallet is on another network; asks the wallet to add and switch to Celo. */
export function NetworkBanner() {
  const hydrated = useHydrated();
  const { wrong, switching, error, toCelo } = useCeloNetwork();
  if (!hydrated || !wrong) return null;
  return (
    <div role="alert" className="sticky top-0 z-[60] flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b border-ink bg-amber-soft px-4 py-2.5 text-center text-[13.5px] text-ink">
      <span>
        <b>Your wallet is on another network.</b> Talentify runs on Celo mainnet.
        {error && <span className="ml-2 text-rose">{error}</span>}
      </span>
      <Button size="sm" variant="primary" loading={switching} onClick={toCelo}>Switch to Celo</Button>
    </div>
  );
}
