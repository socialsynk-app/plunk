import {describe, expect, it} from 'vitest';
import {billingPlan, isFreeTier} from '../BillingLimitService';

describe('isFreeTier / billingPlan by billing mode', () => {
  const subscribedFree = {subscription: 'sub_1', plan: 'FREE' as const};
  const subscribedPaid = {subscription: 'sub_1', plan: 'PAID' as const};
  const bare = {subscription: null, plan: 'FREE' as const};
  const barePaid = {subscription: null, plan: 'PAID' as const};

  it('stripe: a subscription decides, the manual plan is ignored', () => {
    expect(isFreeTier(bare, 'stripe')).toBe(true);
    expect(isFreeTier(barePaid, 'stripe')).toBe(true);
    expect(isFreeTier(subscribedFree, 'stripe')).toBe(false);
    expect(billingPlan(bare, 'stripe')).toBe('free');
    expect(billingPlan(subscribedFree, 'stripe')).toBe('paid');
  });

  it('manual: Project.plan decides, a stray subscription is ignored', () => {
    expect(isFreeTier(bare, 'manual')).toBe(true);
    expect(isFreeTier(subscribedFree, 'manual')).toBe(true);
    expect(isFreeTier(barePaid, 'manual')).toBe(false);
    expect(isFreeTier(subscribedPaid, 'manual')).toBe(false);
    expect(billingPlan(bare, 'manual')).toBe('free');
    expect(billingPlan(barePaid, 'manual')).toBe('paid');
  });

  it('manual: a project without a plan value counts as free', () => {
    expect(isFreeTier({subscription: null}, 'manual')).toBe(true);
  });

  it('off: nothing is limited and the MTA gets no plan', () => {
    expect(isFreeTier(bare, 'off')).toBe(false);
    expect(isFreeTier(barePaid, 'off')).toBe(false);
    expect(billingPlan(bare, 'off')).toBeUndefined();
    expect(billingPlan(subscribedPaid, 'off')).toBeUndefined();
  });
});
