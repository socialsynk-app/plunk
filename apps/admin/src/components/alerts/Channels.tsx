import {Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminAlertChannel} from '@plunk/types';
import {useState} from 'react';
import {toast} from 'sonner';

import {DataState} from '../ui';
import {api} from '../../lib/api';
import {useApi} from '../../lib/hooks';
import {asList} from '../../lib/monitoring';

const HINT: Record<AdminAlertChannel['type'], string> = {
  SLACK: 'Slack incoming webhook URL',
  DISCORD: 'Discord webhook URL',
  EMAIL: 'Email address',
  WEBHOOK: 'HTTPS URL that receives a JSON POST',
};

export function ChannelsTab() {
  const {data, error, isLoading, mutate} = useApi<AdminAlertChannel[] | {items: AdminAlertChannel[]}>('/admin/alerts/channels');
  const list = asList(data);
  const [form, setForm] = useState<{type: AdminAlertChannel['type']; name: string; target: string}>({type: 'SLACK', name: '', target: ''});
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast.success(ok);
      void mutate();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const add = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    await run(async () => {
      await api.post('/admin/alerts/channels', {...form, enabled: true});
      setForm({...form, name: '', target: ''});
    }, 'Channel added');
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <form onSubmit={e => void add(e)} className="grid items-end gap-3 rounded-lg border border-neutral-200 bg-white p-4 sm:grid-cols-[10rem_12rem_1fr_auto]">
        <div>
          <Label htmlFor="c-type">Type</Label>
          <Select value={form.type} onValueChange={v => setForm({...form, type: v as AdminAlertChannel['type']})}>
            <SelectTrigger id="c-type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="SLACK">Slack</SelectItem>
              <SelectItem value="DISCORD">Discord</SelectItem>
              <SelectItem value="EMAIL">Email</SelectItem>
              <SelectItem value="WEBHOOK">Webhook</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="c-name">Name</Label>
          <Input id="c-name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} placeholder="#deliverability" />
        </div>
        <div>
          <Label htmlFor="c-target">{HINT[form.type]}</Label>
          <Input id="c-target" type={form.type === 'EMAIL' ? 'email' : 'url'} autoComplete="off" value={form.target} onChange={e => setForm({...form, target: e.target.value})} />
        </div>
        <Button type="submit" disabled={busy || !form.name.trim() || form.target.trim().length < 3}>Add channel</Button>
      </form>
      <p className="text-xs text-neutral-500">The full address is stored on the server and never shown again; only a masked form appears below.</p>
      <DataState isLoading={isLoading} error={error} empty={list.length === 0} emptyTitle="No channels yet. Alerts still appear in this portal.">
        <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>On</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Target</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map(c => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Switch checked={c.enabled} aria-label={`${c.enabled ? 'Disable' : 'Enable'} ${c.name}`} onCheckedChange={v => void run(() => api.patch(`/admin/alerts/channels/${c.id}`, {enabled: v}))} />
                  </TableCell>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell>{c.type.charAt(0) + c.type.slice(1).toLowerCase()}</TableCell>
                  <TableCell className="font-mono text-xs">{c.targetMasked}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button size="sm" variant="outline" onClick={() => void run(() => api.post(`/admin/alerts/channels/${c.id}/test`), 'Test message sent')}>
                      Send test<span className="sr-only"> to {c.name}</span>
                    </Button>{' '}
                    <Button
                      size="sm"
                      variant="destructiveGhost"
                      onClick={() => window.confirm(`Delete channel "${c.name}"?`) && void run(() => api.delete(`/admin/alerts/channels/${c.id}`), 'Channel deleted')}
                    >
                      Delete<span className="sr-only"> {c.name}</span>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DataState>
    </div>
  );
}
