import {Badge, Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminDomainRow} from '@plunk/types';
import Link from 'next/link';
import {useState} from 'react';
import {toast} from 'sonner';

import {api} from '../lib/api';
import {dateOnly, pct} from '../lib/format';
import {NoteDialog} from './NoteDialog';
import {HealthBadge} from './ui';

export function DomainsTable({rows, onChanged, showProject = true}: {rows: AdminDomainRow[]; onChanged: () => void; showProject?: boolean}) {
  const [target, setTarget] = useState<{row: AdminDomainRow; action: 'disable' | 'enable'} | null>(null);

  async function recheck(d: AdminDomainRow) {
    try {
      const r = await api.post<{verified: boolean}>(`/admin/domains/${d.id}/recheck`);
      toast.success(`${d.domain}: ${r.verified ? 'verified' : 'not verified yet'}`);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Domain</TableHead>
              {showProject && <TableHead>Project</TableHead>}
              <TableHead>Verification</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Hard bounce (7d)</TableHead>
              <TableHead className="text-right">Complaints (7d)</TableHead>
              <TableHead>Health</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(d => (
              <TableRow key={d.id}>
                <TableCell className="font-medium">{d.domain}</TableCell>
                {showProject && (
                  <TableCell>
                    <Link href={`/customers/${d.projectId}`} className="hover:underline">
                      {d.projectName}
                    </Link>
                  </TableCell>
                )}
                <TableCell>
                  <Badge variant={d.verified ? 'success' : 'warning'}>{d.verified ? 'Verified' : 'Not verified'}</Badge>
                </TableCell>
                <TableCell>
                  {d.disabled ? (
                    <Badge variant="destructive" title={d.disabledReason ?? undefined}>
                      Disabled
                    </Badge>
                  ) : (
                    <Badge variant="success">Active</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{pct(d.last7d.rates.hardBounceRate)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(d.last7d.rates.complaintRate)}</TableCell>
                <TableCell>
                  <HealthBadge health={d.last7d.health} />
                </TableCell>
                <TableCell className="whitespace-nowrap text-xs">{dateOnly(d.createdAt)}</TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Button size="sm" variant="ghost" onClick={() => void recheck(d)}>
                    Recheck
                  </Button>
                  <Button size="sm" variant={d.disabled ? 'outline' : 'destructiveGhost'} onClick={() => setTarget({row: d, action: d.disabled ? 'enable' : 'disable'})}>
                    {d.disabled ? 'Enable' : 'Disable'}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {target && (
        <NoteDialog
          open
          onOpenChange={o => !o && setTarget(null)}
          title={`${target.action === 'disable' ? 'Disable' : 'Enable'} ${target.row.domain}`}
          description={
            target.action === 'disable'
              ? 'Sending from this domain is blocked for the customer. Queued mail from it is not recalled.'
              : 'The customer can send from this domain again.'
          }
          confirmLabel={target.action === 'disable' ? 'Disable domain' : 'Enable domain'}
          destructive={target.action === 'disable'}
          onSubmit={async note => {
            await api.post(`/admin/domains/${target.row.id}/${target.action}`, {note});
            toast.success(`Domain ${target.action}d`);
            onChanged();
          }}
        />
      )}
    </>
  );
}
