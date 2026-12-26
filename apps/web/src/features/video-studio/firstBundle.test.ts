import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

const RULES = ['one-prompt', 'one-prompt-words', 'minors'];

/** Imported by a file of the web app. */
const imported = vi.hoisted(() => new Set<string>());
const seen =
  (name: string) =>
  <T>(load: () => T) => {
    imported.add(name);
    return load();
  };
vi.mock('@platform/contracts/dist/one-prompt', (load) => seen('one-prompt')(load));
vi.mock('@platform/contracts/dist/one-prompt-words', (load) => seen('one-prompt-words')(load));
vi.mock('@platform/contracts/dist/minors', (load) => seen('minors')(load));

/** Required by another file of the contracts: they are CommonJS, so Node keeps the list. */
const required = () =>
  Object.keys(createRequire(import.meta.url).cache)
    .filter((file) => file.includes(`contracts${path.sep}dist`))
    .map((file) => path.basename(file, '.js'));
const rulesThere = () => RULES.filter((name) => imported.has(name) || required().includes(name));

it('the clip page starts without the rules that divide a text: they are 132 KB', async () => {
  await import('@/features/studio-board/GeneratePage');
  expect(required()).toContain('one-prompt-limits');
  expect(rulesThere()).toEqual([]);

  const { loadClipTools } = await import('./clipPlan');
  await loadClipTools();
  expect(rulesThere()).toEqual(RULES);
  expect([...imported].sort()).toEqual(['minors', 'one-prompt']);
}, 30_000);
