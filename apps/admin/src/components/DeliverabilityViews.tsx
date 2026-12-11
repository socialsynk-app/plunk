import {Badge, Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger} from '@plunk/ui';
import type {
  AdminFailureReasons,
  AdminFailureRow,
  AdminMtaEventKind,
  DeliverabilityDimension,
  DeliverabilityGroups,
  DeliverabilityQuery,
  DeliverabilityRow,
  DeliverabilitySeries,
  DeliverabilitySummary,
} from '@plunk/types';
import dayjs from 'dayjs';
import {Fragment, useState} from 'react';

import {dateTime, num, pct, ymd} from '../lib/format';
import {useApi, useCursorList} from '../lib/hooks';
import {ExplainPanel} from './Explain';
import {ProviderMatrix} from './ProviderMatrix';
import {HealthBadge, LoadMore, DataState, Section, StatsStrip} from './ui';
import {TrendChart} from './TrendChart';

export function GroupsTable({rows, labelHeader, metaKeys = []}: {rows: DeliverabilityRow[]; labelHeader: string; metaKeys?: string[]}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{labelHeader}</TableHead>
            {metaKeys.map(k => (
              <TableHead key={k} className="capitalize">
                {k}
              </TableHead>
            ))}
            <TableHead className="text-right">Delivered</TableHead>
            <TableHead className="text-right">Hard</TableHead>
            <TableHead className="text-right">Soft</TableHead>
            <TableHead className="text-right">Policy</TableHead>
            <TableHead className="text-right">Complaints</TableHead>
            <TableHead className="text-right">Delivery</TableHead>
            <TableHead className="text-right">Open</TableHead>
            <TableHead>Health</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={r.key}>
              <TableCell className="font-medium">{r.label}</TableCell>
              {metaKeys.map(k => (
                <TableCell key={k} className="text-neutral-600">
                  {String(r.meta?.[k] ?? '—')}
                </TableCell>
              ))}
              <TableCell className="text-right tabular-nums">{num(r.counts.delivered)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {num(r.counts.hardBounces)} <span className="text-xs text-neutral-500">({pct(r.rates.hardBounceRate)})</span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {num(r.counts.softBounces)} <span className="text-xs text-neutral-500">({pct(r.rates.softBounceRate)})</span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {num(r.counts.policyBlocks)} <span className="text-xs text-neutral-500">({pct(r.rates.policyBlockRate)})</span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {num(r.counts.complaints)} <span className="text-xs text-neutral-500">({pct(r.rates.complaintRate)})</span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{pct(r.rates.deliveryRate)}</TableCell>
              <TableCell className="text-right tabular-nums">{pct(r.rates.openRate)}</TableCell>
              <TableCell>
                <HealthBadge health={r.health} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Groups({dimension, query, label, metaKeys}: {dimension: Exclude<DeliverabilityDimension, 'global'>; query: DeliverabilityQuery; label: string; metaKeys?: string[]}) {
  const {data, error, isLoading} = useApi<DeliverabilityGroups>('/admin/deliverability/groups', {...query, dimension});
  return (
    <DataState isLoading={isLoading} error={error} empty={data?.rows.length === 0} emptyTitle="No sends in this range">
      {data && <GroupsTable rows={data.rows} labelHeader={label} metaKeys={metaKeys} />}
    </DataState>
  );
}

const KIND_LABEL: Record<AdminMtaEventKind, string> = {
  DELIVERED: 'Delivered',
  HARD: 'Hard bounce',
  SOFT: 'Soft (deferred)',
  POLICY: 'Policy block',
  QUOTA: 'Quota',
  COMPLAINT: 'Complaint',
  OTHER: 'Other',
};

function Failures({query}: {query: DeliverabilityQuery}) {
  const [kind, setKind] = useState<'all' | 'HARD' | 'SOFT' | 'POLICY' | 'QUOTA' | 'COMPLAINT'>('all');
  const list = useCursorList<AdminFailureRow>('/admin/deliverability/failures', {...query, kind: kind === 'all' ? undefined : kind});
  const reasons = useApi<AdminFailureReasons>('/admin/deliverability/reasons', query);
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (k: string) => setOpen(o => (o === k ? null : k));

  return (
    <div className="space-y-6">
      <Section title="Top reasons">
        <DataState isLoading={reasons.isLoading} error={reasons.error} empty={reasons.data?.rows.length === 0} emptyTitle="No failures in this range">
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Sample response</TableHead>
                  <TableHead>Providers</TableHead>
                  <TableHead className="text-right">Count</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reasons.data?.rows.map(r => (
                  <Fragment key={r.code}>
                    <TableRow>
                      <TableCell className="font-mono text-xs">
                        <button type="button" className="underline decoration-dotted" aria-expanded={open === `r:${r.code}`} onClick={() => toggle(`r:${r.code}`)}>
                          {r.code} <span className="sr-only">explain</span>
                        </button>
                      </TableCell>
                      <TableCell className="max-w-md truncate text-xs text-neutral-600" title={r.sample ?? ''}>
                        {r.sample ?? '—'}
                      </TableCell>
                      <TableCell className="text-xs">{r.providers.slice(0, 4).join(', ')}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(r.count)}</TableCell>
                    </TableRow>
                    {open === `r:${r.code}` && (
                      <TableRow>
                        <TableCell colSpan={4} className="bg-neutral-50">
                          <ExplainPanel code={r.code} response={r.sample} provider={r.providers[0]} />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        </DataState>
      </Section>
      <Section
        title="Recent failures"
        actions={
          <Select value={kind} onValueChange={v => setKind(v as typeof kind)}>
            <SelectTrigger className="h-8 w-44" aria-label="Failure type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All failures</SelectItem>
              <SelectItem value="HARD">Hard bounces</SelectItem>
              <SelectItem value="SOFT">Soft (deferred)</SelectItem>
              <SelectItem value="POLICY">Policy blocks</SelectItem>
              <SelectItem value="QUOTA">Quota</SelectItem>
              <SelectItem value="COMPLAINT">Complaints</SelectItem>
            </SelectContent>
          </Select>
        }
      >
        <DataState isLoading={list.isLoading} error={list.error} empty={list.items.length === 0} emptyTitle="No failures">
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>From domain</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>IP / pool</TableHead>
                  <TableHead>Code</TableHead>
                  <TableHead>Response</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.items.map(f => (
                  <Fragment key={f.id}>
                  <TableRow>
                    <TableCell className="whitespace-nowrap text-xs">{dateTime(f.occurredAt)}</TableCell>
                    <TableCell>
                      <Badge variant={f.kind === 'SOFT' ? 'warning' : 'destructive'}>{KIND_LABEL[f.kind]}</Badge>
                    </TableCell>
                    <TableCell className="text-xs">{f.recipientDomain ?? '—'}</TableCell>
                    <TableCell className="text-xs">{f.fromDomain ?? '—'}</TableCell>
                    <TableCell className="text-xs">{f.projectName ?? '—'}</TableCell>
                    <TableCell className="text-xs">
                      {f.ip ?? '—'} / {f.pool ?? '—'}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      <button type="button" className="underline decoration-dotted" aria-expanded={open === f.id} onClick={() => toggle(f.id)}>
                        {f.enhancedCode ?? f.smtpCode ?? 'explain'}
                        <span className="sr-only"> (explain this failure)</span>
                      </button>
                    </TableCell>
                    <TableCell className="max-w-xs truncate text-xs text-neutral-600" title={f.response ?? ''}>
                      {f.response ?? f.classification ?? '—'}
                    </TableCell>
                  </TableRow>
                  {open === f.id && (
                    <TableRow>
                      <TableCell colSpan={8} className="bg-neutral-50">
                        <ExplainPanel code={f.enhancedCode ?? (f.smtpCode ? String(f.smtpCode) : null)} response={f.response} provider={f.recipientDomain} />
                      </TableCell>
                    </TableRow>
                  )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
          <LoadMore hasMore={list.hasMore} loading={list.isLoadingMore} onClick={() => void list.loadMore()} />
        </DataState>
      </Section>
    </div>
  );
}

export function RangePicker({from, to, onChange}: {from: string; to: string; onChange: (from: string, to: string) => void}) {
  const presets = [
    {label: 'Today', days: 0},
    {label: '7 days', days: 6},
    {label: '30 days', days: 29},
  ];
  return (
    <div className="flex flex-wrap items-end gap-2">
      {presets.map(p => (
        <Button key={p.label} size="sm" variant="outline" onClick={() => onChange(ymd(dayjs().subtract(p.days, 'day')), ymd(dayjs()))}>
          {p.label}
        </Button>
      ))}
      <div>
        <Label htmlFor="range-from" className="text-xs">
          From
        </Label>
        <Input id="range-from" type="date" className="h-8" value={from} max={to} onChange={e => e.target.value && onChange(e.target.value, to)} />
      </div>
      <div>
        <Label htmlFor="range-to" className="text-xs">
          To
        </Label>
        <Input id="range-to" type="date" className="h-8" value={to} min={from} max={ymd(dayjs())} onChange={e => e.target.value && onChange(from, e.target.value)} />
      </div>
    </div>
  );
}

/** Summary, trend, per-dimension breakdowns and failures for one filter set. Used by the Deliverability page and the customer detail tab. */
export function DeliverabilityPanel({
  filters,
  dimensions = ['ip', 'pool', 'domain', 'project', 'provider'],
}: {
  filters?: Pick<DeliverabilityQuery, 'projectId' | 'domain' | 'ip' | 'pool' | 'provider'>;
  dimensions?: Exclude<DeliverabilityDimension, 'global'>[];
}) {
  const [range, setRange] = useState({from: ymd(dayjs().subtract(6, 'day')), to: ymd(dayjs())});
  const query: DeliverabilityQuery = {...range, ...filters};
  const summary = useApi<DeliverabilitySummary>('/admin/deliverability/summary', query);
  const series = useApi<DeliverabilitySeries>('/admin/deliverability/series', {...query, dimension: filters?.projectId ? 'project' : 'global', key: filters?.projectId});

  const labels: Record<string, {tab: string; col: string; meta?: string[]}> = {
    ip: {tab: 'By IP', col: 'IP', meta: ['pool']},
    pool: {tab: 'By pool', col: 'Pool'},
    domain: {tab: 'By sending domain', col: 'Domain', meta: ['project']},
    project: {tab: 'By customer', col: 'Customer'},
    provider: {tab: 'By provider', col: 'Provider'},
  };

  return (
    <div className="space-y-6">
      <RangePicker from={range.from} to={range.to} onChange={(from, to) => setRange({from, to})} />
      <DataState isLoading={summary.isLoading} error={summary.error}>
        {summary.data && (
          <>
            <StatsStrip stats={summary.data.totals} />
            {summary.data.refreshedAt && <p className="text-xs text-neutral-500">Rollup refreshed {dateTime(summary.data.refreshedAt)}. Mailbox simulator mail is excluded.</p>}
          </>
        )}
      </DataState>
      <DataState isLoading={series.isLoading} error={series.error}>
        <TrendChart title="Outcomes per day" points={series.data?.points ?? summary.data?.series ?? []} />
      </DataState>
      <Tabs defaultValue="failures">
        <TabsList className="flex-wrap">
          {dimensions.map(d => (
            <TabsTrigger key={d} value={d}>
              {labels[d]!.tab}
            </TabsTrigger>
          ))}
          {!filters?.projectId && <TabsTrigger value="matrix">Provider matrix</TabsTrigger>}
          <TabsTrigger value="failures">Failures</TabsTrigger>
        </TabsList>
        {dimensions.map(d => (
          <TabsContent key={d} value={d} className="mt-4">
            <Groups dimension={d} query={query} label={labels[d]!.col} metaKeys={labels[d]!.meta} />
          </TabsContent>
        ))}
        {!filters?.projectId && (
          <TabsContent value="matrix" className="mt-4">
            <ProviderMatrix from={range.from} to={range.to} />
          </TabsContent>
        )}
        <TabsContent value="failures" className="mt-4">
          <Failures query={query} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
