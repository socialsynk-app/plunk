import {Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminProjectRow} from '@plunk/types';
import Link from 'next/link';

import {dateOnly, num, pct} from '../lib/format';
import {HealthBadge, StatusBadge} from './ui';

export function ProjectsTable({rows}: {rows: AdminProjectRow[]}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Project</TableHead>
            <TableHead>Owner</TableHead>
            <TableHead>Plan</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Domains</TableHead>
            <TableHead className="text-right">Emails this month</TableHead>
            <TableHead className="text-right">Hard bounce (7d)</TableHead>
            <TableHead className="text-right">Complaints (7d)</TableHead>
            <TableHead>Health</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(p => (
            <TableRow key={p.id}>
              <TableCell>
                <Link href={`/customers/${p.id}`} className="font-medium text-neutral-900 hover:underline">
                  {p.name}
                </Link>
              </TableCell>
              <TableCell className="text-xs text-neutral-600">{p.owner?.email ?? '—'}</TableCell>
              <TableCell>
                <Badge variant={p.plan === 'PAID' ? 'default' : 'neutral'}>{p.plan === 'PAID' ? 'Paid' : 'Free'}</Badge>
              </TableCell>
              <TableCell>
                <StatusBadge disabled={p.disabled} reason={p.disabledReason} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {p.verifiedDomainCount}/{p.domainCount}
              </TableCell>
              <TableCell className="text-right tabular-nums">{num(p.emailsThisMonth)}</TableCell>
              <TableCell className="text-right tabular-nums">{pct(p.last7d.rates.hardBounceRate)}</TableCell>
              <TableCell className="text-right tabular-nums">{pct(p.last7d.rates.complaintRate)}</TableCell>
              <TableCell>
                <HealthBadge health={p.last7d.health} />
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">{dateOnly(p.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
