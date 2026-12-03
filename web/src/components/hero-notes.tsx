"use client";

import Link from "next/link";
import { memo, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CORRIDORS, type ContributionDTO } from "@talentify/shared";
import { useHydrated, useLedger, useRates, type Rate } from "@/lib/api";
import { cx } from "./cx";
import { Rosette, serial } from "./ornaments";
import { TiltCard, usePrefersReducedMotion } from "./motion";
import { PayoutNote, fmtMoney, noteFromContribution, type NoteView } from "./payout-note";

/** One note every 9 s: it lands, fills in (STORY in payout-note.tsx), is stamped at 5.9 s, held complete about 2.7 s, then goes back into the stack. */
const CYCLE = 9000;
/** Once the page has its data and the stack is in view, the blank form waits this long before the first note is written on it. */
const START_DELAY = 600;
/** Pause draws the current note complete; after Play it is held this long at most. */
const RESUME_HOLD = 2600;
/** Share of the stack that must be on screen for the story to run (on a phone it starts below the fold: wait for the visitor). */
const ON_STAGE = 0.75;

/** Specimens show what a contributor receives for this much USD₮ at today's Textile rate. */
const SPECIMEN_USD = 25;
const SPECIMEN_HANDLES: Record<string, string> = {
  cNGN: "@docs-writer",
  IDRX: "@translator",
  wARS: "@qa-tester",
  wBRL: "@frontend-dev",
  wMXN: "@designer",
  wCOP: "@data-analyst",
};

/** A natural local figure: 36,024 → 36,000; 461,716 → 460,000; 139.97 → 140 (two significant figures, half steps under 2×). */
function natural(v: number) {
  if (!(v > 0)) return 0;
  const mag = 10 ** Math.floor(Math.log10(v));
  const step = v / mag < 2 ? mag / 20 : mag / 10;
  return Math.round(v / step) * step;
}

function specimen(c: (typeof CORRIDORS)[number], perUsd: number): NoteView {
  return {
    key: `specimen-${c.symbol}`,
    payee: SPECIMEN_HANDLES[c.symbol] ?? "@contributor",
    symbol: c.symbol,
    currency: c.currency,
    prefix: c.prefix.trim(),
    value: natural(SPECIMEN_USD * perUsd),
    serial: serial(),
    dateLine: `≈ ${SPECIMEN_USD} USD₮ · live Textile rate`,
  };
}

/**
 * The newest real payouts (up to 6), then a specimen for every other corridor Textile quotes right now.
 * A corridor with no live quote has no specimen: no figure on the page comes from anywhere but the agent API.
 */
function buildSequence(ledger?: ContributionDTO[], rates?: Rate[]): NoteView[] {
  const real = (ledger ?? [])
    .filter((p) => p.status === "paid")
    .sort((a, b) => b.paidAt - a.paidAt)
    .map(noteFromContribution)
    .filter((n) => CORRIDORS.some((c) => c.symbol === n.symbol))
    .slice(0, 6);
  const shown = new Set(real.map((n) => n.symbol));
  const specimens = CORRIDORS.filter((c) => !shown.has(c.symbol)).flatMap((c) => {
    const perUsd = rates?.find((r) => r.symbol === c.symbol)?.perUsd;
    return perUsd != null && perUsd > 0 ? [specimen(c, perUsd)] : [];
  });
  return [...real, ...specimens];
}

/** What the server draws and what shows until the first note is written on it: the blank form, no payee and no figure. */
const FORM: NoteView = { key: "form", payee: "", symbol: "", currency: "", prefix: "", value: 0, serial: "", dateLine: "" };

const describe = (n: NoteView) => `${n.prefix} ${fmtMoney(n.value)} to ${n.payee}`;

/** True while at least `share` of the element is on screen (a ratio check: isIntersecting is true for any overlap). */
function useOnStage<T extends Element>(share: number) {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") return setOn(true);
    const io = new IntersectionObserver(([e]) => setOn(e.intersectionRatio >= share - 0.01), { threshold: [0, share] });
    io.observe(el);
    return () => io.disconnect();
  }, [share]);
  return [ref, on] as const;
}

const onVisibility = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};
const tabHidden = () => document.visibilityState === "hidden";

// ───────────────────────────────────────────── the stack

type Slot = { k: number; note: NoteView; play: boolean };
/**
 * The last three notes, newest (top) last. `anim`: the last change dealt a note onto the stack; `print`: the first
 * note is written on the server-drawn form in place; `still`: everything sits where it is.
 */
type Story = { slots: Slot[]; mode: keyof typeof POSE };

/** index = place in the stack: 0 top, 1 the note just paid, 2 the one before it, sinking into the blank */
const POSE = {
  anim: ["note-arrive", "note-settle", "note-sink"],
  print: ["note-print", "slot-top"],
  still: ["slot-top", "slot-back", "slot-gone"],
} as const;

/** The form only ever lies under the first note while that note prints in; any other change drops it. */
const withoutForm = (slots: Slot[]) => slots.filter((x) => x.note !== FORM);

