import {Badge} from '@plunk/ui';
import type {AdminInvoice} from '@plunk/types';

export function InvoiceBadge({invoice}: {invoice: AdminInvoice}) {
  if (invoice.overdue) return <Badge variant="destructive">Overdue</Badge>;
  const map = {DRAFT: ['neutral', 'Draft'], SENT: ['warning', 'Sent, unpaid'], PAID: ['success', 'Paid'], VOID: ['neutral', 'Void']} as const;
  const [variant, label] = map[invoice.status];
  return <Badge variant={variant}>{label}</Badge>;
}
