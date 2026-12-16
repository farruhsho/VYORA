#!/usr/bin/env node
/**
 * Unit economics of the platform. Plain Node, no dependencies.
 *
 *   node tools/finance/model.mjs            print every table
 *   node tools/finance/model.mjs --write    put the tables into docs/FINANCIAL_MODEL.md
 *   node tools/finance/model.mjs --check    fail if the document differs from the model or an input has no source
 *
 * Inputs: tools/finance/assumptions.json. Change a value there, never here.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const DOCUMENT = join(HERE, '..', '..', 'docs', 'FINANCIAL_MODEL.md');
export const CASES = ['pessimistic', 'realistic', 'optimistic'];
export const MARKETS = ['centralAsia', 'india', 'us'];

export const loadAssumptions = () => JSON.parse(readFileSync(join(HERE, 'assumptions.json'), 'utf8'));

/** An input either has one value or one value per case. */
export const pick = (input, scenario) => (input[scenario] !== undefined ? input[scenario] : input.value);

// ---------------------------------------------------------------- behaviour

/**
 * Expected active days per install in [0, days). Day 0 always counts. Retention follows a power law
 * r(d) = D1 * d^-b through the two published points, day 1 and day 30.
 */
export function activeDays(d1, d30, days) {
  const b = Math.log(d1 / d30) / Math.log(30);
  let sum = 1;
  for (let d = 1; d < days; d += 1) sum += d1 * d ** -b;
  return sum;
}

// --------------------------------------------------------------- production

/** USD per finished minute, line by line. */
export function productionPerMinute(a, scenario, videoPerSecond = pick(a.production.videoPerSecond, scenario)) {
  const p = a.production;
  const lines = {
    video: 60 * pick(p.takes, scenario) * videoPerSecond,
    stills: p.shotsPerMinute.value * p.stillCandidates.value * p.stillPrice.value,
    script: p.scriptAndSheets.value,
    sound:
      (p.dialogueChars.value / 1000) * p.ttsPer1k.value +
      60 * p.speakingFaceShare.value * p.lipSyncPerSecond.value +
      p.musicAndEffects.value,
    dubs: pick(p.extraDubs, scenario) * p.dubPerMinute.value,
    people: pick(p.humanHoursPerMinute, scenario) * p.humanRate.value,
  };
  const machine = lines.video + lines.stills + lines.script + lines.sound + lines.dubs;
  return { ...lines, machine, total: machine + lines.people };
}

export const seasonMinutes = (a) => a.product.episodesPerSeason.value * a.product.minutesPerEpisode.value;
export const seasonCost = (a, scenario) => productionPerMinute(a, scenario).total * seasonMinutes(a);

// -------------------------------------------------------------- price of things

/** What is left of 1 USD paid by a customer after VAT, channel fee and refunds. */
export const keepRate = (market, scenario, a, kind) =>
  (1 / (1 + market.vat.value)) * (1 - market[kind === 'coins' ? 'coinFee' : 'subscriptionFee'].value) * (1 - pick(a.behaviour.refundShare, scenario));

export function coinValue(a, marketId, scenario = 'realistic') {
  const market = a.markets[marketId];
  const gross = (a.product.packUsd.value / a.product.packCoins.value) * market.priceIndex.value;
  return { gross, net: gross * keepRate(market, scenario, a, 'coins') };
}

/** What a Kyrgyz company keeps of a card sale on its own site, as shares of the price the viewer pays. */
export function kyrgyzSale(a, regime) {
  const k = a.kyrgyzstan;
  const park = regime === 'park';
  const net = park ? 1 : 1 / (1 + k.vat.value);
  const parts = {
    vat: 1 - net,
    salesTax: park ? 0 : net * k.salesTax.value,
    park: park ? k.parkSingleTax.value + k.parkFee.value : 0,
    acquirer: k.acquirer.value,
  };
  return { ...parts, left: 1 - Object.values(parts).reduce((sum, x) => sum + x, 0) };
}

/** Net income of one verified rewarded unlock (one ad). */
export const unlockValue = (a, marketId, scenario) =>
  (pick(a.markets[marketId].ecpm, scenario) / 1000) * (1 - pick(a.behaviour.adDeductions, scenario));

// --------------------------------------------------------- one install, one market

