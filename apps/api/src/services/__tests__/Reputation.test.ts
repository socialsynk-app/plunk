import {describe, expect, it} from 'vitest';

import {interpret, lookup, reverseIp, BLOCKLISTS} from '../BlocklistService.js';
import {explain} from '../BounceExplainerService.js';
import {aggregate, buildMatrix, lastDays, type StatRow} from '../ReputationService.js';
import {emptyCounts} from '../admin/rates.js';

const zen = BLOCKLISTS.find(l => l.zone === 'zen.spamhaus.org')!;
const barracuda = BLOCKLISTS.find(l => l.zone === 'b.barracudacentral.org')!;

describe('DNSBL', () => {
  it('reverses octets', () => expect(reverseIp('1.2.3.4')).toBe('4.3.2.1'));

  it('interprets answers', () => {
    expect(interpret(barracuda, ['127.0.0.2'], null)).toMatchObject({listed: true, error: null});
    expect(interpret(barracuda, null, 'ENOTFOUND')).toEqual({listed: false, response: null, error: null});
    expect(interpret(zen, ['127.255.255.254'], null)).toMatchObject({listed: false});
    expect(interpret(zen, ['127.255.255.254'], null).error).toMatch(/refused/);
    expect(interpret(barracuda, ['10.0.0.1'], null).error).toMatch(/Unexpected/);
    expect(interpret(barracuda, null, 'ETIMEOUT').error).toMatch(/ETIMEOUT/);
  });

  it('lookup queries the reversed name and maps outcomes', async () => {
    const seen: string[] = [];
    const r = {resolve4: async (n: string) => (seen.push(n), ['127.0.0.2'])};
    expect((await lookup(barracuda, '1.2.3.4', r as never)).listed).toBe(true);
    expect(seen[0]).toBe('4.3.2.1.b.barracudacentral.org');
    const bad = {resolve4: async () => Promise.reject(Object.assign(new Error('x'), {code: 'ETIMEOUT'}))};
    expect((await lookup(barracuda, '1.2.3.4', bad as never)).error).toBeTruthy();
  });
});

describe('bounce explainer', () => {
  const cases: [string, string | null, Parameters<typeof explain>[2], RegExp][] = [
    ['4.7.28', '421-4.7.28 unusual rate', 'gmail', /rate limiting/i],
    ['5.7.26', 'unauthenticated', 'gmail', /authentication/i],
    ['5.1.1', 'user unknown', 'gmail', /does not exist/i],
    ['4.7.0', '421 4.7.0 [TSS04] deferred', 'yahoo', /Yahoo temporarily/i],
    ['5.7.1', '550 5.7.1 [S3150] blocked', 'microsoft', /Microsoft blocked/i],
    ['4.7.650', null, 'microsoft', /rate-limited/i],
    ['4.7.500', null, 'microsoft', /restricted/i],
    ['5.7.511', null, 'microsoft', /banned/i],
    ['5.7.708', null, 'microsoft', /refused traffic/i],
    ['5.7.1', '550 5.7.1 [CS01] Message rejected', 'apple', /local policy/i],
    ['5.7.0', '[HM08]', 'apple', /HM08/],
    ['5.2.2', 'mailbox full', null, /full/i],
    ['4.2.1', null, null, /greylist/i],
    ['5.7.1', 'blocked using Spamhaus', null, /Spamhaus/],
    ['5.7.1', 'rejected by barracuda', null, /Barracuda/],
    ['5.7.1', 'listed at spamcop', null, /SpamCop/],
    ['5.7.1', 'DMARC policy reject', null, /DMARC/],
  ];
  it.each(cases)('%s %s', (code, response, provider, title) => {
    expect(explain(code, response, provider)?.title).toMatch(title);
  });
  it('returns null for nothing', () => expect(explain('', '')).toBeNull());
});

const c = (delivered: number, hard = 0) => ({...emptyCounts(), delivered, hardBounces: hard});

describe('provider aggregation', () => {
  const days = lastDays(3, new Date('2026-01-10T12:00:00Z'));
  it('lists the last days oldest first', () => expect(days).toEqual(['2026-01-08', '2026-01-09', '2026-01-10']));

  it('sums provider rows by group and takes overall from the blank row', () => {
    const rows: StatRow[] = [
      {day: '2026-01-10', key: 'p', recipientDomain: '', counts: c(100, 5)},
      {day: '2026-01-10', key: 'p', recipientDomain: 'gmail.com', counts: c(60, 1)},
      {day: '2026-01-10', key: 'p', recipientDomain: 'googlemail.com', counts: c(10)},
      {day: '2026-01-10', key: 'p', recipientDomain: 'yahoo.co.uk', counts: c(30, 4)},
      {day: '2026-01-09', key: 'p', recipientDomain: '', counts: c(50)},
      {day: '2025-12-01', key: 'p', recipientDomain: '', counts: c(999)},
    ];
    const a = aggregate(rows, days).get('p')!;
    expect(a.overall.delivered).toBe(150);
    expect(a.providers.gmail!.delivered).toBe(70);
    expect(a.providers.yahoo!.hardBounces).toBe(4);
    expect(a.trend).toEqual([null, 100, 95.24]);
  });

  it('falls back to provider rows when there is no blank row', () => {
    const rows: StatRow[] = [{day: '2026-01-10', key: 'q', recipientDomain: 'gmail.com', counts: c(40)}];
    expect(aggregate(rows, days).get('q')!.overall.delivered).toBe(40);
  });

  it('matrix has a row per key, provider columns and sorted by volume', () => {
    const agg = aggregate(
      [
        {day: '2026-01-10', key: 'a', recipientDomain: '', counts: c(10)},
        {day: '2026-01-10', key: 'b', recipientDomain: '', counts: c(500)},
        {day: '2026-01-10', key: 'b', recipientDomain: 'icloud.com', counts: c(500)},
      ],
      days,
    );
    const m = buildMatrix('project', agg, new Map([['a', 'Alpha'], ['b', 'Beta']]));
    expect(m.columns).toContain('gmail');
    expect(m.rows.map(r => r.label)).toEqual(['Beta', 'Alpha']);
    expect(m.rows[0]!.cells.apple!.counts.delivered).toBe(500);
    expect(m.rows[1]!.cells).toEqual({});
  });
});
