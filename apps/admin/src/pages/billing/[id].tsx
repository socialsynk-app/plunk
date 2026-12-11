import {Button, Input, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea} from '@plunk/ui';
import type {AdminInvoice, AdminInvoiceLine} from '@plunk/types';
import Link from 'next/link';
import {useRouter} from 'next/router';
import {useEffect, useState} from 'react';
import {toast} from 'sonner';

import {InvoiceBadge} from '../../components/InvoiceBadge';
import {NoteDialog} from '../../components/NoteDialog';
import {DataState, PageHeader, Section} from '../../components/ui';
import {api} from '../../lib/api';
import {dateOnly, dateTime, money} from '../../lib/format';
import {useApi} from '../../lib/hooks';

export default function InvoiceDetail() {
  const {query} = useRouter();
  const id = typeof query.id === 'string' ? query.id : null;
  const {data: inv, error, isLoading, mutate} = useApi<AdminInvoice>(id ? `/admin/invoices/${id}` : null);
  const [html, setHtml] = useState<string | null>(null);
  const [lines, setLines] = useState<AdminInvoiceLine[]>([]);
  const [tax, setTax] = useState('0');
  const [notes, setNotes] = useState('');
  const [dialog, setDialog] = useState<'pay' | 'void' | null>(null);
  const [paymentRef, setPaymentRef] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!inv) return;
    setLines(inv.lines);
    setTax((inv.taxCents / 100).toFixed(2));
    setNotes(inv.notes ?? '');
  }, [inv]);

  // The preview is what the customer receives, so refetch whenever the invoice changes.
  useEffect(() => {
    if (!id || !inv) return;
    api.text(`/admin/invoices/${id}/html`).then(setHtml, () => setHtml(null));
  }, [id, inv]);

  if (!id) return null;
  const draft = inv?.status === 'DRAFT';
  const subtotal = lines.reduce((a, l) => a + l.amountCents, 0);
  const taxCents = Math.round(Number(tax || 0) * 100);

  function setLine(i: number, patch: Partial<AdminInvoiceLine>) {
    setLines(ls =>
      ls.map((l, idx) => {
        if (idx !== i) return l;
        const next = {...l, ...patch};
        // Quantity or unit price drives the amount; an edited amount stands on its own.
        if ('quantity' in patch || 'unitAmountCents' in patch) next.amountCents = Math.round(next.quantity * next.unitAmountCents);
        return next;
      }),
    );
  }

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      void mutate();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/billing" className="text-neutral-500 hover:underline">
          ← Billing
        </Link>
      </p>
      <DataState isLoading={isLoading} error={error}>
        {inv && (
          <>
            <PageHeader
              title={inv.number}
              description={`${inv.projectName} · ${dateOnly(inv.periodStart)} to ${dateOnly(inv.periodEnd)}`}
              actions={<InvoiceBadge invoice={inv} />}
            />
            <div className="mb-6 flex flex-wrap gap-2">
              {draft && (
                <>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => api.patch(`/admin/invoices/${inv.id}`, {lines, taxCents, notes: notes.trim() === '' ? null : notes}),
                        'Draft saved',
                      )
                    }
                  >
                    Save draft
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Send ${inv.number} to ${inv.billTo.email}? A sent invoice can no longer be edited, only voided.`)) {
                        void run(() => api.post(`/admin/invoices/${inv.id}/send`), 'Invoice sent');
                      }
                    }}
                  >
                    Send to {inv.billTo.email}
                  </Button>
                </>
              )}
              {inv.status === 'SENT' && (
                <>
                  <Button disabled={busy} onClick={() => setDialog('pay')}>
                    Mark paid
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Resend ${inv.number} to ${inv.billTo.email}?`)) void run(() => api.post(`/admin/invoices/${inv.id}/send`), 'Invoice resent');
                    }}
                  >
                    Resend
                  </Button>
                </>
              )}
              {inv.status !== 'VOID' && inv.status !== 'PAID' && (
                <Button variant="destructiveGhost" disabled={busy} onClick={() => setDialog('void')}>
                  Void
                </Button>
              )}
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <div>
                <Section title="Lines">
                  <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Description</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead className="text-right">Unit ({inv.currency})</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          {draft && <TableHead />}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {lines.map((l, i) => (
                          <TableRow key={i}>
                            <TableCell>{draft ? <Input aria-label="Description" value={l.description} onChange={e => setLine(i, {description: e.target.value})} /> : l.description}</TableCell>
                            <TableCell className="text-right">
                              {draft ? <Input aria-label="Quantity" inputMode="decimal" className="w-20 text-right" value={l.quantity} onChange={e => setLine(i, {quantity: Number(e.target.value) || 0})} /> : l.quantity}
                            </TableCell>
                            <TableCell className="text-right">
                              {draft ? (
                                <Input aria-label="Unit price" inputMode="decimal" className="w-24 text-right" value={(l.unitAmountCents / 100).toString()} onChange={e => setLine(i, {unitAmountCents: Math.round(Number(e.target.value) * 100) || 0})} />
                              ) : (
                                money(l.unitAmountCents, inv.currency)
                              )}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{money(l.amountCents, inv.currency)}</TableCell>
                            {draft && (
                              <TableCell>
                                <Button size="sm" variant="destructiveGhost" aria-label="Remove line" onClick={() => setLines(ls => ls.filter((_, idx) => idx !== i))}>
                                  ✕
                                </Button>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {draft && (
                    <Button className="mt-2" size="sm" variant="outline" onClick={() => setLines(ls => [...ls, {description: '', quantity: 1, unitAmountCents: 0, amountCents: 0}])}>
                      Add line
                    </Button>
                  )}
                  <dl className="mt-4 ml-auto w-64 space-y-1 text-sm">
                    <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{money(draft ? subtotal : inv.subtotalCents, inv.currency)}</dd></div>
                    <div className="flex items-center justify-between">
                      <dt>Tax</dt>
                      <dd className="tabular-nums">
                        {draft ? <Input aria-label="Tax" inputMode="decimal" className="h-7 w-24 text-right" value={tax} onChange={e => setTax(e.target.value)} /> : money(inv.taxCents, inv.currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-neutral-200 pt-1 font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(draft ? subtotal + taxCents : inv.totalCents, inv.currency)}</dd></div>
                  </dl>
                </Section>
                <Section title="Notes">
                  {draft ? <Textarea aria-label="Notes" rows={3} value={notes} onChange={e => setNotes(e.target.value)} /> : <p className="text-sm text-neutral-600">{inv.notes ?? '—'}</p>}
                </Section>
                <Section title="Details">
                  <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
                    <dt className="text-neutral-500">Bill to</dt><dd>{inv.billTo.name} · {inv.billTo.email}</dd>
                    <dt className="text-neutral-500">Issued</dt><dd>{dateTime(inv.issuedAt)}</dd>
                    <dt className="text-neutral-500">Due</dt><dd>{dateOnly(inv.dueAt)}</dd>
                    <dt className="text-neutral-500">Sent</dt><dd>{dateTime(inv.sentAt)}</dd>
                    <dt className="text-neutral-500">Paid</dt><dd>{dateTime(inv.paidAt)} {inv.paymentRef && `· ${inv.paymentRef}`}</dd>
                  </dl>
                </Section>
              </div>
              <Section title="Preview (what the customer receives)">
                {html ? (
                  <iframe title="Invoice preview" sandbox="" srcDoc={html} className="h-[640px] w-full rounded-lg border border-neutral-200 bg-white" />
                ) : (
                  <p className="text-sm text-neutral-500">Preview unavailable.</p>
                )}
              </Section>
            </div>

            <NoteDialog
              open={dialog === 'pay'}
              onOpenChange={o => !o && setDialog(null)}
              title={`Mark ${inv.number} paid`}
              confirmLabel="Mark paid"
              noteLabel="Note (recorded in the audit log)"
              onSubmit={async note => {
                await api.post(`/admin/invoices/${inv.id}/pay`, {paymentRef: paymentRef.trim() || note});
                toast.success('Marked paid');
                void mutate();
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="pay-ref">Payment reference (optional)</Label>
                <Input id="pay-ref" value={paymentRef} onChange={e => setPaymentRef(e.target.value)} placeholder="Bank transfer ref" />
              </div>
            </NoteDialog>
            <NoteDialog
              open={dialog === 'void'}
              onOpenChange={o => !o && setDialog(null)}
              title={`Void ${inv.number}`}
              description="A voided invoice cannot be edited or reused. Issue a new invoice if needed."
              confirmLabel="Void invoice"
              destructive
              onSubmit={async note => {
                await api.post(`/admin/invoices/${inv.id}/void`, {reason: note});
                toast.success('Invoice voided');
                void mutate();
              }}
            />
          </>
        )}
      </DataState>
    </>
  );
}
