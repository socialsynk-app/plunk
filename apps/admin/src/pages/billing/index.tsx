import {Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminBillingSummary, AdminInvoice, AdminInvoiceGenerateResult} from '@plunk/types';
import dayjs from 'dayjs';
import Link from 'next/link';
import {useState} from 'react';
import {toast} from 'sonner';

import {InvoiceBadge} from '../../components/InvoiceBadge';
import {DataState, LoadMore, PageHeader, Section, Stat} from '../../components/ui';
import {api} from '../../lib/api';
import {dateOnly, money, num} from '../../lib/format';
import {useApi, useCursorList} from '../../lib/hooks';

export default function BillingPage() {
  const summary = useApi<AdminBillingSummary>('/admin/billing/summary');
  const [status, setStatus] = useState('all');
  const [month, setMonth] = useState('');
  const list = useCursorList<AdminInvoice>('/admin/invoices', {status: status === 'all' ? undefined : status, month: month || undefined, limit: 50});
  const [genMonth, setGenMonth] = useState(dayjs().subtract(1, 'month').format('YYYY-MM'));
  const [busy, setBusy] = useState(false);
  const s = summary.data;

  async function generate() {
    if (!window.confirm(`Generate draft invoices for ${genMonth} for every paid project that has none?`)) return;
    setBusy(true);
    try {
      const r = await api.post<AdminInvoiceGenerateResult>('/admin/invoices/generate', {month: genMonth});
      toast.success(`${r.created.length} draft(s) created, ${r.skipped.length} skipped`);
      if (r.skipped.length) toast.message(r.skipped.map(x => `${x.projectName}: ${x.reason}`).join('\n'));
      void list.reload();
      void summary.mutate();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Billing" description="Manual invoicing: generate drafts for a month, review, send, mark paid." />
      <DataState isLoading={summary.isLoading} error={summary.error}>
        {s && (
          <>
            {s.billingMode !== 'manual' && (
              <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Billing mode is “{s.billingMode}”. Manual invoices only apply when BILLING_MODE=manual.
              </p>
            )}
            <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
              <Stat label={`Collected ${s.month}`} value={money(s.collectedCents, s.currency)} />
              <Stat label="Outstanding" value={money(s.outstandingCents, s.currency)} />
              <Stat label="Drafts" value={num(s.draftCount)} />
              <Stat label="Sent, unpaid" value={num(s.sentCount)} />
              <Stat label="Paid projects" value={num(s.paidProjects)} hint={`${money(s.pricePer1000Cents, s.currency)} per 1,000 emails`} />
            </div>
          </>
        )}
      </DataState>

      <Section title="Generate drafts">
        <div className="flex items-end gap-2">
          <div>
            <Label htmlFor="gen-month" className="text-xs">Month</Label>
            <Input id="gen-month" type="month" value={genMonth} max={dayjs().format('YYYY-MM')} onChange={e => setGenMonth(e.target.value)} className="w-44" />
          </div>
          <Button onClick={() => void generate()} disabled={busy || !/^\d{4}-\d{2}$/.test(genMonth)}>
            {busy ? 'Generating…' : 'Generate drafts'}
          </Button>
        </div>
      </Section>

      <Section
        title="Invoices"
        actions={
          <div className="flex items-center gap-2">
            <Input type="month" aria-label="Filter by month" value={month} onChange={e => setMonth(e.target.value)} className="h-8 w-40" />
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-8 w-36" aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="DRAFT">Draft</SelectItem>
                <SelectItem value="SENT">Sent</SelectItem>
                <SelectItem value="PAID">Paid</SelectItem>
                <SelectItem value="VOID">Void</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
      >
        <DataState isLoading={list.isLoading} error={list.error} empty={list.items.length === 0} emptyTitle="No invoices">
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Project</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Due</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.items.map(i => (
                  <TableRow key={i.id}>
                    <TableCell>
                      <Link href={`/billing/${i.id}`} className="font-medium hover:underline">
                        {i.number}
                      </Link>
                    </TableCell>
                    <TableCell>{i.projectName}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{dayjs(i.periodStart).format('MMM YYYY')}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(i.totalCents, i.currency)}</TableCell>
                    <TableCell>
                      <InvoiceBadge invoice={i} />
                    </TableCell>
                    <TableCell className="text-xs">{dateOnly(i.dueAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <LoadMore hasMore={list.hasMore} loading={list.isLoadingMore} onClick={() => void list.loadMore()} />
        </DataState>
      </Section>

      {s && s.overdue.length > 0 && (
        <Section title="Overdue">
          <ul className="space-y-1 text-sm">
            {s.overdue.map(i => (
              <li key={i.id}>
                <Link href={`/billing/${i.id}`} className="hover:underline">
                  {i.number}
                </Link>{' '}
                · {i.projectName} · {money(i.totalCents, i.currency)} · due {dateOnly(i.dueAt)}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
