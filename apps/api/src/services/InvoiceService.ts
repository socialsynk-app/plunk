import {EmailStatus, Prisma} from '@plunk/db';
import type {Invoice} from '@plunk/db';
import {isPlatformEmailEnabled, sendEmail} from '@plunk/email';
import type {
  AdminBillingSummary,
  AdminInvoice,
  AdminInvoiceBillTo,
  AdminInvoiceGenerateResult,
  AdminInvoiceLine,
  AdminPage,
} from '@plunk/types';

import {
  BILLING_MODE,
  INVOICE_CURRENCY,
  INVOICE_DUE_DAYS,
  INVOICE_PAYMENT_DETAILS,
  INVOICE_SELLER_ADDRESS,
  INVOICE_SELLER_NAME,
  PRICE_PER_1000_CENTS,
} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {BadRequest, NotFound} from '../exceptions/index.js';

type Tx = Prisma.TransactionClient;

export interface InvoiceLineInput {
  description: string;
  quantity: number;
  unitAmountCents: number;
  amountCents?: number;
}

/** Thousands billed for `count` emails: any started thousand is billed. */
export function billableThousands(count: number): number {
  return count <= 0 ? 0 : Math.ceil(count / 1000);
}

/** Integer cents for `count` emails. */
export function usageAmountCents(count: number, pricePer1000Cents = PRICE_PER_1000_CENTS): number {
  return billableThousands(count) * pricePer1000Cents;
}

/** `YYYY-MM` to the half-open UTC range [start, end). */
export function monthRange(month: string): {start: Date; end: Date} {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw new BadRequest('Month must be YYYY-MM');
  const year = Number(match[1]);
  const m = Number(match[2]) - 1;
  return {start: new Date(Date.UTC(year, m, 1)), end: new Date(Date.UTC(year, m + 1, 1))};
}