export function cohort(a, marketId, scenario) {
  const market = a.markets[marketId];
  const b = a.behaviour;
  const at = (input) => pick(input, scenario);

  const days = activeDays(at(b.retentionD1), at(b.retentionD30), b.horizonDays.value);
  const days30 = activeDays(at(b.retentionD1), at(b.retentionD30), 30);
  const minutes = days * at(b.minutesPerActiveDay);
  const hours = minutes / 60;

  const adPerDay = at(b.rewardedUnlocksPerActiveDay) * unlockValue(a, marketId, scenario);
  const adNet = adPerDay * days;

  const arppuFirstMonth = at(market.firstMonthPerPayer);
  const payerGross = at(market.payerShare) * arppuFirstMonth * at(market.tail);
  const planShare = a.company.planShare.value;
  const keep = planShare * keepRate(market, scenario, a, 'plans') + (1 - planShare) * keepRate(market, scenario, a, 'coins');
  const payerNet = payerGross * keep;

  const serving = minutes * at(a.delivery.allInPerMin);
  const support = at(b.supportPerInstall);
  const ltv = adNet + payerNet - serving - support;

  const cac = at(market.cpi) * at(market.paidShare);
  const content = seasonCost(a, scenario) / at(b.viewersPerSeason);
  const income = adNet + payerGross / (1 + market.vat.value);

  return {
    days, hours,
    arpu: adPerDay * days30 + at(market.payerShare) * arppuFirstMonth,
    arppu: arppuFirstMonth,
    adNet, payerGross, payerNet, serving, support, ltv, cac,
    cacPerPayer: cac / at(market.payerShare),
    ltvToCac: ltv / cac,
    payback: paybackDays(a, marketId, scenario, { adPerDay, keep, serving, support, cac }),
    content,
    income,
    grossMargin: (ltv - content) / income,
    profitOrganic: ltv - content,
    profitPaid: ltv - content - cac,
    incomePerHour: income / hours,
    costPerHour: (payerGross / (1 + market.vat.value) - payerNet + serving + support + content) / hours,
    cacPerHour: cac / hours,
  };
}

/** First day on which cumulative contribution covers CAC; null when it does not happen inside the horizon. */
function paybackDays(a, marketId, scenario, { adPerDay, keep, serving, support, cac }) {
  const market = a.markets[marketId];
  const b = a.behaviour;
  const [d1, d30] = [pick(b.retentionD1, scenario), pick(b.retentionD30, scenario)];
  const exponent = Math.log(d1 / d30) / Math.log(30);
  const horizon = b.horizonDays.value;
  const total = activeDays(d1, d30, horizon);
  const first = pick(market.payerShare, scenario) * pick(market.firstMonthPerPayer, scenario) * keep;
  const tail = first * (pick(market.tail, scenario) - 1);
  let sum = -support;
  for (let d = 0; d < horizon; d += 1) {
    const active = d === 0 ? 1 : d1 * d ** -exponent;
    sum += active * adPerDay - (active / total) * serving;
    sum += d < 30 ? first / 30 : tail / (horizon - 30);
    if (sum >= cac) return d + 1;
  }
  return null;
}

// --------------------------------------------------------------- free viewer

/** Rewarded unlocks per active day that pay for a viewer who never buys anything. */
export function unlocksNeeded(a, marketId, scenario) {
  const c = cohort(a, marketId, scenario);
  const value = unlockValue(a, marketId, scenario);
  const perDay = (usd) => usd / c.days / value;
  return {
    value,
    streaming: (pick(a.behaviour.minutesPerActiveDay, scenario) * a.delivery.r2MarginalPerMin.value) / value,
    service: perDay(c.serving + c.support),
    serviceAndContent: perDay(c.serving + c.support + c.content),
    everything: perDay(c.serving + c.support + c.content + c.cac),
  };
}

/** Viewers of a season that must exist before coin income covers its production cost. */
export function viewersForCoinPrice(a, marketId, scenario, coins) {
  const perViewer = pick(a.markets[marketId].payerShare, scenario) * a.product.episodesBoughtPerPayer.value * coins * coinValue(a, marketId, scenario).net;
  return seasonCost(a, scenario) / perViewer;
}

