import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { ADMIN_INTEGRATIONS } from '@platform/contracts';
import { ADMOB_REPORTING } from '../../ads/admob-reporting';
import { INTEGRATIONS, vaultName } from './catalog';

const SRC = join(__dirname, '..', '..', '..');
const ADMIN = join(SRC, 'modules', 'admin');

/** Code of the build outside the admin module and outside the tests. */
function sources(dir: string): { path: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path === ADMIN ? [] : sources(path);
    if (!entry.name.endsWith('.ts') || /spec\.ts$/.test(entry.name)) return [];
    return [{ path: relative(SRC, path).split(sep).join('/'), text: readFileSync(path, 'utf8') }];
  });
}

describe('[W2-5] the integrations that A32 offers', () => {
  const readers = sources(SRC).filter(({ text }) => /\bvault\.get\(/.test(text));

  it('are each read by an adapter of this build, so a saved credential is never a connection that does nothing', () => {
    for (const key of Object.keys(INTEGRATIONS)) {
      const named = readers.filter(({ text }) => text.includes(`'${key}'`)).map(({ path }) => path);
      expect([key, named.length > 0]).toEqual([key, true]);
    }
    // No adapter reads these yet (Stripe, the stores and Cloudflare Stream wait for theirs), so they are not offered.
    for (const key of ['stripe', 'google-play', 'apple-app-store', 'streaming']) {
      expect([key, Object.hasOwn(INTEGRATIONS, key)]).toEqual([key, false]);
    }
  });

  it('are keys of the contract, with the permission it names', () => {
    for (const key of Object.keys(INTEGRATIONS))
      expect([key, Object.hasOwn(ADMIN_INTEGRATIONS, key)]).toEqual([key, true]);
  });

  it('give AdMob exactly the fields its revenue report reads', () => {
    expect(INTEGRATIONS.admob!.fields.map(({ name }) => vaultName(name))).toEqual([
      ...ADMOB_REPORTING.fields,
    ]);
    expect(INTEGRATIONS.admob!.fields.filter(({ isSecret }) => isSecret).map(({ name }) => name)).toEqual([
      'clientSecret',
      'refreshToken',
    ]);
  });
});
