import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CASES, MARKETS, activeDays, breakEvenInstalls, buildTables, checkAssumptions, cohort, coinPriceForViewers, coinValue,
  injectTables, kyrgyzSale, loadAssumptions, productionPerMinute, unlockValue, unlocksNeeded, viewersForCoinPrice,
} from './model.mjs';

const a = loadAssumptions();
const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);

test('every input has a kind, a confidence, a note and a listed source', () => {
  assert.deepEqual(checkAssumptions(a), []);
  const broken = structuredClone(a);
  broken.markets.us.ecpm.sources = ['NOPE'];
  delete broken.product.packUsd.kind;
  assert.equal(checkAssumptions(broken).length, 2);
});

test('the retention curve passes through day 1 and day 30', () => {
  near(activeDays(0.15, 0.02, 2) - activeDays(0.15, 0.02, 1), 0.15);
  near(activeDays(0.15, 0.02, 31) - activeDays(0.15, 0.02, 30), 0.02);
});

test('production cost: hand calculation of the realistic case', () => {
  // 60 s x 3 takes x 0.10 + 45 stills x 0.05 + 0.37 + (0.064 + 0.42 + 0.21) + 2 x 0.10 + 1.5 h x 8
  near(productionPerMinute(a, 'realistic').total, 18 + 2.25 + 0.37 + 0.694 + 0.2 + 12);
});

test('one ad and one coin: hand calculation', () => {
  near(unlockValue(a, 'us', 'realistic'), 0.0132 * 0.95);
  near(coinValue(a, 'centralAsia').net, (9.99 / 1150) * 0.3 / 1.133 * 0.886 * 0.97);
});

test('a Kyrgyz card sale: hand calculation', () => {
  near(kyrgyzSale(a, 'general').left, 1 / 1.12 - 0.02 / 1.12 - 0.035);
  near(kyrgyzSale(a, 'park').left, 1 - 0.01 - 0.035);
});

test('cases are ordered and the break-even points solve their own equations', () => {
  for (const m of MARKETS) {
    const [low, mid, high] = CASES.map((s) => cohort(a, m, s));
    assert.ok(low.ltv < mid.ltv && mid.ltv < high.ltv, m);
    assert.ok(low.cac > mid.cac && mid.cac > high.cac, m);

    const viewers = viewersForCoinPrice(a, m, 'realistic', 40);
    near(coinPriceForViewers(a, m, 'realistic', viewers), 40, 1e-6);

    const n = unlocksNeeded(a, m, 'realistic');
    near(n.service * n.value * mid.days, mid.serving + mid.support, 1e-9);

    const installs = breakEvenInstalls(a, m, 'realistic');
    near(installs * mid.ltv, 2 * productionPerMinute(a, 'realistic').total * 90 + 2000, 1e-6);
  }
});

test('a losing install has no break-even point and no payback', () => {
  assert.equal(breakEvenInstalls(a, 'us', 'realistic', true), null);
  assert.equal(cohort(a, 'us', 'realistic').payback, null);
  assert.ok(cohort(a, 'us', 'optimistic').payback < 30);
});

test('tables go into their markers, and a forgotten or unknown table is an error', () => {
  const tables = { one: '| a |' };
  assert.equal(injectTables('x\n<!-- table:one -->\nold\n<!-- /table -->\ny', tables), 'x\n<!-- table:one -->\n| a |\n<!-- /table -->\ny');
  assert.throws(() => injectTables('no markers', tables), /does not show/);
  assert.throws(() => injectTables('<!-- table:two --><!-- /table -->', tables), /unknown table/);
  assert.ok(Object.values(buildTables(a)).every((t) => !/NaN|undefined|Infinity/.test(t)));
});