export const currentMonth = (now = new Date()) =>
  `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

export const formatInvoiceNumber = (year: number, n: number) => `INV-${year}-${String(n).padStart(4, '0')}`;

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {style: 'currency', currency}).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Normalise operator-entered lines: amount is always quantity x unit, computed here. */
export function normaliseLines(lines: InvoiceLineInput[]): AdminInvoiceLine[] {
  return lines.map(l => ({
    description: l.description.trim(),
    quantity: l.quantity,
    unitAmountCents: l.unitAmountCents,
    amountCents: Math.round(l.quantity * l.unitAmountCents),
  }));
}

export const sumLines = (lines: AdminInvoiceLine[]) => lines.reduce((t, l) => t + l.amountCents, 0);

/**
 * Next number for `year`. A single atomic upsert-increment, so concurrent creates never share a
 * number. Numbers are never reused: a voided invoice keeps its number.
 */
export async function nextInvoiceNumber(tx: Tx | typeof prisma, year: number): Promise<string> {
  const bump = () =>
    tx.invoiceSequence.upsert({where: {year}, create: {year, last: 1}, update: {last: {increment: 1}}});
  try {
    return formatInvoiceNumber(year, (await bump()).last);
  } catch (error) {
    // Two creators inserting the first row of a year at once: the loser retries as an update.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return formatInvoiceNumber(year, (await bump()).last);
    }
    throw error;
  }
}

export function toDto(inv: Invoice, now = new Date()): AdminInvoice {
  return {
    id: inv.id,
    number: inv.number,
    projectId: inv.projectId,
    projectName: inv.projectName,
    billTo: inv.billTo as unknown as AdminInvoiceBillTo,
    periodStart: inv.periodStart.toISOString(),
    periodEnd: inv.periodEnd.toISOString(),
    status: inv.status,
    lines: inv.lines as unknown as AdminInvoiceLine[],
    subtotalCents: inv.subtotalCents,
    taxCents: inv.taxCents,
    totalCents: inv.totalCents,
    currency: inv.currency,
    issuedAt: inv.issuedAt?.toISOString() ?? null,
    dueAt: inv.dueAt?.toISOString() ?? null,
    sentAt: inv.sentAt?.toISOString() ?? null,
    paidAt: inv.paidAt?.toISOString() ?? null,
    paymentRef: inv.paymentRef,
    notes: inv.notes,
    overdue: inv.status === 'SENT' && !!inv.dueAt && inv.dueAt.getTime() < now.getTime(),
    createdAt: inv.createdAt.toISOString(),
  };
}

const day = (iso: string) => iso.slice(0, 10);

export function renderInvoiceHtml(inv: AdminInvoice): string {
  const e = escapeHtml;
  const money = (c: number) => e(formatMoney(c, inv.currency));
  const lastDay = new Date(new Date(inv.periodEnd).getTime() - 1).toISOString();
  const rows = inv.lines
    .map(
      l => `<tr><td>${e(l.description)}</td><td class="r">${e(l.quantity)}</td><td class="r">${money(l.unitAmountCents)}</td><td class="r">${money(l.amountCents)}</td></tr>`,
    )
    .join('');
  const addr = (s?: string | null) => (s ? `<br>${e(s).replace(/\n/g, '<br>')}` : '');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(inv.number)}</title>
<style>body{font:14px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111;max-width:760px;margin:32px auto;padding:0 16px}
h1{font-size:22px;margin:0}table{width:100%;border-collapse:collapse;margin:24px 0}th,td{padding:8px;border-bottom:1px solid #e5e5e5;text-align:left}
.r{text-align:right}.muted{color:#666}.total td{font-weight:600;border-bottom:0}.badge{display:inline-block;padding:2px 8px;border:1px solid #999;border-radius:4px;font-size:12px}
@media print{body{margin:0}}</style></head><body>
<h1>Invoice ${e(inv.number)} <span class="badge">${e(inv.status)}</span></h1>
<p class="muted">Period ${e(day(inv.periodStart))} to ${e(day(lastDay))}${inv.dueAt ? ` &middot; Due ${e(day(inv.dueAt))}` : ''}</p>
<table style="border:0"><tr><td style="border:0;vertical-align:top"><strong>From</strong><br>${e(INVOICE_SELLER_NAME)}${addr(INVOICE_SELLER_ADDRESS)}</td>
<td style="border:0;vertical-align:top"><strong>Bill to</strong><br>${e(inv.billTo.name)}<br>${e(inv.billTo.email)}${addr(inv.billTo.address)}</td></tr></table>
<table><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Unit</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr><td colspan="3" class="r">Subtotal</td><td class="r">${money(inv.subtotalCents)}</td></tr>
<tr><td colspan="3" class="r">Tax</td><td class="r">${money(inv.taxCents)}</td></tr>
<tr class="total"><td colspan="3" class="r">Total (${e(inv.currency)})</td><td class="r">${money(inv.totalCents)}</td></tr></tfoot></table>
${INVOICE_PAYMENT_DETAILS ? `<h3>Payment details</h3><p>${e(INVOICE_PAYMENT_DETAILS).replace(/\n/g, '<br>')}</p>` : ''}
${inv.notes ? `<p class="muted">${e(inv.notes).replace(/\n/g, '<br>')}</p>` : ''}
</body></html>`;
}

export class InvoiceService {
  public static async get(id: string): Promise<Invoice> {
    const inv = await prisma.invoice.findUnique({where: {id}});
    if (!inv) throw new NotFound('Invoice', id);
    return inv;
  }

  public static async list(filter: {
    status?: Invoice['status'];
    projectId?: string;
    month?: string;
    overdue?: boolean;
    cursor?: string;
    limit: number;
  }): Promise<AdminPage<AdminInvoice>> {
    const where: Prisma.InvoiceWhereInput = {};
    if (filter.status) where.status = filter.status;
    if (filter.projectId) where.projectId = filter.projectId;
    if (filter.month) where.periodStart = monthRange(filter.month).start;
    if (filter.overdue) {
      where.status = 'SENT';
      where.dueAt = {lt: new Date()};
    }

    const rows = await prisma.invoice.findMany({
      where,
      orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      take: filter.limit + 1,
      ...(filter.cursor ? {cursor: {id: filter.cursor}, skip: 1} : {}),
    });
    const hasMore = rows.length > filter.limit;
    const items = rows.slice(0, filter.limit);
    return {items: items.map(i => toDto(i)), nextCursor: hasMore ? items[items.length - 1]!.id : null};
  }

