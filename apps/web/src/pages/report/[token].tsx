import type {DeliverabilityRow, DeliverabilitySeriesPoint, HealthLevel, PublicSharedReport} from '@plunk/types';
import Head from 'next/head';
import {useRouter} from 'next/router';
import React, {useEffect, useState} from 'react';

import {API_URI} from '../../lib/constants';

type State = {status: 'loading'} | {status: 'gone'} | {status: 'error'} | {status: 'ok'; report: PublicSharedReport};

const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(v < 0.1 ? 2 : 1)}%`);
const num = (n: number) => n.toLocaleString('en-US');

const HEALTH: Record<HealthLevel, {label: string; cls: string}> = {
  ok: {label: 'Healthy', cls: 'bg-green-100 text-green-800'},
  warn: {label: 'Watch', cls: 'bg-amber-100 text-amber-800'},
  critical: {label: 'Needs attention', cls: 'bg-red-100 text-red-800'},
  unknown: {label: 'Not enough data', cls: 'bg-neutral-100 text-neutral-600'},
};

const PROVIDER_LABEL: Record<string, string> = {
  gmail: 'Gmail',
  yahoo: 'Yahoo',
  microsoft: 'Microsoft (Outlook, Hotmail)',
  apple: 'Apple (iCloud)',
  aol: 'AOL',
  other: 'Other providers',
};

function Kpi({label, value, hint}: {label: string; value: string; hint?: string}) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-neutral-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-neutral-500">{hint}</div>}
    </div>
  );
}

function DailyChart({series}: {series: DeliverabilitySeriesPoint[]}) {
  const W = 720;
  const H = 180;
  const pad = {l: 8, r: 8, t: 8, b: 22};
  const max = Math.max(1, ...series.map(p => p.counts.delivered + p.counts.hardBounces + p.counts.policyBlocks));
  const bw = (W - pad.l - pad.r) / Math.max(1, series.length);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Messages per day" className="w-full">
      {series.map((p, i) => {
        const bad = p.counts.hardBounces + p.counts.policyBlocks;
        const x = pad.l + i * bw + bw * 0.15;
        const w = bw * 0.7;
        return (
          <g key={p.day}>
            <title>{`${p.day}: ${num(p.counts.delivered)} delivered, ${num(bad)} not delivered`}</title>
            <rect x={x} y={y(p.counts.delivered)} width={w} height={H - pad.b - y(p.counts.delivered)} fill="#16a34a" />
            <rect x={x} y={y(p.counts.delivered + bad)} width={w} height={y(p.counts.delivered) - y(p.counts.delivered + bad)} fill="#dc2626" />
            {(series.length <= 10 || i % Math.ceil(series.length / 8) === 0) && (
              <text x={x + w / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="#737373">
                {p.day.slice(5)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function RowsTable({title, rows, labelOf}: {title: string; rows: DeliverabilityRow[]; labelOf: (r: DeliverabilityRow) => string}) {
  return (
    <section className="rounded-lg border border-neutral-200 bg-white">
      <h2 className="border-b border-neutral-200 px-4 py-3 text-sm font-semibold text-neutral-900">{title}</h2>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-neutral-500">No data in this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 text-right font-medium">Delivered</th>
                <th className="px-4 py-2 text-right font-medium">Delivery rate</th>
                <th className="px-4 py-2 text-right font-medium">Bounce rate</th>
                <th className="px-4 py-2 text-right font-medium">Complaints</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key} className="border-t border-neutral-100">
                  <td className="px-4 py-2 text-neutral-900">{labelOf(r)}</td>
                  <td className="px-4 py-2 text-right">{num(r.counts.delivered)}</td>
                  <td className="px-4 py-2 text-right">{pct(r.rates.deliveryRate)}</td>
                  <td className="px-4 py-2 text-right">{pct(r.rates.hardBounceRate)}</td>
                  <td className="px-4 py-2 text-right">{pct(r.rates.complaintRate)}</td>
                  <td className="px-4 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${HEALTH[r.health].cls}`}>{HEALTH[r.health].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function SharedReportPage() {
  const router = useRouter();
  const token = typeof router.query.token === 'string' ? router.query.token : null;
  const [state, setState] = useState<State>({status: 'loading'});

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetch(`${API_URI}/public/reports/${encodeURIComponent(token)}`, {credentials: 'omit'})
      .then(async res => {
        if (cancelled) return;
        if (res.status === 404) return setState({status: 'gone'});
        if (!res.ok) return setState({status: 'error'});
        const body = (await res.json()) as {data: PublicSharedReport};
        setState({status: 'ok', report: body.data});
      })
      .catch(() => !cancelled && setState({status: 'error'}));
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <>
      <Head>
        <title>Deliverability report</title>
        <meta name="robots" content="noindex, nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      <main className="min-h-screen bg-neutral-50 px-4 py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          {state.status === 'loading' && <p className="text-sm text-neutral-500">Loading report…</p>}
          {state.status === 'gone' && (
            <div className="rounded-lg border border-neutral-200 bg-white p-8 text-center">
              <h1 className="text-lg font-semibold text-neutral-900">Report expired or revoked</h1>
              <p className="mt-2 text-sm text-neutral-600">This link is no longer available. Ask the sender for a new one.</p>
            </div>
          )}
          {state.status === 'error' && (
            <div className="rounded-lg border border-neutral-200 bg-white p-8 text-center">
              <h1 className="text-lg font-semibold text-neutral-900">Could not load the report</h1>
              <p className="mt-2 text-sm text-neutral-600">Please try again in a moment.</p>
            </div>
          )}
          {state.status === 'ok' && <Report report={state.report} />}
        </div>
      </main>
    </>
  );
}