export function coinPriceForViewers(a, marketId, scenario, viewers) {
  const bought = viewers * pick(a.markets[marketId].payerShare, scenario) * a.product.episodesBoughtPerPayer.value;
  return seasonCost(a, scenario) / bought / coinValue(a, marketId, scenario).net;
}

/**
 * Test rule for the daily limit: the relative drop in payers that eats the extra ad income of a higher limit,
 * when a share of viewers uses the whole limit every active day.
 */
export function tolerablePayerLoss(a, marketId, scenario, low, high, shareAtLimit) {
  const c = cohort(a, marketId, scenario);
  return ((high - low) * unlockValue(a, marketId, scenario) * c.days * shareAtLimit) / c.payerNet;
}

/** Coins to charge per generated second if generation is ever sold to creators. */
export const coinsPerGeneratedSecond = (a, marketId, scenario = 'realistic') =>
  pick(a.production.videoPerSecond, scenario) / (1 - a.company.generationMargin.value) / coinValue(a, marketId, scenario).net;

/** Organic installs a month that pay for the content plan and the fixed costs. null when an install loses money. */
export function breakEvenInstalls(a, marketId, scenario, paid = false) {
  const c = cohort(a, marketId, scenario);
  const perInstall = c.ltv - (paid ? c.cac : 0);
  if (perInstall <= 0) return null;
  return (a.company.seasonsPerMonth.value * seasonCost(a, scenario) + pick(a.company.fixedMonthly, scenario)) / perInstall;
}

// ----------------------------------------------------------------- formatting