const NoteSlot = memo(function NoteSlot({ note, play, pose, frozen }: { note: NoteView; play: boolean; pose: string; frozen: boolean }) {
  return (
    <div className={cx("absolute inset-0", pose)}>
      <PayoutNote note={note} unfilled={note === FORM} play={play} still frozen={frozen} className="h-full w-full" />
      <div className="note-shade pointer-events-none absolute inset-0 bg-ink" />
    </div>
  );
});

const DeepNote = memo(function DeepNote() {
  return (
    <div className="slot-deep absolute inset-0 opacity-90">
      <PayoutNote blank className="h-full w-full !bg-brand-2" />
    </div>
  );
});

/**
 * The landing page's payout notes. Each note is written in as it lands on the stack: payee, the three
 * conditions, amount in figures and words, then the stamp. Real payouts from the public ledger come first
 * (stamped Paid, linked to their receipts); specimens for the corridors Textile quotes right now are priced
 * from those live rates and stamped Specimen. The server draws the blank form (no figure until the agent
 * answers); the first note is written on it in place. The story holds while hovered, and pauses when the
 * stack is mostly off-screen, in a background tab, or for reduced motion (one still note).
 */
export function HeroNotes() {
  const ledger = useLedger();
  const rates = useRates();
  const hydrated = useHydrated();
  const reduced = usePrefersReducedMotion();
  const hidden = useSyncExternalStore(onVisibility, tabHidden, () => false);
  const [ref, onStage] = useOnStage<HTMLDivElement>(ON_STAGE);
  const [waited, setWaited] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [story, setStory] = useState<Story>(() => ({ slots: [{ k: 0, note: FORM, play: false }], mode: "still" }));

  // a slow or unreachable agent: after 5 s start with whatever has arrived rather than wait on its retries
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 5000);
    return () => clearTimeout(t);
  }, []);

  const seq = useMemo(() => buildSequence(ledger.data, rates.data), [ledger.data, rates.data]);
  const settled = (ledger.data !== undefined || ledger.isError) && (rates.data !== undefined || rates.isError);
  // both feeds have answered (or 5 s passed): only then is a note drawn, so reduced motion never swaps one note for another
  const ready = hydrated && seq.length > 0 && (settled || waited);
  const looping = ready && !reduced;
  const frozen = !onStage || hidden;
  const ticking = looping && !frozen && !paused;
  const hold = hover || focused;

  const current = story.slots[story.slots.length - 1];
  const top = reduced ? (ready ? seq[0] : FORM) : current.note;
  const started = top !== FORM;
  const active = seq.findIndex((n) => n.key === top.key);
  const controls = looping && started && seq.length > 1;

  // the timer fired while the note was held: move on as soon as it is let go
  const due = useRef(false);
  const left = useRef({ k: 0, ms: START_DELAY });
  const resumed = useRef(false);

  const show = (note: NoteView, play: boolean) => {
    due.current = false;
    setStory((s) => {
      const k = s.slots[s.slots.length - 1].k + 1;
      // the first note is written on the server-drawn form, in place
      if (s.slots[s.slots.length - 1].note === FORM) return play ? { mode: "print", slots: [...s.slots, { k, note, play }] } : { mode: "still", slots: [{ k, note, play }] };
      return {
        mode: play ? "anim" : "still",
        // notes behind the top one are complete; draw them still
        slots: [...withoutForm(s.slots).map((x) => (x.play ? { ...x, play: false } : x)), { k, note, play }].slice(-3),
      };
    });
  };

  // real payouts first; a sequence of one note stays put
  const nextNote = () => {
    const at = seq.findIndex((n) => n.key === current.note.key);
    const next = seq[(at + 1) % seq.length];
    if (next && next.key !== current.note.key) show(next, true);
    else due.current = false;
  };

  const onTimer = useEffectEvent(() => {
    if (hold) due.current = true;
    else nextNote();
  });

  // one timeout per note; time left is kept across pauses (off-screen, hidden tab, Pause). A note held because the
  // sequence had nothing else moves on a cycle after the sequence grows.
  useEffect(() => {
    if (!ticking) return;
    let ms = left.current.k === current.k ? left.current.ms : CYCLE;
    if (resumed.current) {
      ms = Math.min(ms, RESUME_HOLD);
      resumed.current = false;
    }
    if (due.current) ms = 0;
    const t0 = performance.now();
    let fired = false;
    const id = window.setTimeout(() => {
      fired = true;
      onTimer();
    }, ms);
    return () => {
      clearTimeout(id);
      if (!fired) left.current = { k: current.k, ms: Math.max(0, ms - (performance.now() - t0)) };
    };
  }, [ticking, current.k, seq.length]);

  const release = (otherHold: boolean) => {
    if (!otherHold && due.current && ticking) nextNote();
  };

  const togglePause = () => {
    if (!paused) {
      // draw the note complete and keep the stack where it is
      setStory((s) => ({ mode: "still", slots: withoutForm(s.slots).map((x) => (x.play ? { ...x, play: false } : x)) }));
      resumed.current = true;
    }
    setPaused(!paused);
  };

  const jump = (i: number) => {
    if (seq[i] && seq[i].key !== current.note.key) show(seq[i], !paused);
  };

  const summary = useMemo(() => {
    if (reduced && started) return `${top.id ? "Payout note, paid on Celo" : "Specimen payout note"}: ${describe(top)}.`;
    const paid = seq.filter((n) => n.id).map(describe);
    const spec = seq.filter((n) => !n.id).map((n) => `${n.prefix} ${fmtMoney(n.value)}`);
    return [
      "Payout notes.",
      paid.length ? `Paid on Celo: ${paid.join("; ")}.` : "",
      spec.length ? `Specimens, each about ${SPECIMEN_USD} USD₮ at live Textile rates: ${spec.join(", ")}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }, [reduced, started, top, seq]);

  const caption = !started ? null : top.id ? "real" : "specimen";

  return (
    <div className="rise relative mx-auto w-full max-w-[640px] [animation-delay:200ms]">
      {/* frozen: every animation in the stack holds (off-screen, background tab, or Pause) */}
      <div ref={ref} className="story relative" data-frozen={frozen || paused || undefined}>
        <Rosette size={620} rings={7} strokeWidth={0.4} className="spin-slow pointer-events-none absolute -right-28 -top-24 -z-10 text-note opacity-[0.09]" />

        <div
          onPointerEnter={() => setHover(true)}
          onPointerLeave={() => {
            setHover(false);
            release(focused);
          }}
        >
          <TiltCard className="relative -rotate-[1.2deg]">
            <div className="relative aspect-[1.7/1] w-full sm:aspect-[1.95/1]">
              {/* the notes are pictures to assistive tech: one summary, nothing announced as they change */}
              <div role="img" aria-label={summary} aria-live="off" className="absolute inset-0">
                <DeepNote />
                {reduced ? (
                  <NoteSlot note={top} play={false} pose="slot-top" frozen={false} />
                ) : (
                  story.slots.map((s, i) => (
                    <NoteSlot
                      key={s.k}
                      note={s.note}
                      play={s.play}
                      pose={POSE[story.mode][story.slots.length - 1 - i]}
                      frozen={s.play && frozen}
                    />
                  ))
                )}
              </div>
              {top.id && (
                <Link
                  href={`/receipt/${top.id}`}
                  aria-label={`Receipt for ${describe(top)}, paid on Celo`}
                  className="absolute inset-0 z-10 outline-offset-4 focus-visible:outline-2 focus-visible:outline-ink"
                  onFocus={() => setFocused(true)}
                  onBlur={() => {
                    setFocused(false);
                    release(hover);
                  }}
                />
              )}
            </div>
          </TiltCard>
        </div>
      </div>

      <div className="mt-10 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        {/* both captions share one cell, so the row keeps its size whichever is showing; the old one fades out
            before the new one fades in, so they never overprint. None while the form is blank. */}
        <span className="label grid">
          {(
            [
              ["real", "Paid on Celo · tap a note for its receipt"],
              ["specimen", "Specimen · real notes appear here as payouts settle"],
            ] as const
          ).map(([kind, text]) => (
            <span
              key={kind}
              aria-hidden={caption !== kind}
              className={cx(
                "transition-[opacity,visibility] duration-300 [grid-area:1/1]",
                caption === kind ? "visible opacity-100 delay-300" : "invisible opacity-0",
              )}
            >
              {text}
            </span>
          ))}
        </span>
        {/* drawn from the first paint so nothing shifts; shown once the first note is being written */}
        {!reduced && (
          <div className={cx("flex items-center gap-4 transition-[opacity,visibility] duration-500", !controls && "invisible opacity-0")}>
            <div className="flex items-center" role="group" aria-label="Payout notes">
              {seq.map((n, i) => (
                <button
                  key={n.key}
                  type="button"
                  aria-label={n.id ? `Show payout: ${describe(n)}, paid on Celo` : `Show specimen: ${describe(n)} (${n.symbol})`}
                  aria-current={i === active || undefined}
                  onClick={() => jump(i)}
                  className="group relative h-6 w-6"
                >
                  {/* a 24 px target (WCAG 2.5.8) around a 12 px bar */}
                  <span
                    className={cx(
                      "absolute left-1/2 top-1/2 h-1.5 w-3 -translate-x-1/2 -translate-y-1/2 origin-left transition-[scale,background-color] duration-500",
                      i === active ? "scale-x-100 bg-ink" : "scale-x-50 bg-ink/25 group-hover:bg-ink/50",
                    )}
                  />
                </button>
              ))}
            </div>
            {/* both words in one cell: the button keeps its width */}
            <button type="button" onClick={togglePause} className="label grid underline decoration-ink/30 underline-offset-4 transition-colors hover:!text-ink">
              <span className={cx("[grid-area:1/1]", paused && "invisible")}>Pause</span>
              <span className={cx("[grid-area:1/1]", !paused && "invisible")}>Play</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
