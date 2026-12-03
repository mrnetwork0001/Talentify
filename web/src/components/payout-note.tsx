import { formatUnits } from "viem";
import { tokenByAddress, type ContributionDTO } from "@talentify/shared";
import { CHAIN_ID } from "@/lib/wagmi";
import { cx } from "./cx";
import { GuillocheBand, Microprint, Rosette, Stamp, amountInWords, serial } from "./ornaments";

const fmt = (n: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/**
 * A settled payout rendered as a banknote-cheque: guilloche field, serial number,
 * payee, amount in figures and words, and the three conditions that cleared it.
 */
export function PayoutNote({ p, className, stamp = true, blank, live }: { p?: ContributionDTO; className?: string; stamp?: boolean; blank?: boolean; live?: boolean }) {
  const token = tokenByAddress(CHAIN_ID, p?.token);
  const value = p && token ? Number(formatUnits(BigInt(p.amount), token.decimals)) : 31000;
  const prefix = token?.prefix.trim() ?? "₦";
  const amount = fmt(value);
  const payee = p ? (p.contributor?.githubHandle ? `@${p.contributor.githubHandle}` : p.contributor?.selfAgentId ?? "Verified contributor") : "@docs-writer";
  const words = amountInWords(value, token?.currency ?? "NGN");
  const date = p?.paidAt ? new Date(p.paidAt * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "Specimen";

  return (
    <div className={cx("@container relative overflow-hidden bg-note text-paper shadow-[var(--shadow-note)]", className)}>
      {/* security printing; under 448px wide (phones) the type steps down so payee, amount and the three checks still fit */}
      <GuillocheBand className={cx("absolute inset-x-0 top-[18%] h-[64%] w-full text-sun", live && "flow")} lines={18} opacity={0.22} />
      <Rosette size={260} rings={5} strokeWidth={0.4} className={cx("absolute -left-16 top-[calc(50%-130px)] text-sun opacity-25", live && "spin-slow")} />
      <div className="pointer-events-none absolute inset-2.5 border border-sun/45" />
      <div className="pointer-events-none absolute inset-[13px] border border-sun/20" />

      {!blank && (
      <div className="relative flex h-full flex-col px-7 pb-5 pt-5 @max-md:px-5 @max-md:pb-3.5 @max-md:pt-3.5">
        <Microprint className="-mx-1 text-[5.5px] text-sun/55" />
        <div className="mt-2 flex items-start justify-between">
          <div>
            <div className="display text-[22px] leading-none @max-md:text-[17px]">Talentify</div>
            <div className="label mt-1 !text-[9px] !text-sun/80">Payout note · Celo · {token?.symbol ?? "cNGN"}</div>
          </div>
          <div className="text-right @max-md:hidden">
            <div className="num text-[12px] tracking-[0.12em] text-[#f0a38e]">{serial(p?.id)}</div>
            <div className="num mt-0.5 text-[10px] text-paper/55">{date}</div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-[1fr_auto] items-end gap-6 @max-md:mt-3 @max-md:gap-3">
          <div className="min-w-0">
            <div className="label !text-[9px] !text-sun/80">Pay to the order of</div>
            <div className="display mt-1 truncate border-b border-sun/40 pb-1 text-[34px] italic leading-none @max-md:text-[24px]">{payee}</div>
          </div>
          <div className="border border-sun/60 bg-ink/25 px-3 py-1.5 @max-md:px-2 @max-md:py-1">
            <div className="display text-[38px] leading-none tracking-tight text-sun @max-md:text-[26px]">
              <span className="mr-1 align-top text-[22px] @max-md:text-[15px]">{prefix}</span>
              {amount}
            </div>
          </div>
        </div>

        <div className="mt-3 truncate border-b border-dotted border-sun/40 pb-1 font-[family-name:var(--font-display)] text-[17px] italic text-paper/85 @max-md:mt-2 @max-md:text-[13px]">
          {words}
        </div>

        <div className="mt-auto flex items-end justify-between pt-5 @max-md:pt-2">
          <div className="flex gap-5 @max-md:gap-3">
            {[
              ["Self", "verified human"],
              ["Client", "approved work"],
              ["Textile", "settled atomically"],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="flex items-center gap-1.5 text-[12px] font-semibold @max-md:text-[10.5px]">
                  <span className="grid h-3.5 w-3.5 place-items-center border border-sun/70 text-[9px] text-sun">✓</span>
                  {k}
                </div>
                <div className="label mt-0.5 !text-[8.5px] !tracking-[0.1em] !text-paper/50 @max-md:hidden">{v}</div>
              </div>
            ))}
          </div>
          <div className="text-right">
            <div className="display text-[20px] italic leading-none text-paper/80 @max-md:text-[14px]">Talentify Agent</div>
            <div className="mt-1 border-t border-sun/50 pt-0.5 label !text-[8px] !text-paper/45 @max-md:hidden">authorised signatory</div>
          </div>
        </div>
      </div>

      )}

      {stamp && !blank && (
        // set between the note's title and its serial; on phones the serial is hidden and the stamp takes the top-right corner
        <Stamp
          tone="red"
          rotate={-14}
          animate
          className="absolute left-[38%] top-[11%] bg-transparent px-3 py-1 text-[24px] !text-[#e0634b] @max-md:left-auto @max-md:right-[6%] @max-md:top-[13%] @max-md:px-2 @max-md:text-[15px]"
        >
          {p ? "Paid" : "Specimen"}
        </Stamp>
      )}
    </div>
  );
}