const usd = (x, digits) => {
  const abs = Math.abs(x);
  const d = digits ?? (abs >= 100 ? 0 : abs >= 1 ? 2 : abs >= 0.1 ? 3 : abs >= 0.001 ? 4 : 6);
  return `${x < 0 ? '-' : ''}$${abs.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};
const num = (x, d = 0) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Counts of people are guesses: two significant digits are already generous. */
const round2 = (x) => {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 1);
  return num(Math.round(x / unit) * unit);
};
const pct = (x, d = 0) => (x < -1 ? 'below -100%' : `${(x * 100).toFixed(d)}%`);
const range = (f) => CASES.map(f).join(' / ');
const table = (head, rows) =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

// --------------------------------------------------------------------- tables

export function buildTables(a) {
  const label = (m) => a.markets[m].label;
  const everyCase = (fn) => MARKETS.flatMap((m) => CASES.map((s) => [label(m), s, ...fn(cohort(a, m, s), m, s)]));
  const tables = {};

  tables.inputs = table(
    ['Input (pessimistic / realistic / optimistic)', ...MARKETS.map(label), 'Confidence'],
    [
      ['Rewarded eCPM, our share', ...MARKETS.map((m) => range((s) => usd(pick(a.markets[m].ecpm, s), 2))), 'low'],
      ['Installs that ever pay', ...MARKETS.map((m) => range((s) => pct(pick(a.markets[m].payerShare, s), 1))), 'low'],
      ['First-month spend of a payer (ARPPU)', ...MARKETS.map((m) => range((s) => usd(pick(a.markets[m].firstMonthPerPayer, s), 2))), 'low to medium'],
      ['Cost per install (CPI)', ...MARKETS.map((m) => range((s) => usd(pick(a.markets[m].cpi, s), 2))), 'low'],
      ['Installs that are bought', ...MARKETS.map((m) => range((s) => pct(pick(a.markets[m].paidShare, s)))), 'medium (US)'],
      ['VAT inside the price', ...MARKETS.map((m) => pct(a.markets[m].vat.value, 1)), 'medium'],
      ['Store and card fee, plans / coins', ...MARKETS.map((m) => `${pct(a.markets[m].subscriptionFee.value, 1)} / ${pct(a.markets[m].coinFee.value, 1)}`), 'medium'],
    ],
  );

  const cost = Object.fromEntries(CASES.map((s) => [s, productionPerMinute(a, s)]));
  const line = (name, key) => [name, ...CASES.map((s) => usd(cost[s][key], 2))];
  tables.production = table(
    ['USD per finished minute', ...CASES],
    [
      line('Video, 720p', 'video'),
      line('First frames', 'stills'),
      line('Script, story memory, character sheets', 'script'),
      line('Original voice, lip sync, music, effects', 'sound'),
      line('Extra dubs without lip sync', 'dubs'),
      line('**Machines, total**', 'machine'),
      line('People: direction, edit, language check', 'people'),
      line('**All-in**', 'total'),
      [`**Episode of ${a.product.minutesPerEpisode.value} min**`, ...CASES.map((s) => usd(cost[s].total * a.product.minutesPerEpisode.value, 0))],
      [`**Season, ${a.product.episodesPerSeason.value} episodes, ${seasonMinutes(a)} min**`, ...CASES.map((s) => usd(seasonCost(a, s), 0))],
    ],
  );

  const gpu = a.production.localGpuSecondsPerOutputSecond.value;
  const takes = pick(a.production.takes, 'realistic');
  const laptopHours = (60 * takes * gpu) / 3600;
  const cloudHours = laptopHours / a.production.cloudSpeedup.value;
  tables.ownGpu = table(
    ['Own generation, Wan 2.2 5B, 704x1280, 3 takes', 'Hours per finished minute', 'Season', 'Video cost per finished minute'],
    [
      ['RTX 4070 Laptop, measured speed', num(laptopHours, 1), `${num((laptopHours * seasonMinutes(a)) / 24)} days without a pause`, 'electricity only'],
      ['Rented RTX 4090, speed assumed 2.5x', num(cloudHours, 1), `${num((cloudHours * seasonMinutes(a)) / 24)} days on one card`, usd(cloudHours * a.production.cloudGpuPerHour.value, 2)],
      ['Paid API, realistic case', 'minutes', 'days', usd(cost.realistic.video, 2)],
    ],
  );

  const episode = a.product.minutesPerEpisode.value;
  const routes = [['Own packaging on R2', 'r2MarginalPerMin'], ['Bunny CDN', 'bunnyPerMin'], ['Cloudflare Stream', 'streamPerMin']];
  tables.delivery = table(
    ['Delivery route', 'Per viewing hour', `Per episode of ${episode} min`, ...MARKETS.map((m) => `Share of one ad, ${label(m)}`)],
    [
      ...routes.map(([name, key]) => {
        const perMin = a.delivery[key].value;
        return [name, usd(perMin * 60), usd(perMin * episode), ...MARKETS.map((m) => pct((perMin * episode) / unlockValue(a, m, 'realistic'), 1))];
      }),
      ['All servers included, 100,000 min a month', usd(a.delivery.allInPerMin.pessimistic * 60), usd(a.delivery.allInPerMin.pessimistic * episode), ...MARKETS.map((m) => pct((a.delivery.allInPerMin.pessimistic * episode) / unlockValue(a, m, 'realistic'), 1))],
      ['All servers included, 1,000,000 min a month', usd(a.delivery.allInPerMin.realistic * 60), usd(a.delivery.allInPerMin.realistic * episode), ...MARKETS.map((m) => pct((a.delivery.allInPerMin.realistic * episode) / unlockValue(a, m, 'realistic'), 1))],
    ],
  );

  const limit = a.product.rewardedDailyLimit.value;
  const need = (x) => (x < 0.1 ? 'under 0.1' : x > limit ? `**${x > 99 ? 'over 99' : num(x, 1)}**` : num(x, 1));
  tables.freeViewer = table(
    ['Market', 'Case', 'One verified ad earns', 'Streaming alone (R2)', 'All servers and support', '+ share of a season', '+ average cost of winning the viewer'],
    MARKETS.flatMap((m) => CASES.map((s) => {
      const n = unlocksNeeded(a, m, s);
      return [label(m), s, usd(n.value), need(n.streaming), need(n.service), need(n.serviceAndContent), need(n.everything)];
    })),
  );

  const locked = a.product.episodesPerSeason.value - a.product.freeEpisodes.value;
  const coins = a.product.coinsPerEpisode.value;
  tables.limit = table(
    ['Market (realistic)', 'One ad earns', `One ${coins}-coin unlock earns`, 'Ads that replace one coin unlock', 'Break-even share of replaced unlocks', 'Installs that ever pay'],
    MARKETS.map((m) => {
      const ad = unlockValue(a, m, 'realistic');
      const coin = coins * coinValue(a, m).net;
      return [label(m), usd(ad), usd(coin), num(coin / ad), pct(ad / coin, 1), pct(pick(a.markets[m].payerShare, 'realistic'), 1)];
    }),
  );
  tables.limitTime = table(
    ['Daily limit', 'Days to finish a season free', 'Time a day to use the limit fully'],
    [5, 10, limit, 20].map((n) => [String(n), String(Math.ceil(locked / n)), `${num((n * (episode * 60 + a.product.adSeconds.value)) / 60)} min`]),
  );

  tables.limitTest = table(
    [`Payers we may lose when the limit is ${limit} instead of 5`, ...MARKETS.map(label)],
    [0.05, 0.1, 0.25].map((share) => [`${pct(share)} of viewers use the whole limit every active day`, ...MARKETS.map((m) => pct(tolerablePayerLoss(a, m, 'realistic', 5, limit, share), 1))]),
  );
  tables.filmRule = table(
    ['One ad opens', ...MARKETS.map((m) => `Ad income per viewing hour, ${label(m)}`), 'All servers per viewing hour'],
    [episode, 3, 5, 10, seasonMinutes(a)].map((min) => [`${min} min`, ...MARKETS.map((m) => usd((60 / min) * unlockValue(a, m, 'realistic'))), usd(a.delivery.allInPerMin.realistic * 60)]),
  );
  tables.generation = table(
    [`Generation sold to creators, ${pct(a.company.generationMargin.value)} margin`, ...MARKETS.map(label)],
    [['One second, 720p', 1], ['A 5-second clip', 5]].map(([name, seconds]) => [name, ...MARKETS.map((m) => {
      const coinsDue = Math.ceil(coinsPerGeneratedSecond(a, m) * seconds);
      return `${num(coinsDue)} coins (${usd(coinsDue * coinValue(a, m).gross, 2)})`;
    })]),
  );

  const audiences = [5000, 25000, 50000, 100000];
  tables.coinPrice = table(
    ['Market (realistic)', ...audiences.map((n) => `${num(n)} viewers`), ...[40, 50, 60].map((c) => `Viewers needed at ${c} coins`)],
    MARKETS.map((m) => [
      label(m),
      ...audiences.map((n) => `${num(Math.ceil(coinPriceForViewers(a, m, 'realistic', n)))} coins`),
      ...[40, 50, 60].map((c) => round2(viewersForCoinPrice(a, m, 'realistic', c))),
    ]),
  );
  tables.seasonPrice = table(
    ['Market', `Episode, ${coins} coins`, `Season, ${locked} locked episodes`, 'Same with the 20% bundle', 'Monthly plan', 'What we keep of the bundle'],
    MARKETS.map((m) => {
      const { gross, net } = coinValue(a, m);
      return [label(m), usd(coins * gross, 2), usd(coins * locked * gross, 2), usd(coins * locked * gross * 0.8, 2), usd(a.markets[m].plans.monthly, 2), usd(coins * locked * net * 0.8, 2)];
    }),
  );

  tables.plans = table(
    ['Market', 'Plan', 'Price', 'We keep after VAT, fee, refunds', 'Servers at 30 min a day', 'Servers at 120 min a day', 'Margin at 120 min a day'],
    MARKETS.flatMap((m) => [['weekly', 7], ['monthly', 30], ['annual', 365]].map(([plan, days]) => {
      const price = a.markets[m].plans[plan];
      const net = price * keepRate(a.markets[m], 'realistic', a, 'plans');
      const serve = (min) => days * min * a.delivery.allInPerMin.realistic;
      return [label(m), plan, usd(price, 2), usd(net, 2), usd(serve(30), 2), usd(serve(120), 2), pct((net - serve(120)) / net)];
    })),
  );

  const packs = [0.99, 2.99, 4.99, 9.99, 19.99];
  tables.packFees = table(
    ['Fee as a share of the price', ...packs.map((p) => usd(p, 2))],
    a.channels.map((c) => [c.label, ...packs.map((p) => pct(Math.max(p * c.percent, c.min) / p + c.fixed / p, 1))]),
  );

  const regimes = ['general', 'park'].map((r) => kyrgyzSale(a, r));
  tables.kyrgyzSale = table(
    ['Of 100 som paid by card on our site', 'General regime', 'Creative Industries Park'],
    [['VAT', 'vat'], ['Sales tax', 'salesTax'], ['Single tax and park fee', 'park'], ['Card acquirer', 'acquirer'], ['**Left before refunds**', 'left']]
      .map(([name, key]) => [name, ...regimes.map((r) => num(r[key] * 100, 1))])
      .concat([['Profit tax on what remains after costs', pct(a.kyrgyzstan.profitTax.value), '0%']]),
  );

  const payback = (c) => (c.payback === null ? 'never' : `${c.payback} days`);
  tables.units = table(
    ['Market', 'Case', 'ARPU, first month', 'ARPPU', 'LTV per install', 'CAC per install', 'CAC per payer', 'LTV/CAC', 'Payback', `Highest CPI we can pay at LTV/CAC ${a.company.ltvToCacTarget.value}`],
    everyCase((c) => [usd(c.arpu), usd(c.arppu, 2), usd(c.ltv), usd(c.cac), usd(c.cacPerPayer, 2), num(c.ltvToCac, 2), payback(c), c.ltv > 0 ? usd(c.ltv / a.company.ltvToCacTarget.value) : 'none']),
  );
  tables.margins = table(
    ['Market', 'Case', 'Income per install', 'of it ads', 'Gross margin after content', 'Result, organic install', 'Result, average install', 'Income per viewing hour', 'Cost per viewing hour', 'Marketing per viewing hour'],
    everyCase((c) => [usd(c.income), pct(c.adNet / c.income), pct(c.grossMargin), usd(c.profitOrganic), usd(c.profitPaid), usd(c.incomePerHour), usd(c.costPerHour), usd(c.cacPerHour)]),
  );

  const people = (x) => (x === null ? 'cannot break even' : round2(x));
  tables.breakEven = table(
    ['Market', 'Case', 'Seasons and fixed costs a month', 'Organic installs a month needed', 'Installs a month needed at today\'s paid share'],
    MARKETS.flatMap((m) => CASES.map((s) => [
      label(m), s,
      usd(a.company.seasonsPerMonth.value * seasonCost(a, s) + pick(a.company.fixedMonthly, s), 0),
      people(breakEvenInstalls(a, m, s)), people(breakEvenInstalls(a, m, s, true)),
    ])),
  );

  tables.sensitivity = sensitivity(a, label);
  tables.budget = budget(a, cost.realistic);
  return tables;
}

/** Organic installs a month to break even in the realistic case when one input moves by half. */
function sensitivity(a, label) {
  const moved = (path, factor) => {
    const copy = structuredClone(a);
    const target = path.reduce((node, key) => node[key], copy);
    if (target.realistic !== undefined) target.realistic *= factor;
    else target.value *= factor;
    return copy;
  };
  const drivers = [
    ['Share of payers', (m) => ['markets', m, 'payerShare']],
    ['Spend per payer', (m) => ['markets', m, 'firstMonthPerPayer']],
    ['Rewarded eCPM, or unlocks a day', (m) => ['markets', m, 'ecpm']],
    ['Price of generated video', () => ['production', 'videoPerSecond']],
    ['Human hours per minute', () => ['production', 'humanHoursPerMinute']],
    ['Fixed costs', () => ['company', 'fixedMonthly']],
  ];
  return table(
    ['Input moved (worse by half / better by half)', ...MARKETS.map(label)],
    [
      ['Base', ...MARKETS.map((m) => round2(breakEvenInstalls(a, m, 'realistic')))],
      ...drivers.map(([name, path], i) => [name, ...MARKETS.map((m) => {
        const [worse, better] = i < 3 ? [0.5, 1.5] : [1.5, 0.5];
        return [worse, better].map((f) => round2(breakEvenInstalls(moved(path(m), f), m, 'realistic'))).join(' / ');
      })]),
    ],
  );
}

/** Money the founder must be ready to spend, gate by gate. Nothing is spent without his approval. */
function budget(a, cost) {
  const pilotMinutes = 3 * 5 * a.product.minutesPerEpisode.value;
  const restMinutes = seasonMinutes(a) - 5 * a.product.minutesPerEpisode.value;
  const c = a.company;
  const rows = [
    ['0', 'Store accounts: Google once, Apple for a year', c.playRegistration.value + c.appleDeveloper.value, 'Legal entity decided'],
    ['1', 'Model benchmark, five models', c.modelBenchmark.value, 'One pipeline holds a face for 20 shots'],
    ['2', `Pilots: 3 ideas x 5 episodes, ${num(pilotMinutes, 1)} min, machines only`, pilotMinutes * cost.machine, 'One pilot keeps at least half of its viewers to episode 5'],
    ['3', `Rest of the winning season, ${num(restMinutes, 1)} min, all-in`, restMinutes * cost.total, 'Season finished and checked'],
    ['4', 'Three months of servers', 3 * c.infraBetaMonthly.value, 'Measured payers, eCPM and unlocks a day replace the guesses'],
  ];
  const total = rows.reduce((sum, r) => sum + r[2], 0);
  return table(['Gate', 'What', 'USD', 'Open the next gate when'], [...rows.map((r) => [r[0], r[1], usd(r[2], 0), r[3]]), ['', '**Total**', `**${usd(total, 0)}**`, '']]);
}

// ---------------------------------------------------------------- input checks

/** Every leaf input must say where it comes from. Returns the list of problems. */
export function checkAssumptions(a) {
  const problems = [];
  const kinds = new Set(['SOURCED', 'DERIVED', 'ASSUMPTION']);
  const levels = new Set(['high', 'medium', 'low']);
  const visit = (node, path) => {
    if (node === null || typeof node !== 'object') return;
    if (node.kind !== undefined) {
      if (!kinds.has(node.kind)) problems.push(`${path}: unknown kind ${node.kind}`);
      if (!levels.has(node.confidence)) problems.push(`${path}: unknown confidence ${node.confidence}`);
      if (!node.note) problems.push(`${path}: no note`);
      if (!node.sources?.length) problems.push(`${path}: no source`);
      for (const id of node.sources ?? []) if (!a.sources[id]) problems.push(`${path}: source ${id} is not listed`);
      return;
    }
    for (const [key, child] of Object.entries(node)) visit(child, path ? `${path}.${key}` : key);
  };
  for (const section of ['product', 'behaviour', 'delivery', 'production', 'kyrgyzstan', 'company']) {
    for (const [key, input] of Object.entries(a[section])) {
      if (input.kind === undefined) problems.push(`${section}.${key}: no kind`);
    }
    visit(a[section], section);
  }
  for (const id of MARKETS) {
    for (const [key, input] of Object.entries(a.markets[id])) {
      if (key !== 'label' && input.kind === undefined) problems.push(`markets.${id}.${key}: no kind`);
    }
    visit(a.markets[id], `markets.${id}`);
  }
  for (const [id, source] of Object.entries(a.sources)) if (!source.read || !source.title) problems.push(`source ${id}: title or date missing`);
  return problems;
}

/** Replaces the text between <!-- table:NAME --> and <!-- /table --> with the table of that name. */
export function injectTables(text, tables) {
  const used = new Set();
  const result = text.replace(/<!-- table:(\w+) -->[\s\S]*?<!-- \/table -->/g, (_, name) => {
    if (!tables[name]) throw new Error(`The document asks for an unknown table: ${name}`);
    used.add(name);
    return `<!-- table:${name} -->\n${tables[name]}\n<!-- /table -->`;
  });
  const missing = Object.keys(tables).filter((name) => !used.has(name));
  if (missing.length) throw new Error(`The document does not show: ${missing.join(', ')}`);
  return result;
}

function main(args) {
  const a = loadAssumptions();
  const problems = checkAssumptions(a);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  const tables = buildTables(a);
  if (args.includes('--write') || args.includes('--check')) {
    const current = readFileSync(DOCUMENT, 'utf8').replaceAll('\r\n', '\n');
    const next = injectTables(current, tables);
    if (args.includes('--write')) {
      writeFileSync(DOCUMENT, next);
      console.log(`Wrote ${Object.keys(tables).length} tables to ${DOCUMENT}`);
    } else if (next !== current) {
      console.error('docs/FINANCIAL_MODEL.md is out of date: run node tools/finance/model.mjs --write');
      process.exit(1);
    } else console.log(`OK: ${Object.keys(tables).length} tables match the model, every input has a source`);
    return;
  }
  for (const [name, text] of Object.entries(tables)) console.log(`\n## ${name}\n\n${text}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
