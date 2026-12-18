import { createHash } from 'node:crypto';
import { coinsToTake, countryListed, estimatedFee, leavingCoinsRefund, leavingPlanRefund, unitMicros } from './refund-math';
import { fpSignature, fpSigned, fpText, fpVerify, fromDecimal, parseXml, toDecimal, toXml } from './freedompay.protocol';

const SECRET = 'secret-of-a-test';

describe('[B6-19] the wire format of Freedom Pay', () => {
  it('signs the script name, the values sorted by name and the secret', () => {
    const fields = [
      ['pg_merchant_id', '550011'],
      ['pg_amount', '350.00'],
      ['pg_order_id', 'order-1'],
    ] as const;
    const expected = createHash('md5').update(['init_payment.php', '350.00', '550011', 'order-1', SECRET].join(';')).digest('hex');
    expect(fpSignature('init_payment.php', fields, SECRET)).toBe(expected);
    expect(fpSignature('init_payment.php', [...fields].reverse(), SECRET)).toBe(expected);
  });

  it('flattens nested answers with the position of every element', () => {
    const nested = [
      ['pg_status', 'ok'],
      ['pg_refund_payments', [['pg_refund_payment', [['pg_amount', '2.00'], ['pg_payment_id', '9']]]]],
    ] as const;
    const signed = [...nested, ['pg_sig', fpSignature('get_status3.php', nested, SECRET)]] as const;
    expect(fpVerify('get_status3.php', parseXml(toXml(signed)), SECRET)).toBe(true);
  });

  it('refuses a changed value, another script, another secret and a missing signature', () => {
    const signed = fpSigned('get_status3.php', [['pg_order_id', 'order-1'], ['pg_amount', '350.00']], SECRET);
    expect(fpVerify('get_status3.php', signed, SECRET)).toBe(true);
    expect(fpText(signed, 'pg_salt')).toMatch(/^[0-9a-f]{24}$/);
    const changed = signed.map(([name, value]): [string, string] => [name, name === 'pg_amount' ? '3.50' : value]);
    expect(fpVerify('get_status3.php', changed, SECRET)).toBe(false);
    expect(fpVerify('revoke.php', signed, SECRET)).toBe(false);
    expect(fpVerify('get_status3.php', signed, 'other')).toBe(false);
    expect(fpVerify('get_status3.php', signed.filter(([name]) => name !== 'pg_sig'), SECRET)).toBe(false);
  });

  it('reads XML with entities and CDATA, and refuses declarations', () => {
    const fields = parseXml(
      '<?xml version="1.0"?><response><pg_status>ok</pg_status><pg_description><![CDATA[a & <b>]]></pg_description>' +
        '<pg_name>R&amp;D &#233;</pg_name><pg_empty/></response>',
    );
    expect(fields).toEqual([
      ['pg_status', 'ok'],
      ['pg_description', 'a & <b>'],
      ['pg_name', 'R&D é'],
      ['pg_empty', ''],
    ]);
    expect(() => parseXml('<!DOCTYPE x [<!ENTITY a "b">]><response/>')).toThrow(/declarations/);
    expect(() => parseXml('<response><pg_status>ok</response>')).toThrow();
  });

  it('writes and reads amounts with the minor unit of the currency', () => {
    expect(toDecimal(35_000, 'KGS')).toBe('350.00');
    expect(toDecimal(5, 'KGS')).toBe('0.05');
    expect(toDecimal(350, 'JPY')).toBe('350');
    expect(fromDecimal('350.00', 'KGS')).toBe(35_000);
    expect(fromDecimal('3.5', 'KGS')).toBe(350);
    expect(fromDecimal('350', 'KGS')).toBe(35_000);
    expect(fromDecimal('3.501', 'KGS')).toBeNull();
    expect(fromDecimal('1e3', 'KGS')).toBeNull();
    expect(() => toDecimal(-1, 'KGS')).toThrow();
  });
});

describe('[B6-21] coins a refund takes (BR-701)', () => {
  it('TV-54: 550 coins for 4.99; a refund of 2.00 takes 220, a dispute of 4.99 then takes the other 330', () => {
    expect(coinsToTake({ credited: 550, gross: 499, refunded: 200, alreadyTaken: 0 })).toBe(220);
    expect(coinsToTake({ credited: 550, gross: 499, refunded: 200 + 499, alreadyTaken: 220 })).toBe(330);
    expect(coinsToTake({ credited: 550, gross: 499, refunded: 200 + 499 + 499, alreadyTaken: 550 })).toBe(0);
  });

  it('a reversal counts negative, so a refund after a won dispute takes the coins again', () => {
    expect(coinsToTake({ credited: 100, gross: 1_000, refunded: 1_000, alreadyTaken: 100 - 100 })).toBe(100);
  });

  it('values one coin and estimates the fee of the contract', () => {
    // 499.00 som for 550 coins: 0.907272 som each.
    expect(unitMicros(49_900, 'KGS', 550)).toBe(907_272n);
    expect(unitMicros(499, 'JPY', 0)).toBe(0n);
    expect(estimatedFee(10_000, 250, 10)).toBe(260);
    expect(estimatedFee(100, 10_000, 500)).toBe(100);
    expect(estimatedFee(100, null, null)).toBe(0);
  });
});

describe('[B6-21] money back when a person leaves (BR-627, BR-727)', () => {
  it('a plan gives back the whole unused days of the price paid, rounded down', () => {
    // 499.00 for 30 days, 11.6 days left: 11 whole days.
    expect(leavingPlanRefund({ paidMinor: 49_900, unusedDays: 11.6, periodDays: 30 })).toBe(18_296);
    expect(leavingPlanRefund({ paidMinor: 49_900, unusedDays: 45, periodDays: 30 })).toBe(49_900);
    expect(leavingPlanRefund({ paidMinor: 49_900, unusedDays: -2, periodDays: 30 })).toBe(0);
  });

  it('coins give back the price of the purchased coins that are left, rounded down', () => {
    expect(leavingCoinsRefund({ grossMinor: 49_900, remaining: 100, originalAmount: 550 })).toBe(9_072);
    expect(leavingCoinsRefund({ grossMinor: 49_900, remaining: 550, originalAmount: 550 })).toBe(49_900);
    expect(leavingCoinsRefund({ grossMinor: 49_900, remaining: 0, originalAmount: 550 })).toBe(0);
  });

  it('applies only in the countries of the list, which is empty by default', () => {
    expect(countryListed({ mode: 'ONLY', countries: [] }, 'KG')).toBe(false);
    expect(countryListed({ mode: 'ONLY', countries: ['KG'] }, 'KG')).toBe(true);
    expect(countryListed({ mode: 'ALL_EXCEPT', countries: ['KG'] }, 'DE')).toBe(true);
    expect(countryListed({ mode: 'ALL_EXCEPT', countries: [] }, null)).toBe(false);
  });
});