  /** Emails counted the way BillingLimitService counts usage, over an arbitrary UTC range. */
  public static async usage(projectId: string, start: Date, end: Date): Promise<number> {
    return prisma.email.count({
      where: {
        projectId,
        status: {notIn: [EmailStatus.FAILED, EmailStatus.CANCELLED]},
        createdAt: {gte: start, lt: end},
      },
    });
  }

  /**
   * One DRAFT per PAID project for `month`. Skips projects that already have a non-void invoice for
   * the period, have no owner, or sent nothing. Safe to run twice.
   */
  public static async generate(month: string, projectIds?: string[]): Promise<AdminInvoiceGenerateResult> {
    const {start, end} = monthRange(month);
    if (start.getTime() >= Date.now()) throw new BadRequest('Cannot invoice a month that has not started');

    const projects = await prisma.project.findMany({
      where: {plan: 'PAID', ...(projectIds ? {id: {in: projectIds}} : {})},
      select: {
        id: true,
        name: true,
        members: {
          where: {role: 'OWNER'},
          orderBy: {createdAt: 'asc'},
          take: 1,
          select: {user: {select: {email: true}}},
        },
      },
      orderBy: {name: 'asc'},
    });

    const result: AdminInvoiceGenerateResult = {created: [], skipped: []};

    for (const project of projects) {
      const skip = (reason: string) => result.skipped.push({projectId: project.id, projectName: project.name, reason});

      const owner = project.members[0]?.user;
      if (!owner) {
        skip('No owner to bill');
        continue;
      }

      const count = await this.usage(project.id, start, end);
      if (count === 0) {
        skip('No emails sent in the period');
        continue;
      }

      const lines = normaliseLines([
        {
          description: `Email sending, ${count.toLocaleString('en-US')} emails (${month}), billed per 1,000`,
          quantity: billableThousands(count),
          unitAmountCents: PRICE_PER_1000_CENTS,
        },
      ]);
      const subtotal = sumLines(lines);

      const created = await prisma.$transaction(async tx => {
        const existing = await tx.invoice.findFirst({
          where: {projectId: project.id, periodStart: start, status: {not: 'VOID'}},
          select: {id: true},
        });
        if (existing) return null;

        return tx.invoice.create({
          data: {
            number: await nextInvoiceNumber(tx, start.getUTCFullYear()),
            projectId: project.id,
            projectName: project.name,
            billTo: {name: project.name, email: owner.email},
            periodStart: start,
            periodEnd: end,
            lines: lines as unknown as Prisma.InputJsonValue,
            subtotalCents: subtotal,
            taxCents: 0,
            totalCents: subtotal,
            currency: INVOICE_CURRENCY,
          },
        });
      });

      if (created) result.created.push(toDto(created));
      else skip('An invoice already exists for this period');
    }

    return result;
  }

  public static async update(
    id: string,
    patch: {
      lines?: InvoiceLineInput[];
      taxCents?: number;
      notes?: string | null;
      dueAt?: string;
      billTo?: AdminInvoiceBillTo;
    },
  ): Promise<{before: Invoice; after: Invoice}> {
    const before = await this.get(id);
    if (before.status !== 'DRAFT') {
      throw new BadRequest('Only a draft can be edited. Void it and issue a new invoice instead.');
    }

    const lines = patch.lines ? normaliseLines(patch.lines) : (before.lines as unknown as AdminInvoiceLine[]);
    const subtotal = sumLines(lines);
    const tax = patch.taxCents ?? before.taxCents;

    const after = await prisma.invoice.update({
      where: {id},
      data: {
        lines: lines as unknown as Prisma.InputJsonValue,
        subtotalCents: subtotal,
        taxCents: tax,
        totalCents: subtotal + tax,
        ...(patch.notes !== undefined ? {notes: patch.notes} : {}),
        ...(patch.dueAt ? {dueAt: new Date(patch.dueAt)} : {}),
        ...(patch.billTo ? {billTo: patch.billTo as unknown as Prisma.InputJsonValue} : {}),
      },
    });
    return {before, after};
  }

