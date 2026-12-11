import {Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminAuditEntry} from '@plunk/types';
import Link from 'next/link';

import {dateTime} from '../lib/format';

const short = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = JSON.stringify(v);
  return s.length > 90 ? `${s.slice(0, 90)}…` : s;
};

export function AuditList({rows}: {rows: AdminAuditEntry[]}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Actor</TableHead>
            <TableHead>Action</TableHead>
            <TableHead>Target</TableHead>
            <TableHead>Reason</TableHead>
            <TableHead>Change</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(a => (
            <TableRow key={a.id}>
              <TableCell className="whitespace-nowrap text-xs">{dateTime(a.createdAt)}</TableCell>
              <TableCell className="text-xs">{a.actorType === 'SYSTEM' ? <Badge variant="neutral">System</Badge> : a.actorEmail}</TableCell>
              <TableCell className="font-mono text-xs">{a.action}</TableCell>
              <TableCell className="text-xs">
                {a.projectId ? (
                  <Link href={`/customers/${a.projectId}`} className="hover:underline">
                    {a.targetType}
                  </Link>
                ) : (
                  a.targetType
                )}
                {a.targetId && <span className="ml-1 text-neutral-400">{a.targetId.slice(0, 8)}</span>}
              </TableCell>
              <TableCell className="max-w-xs text-xs text-neutral-700">{a.reason ?? '—'}</TableCell>
              <TableCell className="max-w-sm truncate font-mono text-[11px] text-neutral-500" title={`${short(a.before)} → ${short(a.after)}`}>
                {a.before || a.after ? `${short(a.before)} → ${short(a.after)}` : '—'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
