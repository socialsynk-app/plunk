import {describe, expect, it} from 'vitest';

import {addCounts, computeRates, emptyCounts, healthFor, toStats} from '../rates.js';

const counts = (over: Partial<ReturnType<typeof emptyCounts>>) => ({...emptyCounts(), ...over});

describe('rates', () => {
  it('uses delivered + hard + policy as the final-outcome denominator', () => {
    const r = computeRates(counts({delivered: 900, hardBounces: 50, policyBlocks: 50, softBounces: 100, complaints: 9, opens: 450, clicks: 90}));
    expect(r.final).toBe(1000);
    expect(r.deliveryRate).toBe(90);
    expect(r.hardBounceRate).toBe(5);
    expect(r.policyBlockRate).toBe(5);
    expect(r.softBounceRate).toBe(9.09); // 100 / 1100
    expect(r.complaintRate).toBe(1); // 9 / 900
    expect(r.openRate).toBe(50);
    expect(r.clickRate).toBe(10);
  });

  it('returns null rates for zero denominators', () => {
    const r = computeRates(emptyCounts());
    expect(Object.values(r).filter(v => v === null)).toHaveLength(7);
    expect(r.final).toBe(0);
  });

  it('adds counts without mutating', () => {
    const a = counts({delivered: 1});
    const b = addCounts(a, {delivered: 2, hardBounces: 1});
    expect(b.delivered).toBe(3);
    expect(b.hardBounces).toBe(1);
    expect(a.delivered).toBe(1);
  });

  describe('health', () => {
    it('is unknown below 100 final outcomes, however bad', () => {
      expect(healthFor(counts({delivered: 10, hardBounces: 80}))).toBe('unknown');
    });
    it('is ok under half the limits', () => {
      expect(healthFor(counts({delivered: 995, hardBounces: 5}))).toBe('ok'); // 0.5% bounce
    });
    it('warns between half the limit and the limit', () => {
      expect(healthFor(counts({delivered: 985, hardBounces: 15}))).toBe('warn'); // 1.5%
      expect(healthFor(counts({delivered: 1000, complaints: 0.8 as number}))).toBe('warn'); // 0.08%
    });
    it('is critical above 2% bounce (hard + policy) or 0.1% complaints', () => {
      expect(healthFor(counts({delivered: 970, hardBounces: 20, policyBlocks: 10}))).toBe('critical');
      expect(healthFor(counts({delivered: 1000, complaints: 2}))).toBe('critical');
    });
    it('counts exactly the limit as warn, not critical', () => {
      expect(healthFor(counts({delivered: 980, hardBounces: 20}))).toBe('warn');
    });
  });

  it('toStats bundles counts, rates and health', () => {
    const s = toStats(counts({delivered: 100}));
    expect(s.health).toBe('ok');
    expect(s.rates.deliveryRate).toBe(100);
  });
});
