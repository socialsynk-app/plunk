import {Badge, Button, Input, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminMtaIp, AdminMtaState} from '@plunk/types';
import {useState} from 'react';
import {toast} from 'sonner';

import {NoteDialog} from '../components/NoteDialog';
import {DataState, PageHeader, Section} from '../components/ui';
import {api} from '../lib/api';
import {dateTime, num} from '../lib/format';
import {useApi} from '../lib/hooks';

export default function MtaPage() {
  const {data, error, isLoading, mutate} = useApi<AdminMtaState>('/admin/mta/state', undefined, {refreshInterval: 30_000});
  const [target, setTarget] = useState<{ip: AdminMtaIp; action: 'suspend' | 'resume'} | null>(null);
  const [minutes, setMinutes] = useState('');

  return (
    <>
      <PageHeader title="Mail server" description="Live state from the mail server's control endpoint, over the private network." />
      <DataState isLoading={isLoading} error={error}>
        {data && !data.reachable && (
          <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            Mail server unreachable{data.error ? `: ${data.error}` : ''}. Check MTA_CONTROL_URL and that the control service is running.
          </p>
        )}
        {data && data.reachable && (
          <>
            <Section title="IP addresses">
              <DataState empty={data.ips.length === 0} emptyTitle="No IPs reported">
                <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Stream</TableHead>
                        <TableHead>Pool</TableHead>
                        <TableHead>Address</TableHead>
                        <TableHead>EHLO</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Warm-up day</TableHead>
                        <TableHead className="text-right">Sent today / cap</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.ips.map(ip => (
                        <TableRow key={ip.name}>
                          <TableCell className="font-medium">{ip.name}</TableCell>
                          <TableCell>{ip.stream ?? '—'}</TableCell>
                          <TableCell>{ip.pool ?? '—'}</TableCell>
                          <TableCell className="font-mono text-xs">{ip.address ?? '—'}</TableCell>
                          <TableCell className="text-xs">{ip.ehlo ?? '—'}</TableCell>
                          <TableCell>{ip.suspended ? <Badge variant="destructive">Suspended</Badge> : <Badge variant="success">{ip.status ?? 'Active'}</Badge>}</TableCell>
                          <TableCell className="text-right tabular-nums">{ip.warmupDay ?? '—'}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {num(ip.sentToday)} / {num(ip.dailyCap)}
                          </TableCell>
                          <TableCell className="text-right">
                            {ip.suspended ? (
                              <Button size="sm" variant="outline" onClick={() => setTarget({ip, action: 'resume'})}>Resume</Button>
                            ) : (
                              <Button size="sm" variant="destructiveGhost" onClick={() => setTarget({ip, action: 'suspend'})}>Suspend</Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </DataState>
            </Section>
            <Section title="Suspensions">
              <DataState empty={data.suspensions.length === 0} emptyTitle="No active suspensions">
                <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Scope</TableHead>
                        <TableHead>Reason</TableHead>
                        <TableHead>Expires</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.suspensions.map(s => (
                        <TableRow key={s.id}>
                          <TableCell className="font-mono text-xs">{s.scope}</TableCell>
                          <TableCell>{s.reason}</TableCell>
                          <TableCell className="text-xs">{s.expires ? dateTime(s.expires) : 'No expiry'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </DataState>
            </Section>
            <Section title="Queues by provider">
              <DataState empty={data.queues.length === 0} emptyTitle="Queues are empty">
                <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Provider</TableHead>
                        <TableHead className="text-right">Queued</TableHead>
                        <TableHead className="text-right">Deferred</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.queues.map(q => (
                        <TableRow key={q.provider}>
                          <TableCell>{q.provider}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(q.queued)}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(q.deferred)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </DataState>
            </Section>
          </>
        )}
      </DataState>
      {target && (
        <NoteDialog
          open
          onOpenChange={o => !o && setTarget(null)}
          title={`${target.action === 'suspend' ? 'Suspend' : 'Resume'} ${target.ip.name}`}
          description={target.action === 'suspend' ? 'Mail stops leaving from this IP until resumed or the duration ends.' : 'Mail may leave from this IP again.'}
          confirmLabel={target.action === 'suspend' ? 'Suspend IP' : 'Resume IP'}
          destructive={target.action === 'suspend'}
          extraValid={minutes === '' || (Number.isInteger(Number(minutes)) && Number(minutes) >= 1 && Number(minutes) <= 10080)}
          onSubmit={async note => {
            const body = target.action === 'suspend' ? {note, durationMinutes: minutes === '' ? undefined : Number(minutes)} : {note};
            await api.post(`/admin/mta/ips/${encodeURIComponent(target.ip.name)}/${target.action}`, body);
            toast.success(`IP ${target.action === 'suspend' ? 'suspended' : 'resumed'}`);
            void mutate();
          }}
        >
          {target.action === 'suspend' && (
            <div className="space-y-1.5">
              <Label htmlFor="mins">Duration in minutes (optional, max 10080)</Label>
              <Input id="mins" inputMode="numeric" value={minutes} onChange={e => setMinutes(e.target.value)} placeholder="Until resumed" />
            </div>
          )}
        </NoteDialog>
      )}
    </>
  );
}
