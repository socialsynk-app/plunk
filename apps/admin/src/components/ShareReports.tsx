import {Badge, Button, Input, Label} from '@plunk/ui';
import type {AdminSharedReport} from '@plunk/types';
import {useState} from 'react';
import {toast} from 'sonner';

import {DataState} from './ui';
import {api} from '../lib/api';
import {dateTime} from '../lib/format';
import {asList} from '../lib/monitoring';
import {useApi} from '../lib/hooks';

/** Read-only links a customer can open without signing in. Each shows one project's delivery. */
export function ShareReports({projectId, projectName}: {projectId: string; projectName: string}) {
  const {data, error, isLoading, mutate} = useApi<AdminSharedReport[] | {rows: AdminSharedReport[]}>('/admin/reports', {projectId});
  const list = asList(data);
  const [name, setName] = useState(`${projectName} delivery report`);
  const [days, setDays] = useState('7');
  const [expires, setExpires] = useState('');
  const [busy, setBusy] = useState(false);

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy. Select the link and copy it by hand.');
    }
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post<AdminSharedReport>('/admin/reports', {
        projectId,
        name: name.trim(),
        days: Number(days),
        expiresInDays: expires.trim() === '' ? undefined : Number(expires),
      });
      await mutate();
      await copy(r.url);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (r: AdminSharedReport) => {
    if (!window.confirm(`Revoke "${r.name}"? The link stops working immediately.`)) return;
    try {
      await api.delete(`/admin/reports/${r.id}`);
      toast.success('Link revoked');
      await mutate();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-3">
      <form onSubmit={e => void create(e)} className="grid items-end gap-3 rounded-lg border border-neutral-200 bg-white p-4 sm:grid-cols-[1fr_7rem_9rem_auto]">
        <div>
          <Label htmlFor="sr-name">Report name</Label>
          <Input id="sr-name" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="sr-days">Days covered</Label>
          <Input id="sr-days" type="number" min={1} max={90} value={days} onChange={e => setDays(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="sr-exp">Expires after (days)</Label>
          <Input id="sr-exp" type="number" min={1} max={365} placeholder="Never" value={expires} onChange={e => setExpires(e.target.value)} />
        </div>
        <Button type="submit" disabled={busy || !name.trim() || !(Number(days) >= 1)}>{busy ? 'Creating…' : 'Create link'}</Button>
      </form>
      <DataState isLoading={isLoading} error={error} empty={list.length === 0} emptyTitle="No shared reports yet">
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-white">
          {list.map(r => {
            const dead = !!r.revokedAt || (!!r.expiresAt && new Date(r.expiresAt) < new Date());
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {r.name} {r.revokedAt ? <Badge variant="destructive">Revoked</Badge> : dead ? <Badge variant="neutral">Expired</Badge> : <Badge variant="success">Live</Badge>}
                  </div>
                  <div className="truncate font-mono text-xs text-neutral-600" title={r.url}>{r.url}</div>
                  <div className="text-xs text-neutral-500">
                    {r.days} days · {r.views} view{r.views === 1 ? '' : 's'}{r.lastViewedAt ? ` · last ${dateTime(r.lastViewedAt)}` : ''}{r.expiresAt ? ` · expires ${dateTime(r.expiresAt)}` : ''}
                  </div>
                </div>
                {!dead && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => void copy(r.url)}>Copy link<span className="sr-only"> for {r.name}</span></Button>
                    <Button size="sm" variant="destructiveGhost" onClick={() => void revoke(r)}>Revoke<span className="sr-only"> {r.name}</span></Button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </DataState>
    </div>
  );
}
