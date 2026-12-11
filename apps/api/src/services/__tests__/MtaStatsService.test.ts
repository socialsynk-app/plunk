import {beforeEach, describe, expect, it} from 'vitest';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {foldRows, MtaStatsService, type FineRow} from '../MtaStatsService';

const prisma = getPrismaClient();
const DAY = '2026-03-10';
const at = (h: number) => new Date(`${DAY}T${String(h).padStart(2, '0')}:00:00.000Z`);

describe('foldRows', () => {
  it('spreads a fine row into global/ip/pool/domain/project rows, each with a per-provider row', () => {
    const fine: FineRow[] = [
      {day: DAY, ip: 'ip-1', pool: 'p1', domain: 'a.test', project: 'proj', rd: 'gmail.com', counts: {delivered: 8, hardBounces: 2}},
      {day: DAY, ip: 'ip-1', pool: 'p1', domain: 'a.test', project: 'proj', rd: 'yahoo.com', counts: {delivered: 4}},
    ];
    const rows = foldRows(fine);
    const find = (dimension: string, key: string, rd = '') =>
      rows.find(r => r.dimension === dimension && r.key === key && r.recipientDomain === rd);

    expect(find('global', 'all')?.counts).toMatchObject({delivered: 12, hardBounces: 2});
    expect(find('ip', 'ip-1')?.counts.delivered).toBe(12);
    expect(find('ip', 'ip-1', 'gmail.com')?.counts).toMatchObject({delivered: 8, hardBounces: 2});
    expect(find('project', 'proj', 'yahoo.com')?.counts.delivered).toBe(4);
  });

  it('skips dimensions with no key', () => {
    const rows = foldRows([{day: DAY, ip: null, pool: null, domain: null, project: null, rd: '', counts: {delivered: 1}}]);
    expect(rows.map(r => r.dimension)).toEqual(['global']);
  });
});

describe('MtaStatsService rollup', () => {
  let projectId: string;

  const event = (n: string, kind: string, extra: Record<string, unknown> = {}) =>
    prisma.mtaEvent.create({
      data: {
        id: `evt-${n}`,
        occurredAt: at(10),
        projectId,
        fromDomain: 'a.test',
        recipientDomain: 'gmail.com',
        type: 'Delivery',
        kind: kind as never,
        egressPool: 'p1',
        egressSource: 'ip-1',
        ...extra,
      },
    });

  beforeEach(async () => {
    projectId = (await factories.createUserWithProject()).project.id;
  });

  it('recomputes a day idempotently and folds quota into soft bounces', async () => {
    for (let i = 0; i < 6; i++) await event(`d${i}`, 'DELIVERED');
    await event('h', 'HARD');
    await event('s', 'SOFT');
    await event('q', 'QUOTA');
    await event('p', 'POLICY');
    await event('c', 'COMPLAINT');
    await event('sim', 'DELIVERED', {simulated: true});

    const first = await MtaStatsService.recomputeDay(at(1));
    const second = await MtaStatsService.recomputeDay(at(23));
    expect(second).toBe(first);

    const row = await prisma.mtaDailyStat.findFirst({where: {dimension: 'ip', key: 'ip-1', recipientDomain: ''}});
    expect(row).toMatchObject({delivered: 6, hardBounces: 1, softBounces: 2, policyBlocks: 1, complaints: 1});
    expect(await prisma.mtaDailyStat.count({where: {dimension: 'global', key: 'all', recipientDomain: ''}})).toBe(1);
  });

  it('reports summary totals and rates from the rollup', async () => {
    for (let i = 0; i < 99; i++) await event(`d${i}`, 'DELIVERED');
    await event('h', 'HARD');
    await MtaStatsService.backfill(at(0), at(0));

    const summary = await MtaStatsService.summary({from: DAY, to: DAY});
    expect(summary.totals.counts).toMatchObject({delivered: 99, hardBounces: 1});
    expect(summary.totals.rates.hardBounceRate).toBeCloseTo(1, 5);
    expect(summary.series).toHaveLength(1);
    expect(summary.providers[0]?.key).toBe('gmail.com');
  });

  it('purges events older than the retention window and keeps the rest', async () => {
    const now = new Date('2026-06-01T00:00:00.000Z');
    await event('old', 'DELIVERED', {occurredAt: new Date('2026-01-01T00:00:00.000Z')});
    await event('new', 'DELIVERED', {occurredAt: new Date('2026-05-30T00:00:00.000Z')});

    expect(await MtaStatsService.purgeOldEvents(now, 30)).toBe(1);
    expect((await prisma.mtaEvent.findMany()).map(e => e.id)).toEqual(['evt-new']);
  });
});
