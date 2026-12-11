import type {DeliverabilitySeriesPoint} from '@plunk/types';
import dayjs from 'dayjs';
import {useId, useState} from 'react';

import {num} from '../lib/format';

type Key = 'delivered' | 'softBounces' | 'hardBounces' | 'policyBlocks';

// Categorical slots 1-4 of the validated palette, in fixed order. Each series also has its own
// dash pattern, so identity never rests on colour alone.
const SERIES: {key: Key; label: string; color: string; dash?: string}[] = [
  {key: 'delivered', label: 'Delivered', color: '#2a78d6'},
  {key: 'softBounces', label: 'Soft (deferred)', color: '#eb6834', dash: '6 3'},
  {key: 'hardBounces', label: 'Hard bounces', color: '#1baf7a', dash: '2 3'},
  {key: 'policyBlocks', label: 'Policy blocks', color: '#eda100', dash: '10 3 2 3'},
];

const W = 760;
const H = 240;
const M = {t: 12, r: 16, b: 28, l: 48};

function niceMax(v: number): number {
  if (v <= 5) return 5;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
}

export function TrendChart({points, title}: {points: DeliverabilitySeriesPoint[]; title: string}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);

  if (points.length === 0) {
    return <div className="py-10 text-center text-sm text-neutral-500">No data in this range.</div>;
  }

  const max = niceMax(Math.max(1, ...points.flatMap(p => SERIES.map(s => p.counts[s.key]))));
  const iw = W - M.l - M.r;
  const ih = H - M.t - M.b;
  const x = (i: number) => M.l + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
  const y = (v: number) => M.t + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(max * f));
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));
  const hp = hover === null ? null : points[hover];

  return (
    <figure className="rounded-lg border border-neutral-200 bg-white p-4">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-neutral-900">{title}</span>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-700">
          {SERIES.map(s => (
            <li key={s.key} className="flex items-center gap-1.5">
              <svg width="22" height="8" aria-hidden>
                <line x1="0" y1="4" x2="22" y2="4" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} />
              </svg>
              {s.label}
            </li>
          ))}
        </ul>
      </figcaption>
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full"
          role="img"
          aria-labelledby={`${id}-t`}
          onMouseLeave={() => setHover(null)}
          onMouseMove={e => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            const i = Math.round(((px - M.l) / iw) * (points.length - 1));
            setHover(Math.min(points.length - 1, Math.max(0, points.length === 1 ? 0 : i)));
          }}
        >
          <title id={`${id}-t`}>{title}. A table of the same values follows.</title>
          {ticks.map(t => (
            <g key={t}>
              <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} stroke="#e5e5e5" strokeWidth="1" />
              <text x={M.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#52514e">
                {num(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % labelEvery === 0 ? (
              <text key={p.day} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#52514e">
                {dayjs(p.day).format('D MMM')}
              </text>
            ) : null,
          )}
          {SERIES.map(s => (
            <g key={s.key}>
              <polyline
                fill="none"
                stroke={s.color}
                strokeWidth="2"
                strokeDasharray={s.dash}
                strokeLinejoin="round"
                points={points.map((p, i) => `${x(i)},${y(p.counts[s.key])}`).join(' ')}
              />
              {points.length === 1 && <circle cx={x(0)} cy={y(points[0]!.counts[s.key])} r="4" fill={s.color} />}
            </g>
          ))}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={M.t + ih} stroke="#8a8985" strokeWidth="1" />
              {SERIES.map(s => (
                <circle key={s.key} cx={x(hover)} cy={y(points[hover]!.counts[s.key])} r="4" fill={s.color} stroke="#fcfcfb" strokeWidth="2" />
              ))}
            </g>
          )}
        </svg>
        {hp && hover !== null && (
          <div
            className="pointer-events-none absolute top-2 rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs shadow-sm"
            style={{left: `${(x(hover) / W) * 100}%`, transform: hover > points.length / 2 ? 'translateX(-105%)' : 'translateX(8px)'}}
          >
            <div className="mb-1 font-medium text-neutral-900">{dayjs(hp.day).format('ddd D MMM YYYY')}</div>
            {SERIES.map(s => (
              <div key={s.key} className="flex justify-between gap-4 text-neutral-700">
                <span>{s.label}</span>
                <span className="tabular-nums">{num(hp.counts[s.key])}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="mt-2 text-xs text-neutral-600">
        <summary className="cursor-pointer">Show as table</summary>
        <table className="mt-2 w-full">
          <thead>
            <tr className="text-left">
              <th className="py-1">Day</th>
              {SERIES.map(s => (
                <th key={s.key} className="py-1 text-right">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map(p => (
              <tr key={p.day} className="border-t border-neutral-100">
                <td className="py-1">{p.day}</td>
                {SERIES.map(s => (
                  <td key={s.key} className="py-1 text-right tabular-nums">
                    {num(p.counts[s.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
