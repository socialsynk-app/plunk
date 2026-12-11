import {Badge, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminAlertChannel, AdminAlertRule, AlertMetric, AlertScope, AlertSeverityKey, ProviderGroupKey} from '@plunk/types';
import {useState} from 'react';
import {toast} from 'sonner';

import {DataState} from '../ui';
import {api} from '../../lib/api';
import {useApi} from '../../lib/hooks';
import {METRIC_LABEL, PROVIDER_LABEL, PROVIDER_ORDER, asList} from '../../lib/monitoring';
import {SeverityBadge} from './Events';

type Draft = {
  id?: string;
  name: string;
  builtIn: boolean;
  scope: AlertScope;
  metric: AlertMetric;
  providerGroup: ProviderGroupKey | null;
  operator: 'gt' | 'lt';
  threshold: string;
  windowMinutes: string;
  minSample: string;
  severity: AlertSeverityKey;
  cooldownMinutes: string;
  channelIds: string[];
};

const blank: Draft = {
  name: '',
  builtIn: false,
  scope: 'project',
  metric: 'bounce_rate',
  providerGroup: null,
  operator: 'gt',
  threshold: '5',
  windowMinutes: '60',
  minSample: '50',
  severity: 'WARNING',
  cooldownMinutes: '60',
  channelIds: [],
};

const SCOPES: AlertScope[] = ['global', 'project', 'domain', 'ip', 'pool', 'provider'];

