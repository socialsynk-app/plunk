import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminAlertSummary, AdminOverview, AdminProviderMatrix, DeliverabilityGroups, DeliverabilityStats} from '@plunk/types';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import Link from 'next/link';
import {useMemo} from 'react';

import {SeverityBadge} from '../components/alerts/Events';
import {DataState, HealthBadge, PageHeader, Section, Stat} from '../components/ui';
import {num, pct, ymd} from '../lib/format';
import {useApi} from '../lib/hooks';
import {HEALTH_RANK, PROVIDER_LABEL, PROVIDER_ORDER, groupProviders} from '../lib/monitoring';

dayjs.extend(relativeTime);

function AlertStrip() {
  const {data, error} = useApi<AdminAlertSummary>('/admin/alerts/summary', undefined, {refreshInterval: 60_000, shouldRetryOnError: false});
  if (error) return null;
  if (!data) return null;
  if (data.firing === 0) {
    return (
      <div className="mb-4 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-900" role="status">
        <span>No alerts firing{data.resolved24h ? ` · ${data.resolved24h} resolved in the last 24 hours` : ''}.</span>
        <Link href="/alerts" className="underline">Alerts</Link>
      </div>
    );
  }
  return (
    <section aria-label="Firing alerts" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
        <strong className="text-red-900">{data.firing} alert{data.firing === 1 ? '' : 's'} firing</strong>
        <span>{data.critical} critical</span>
        <span>{data.warning} warning</span>
        <Link href="/alerts" className="ml-auto font-medium underline">View all alerts</Link>
      </div>
      <ul className="space-y-1">
        {data.recent.slice(0, 4).map(e => (
          <li key={e.id} className="flex flex-wrap items-center gap-2 text-sm">
            <SeverityBadge severity={e.severity} />
            <Link href="/alerts" className="font-medium hover:underline">{e.subjectLabel}</Link>
            <span className="text-neutral-700">{e.message}</span>
            <span className="ml-auto text-xs text-neutral-500">{dayjs(e.firedAt).fromNow()}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeliveryCard({title, s}: {title: string; s: DeliverabilityStats}) {
  const c = s.counts;
  const r = s.rates;
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        <HealthBadge health={s.health} />
      </div>
      <div className="mb-3 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular-nums">{pct(r.deliveryRate, 1)}</span>
        <span className="text-sm text-neutral-500">delivered</span>
      </div>
      <dl className="grid grid-cols-3 gap-x-4 gap-y-2 text-sm">
        {[
          ['Sent', num(c.injected || r.final + c.softBounces)],
          ['Deferred', num(c.softBounces)],
          ['Hard bounced', `${num(c.hardBounces)} (${pct(r.hardBounceRate)})`],
          ['Policy', `${num(c.policyBlocks)} (${pct(r.policyBlockRate)})`],
          ['Complaints', `${num(c.complaints)} (${pct(r.complaintRate)})`],
          ['Opens / clicks', `${pct(r.openRate, 1)} / ${pct(r.clickRate, 1)}`],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-neutral-500">{k}</dt>
            <dd className="font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Providers({from, to}: {from: string; to: string}) {
  const {data, error, isLoading} = useApi<DeliverabilityGroups>('/admin/deliverability/groups', {dimension: 'provider', from, to});
  const grouped = useMemo(() => groupProviders(data?.rows ?? []), [data]);
  const present = PROVIDER_ORDER.filter(p => grouped[p]);
  return (
    <DataState isLoading={isLoading} error={error} empty={present.length === 0} emptyTitle="No sends in the last 7 days">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {present.map(p => {
          const s = grouped[p]!;
          return (
            <div key={p} className="rounded-lg border border-neutral-200 bg-white p-3">
              <div className="text-xs font-medium uppercase tracking-wide text-neutral-500">{PROVIDER_LABEL[p]}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{pct(s.rates.deliveryRate, 1)}</div>
              <div className="mt-1"><HealthBadge health={s.health} /></div>
              <div className="mt-1 text-xs text-neutral-500">
                {num(s.rates.final)} final · {pct(s.rates.softBounceRate, 1)} deferred
              </div>
            </div>
          );
        })}
      </div>
    </DataState>
  );
}

function Tenants({from, to}: {from: string; to: string}) {
  const {data, error, isLoading} = useApi<AdminProviderMatrix>('/admin/deliverability/matrix', {rowDimension: 'project', from, to});
  const rows = useMemo(
    () => [...(data?.rows ?? [])].sort((a, b) => HEALTH_RANK[a.overall.health] - HEALTH_RANK[b.overall.health] || (a.overall.rates.deliveryRate ?? 101) - (b.overall.rates.deliveryRate ?? 101)).slice(0, 15),
    [data],
  );
  return (
    <DataState isLoading={isLoading} error={error} empty={rows.length === 0} emptyTitle="No customer sends in the last 7 days">
      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead>
              <TableHead className="text-right">Sent</TableHead>
              <TableHead className="text-right">Delivery</TableHead>
              <TableHead className="text-right">Bounce</TableHead>
              <TableHead className="text-right">Complaints</TableHead>
              <TableHead>Health</TableHead>
              <TableHead><span className="sr-only">Details</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(r => {
              const o = r.overall;
              const bounce = o.rates.hardBounceRate === null && o.rates.policyBlockRate === null ? null : (o.rates.hardBounceRate ?? 0) + (o.rates.policyBlockRate ?? 0);
              return (
                <TableRow key={r.key}>
                  <TableCell className="font-medium">{r.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(o.counts.injected || o.rates.final + o.counts.softBounces)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(o.rates.deliveryRate, 1)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(bounce, 1)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(o.rates.complaintRate)}</TableCell>
                  <TableCell><HealthBadge health={o.health} /></TableCell>
                  <TableCell><Link href={`/customers/${r.key}`} className="text-sm underline">Open<span className="sr-only"> {r.label}</span></Link></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </DataState>
  );
}

export default function OverviewPage() {
  const {data, error, isLoading} = useApi<AdminOverview>('/admin/overview', undefined, {refreshInterval: 60_000});
  const range = useMemo(() => ({from: ymd(dayjs().subtract(6, 'day')), to: ymd(dayjs())}), []);

  return (
    <>
      <PageHeader title="Overview" description="How every customer, domain and provider is doing. Rates exclude mailbox simulator mail." />
      <AlertStrip />
      <DataState isLoading={isLoading} error={error}>
        {data && (
          <>
            <Section title="Delivery">
              <div className="grid gap-3 lg:grid-cols-2">
                <DeliveryCard title="Last 24 hours" s={data.last24h} />
                <DeliveryCard title="Last 7 days" s={data.last7d} />
              </div>
            </Section>
            <Section title="By mailbox provider (7 days)">
              <Providers {...range} />
            </Section>
            <Section title="Customers, worst first (7 days)" actions={<Link href="/deliverability" className="text-xs underline">Full matrix</Link>}>
              <Tenants {...range} />
            </Section>
            <Section title="Platform">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
                <Stat label="Customers" value={num(data.counts.customers)} />
                <Stat label="Projects" value={num(data.counts.projects)} hint={`${num(data.counts.paidProjects)} paid`} />
                <Stat label="Disabled" value={num(data.counts.projectsDisabled)} />
                <Stat label="Unverified domains" value={num(data.counts.domainsUnverified)} hint={`${num(data.counts.domainsDisabled)} disabled`} />
                <Stat label="Draft invoices" value={<Link href="/billing" className="hover:underline">{num(data.counts.invoicesDraft)}</Link>} />
                <Stat label="Overdue invoices" value={<Link href="/billing" className="hover:underline">{num(data.counts.invoicesOverdue)}</Link>} />
                <Stat
                  label="Mail server"
                  value={data.mta ? (data.mta.reachable ? 'Reachable' : 'Unreachable') : 'Not configured'}
                  hint={data.mta?.suspensions != null ? `${data.mta.suspensions} suspension(s)` : undefined}
                />
              </div>
            </Section>
            {data.autoDisabled24h.length > 0 && (
              <Section title="Auto-disabled in the last 24 hours">
                <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-white text-sm">
                  {data.autoDisabled24h.map(a => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2">
                      <span>
                        {a.projectId ? <Link className="font-medium hover:underline" href={`/customers/${a.projectId}`}>{a.projectId}</Link> : a.targetId}
                        <span className="ml-2 text-neutral-500">{a.reason}</span>
                      </span>
                      <span className="text-xs text-neutral-500">{dayjs(a.createdAt).fromNow()}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </DataState>
    </>
  );
}
