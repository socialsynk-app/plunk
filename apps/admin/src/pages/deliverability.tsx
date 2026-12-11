import {Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import {AdminSchemas} from '@plunk/shared/admin-schemas';
import type {AdminReputationNote} from '@plunk/types';
import dayjs from 'dayjs';
import {useState, type FormEvent} from 'react';
import {toast} from 'sonner';

import {DeliverabilityPanel} from '../components/DeliverabilityViews';
import {DataState, PageHeader, Section} from '../components/ui';
import {api} from '../lib/api';
import {dateOnly, ymd} from '../lib/format';
import {useApi} from '../lib/hooks';

function ReputationNotes() {
  const {data, error, isLoading, mutate} = useApi<AdminReputationNote[]>('/admin/deliverability/reputation');
  const [form, setForm] = useState({subjectType: 'domain', subject: '', source: 'postmaster', rating: '', spamRate: '', note: '', observedOn: ymd(dayjs())});
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    const parsed = AdminSchemas.reputationNote.safeParse({
      subjectType: form.subjectType,
      subject: form.subject,
      source: form.source,
      rating: form.rating || undefined,
      spamRate: form.spamRate === '' ? undefined : Number(form.spamRate),
      note: form.note || undefined,
      observedOn: form.observedOn,
    });
    if (!parsed.success) return toast.error(parsed.error.issues[0]?.message ?? 'Invalid note');
    setBusy(true);
    try {
      await api.post('/admin/deliverability/reputation', parsed.data);
      setForm(f => ({...f, subject: '', rating: '', spamRate: '', note: ''}));
      void mutate();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(n: AdminReputationNote) {
    if (!window.confirm(`Delete this note for ${n.subject}?`)) return;
    try {
      await api.delete(`/admin/deliverability/reputation/${n.id}`);
      void mutate();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <Section title="Reputation notes">
      <p className="mb-3 text-sm text-neutral-500">
        Readings copied by hand from Google Postmaster Tools, Microsoft SNDS or a blocklist lookup. These have no usable API for a new sender.
      </p>
      <form onSubmit={add} className="mb-4 grid grid-cols-2 items-end gap-3 md:grid-cols-4 xl:grid-cols-8">
        <div>
          <Label className="text-xs" htmlFor="rn-type">Type</Label>
          <Select value={form.subjectType} onValueChange={v => setForm(f => ({...f, subjectType: v}))}>
            <SelectTrigger id="rn-type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="domain">Domain</SelectItem>
              <SelectItem value="ip">IP</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs" htmlFor="rn-subject">Domain or IP</Label>
          <Input id="rn-subject" value={form.subject} onChange={e => setForm(f => ({...f, subject: e.target.value}))} />
        </div>
        <div>
          <Label className="text-xs" htmlFor="rn-source">Source</Label>
          <Select value={form.source} onValueChange={v => setForm(f => ({...f, source: v}))}>
            <SelectTrigger id="rn-source"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="postmaster">Postmaster Tools</SelectItem>
              <SelectItem value="snds">Microsoft SNDS</SelectItem>
              <SelectItem value="blocklist">Blocklist</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs" htmlFor="rn-rating">Rating</Label>
          <Input id="rn-rating" placeholder="HIGH, LISTED…" value={form.rating} onChange={e => setForm(f => ({...f, rating: e.target.value}))} />
        </div>
        <div>
          <Label className="text-xs" htmlFor="rn-spam">Spam rate %</Label>
          <Input id="rn-spam" inputMode="decimal" value={form.spamRate} onChange={e => setForm(f => ({...f, spamRate: e.target.value}))} />
        </div>
        <div>
          <Label className="text-xs" htmlFor="rn-date">Observed</Label>
          <Input id="rn-date" type="date" value={form.observedOn} onChange={e => setForm(f => ({...f, observedOn: e.target.value}))} />
        </div>
        <div>
          <Label className="text-xs" htmlFor="rn-note">Note</Label>
          <Input id="rn-note" value={form.note} onChange={e => setForm(f => ({...f, note: e.target.value}))} />
        </div>
        <Button type="submit" disabled={busy || !form.subject.trim()}>Add note</Button>
      </form>
      <DataState isLoading={isLoading} error={error} empty={data?.length === 0} emptyTitle="No notes yet">
        <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Observed</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Rating</TableHead>
                <TableHead className="text-right">Spam rate</TableHead>
                <TableHead>Note</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data?.map(n => (
                <TableRow key={n.id}>
                  <TableCell className="text-xs">{dateOnly(n.observedOn)}</TableCell>
                  <TableCell>
                    {n.subject} <span className="text-xs text-neutral-500">({n.subjectType})</span>
                  </TableCell>
                  <TableCell className="capitalize">{n.source}</TableCell>
                  <TableCell>{n.rating ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{n.spamRate === null ? '—' : `${n.spamRate}%`}</TableCell>
                  <TableCell className="max-w-xs truncate text-xs">{n.note ?? '—'}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="destructiveGhost" onClick={() => void remove(n)}>Delete</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DataState>
    </Section>
  );
}

export default function DeliverabilityPage() {
  return (
    <>
      <PageHeader
        title="Deliverability"
        description="Sends, deliveries, bounces and complaints across the platform, by IP, pool, sending domain, customer and receiving provider."
      />
      <DeliverabilityPanel />
      <div className="mt-10">
        <ReputationNotes />
      </div>
    </>
  );
}
