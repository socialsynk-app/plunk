/** Tiny delivery-rate trend. Gaps (null) break the line; the text label carries the numbers. */
export function Sparkline({values, label}: {values: (number | null)[]; label: string}) {
  const w = 84;
  const h = 24;
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return <span className="text-xs text-neutral-400">—</span>;
  const min = Math.min(...known, 90);
  const max = 100;
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * (w - 4) + 2;
  const y = (v: number) => h - 2 - ((v - min) / Math.max(1, max - min)) * (h - 4);
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
    pen = true;
  });
  const last = known[known.length - 1]!;
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width={w} height={h} role="img" aria-label={`${label}: 7-day delivery rate, latest ${last.toFixed(1)}%`}>
        <path d={d} fill="none" stroke="#2a78d6" strokeWidth="1.5" />
      </svg>
      <span className="text-xs tabular-nums text-neutral-600">{last.toFixed(1)}%</span>
    </span>
  );
}
