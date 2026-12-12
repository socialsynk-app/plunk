import {beforeEach, describe, expect, it, vi} from 'vitest';
import {EmailStatus, Role} from '@plunk/db';
import {factories, getPrismaClient} from '../../../../../test/helpers';

const sendEmailMock = vi.fn().mockResolvedValue(undefined);
let platformEnabled = true;
vi.mock('@plunk/email', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@plunk/email');
  return {...actual, sendEmail: (...args: unknown[]) => sendEmailMock(...args), isPlatformEmailEnabled: () => platformEnabled};
});

import {
  InvoiceService,
  billableThousands,
  escapeHtml,
  formatInvoiceNumber,
  monthRange,
  nextInvoiceNumber,
  normaliseLines,
  renderInvoiceHtml,
  toDto,
  usageAmountCents,
} from '../InvoiceService';

describe('invoice maths', () => {
  it('bills every started thousand', () => {
    expect(billableThousands(0)).toBe(0);
    expect(billableThousands(1)).toBe(1);
    expect(billableThousands(1000)).toBe(1);
    expect(billableThousands(1001)).toBe(2);
    expect(billableThousands(2_500_000)).toBe(2500);
  });

  it('is integer cents', () => {
    expect(usageAmountCents(0, 25)).toBe(0);
    expect(usageAmountCents(1000, 25)).toBe(25);
    expect(usageAmountCents(1001, 25)).toBe(50);
    expect(Number.isInteger(usageAmountCents(123_457, 25))).toBe(true);
    expect(usageAmountCents(123_457, 25)).toBe(124 * 25);
  });

  it('computes line amounts on the server, ignoring a client amount', () => {
    const [line] = normaliseLines([{description: ' x ', quantity: 3, unitAmountCents: 25, amountCents: 1}]);
    expect(line).toEqual({description: 'x', quantity: 3, unitAmountCents: 25, amountCents: 75});
  });

  it('parses months as UTC ranges and rejects junk', () => {
    expect(monthRange('2026-12')).toEqual({start: new Date('2026-12-01T00:00:00Z'), end: new Date('2027-01-01T00:00:00Z')});
    expect(() => monthRange('2026-13')).toThrow();
  });

  it('formats numbers', () => {
    expect(formatInvoiceNumber(2026, 7)).toBe('INV-2026-0007');
    expect(formatInvoiceNumber(2026, 12345)).toBe('INV-2026-12345');
  });
});

describe('invoice numbering', () => {
  const prisma = getPrismaClient();

  it('is sequential per year and restarts each year', async () => {
    expect(await nextInvoiceNumber(prisma, 2031)).toBe('INV-2031-0001');
    expect(await nextInvoiceNumber(prisma, 2031)).toBe('INV-2031-0002');
    expect(await nextInvoiceNumber(prisma, 2032)).toBe('INV-2032-0001');
    expect(await nextInvoiceNumber(prisma, 2031)).toBe('INV-2031-0003');
  });

  it('never hands the same number to concurrent creators', async () => {
    const numbers = await Promise.all(Array.from({length: 12}, () => nextInvoiceNumber(prisma, 2040)));
    expect(new Set(numbers).size).toBe(12);
    expect([...numbers].sort()).toEqual(Array.from({length: 12}, (_, i) => formatInvoiceNumber(2040, i + 1)));
  });
});

