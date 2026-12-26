/** One prompt in the settings of a job: the stored shape, and that the large divider stays out of index.js. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { GenerationSettingsSchema } = require('../dist/index.js');
const loadedByIndex = Object.keys(require.cache);
const { divide } = require('../dist/one-prompt.js');

const TEXT =
  'A black sedan drives through the rain at night. Inside the car, a man in a suit looks at his phone. He says: "Turn around."';

test('one prompt: settings stored before it still parse', () => {
  assert.deepEqual(GenerationSettingsSchema.parse({ resolution: '720p', durationSec: 5 }), {
    resolution: '720p',
    durationSec: 5,
  });
});

test('one prompt: a divided prompt is stored whole, an undivided one with plan null', () => {
  const division = divide(TEXT);
  assert.equal(division.kind, 'film');
  for (const onePrompt of [
    { text: TEXT, how: 'shots', plan: JSON.parse(JSON.stringify(division.plan)) },
    { text: TEXT, how: 'single', plan: null },
  ])
    assert.deepEqual(GenerationSettingsSchema.parse({ onePrompt }), { onePrompt });
});

test('one prompt: a longer text, another way of filming and an unknown field are refused', () => {
  const good = { text: TEXT, how: 'story', plan: null };
  for (const wrong of [{ text: 'a'.repeat(4001) }, { text: '' }, { how: 'auto' }, { plan: {} }, { price: 1 }])
    assert.equal(
      GenerationSettingsSchema.safeParse({ onePrompt: { ...good, ...wrong } }).success,
      false,
      JSON.stringify(wrong).slice(0, 60),
    );
});

test('one prompt: index.js does not load the divider or its word lists', () => {
  const large = loadedByIndex.filter((file) => /one-prompt(-words)?\.js$/.test(file));
  assert.deepEqual(large, []);
});
