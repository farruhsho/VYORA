import { describe, expect, it } from 'vitest';
import { entitlement, plan } from '@/features/store/fixtures';
import { planOf } from './plans';

describe('planOf', () => {
  const monthly = plan(1, 'Basic', 199, { tier: 'BASIC', period: 'MONTHLY' });
  const annual = plan(2, 'Basic', 1990, { tier: 'BASIC', period: 'ANNUAL' });

  it('finds the plan by its id, also between plans with the same name', () => {
    expect(planOf(entitlement({ planId: annual.id }), [monthly, annual])).toBe(annual);
    expect(planOf(entitlement({ planId: monthly.id }), [annual, monthly])).toBe(monthly);
  });

  it('finds no plan when the id is not in the list', () => {
    expect(planOf(entitlement({ planId: plan(9, 'Gone', 1).id }), [monthly, annual])).toBeUndefined();
  });

  it('matches an entitlement without a plan id by tier and name', () => {
    expect(planOf(entitlement({ planId: null }), [monthly])).toBe(monthly);
  });
});