function RuleDialog({draft, setDraft, channels, onSaved}: {draft: Draft | null; setDraft: (d: Draft | null) => void; channels: AdminAlertChannel[]; onSaved: () => void}) {
  const [busy, setBusy] = useState(false);
  if (!draft) return null;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft({...draft, [k]: v});
  const isNew = !draft.id;
  const save = async () => {
    const num = (s: string) => Number(s);
    const common = {
      threshold: num(draft.threshold),
      windowMinutes: num(draft.windowMinutes),
      minSample: num(draft.minSample),
      severity: draft.severity,
      cooldownMinutes: num(draft.cooldownMinutes),
      channelIds: draft.channelIds,
    };
    if ([common.threshold, common.windowMinutes, common.minSample, common.cooldownMinutes].some(n => !Number.isFinite(n))) {
      toast.error('Threshold, window, minimum sample and cooldown must be numbers');
      return;
    }
    setBusy(true);
    try {
      if (isNew) {
        await api.post('/admin/alerts/rules', {...common, name: draft.name, scope: draft.scope, metric: draft.metric, operator: draft.operator, providerGroup: draft.providerGroup, enabled: true});
      } else {
        await api.patch(`/admin/alerts/rules/${draft.id}`, draft.builtIn ? common : {...common, name: draft.name});
      }
      toast.success('Rule saved');
      setDraft(null);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && setDraft(null)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isNew ? 'New alert rule' : `Edit rule`}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="r-name">Name</Label>
            <Input id="r-name" value={draft.name} disabled={draft.builtIn} onChange={e => set('name', e.target.value)} />
            {draft.builtIn && <p className="mt-1 text-xs text-neutral-500">Built-in rules can be tuned but not renamed or deleted.</p>}
          </div>
          {isNew && (
            <>
              <div>
                <Label htmlFor="r-scope">Applies to</Label>
                <Select value={draft.scope} onValueChange={v => set('scope', v as AlertScope)}>
                  <SelectTrigger id="r-scope"><SelectValue /></SelectTrigger>
                  <SelectContent>{SCOPES.map(s => <SelectItem key={s} value={s}>{s === 'project' ? 'each customer' : s === 'global' ? 'whole platform' : `each ${s}`}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="r-metric">Metric</Label>
                <Select value={draft.metric} onValueChange={v => set('metric', v as AlertMetric)}>
                  <SelectTrigger id="r-metric"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(METRIC_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="r-prov">Provider group</Label>
                <Select value={draft.providerGroup ?? 'any'} onValueChange={v => set('providerGroup', v === 'any' ? null : (v as ProviderGroupKey))}>
                  <SelectTrigger id="r-prov"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">All providers</SelectItem>
                    {PROVIDER_ORDER.map(p => <SelectItem key={p} value={p}>{PROVIDER_LABEL[p]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="r-op">Fires when value is</Label>
                <Select value={draft.operator} onValueChange={v => set('operator', v as 'gt' | 'lt')}>
                  <SelectTrigger id="r-op"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="gt">above threshold</SelectItem>
                    <SelectItem value="lt">below threshold</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
          {(
            [
              ['threshold', 'Threshold', 'r-th'],
              ['windowMinutes', 'Window (minutes)', 'r-win'],
              ['minSample', 'Minimum sample', 'r-min'],
              ['cooldownMinutes', 'Cooldown (minutes)', 'r-cd'],
            ] as const
          ).map(([k, label, id]) => (
            <div key={k}>
              <Label htmlFor={id}>{label}</Label>
              <Input id={id} inputMode="decimal" value={draft[k]} onChange={e => set(k, e.target.value)} />
            </div>
          ))}
          <div>
            <Label htmlFor="r-sev">Severity</Label>
            <Select value={draft.severity} onValueChange={v => set('severity', v as AlertSeverityKey)}>
              <SelectTrigger id="r-sev"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="WARNING">Warning</SelectItem>
                <SelectItem value="CRITICAL">Critical</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium">Send to channels</legend>
            {channels.length === 0 ? (
              <p className="text-xs text-neutral-500">No channels yet. Add one on the Channels tab. Alerts always appear in this portal.</p>
            ) : (
              <div className="mt-1 flex flex-wrap gap-3">
                {channels.map(c => (
                  <label key={c.id} className="flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={draft.channelIds.includes(c.id)}
                      onChange={e => set('channelIds', e.target.checked ? [...draft.channelIds, c.id] : draft.channelIds.filter(x => x !== c.id))}
                    />
                    {c.name} <span className="text-xs text-neutral-500">({c.type.toLowerCase()})</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
          <Button disabled={busy || draft.name.trim().length < 2} onClick={() => void save()}>{busy ? 'Saving…' : 'Save rule'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RulesTab() {
  const rules = useApi<AdminAlertRule[] | {items: AdminAlertRule[]}>('/admin/alerts/rules');
  const chans = useApi<AdminAlertChannel[] | {items: AdminAlertChannel[]}>('/admin/alerts/channels');
  const [draft, setDraft] = useState<Draft | null>(null);
  const list = asList(rules.data);
  const channels = asList(chans.data);

  const toggle = async (r: AdminAlertRule, enabled: boolean) => {
    try {
      await api.patch(`/admin/alerts/rules/${r.id}`, {enabled});
      void rules.mutate();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const remove = async (r: AdminAlertRule) => {
    if (!window.confirm(`Delete rule "${r.name}"?`)) return;
    try {
      await api.delete(`/admin/alerts/rules/${r.id}`);
      void rules.mutate();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const edit = (r: AdminAlertRule) =>
    setDraft({
      id: r.id, name: r.name, builtIn: r.builtIn, scope: r.scope, metric: r.metric, providerGroup: r.providerGroup, operator: r.operator,
      threshold: String(r.threshold), windowMinutes: String(r.windowMinutes), minSample: String(r.minSample), severity: r.severity,
      cooldownMinutes: String(r.cooldownMinutes), channelIds: r.channelIds,
    });

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setDraft(blank)}>Add custom rule</Button>
      </div>
      <DataState isLoading={rules.isLoading} error={rules.error} empty={list.length === 0} emptyTitle="No rules">
        <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>On</TableHead>
                <TableHead>Rule</TableHead>
                <TableHead>Condition</TableHead>
                <TableHead>Window / min sample</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Firing</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map(r => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Switch checked={r.enabled} onCheckedChange={v => void toggle(r, v)} aria-label={`${r.enabled ? 'Disable' : 'Enable'} ${r.name}`} />
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{r.name}</div>
                    <div className="text-xs text-neutral-500">{r.builtIn ? 'Built-in' : 'Custom'} · per {r.scope}{r.providerGroup ? ` · ${PROVIDER_LABEL[r.providerGroup]}` : ''}</div>
                  </TableCell>
                  <TableCell className="text-sm">
                    {METRIC_LABEL[r.metric] ?? r.metric} {r.operator === 'gt' ? '>' : '<'} {r.threshold}
                  </TableCell>
                  <TableCell className="text-sm">{r.windowMinutes} min / {r.minSample}</TableCell>
                  <TableCell><SeverityBadge severity={r.severity} /></TableCell>
                  <TableCell>{r.firing > 0 ? <Badge variant="destructive">{r.firing} firing</Badge> : <span className="text-xs text-neutral-500">none</span>}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button size="sm" variant="outline" onClick={() => edit(r)}>Edit<span className="sr-only"> {r.name}</span></Button>{' '}
                    {!r.builtIn && <Button size="sm" variant="destructiveGhost" onClick={() => void remove(r)}>Delete<span className="sr-only"> {r.name}</span></Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DataState>
      <RuleDialog draft={draft} setDraft={setDraft} channels={channels} onSaved={() => void rules.mutate()} />
    </div>
  );
}
