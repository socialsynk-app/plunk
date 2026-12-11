import {Badge, Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger} from '@plunk/ui';
import type {AdminAuditEntry, AdminProjectDetail} from '@plunk/types';
import Link from 'next/link';
import {useRouter} from 'next/router';
import {useState} from 'react';
import {toast} from 'sonner';

import {EventsList} from '../../components/alerts/Events';
import {ShareReports} from '../../components/ShareReports';
import {AuditList} from '../../components/AuditList';
import {DeliverabilityPanel} from '../../components/DeliverabilityViews';
import {DomainsTable} from '../../components/DomainsTable';
import {NoteDialog} from '../../components/NoteDialog';
import {DataState, LoadMore, PageHeader, Section, Stat, StatsStrip, StatusBadge} from '../../components/ui';
import {api} from '../../lib/api';
import {num} from '../../lib/format';
import {useApi, useCursorList} from '../../lib/hooks';

type Dialog = 'disable' | 'enable' | 'plan' | 'limits' | 'purge' | 'suppress' | null;
const REASONS = [
  ['MANUAL', 'Manual'],
  ['EMAIL_REPUTATION', 'Email reputation'],
  ['PHISHING_DETECTED', 'Phishing detected'],
  ['PAYMENT_FAILED', 'Payment failed'],
] as const;

function Timeline({projectId}: {projectId: string}) {
  const timeline = useCursorList<AdminAuditEntry>('/admin/audit', {projectId, limit: 50});
  return (
    <DataState isLoading={timeline.isLoading} error={timeline.error} empty={timeline.items.length === 0} emptyTitle="No recorded actions for this project">
      <AuditList rows={timeline.items} />
      <LoadMore hasMore={timeline.hasMore} loading={timeline.isLoadingMore} onClick={() => void timeline.loadMore()} />
    </DataState>
  );
}