function Report({report}: {report: PublicSharedReport}) {
  const t = report.totals;
  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold text-neutral-900">{report.name}</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {report.projectName} · {report.from} to {report.to} (UTC) · generated {new Date(report.generatedAt).toLocaleString()}
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Delivered" value={num(t.counts.delivered)} hint={`${num(t.rates.final)} with a final outcome`} />
        <Kpi label="Delivery rate" value={pct(t.rates.deliveryRate)} />
        <Kpi label="Bounce rate" value={pct(t.rates.hardBounceRate)} hint="Permanent failures" />
        <Kpi label="Complaint rate" value={pct(t.rates.complaintRate)} />
        <Kpi label="Deferred" value={num(t.counts.softBounces)} hint="Receiver asked to retry later" />
        <Kpi label="Blocked" value={pct(t.rates.policyBlockRate)} hint="Rejected for reputation or content" />
        <Kpi label="Open rate" value={pct(t.rates.openRate)} />
        <Kpi label="Click rate" value={pct(t.rates.clickRate)} />
      </div>

      <section className="rounded-lg border border-neutral-200 bg-white p-4">
        <h2 className="mb-2 text-sm font-semibold text-neutral-900">Messages per day</h2>
        {report.series.length === 0 ? (
          <p className="py-6 text-sm text-neutral-500">No data in this period.</p>
        ) : (
          <>
            <DailyChart series={report.series} />
            <div className="mt-2 flex gap-4 text-xs text-neutral-600">
              <span><span className="mr-1 inline-block h-2 w-2 bg-green-600" />Delivered</span>
              <span><span className="mr-1 inline-block h-2 w-2 bg-red-600" />Not delivered</span>
            </div>
          </>
        )}
      </section>

      <RowsTable title="By mailbox provider" rows={report.providers} labelOf={r => PROVIDER_LABEL[r.key] ?? r.label} />
      <RowsTable title="By sending domain" rows={report.domains} labelOf={r => r.label} />

      <section className="rounded-lg border border-neutral-200 bg-white">
        <h2 className="border-b border-neutral-200 px-4 py-3 text-sm font-semibold text-neutral-900">Top reasons mail was not delivered</h2>
        {report.topReasons.length === 0 ? (
          <p className="px-4 py-6 text-sm text-neutral-500">No failures in this period.</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {report.topReasons.map(r => (
              <li key={r.code} className="px-4 py-3 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="font-mono text-neutral-900">{r.code}</span>
                  <span className="text-neutral-600">{num(r.count)} messages</span>
                </div>
                {r.explanation && <p className="mt-1 text-neutral-700">{r.explanation}</p>}
                {r.fix && <p className="mt-1 text-neutral-600">What to do: {r.fix}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
