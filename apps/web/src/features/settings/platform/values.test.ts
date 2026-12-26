import { describe, expect, it } from 'vitest';
import { economyText } from '@/features/economy/text';
import { createFormatter } from '@/i18n/format';
import { displayValue, settingShape } from './values';

const e = economyText('en');
const format = createFormatter('en');

describe('displayValue', () => {
  it('says "None" for an empty list or map instead of brackets', () => {
    expect(displayValue([], { kind: 'json' }, e, format)).toBe('None');
    expect(displayValue({}, { kind: 'json' }, e, format)).toBe('None');
    expect(displayValue({ KG: 7 }, { kind: 'json' }, e, format)).toBe('{"KG":7}');
  });

  it('writes numbers by locale and a list item by item', () => {
    expect(displayValue(20000, settingShape('access.episode_price_default_coins'), e, format)).toBe('20,000');
    expect(displayValue([1, 3, 6], settingShape('payments.gateway.retry_days'), e, format)).toBe('1, 3, 6');
  });

  it('writes an amount in US cents as dollars', () => {
    const shape = settingShape('economy.web_purchase_daily_max');
    expect(displayValue({ count: 5, usdMinor: 20_000 }, shape, e, format)).toBe('Number: 5; Amount: $200.00');
  });
});
