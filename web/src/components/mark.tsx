/**
 * The Talentify mark: six coins, one per payout corridor (NGN · IDR · ARS · BRL · MXN · COP), overlapping
 * into a flower around the gold USD₮ balance they are all paid from. Keep in step with app/icon.svg.
 */
const PETAL_R = 8.2;
const PETALS = Array.from({ length: 6 }, (_, i) => {
  const a = (i * Math.PI) / 3 - Math.PI / 2;
  return { x: +(20 + PETAL_R * Math.cos(a)).toFixed(3), y: +(20 + PETAL_R * Math.sin(a)).toFixed(3) };
});

export function Mark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden>
      <circle cx="20" cy="20" r="19" fill="none" stroke="var(--color-note)" strokeWidth="1.3" />
      {PETALS.map((p) => (
        <circle key={`${p.x},${p.y}`} cx={p.x} cy={p.y} r={PETAL_R} fill="var(--color-note)" fillOpacity="0.12" stroke="var(--color-note)" strokeWidth="1.1" />
      ))}
      <circle cx="20" cy="20" r="3.4" fill="var(--color-sun)" stroke="var(--color-ink)" strokeWidth="0.5" strokeOpacity="0.5" />
    </svg>
  );
}