  /**
   * DRAFT -> SENT. The email goes out first: a failed send leaves the draft untouched. Calling it on
   * a SENT invoice re-sends the same email without changing state. `email: false` marks it sent
   * without emailing, for an invoice delivered some other way.
   */
  public static async send(id: string, {email = true}: {email?: boolean} = {}): Promise<{before: Invoice; after: Invoice; emailed: boolean}> {
    const before = await this.get(id);
    if (before.status !== 'DRAFT' && before.status !== 'SENT') {
      throw new BadRequest(`A ${before.status.toLowerCase()} invoice cannot be sent`);
    }
    if (before.totalCents <= 0) throw new BadRequest('Nothing to invoice: the total is zero');

    const now = new Date();
    const dueAt = before.dueAt ?? new Date(now.getTime() + INVOICE_DUE_DAYS * 86_400_000);
    const issued = {...before, status: 'SENT' as const, issuedAt: before.issuedAt ?? now, sentAt: now, dueAt};

    let emailed = false;
    if (email) {
      if (!isPlatformEmailEnabled()) {
        throw new BadRequest(
          'Platform email is not configured (EMAILMILE_API_KEY, EMAILMILE_FROM_ADDRESS). Send with email=false to mark it sent manually.',
        );
      }
      const dto = toDto(issued as Invoice, now);
      await sendEmail({
        to: dto.billTo.email,
        from: (process.env.EMAILMILE_FROM_ADDRESS || process.env.PLUNK_FROM_ADDRESS) as string,
        subject: `Invoice ${dto.number} from ${INVOICE_SELLER_NAME || 'Emailmile'}`,
        body: renderInvoiceHtml(dto),
      });
      emailed = true;
    }

    if (before.status === 'SENT') {
      const after = await prisma.invoice.update({where: {id}, data: {sentAt: now}});
      return {before, after, emailed};
    }

    const after = await prisma.invoice.update({
      where: {id},
      data: {status: 'SENT', issuedAt: issued.issuedAt, sentAt: now, dueAt},
    });
    return {before, after, emailed};
  }

  public static async markPaid(
    id: string,
    input: {paymentRef?: string; paidAt?: string},
  ): Promise<{before: Invoice; after: Invoice}> {
    const before = await this.get(id);
    if (before.status !== 'SENT') throw new BadRequest('Only a sent invoice can be marked paid');
    const after = await prisma.invoice.update({
      where: {id},
      data: {status: 'PAID', paidAt: input.paidAt ? new Date(input.paidAt) : new Date(), paymentRef: input.paymentRef ?? null},
    });
    return {before, after};
  }

  public static async void(id: string, reason: string): Promise<{before: Invoice; after: Invoice}> {
    const before = await this.get(id);
    if (before.status === 'VOID') throw new BadRequest('Invoice is already void');
    if (before.status === 'PAID') throw new BadRequest('A paid invoice cannot be voided. Refund it outside Emailmile.');
    const after = await prisma.invoice.update({
      where: {id},
      data: {status: 'VOID', notes: [before.notes, `Voided: ${reason}`].filter(Boolean).join('\n')},
    });
    return {before, after};
  }

  public static async summary(month = currentMonth()): Promise<AdminBillingSummary> {
    const {start, end} = monthRange(month);
    const now = new Date();

    const [paidProjects, collected, outstanding, draftCount, sentCount, overdue] = await Promise.all([
      prisma.project.count({where: {plan: 'PAID'}}),
      prisma.invoice.aggregate({_sum: {totalCents: true}, where: {status: 'PAID', paidAt: {gte: start, lt: end}}}),
      prisma.invoice.aggregate({_sum: {totalCents: true}, where: {status: 'SENT'}}),
      prisma.invoice.count({where: {status: 'DRAFT'}}),
      prisma.invoice.count({where: {status: 'SENT'}}),
      prisma.invoice.findMany({where: {status: 'SENT', dueAt: {lt: now}}, orderBy: {dueAt: 'asc'}, take: 50}),
    ]);

    return {
      billingMode: BILLING_MODE,
      month,
      currency: INVOICE_CURRENCY,
      pricePer1000Cents: PRICE_PER_1000_CENTS,
      paidProjects,
      collectedCents: collected._sum.totalCents ?? 0,
      outstandingCents: outstanding._sum.totalCents ?? 0,
      draftCount,
      sentCount,
      overdue: overdue.map(i => toDto(i, now)),
    };
  }
}
