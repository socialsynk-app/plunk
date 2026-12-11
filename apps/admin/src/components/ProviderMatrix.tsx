import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminProviderMatrix, DeliverabilityStats} from '@plunk/types';
import Link from 'next/link';
import {useState} from 'react';

import {pct, num} from '../lib/format';
import {useApi} from '../lib/hooks';
import {HEALTH_RANK, PROVIDER_LABEL} from '../lib/monitoring';
import {DataState, HealthBadge} from './ui';

const TONE = {ok: 'bg-emerald-50', warn: 'bg-amber-50', critical: 'bg-red-50', unknown: 'bg-neutral-50'} as const;

function Cell({s}: {s?: DeliverabilityStats}) {
  if (!s || s.rates.final + s.counts.softBounces === 0) return <TableCell className="text-center text-neutral-400">—</TableCell>;
  return (
    <TableCell className={TONE[s.health]}>
      <div className="flex flex-col gap-1">
        <span className="tabular-nums font-medium">{pct(s.rates.deliveryRate, 1)}</span>
        <HealthBadge health={s.health} />
        <span className="text-xs text-neutral-500">{num(s.rates.final)} final</span>
      </div>
    </TableCell>
  );
}

/** Rows (customers or sending domains) by mailbox provider group; colour and text both show health. */
export function ProviderMatrix({from, to}: {from: string; to: string}) {
  const [rowDimension, setRow] = useState<'project' | 'domain'>('project');
  const {data, error, isLoading} = useApi<AdminProviderMatrix>('/admin/deliverability/matrix', {rowDimension, from, to});
  const rows = [...(data?.rows ?? [])].sort((a, b) => HEALTH_RANK[a.overall.health] - HEALTH_RANK[b.overall.health] || b.overall.rates.final - a.overall.rates.final);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">
        <span id="matrix-rows">Rows</span>
        <Select value={rowDimension} onValueChange={v => setRow(v as 'project' | 'domain')}>
          <SelectTrigger className="h-8 w-48" aria-labelledby="matrix-rows">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="project">Customers</SelectItem>
            <SelectItem value="domain">Sending domains</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-xs text-neutral-500">Each cell: delivery rate to that provider group, with its health.</span>
      </div>
      <DataState isLoading={isLoading} error={error} empty={rows.length === 0} emptyTitle="No sends in this range">
        {data && (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{rowDimension === 'project' ? 'Customer' : 'Domain'}</TableHead>
                  <TableHead>Overall</TableHead>
                  {data.columns.map(c => (
                    <TableHead key={c}>{PROVIDER_LABEL[c]}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(r => (
                  <TableRow key={r.key}>
                    <TableCell className="font-medium">{rowDimension === 'project' ? <Link href={`/customers/${r.key}`} className="hover:underline">{r.label}</Link> : r.label}</TableCell>
                    <Cell s={r.overall} />
                    {data.columns.map(c => (
                      <Cell key={c} s={r.cells[c]} />
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DataState>
    </div>
  );
}