describe('InvoiceService lifecycle', () => {
  const prisma = getPrismaClient();
  let projectId: string;
  const month = '2026-03';

  async function seedEmails(count: number, createdAt = new Date('2026-03-10T12:00:00Z')) {
    const contact = await factories.createContact({projectId});
    for (let i = 0; i < count; i++) {
      await factories.createEmail({projectId, contactId: contact.id, status: EmailStatus.SENT});
    }
    await prisma.email.updateMany({where: {projectId}, data: {createdAt}});
  }

  beforeEach(async () => {
    sendEmailMock.mockClear();
    platformEnabled = true;
    process.env.EMAILMILE_FROM_ADDRESS = 'billing@example.test';
    const {user, project} = await factories.createUserWithProject();
    projectId = project.id;
    await prisma.membership.update({where: {userId_projectId: {userId: user.id, projectId}}, data: {role: Role.OWNER}});
    await prisma.project.update({where: {id: projectId}, data: {plan: 'PAID'}});
  });

  it('generates one draft per paid project and is idempotent', async () => {
    await seedEmails(1001);
    const first = await InvoiceService.generate(month, [projectId]);
    expect(first.created).toHaveLength(1);
    const inv = first.created[0]!;
    expect(inv.status).toBe('DRAFT');
    expect(inv.lines[0]!.quantity).toBe(2);
    expect(inv.totalCents).toBe(inv.lines[0]!.unitAmountCents * 2);
    expect(inv.number).toMatch(/^INV-2026-\d{4}$/);

    const again = await InvoiceService.generate(month, [projectId]);
    expect(again.created).toHaveLength(0);
    expect(again.skipped[0]!.reason).toMatch(/already exists/);
  });

  it('skips free projects, projects with no usage, and counts nothing outside the month', async () => {
    await seedEmails(5, new Date('2026-02-10T12:00:00Z'));
    const none = await InvoiceService.generate(month, [projectId]);
    expect(none.created).toHaveLength(0);
    expect(none.skipped[0]!.reason).toMatch(/No emails/);

    await prisma.project.update({where: {id: projectId}, data: {plan: 'FREE'}});
    const free = await InvoiceService.generate(month, [projectId]);
    expect(free.created).toHaveLength(0);
    expect(free.skipped).toHaveLength(0);
  });

  it('does not count failed or cancelled emails', async () => {
    await seedEmails(3);
    await prisma.email.updateMany({where: {projectId}, data: {status: EmailStatus.FAILED}});
    expect(await InvoiceService.usage(projectId, ...Object.values(monthRange(month)) as [Date, Date])).toBe(0);
  });

  it('refuses to invoice a month that has not started', async () => {
    await expect(InvoiceService.generate('2999-01', [projectId])).rejects.toThrow(/not started/);
  });

  it('edits a draft, recomputes totals, and rejects edits after send', async () => {
    await seedEmails(10);
    const {created} = await InvoiceService.generate(month, [projectId]);
    const id = created[0]!.id;

    const {after} = await InvoiceService.update(id, {
      lines: [{description: 'Manual line', quantity: 2, unitAmountCents: 500}],
      taxCents: 100,
    });
    expect(after.subtotalCents).toBe(1000);
    expect(after.totalCents).toBe(1100);

    await InvoiceService.send(id);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    await expect(InvoiceService.update(id, {taxCents: 0})).rejects.toThrow(/Only a draft/);
  });

  it('send: a failed email leaves the draft untouched; email=false marks it sent', async () => {
    await seedEmails(10);
    const id = (await InvoiceService.generate(month, [projectId])).created[0]!.id;

    sendEmailMock.mockRejectedValueOnce(new Error('boom'));
    await expect(InvoiceService.send(id)).rejects.toThrow('boom');
    expect((await InvoiceService.get(id)).status).toBe('DRAFT');

    platformEnabled = false;
    await expect(InvoiceService.send(id)).rejects.toThrow(/not configured/);

    const {after, emailed} = await InvoiceService.send(id, {email: false});
    expect(emailed).toBe(false);
    expect(after.status).toBe('SENT');
    expect(after.dueAt).toBeTruthy();
    expect(after.issuedAt).toBeTruthy();
  });

  it('pays only a sent invoice; void is allowed on draft and sent, never on paid', async () => {
    await seedEmails(10);
    const id = (await InvoiceService.generate(month, [projectId])).created[0]!.id;

    await expect(InvoiceService.markPaid(id, {})).rejects.toThrow(/sent invoice/);
    await InvoiceService.send(id);
    const {after} = await InvoiceService.markPaid(id, {paymentRef: 'WIRE-1'});
    expect(after.status).toBe('PAID');
    expect(after.paymentRef).toBe('WIRE-1');
    await expect(InvoiceService.void(id, 'oops')).rejects.toThrow(/paid invoice/);
  });

  it('a voided invoice keeps its number, cannot change, and lets the month be invoiced again', async () => {
    await seedEmails(10);
    const first = (await InvoiceService.generate(month, [projectId])).created[0]!;
    const {after} = await InvoiceService.void(first.id, 'wrong customer');
    expect(after.status).toBe('VOID');
    expect(after.notes).toContain('wrong customer');
    await expect(InvoiceService.update(first.id, {taxCents: 1})).rejects.toThrow();
    await expect(InvoiceService.send(first.id)).rejects.toThrow();
    await expect(InvoiceService.void(first.id, 'again')).rejects.toThrow(/already void/);

    const second = (await InvoiceService.generate(month, [projectId])).created[0]!;
    expect(second.number).not.toBe(first.number);
  });

  it('flags a sent invoice past its due date as overdue and reports it in the summary', async () => {
    await seedEmails(10);
    const id = (await InvoiceService.generate(month, [projectId])).created[0]!.id;
    await InvoiceService.send(id);
    expect(toDto(await InvoiceService.get(id)).overdue).toBe(false);

    await prisma.invoice.update({where: {id}, data: {dueAt: new Date(Date.now() - 86_400_000)}});
    expect(toDto(await InvoiceService.get(id)).overdue).toBe(true);
    const summary = await InvoiceService.summary();
    expect(summary.overdue.map(i => i.id)).toContain(id);
    expect(summary.outstandingCents).toBeGreaterThan(0);
  });

  it('paginates with a cursor', async () => {
    await prisma.invoice.deleteMany({});
    for (let i = 0; i < 3; i++) {
      await prisma.invoice.create({
        data: {
          number: `T-${Date.now()}-${i}`,
          projectName: 'p',
          billTo: {name: 'p', email: 'a@b.co'},
          periodStart: new Date('2026-01-01'),
          periodEnd: new Date('2026-02-01'),
          lines: [],
          subtotalCents: 0,
          totalCents: 0,
          currency: 'USD',
        },
      });
    }
    const page1 = await InvoiceService.list({limit: 2});
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await InvoiceService.list({limit: 2, cursor: page1.nextCursor!});
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
  });
});

describe('invoice html', () => {
  it('escapes every operator and customer supplied value', () => {
    const evil = '<script>alert(1)</script>"\'&';
    const html = renderInvoiceHtml({
      id: 'i',
      number: 'INV-2026-0001',
      projectId: null,
      projectName: evil,
      billTo: {name: evil, email: 'a@b.co', address: evil},
      periodStart: '2026-03-01T00:00:00.000Z',
      periodEnd: '2026-04-01T00:00:00.000Z',
      status: 'DRAFT',
      lines: [{description: evil, quantity: 1, unitAmountCents: 25, amountCents: 25}],
      subtotalCents: 25,
      taxCents: 0,
      totalCents: 25,
      currency: 'USD',
      issuedAt: null,
      dueAt: null,
      sentAt: null,
      paidAt: null,
      paymentRef: null,
      notes: evil,
      overdue: false,
      createdAt: '2026-04-02T00:00:00.000Z',
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(escapeHtml(evil)).toBe('&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;');
  });
});
