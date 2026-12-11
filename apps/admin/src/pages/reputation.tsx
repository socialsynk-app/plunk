import {Alert, AlertDescription, Badge, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea} from '@plunk/ui';
import type {AdminReputationRow, AdminReputationTable, DeliverabilityStats} from '@plunk/types';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import Link from 'next/link';
import {Fragment, useState} from 'react';
import {toast} from 'sonner';

import {Sparkline} from '../components/Sparkline';
import {DataState, HealthBadge, PageHeader} from '../components/ui';
import {api} from '../lib/api';
import {dateOnly, pct, ymd} from '../lib/format';
import {useApi} from '../lib/hooks';

dayjs.extend(relativeTime);

const COLS = ['gmail', 'yahoo', 'microsoft', 'apple'] as const;

function ProviderCell({s}: {s?: DeliverabilityStats}) {
  if (!s || s.rates.final === 0) return <TableCell className="text-center text-neutral-400">—</TableCell>;
  return (
    <TableCell>
      <div className="flex flex-col gap-1">
        <span className="tabular-nums">{pct(s.rates.deliveryRate, 1)}</span>
        <HealthBadge health={s.health} />
      </div>
    </TableCell>
  );
}

function ReadingDialog({row, onClose, onSaved}: {row: AdminReputationRow | null; onClose: () => void; onSaved: () => void}) {
  const [f, setF] = useState({source: 'postmaster', rating: '', spamRate: '', note: '', observedOn: ymd(dayjs())});
  const [busy, setBusy] = useState(false);
  if (!row) return null;
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/admin/deliverability/reputation', {
        subjectType: row.subjectType,
        subject: row.subject,
        source: f.source,
        rating: f.rating.trim() || undefined,
        spamRate: f.spamRate.trim() === '' ? undefined : Number(f.spamRate),
        note: f.note.trim() || undefined,
        observedOn: f.observedOn,
      });
      toast.success('Reading saved');
      onSaved();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add reading for {row.subject}</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-neutral-600">Copy what Google Postmaster Tools or Microsoft SNDS shows. These have no feed we can read, so they are entered by hand.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="rd-src">Source</Label>
            <Select value={f.source} onValueChange={v => setF({...f, source: v})}>
              <SelectTrigger id="rd-src"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="postmaster">Google Postmaster</SelectItem>
                <SelectItem value="snds">Microsoft SNDS</SelectItem>
                <SelectItem value="blocklist">Blocklist lookup</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="rd-date">Observed on</Label>
            <Input id="rd-date" type="date" max={ymd(dayjs())} value={f.observedOn} onChange={e => setF({...f, observedOn: e.target.value})} />
          </div>
          <div>
            <Label htmlFor="rd-rating">Rating (for example HIGH, LOW)</Label>
            <Input id="rd-rating" value={f.rating} onChange={e => setF({...f, rating: e.target.value})} />
          </div>
          <div>
            <Label htmlFor="rd-spam">Spam rate (%)</Label>
            <Input id="rd-spam" inputMode="decimal" value={f.spamRate} onChange={e => setF({...f, spamRate: e.target.value})} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="rd-note">Note</Label>
            <Textarea id="rd-note" value={f.note} onChange={e => setF({...f, note: e.target.value})} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !f.observedOn} onClick={() => void save()}>{busy ? 'Saving…' : 'Save reading'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ReputationPage() {
  const [type, setType] = useState<'ip' | 'domain'>('ip');
  const {data, error, isLoading, mutate} = useApi<AdminReputationTable>('/admin/reputation', {type}, {refreshInterval: 120_000});
  const [open, setOpen] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [adding, setAdding] = useState<AdminReputationRow | null>(null);

  const recheck = async (r: AdminReputationRow) => {
    setChecking(r.subject);
    try {
      await api.post('/admin/reputation/check', {subjectType: r.subjectType, subject: r.subject});
      toast.success(`Checked ${r.subject}`);
      await mutate();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setChecking(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Reputation"
        description="Delivery by mailbox provider, blocklist status and trend for every sending IP and domain."
        actions={
          <div role="group" aria-label="Subject type" className="flex gap-1">
            {(['ip', 'domain'] as const).map(t => (
              <Button key={t} size="sm" variant={type === t ? 'default' : 'outline'} aria-pressed={type === t} onClick={() => setType(t)}>
                {t === 'ip' ? 'IPs' : 'Domains'}
              </Button>
            ))}
          </div>
        }
      />
      <Alert className="mb-4">
        <AlertDescription>
          Provider columns are measured from our own delivery results. Google Postmaster and Microsoft SNDS readings are <strong>entered manually</strong> (use “Add reading”); they are not pulled automatically.
        </AlertDescription>
      </Alert>
      <DataState isLoading={isLoading} error={error} empty={data?.rows.length === 0} emptyTitle={`No ${type === 'ip' ? 'IPs' : 'domains'} to show`}>
        {data && (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{type === 'ip' ? 'IP' : 'Domain'}</TableHead>
                  <TableHead>{type === 'ip' ? 'Pool' : 'Customer'}</TableHead>
                  <TableHead>Gmail</TableHead>
                  <TableHead>Yahoo</TableHead>
                  <TableHead>Microsoft</TableHead>
                  <TableHead>Apple</TableHead>
                  <TableHead>Blocklists</TableHead>
                  <TableHead>7-day trend</TableHead>
                  <TableHead>Latest manual reading</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map(r => {
                  const b = r.blocklists;
                  const latest = r.notes[0];
                  const expanded = open === r.subject;
                  return (
                    <Fragment key={`${r.subjectType}:${r.subject}`}>
                      <TableRow>
                        <TableCell className="font-medium">{r.subject}</TableCell>
                        <TableCell className="text-sm">
                          {type === 'ip' ? r.pool ?? '—' : r.projectId ? <Link href={`/customers/${r.projectId}`} className="hover:underline">{r.projectName ?? r.projectId}</Link> : '—'}
                        </TableCell>
                        {COLS.map(c => (
                          <ProviderCell key={c} s={r.providers[c]} />
                        ))}
                        <TableCell className="text-sm">
                          {b.checked === 0 && b.errors === 0 ? (
                            <span className="text-neutral-500">Not checked yet</span>
                          ) : (
                            <button type="button" className="text-left underline decoration-dotted" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : r.subject)}>
                              {b.listed > 0 ? <Badge variant="destructive">{b.listed} listed</Badge> : <Badge variant="success">0 listed</Badge>}{' '}
                              <span className="text-xs text-neutral-600">of {b.checked} checked</span>
                              {b.errors > 0 && <span className="block text-xs text-amber-700">{b.errors} could not be checked</span>}
                            </button>
                          )}
                          <div className="text-xs text-neutral-500">{r.checkedAt ? `checked ${dayjs(r.checkedAt).fromNow()}` : ''}</div>
                        </TableCell>
                        <TableCell><Sparkline values={r.trend} label={r.subject} /></TableCell>
                        <TableCell className="text-xs">
                          {latest ? (
                            <>
                              <div className="font-medium capitalize">{latest.source}: {latest.rating ?? '—'}{latest.spamRate != null ? ` · spam ${latest.spamRate}%` : ''}</div>
                              <div className="text-neutral-500">{dateOnly(latest.observedOn)}</div>
                            </>
                          ) : (
                            <span className="text-neutral-500">None entered</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <Button size="sm" variant="outline" disabled={checking === r.subject} onClick={() => void recheck(r)}>
                            {checking === r.subject ? 'Checking…' : 'Re-check'}
                            <span className="sr-only"> {r.subject}</span>
                          </Button>{' '}
                          <Button size="sm" variant="outline" onClick={() => setAdding(r)}>
                            Add reading<span className="sr-only"> for {r.subject}</span>
                          </Button>
                        </TableCell>
                      </TableRow>
                      {expanded && (
                        <TableRow>
                          <TableCell colSpan={10} className="bg-neutral-50">
                            <ul className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2 lg:grid-cols-3">
                              {b.results.map(x => (
                                <li key={x.list}>
                                  <span className="font-mono">{x.list}</span>:{' '}
                                  {x.error ? <span className="text-amber-700">could not be checked ({x.error})</span> : x.listed ? <strong className="text-red-700">LISTED{x.response ? ` (${x.response})` : ''}</strong> : <span className="text-emerald-700">not listed</span>}
                                </li>
                              ))}
                            </ul>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </DataState>
      {data?.blocklistsCheckedAt && <p className="mt-3 text-xs text-neutral-500">Blocklists last checked {dayjs(data.blocklistsCheckedAt).fromNow()}.</p>}
      <ReadingDialog key={adding?.subject} row={adding} onClose={() => setAdding(null)} onSaved={() => void mutate()} />
    </>
  );
}