export default function CustomerDetail() {
  const {query} = useRouter();
  const id = typeof query.id === 'string' ? query.id : null;
  const {data, error, isLoading, mutate} = useApi<AdminProjectDetail>(id ? `/admin/customers/${id}` : null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const [reason, setReason] = useState<(typeof REASONS)[number][0]>('MANUAL');
  const [plan, setPlan] = useState<'FREE' | 'PAID'>('PAID');
  const [limits, setLimits] = useState({workflows: '', campaigns: '', transactional: '', inbound: ''});
  const [suppressEmail, setSuppressEmail] = useState('');
  const [suppressOn, setSuppressOn] = useState<'suppress' | 'unsuppress'>('suppress');

  const base = `/admin/customers/${id}`;
  const done = (msg: string) => {
    toast.success(msg);
    void mutate();
  };
  const toLimit = (s: string) => (s.trim() === '' ? null : Math.max(0, Math.floor(Number(s))));

  const p = data?.project;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/customers" className="text-neutral-500 hover:underline">
          ← Customers
        </Link>
      </p>
      <DataState isLoading={isLoading} error={error}>
        {data && p && (
          <>
            <PageHeader
              title={p.name}
              description={`${p.owner?.email ?? 'No owner'} · created ${new Date(p.createdAt).toLocaleDateString()}`}
              actions={
                <>
                  <Badge variant={p.plan === 'PAID' ? 'default' : 'neutral'}>{p.plan === 'PAID' ? 'Paid' : 'Free'}</Badge>
                  <StatusBadge disabled={p.disabled} reason={p.disabledReason} />
                </>
              }
            />
            <div className="mb-6 flex flex-wrap gap-2">
              {p.disabled ? (
                <Button onClick={() => setDialog('enable')}>Enable project</Button>
              ) : (
                <Button variant="destructive" onClick={() => setDialog('disable')}>
                  Disable project
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => {
                  setPlan(p.plan === 'PAID' ? 'FREE' : 'PAID');
                  setDialog('plan');
                }}
              >
                Change plan
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  const l = data.usage.limits;
                  setLimits({workflows: l.workflows?.toString() ?? '', campaigns: l.campaigns?.toString() ?? '', transactional: l.transactional?.toString() ?? '', inbound: l.inbound?.toString() ?? ''});
                  setDialog('limits');
                }}
              >
                Edit limits
              </Button>
              <Button variant="outline" onClick={() => setDialog('purge')}>
                Purge queued mail
              </Button>
              <Button variant="outline" onClick={() => setDialog('suppress')}>
                Suppress an address
              </Button>
            </div>

            <Tabs defaultValue="overview">
              <TabsList>
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="deliverability">Deliverability</TabsTrigger>
                <TabsTrigger value="timeline">Timeline</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="mt-5">
                <Section title="Last 7 days">
                  <StatsStrip stats={data.rates.last7d} />
                </Section>
                <Section title="Usage this month">
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                    <Stat label="Total" value={num(data.usage.thisMonth.total)} hint={data.usage.freeLimit ? `Free limit ${num(data.usage.freeLimit)}` : 'Paid, no cap'} />
                    <Stat label="Transactional" value={num(data.usage.thisMonth.transactional)} />
                    <Stat label="Campaign" value={num(data.usage.thisMonth.campaign)} />
                    <Stat label="Workflow" value={num(data.usage.thisMonth.workflow)} />
                    <Stat label="Inbound" value={num(data.usage.thisMonth.inbound)} />
                  </div>
                  <p className="mt-2 text-xs text-neutral-500">
                    Per-project limits: workflows {data.usage.limits.workflows ?? '∞'}, campaigns {data.usage.limits.campaigns ?? '∞'}, transactional {data.usage.limits.transactional ?? '∞'}, inbound {data.usage.limits.inbound ?? '∞'}.
                    {data.hasSubscription && ' Has a Stripe subscription.'}
                  </p>
                </Section>
                <Section title="Domains">
                  <DataState empty={data.domains.length === 0} emptyTitle="No domains">
                    <DomainsTable rows={data.domains} showProject={false} onChanged={() => void mutate()} />
                  </DataState>
                </Section>
                <Section title="Members">
                  <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Email</TableHead>
                          <TableHead>Role</TableHead>
                          <TableHead>Verified</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.members.map(m => (
                          <TableRow key={m.userId}>
                            <TableCell>
                              {m.email} {m.isAdmin && <Badge variant="neutral">Admin</Badge>}
                            </TableCell>
                            <TableCell className="capitalize">{m.role.toLowerCase()}</TableCell>
                            <TableCell>{m.emailVerified ? 'Yes' : 'No'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </Section>
                <Section title="Alerts for this customer">
                  <EventsList projectId={p.id} defaultStatus="all" compact />
                </Section>
                <Section title="Share report">
                  <ShareReports projectId={p.id} projectName={p.name} />
                </Section>
              </TabsContent>

              <TabsContent value="deliverability" className="mt-5">
                <DeliverabilityPanel filters={{projectId: p.id}} dimensions={['ip', 'pool', 'domain', 'provider']} />
              </TabsContent>

              <TabsContent value="timeline" className="mt-5">
                <Timeline projectId={p.id} />
              </TabsContent>
            </Tabs>

            <NoteDialog
              open={dialog === 'disable'}
              onOpenChange={o => !o && setDialog(null)}
              title={`Disable ${p.name}`}
              description="Sending stops immediately and the project's queued mail is removed from the mail server."
              confirmLabel="Disable project"
              destructive
              onSubmit={async note => {
                await api.post(`${base}/disable`, {reason, note});
                done('Project disabled');
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="reason">Category</Label>
                <Select value={reason} onValueChange={v => setReason(v as typeof reason)}>
                  <SelectTrigger id="reason">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REASONS.map(([v, l]) => (
                      <SelectItem key={v} value={v}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </NoteDialog>

            <NoteDialog
              open={dialog === 'enable'}
              onOpenChange={o => !o && setDialog(null)}
              title={`Enable ${p.name}`}
              description="The project can send again."
              confirmLabel="Enable project"
              onSubmit={async note => {
                await api.post(`${base}/enable`, {note});
                done('Project enabled');
              }}
            />

            <NoteDialog
              open={dialog === 'plan'}
              onOpenChange={o => !o && setDialog(null)}
              title="Change plan"
              description={plan === 'PAID' ? 'Moves the project to the paid tier: no free-tier cap, and it is invoiced monthly.' : 'Moves the project back to the free tier (3,000 emails per month).'}
              confirmLabel={plan === 'PAID' ? 'Move to paid' : 'Move to free'}
              onSubmit={async note => {
                await api.post(`${base}/plan`, {plan, note});
                done('Plan updated');
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="plan">Plan</Label>
                <Select value={plan} onValueChange={v => setPlan(v as 'FREE' | 'PAID')}>
                  <SelectTrigger id="plan">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FREE">Free</SelectItem>
                    <SelectItem value="PAID">Paid</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </NoteDialog>

            <NoteDialog
              open={dialog === 'limits'}
              onOpenChange={o => !o && setDialog(null)}
              title="Edit limits"
              description="Monthly caps for this project. Leave a field empty for no cap."
              confirmLabel="Save limits"
              extraValid={Object.values(limits).every(v => v.trim() === '' || Number.isFinite(Number(v)))}
              onSubmit={async note => {
                await api.post(`${base}/limits`, {
                  workflows: toLimit(limits.workflows),
                  campaigns: toLimit(limits.campaigns),
                  transactional: toLimit(limits.transactional),
                  inbound: toLimit(limits.inbound),
                  note,
                });
                done('Limits saved');
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                {(['workflows', 'campaigns', 'transactional', 'inbound'] as const).map(k => (
                  <div key={k} className="space-y-1.5">
                    <Label htmlFor={`lim-${k}`} className="capitalize">
                      {k}
                    </Label>
                    <Input id={`lim-${k}`} inputMode="numeric" placeholder="No cap" value={limits[k]} onChange={e => setLimits(l => ({...l, [k]: e.target.value}))} />
                  </div>
                ))}
              </div>
            </NoteDialog>

            <NoteDialog
              open={dialog === 'purge'}
              onOpenChange={o => !o && setDialog(null)}
              title="Purge queued mail"
              description="Removes this project's queued and deferred mail from the mail server. Already delivered mail is unaffected."
              confirmLabel="Purge queue"
              destructive
              onSubmit={async note => {
                await api.post(`${base}/purge-queue`, {note});
                done('Queue purge requested');
              }}
            />

            <NoteDialog
              open={dialog === 'suppress'}
              onOpenChange={o => !o && setDialog(null)}
              title="Suppress or restore an address"
              description="Marks the contact as unsubscribed (or subscribed again) in this project."
              confirmLabel={suppressOn === 'suppress' ? 'Suppress' : 'Restore'}
              destructive={suppressOn === 'suppress'}
              extraValid={/^\S+@\S+\.\S+$/.test(suppressEmail)}
              onSubmit={async note => {
                await api.post(`${base}/suppress`, {email: suppressEmail.trim(), suppress: suppressOn === 'suppress', note});
                done('Contact updated');
              }}
            >
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="sup-email">Email address</Label>
                  <Input id="sup-email" type="email" value={suppressEmail} onChange={e => setSuppressEmail(e.target.value)} />
                </div>
                <Select value={suppressOn} onValueChange={v => setSuppressOn(v as typeof suppressOn)}>
                  <SelectTrigger aria-label="Action">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="suppress">Suppress (unsubscribe)</SelectItem>
                    <SelectItem value="unsuppress">Restore (resubscribe)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </NoteDialog>
          </>
        )}
      </DataState>
    </>
  );
}
