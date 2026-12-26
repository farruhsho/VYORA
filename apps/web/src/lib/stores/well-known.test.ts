// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appAdsTxt, appleAppSiteAssociation, assetLinks, fingerprints } from './well-known';

const PRINT = Array.from({ length: 32 }, (_, i) => (i + 16).toString(16).toUpperCase()).join(':');

afterEach(() => vi.unstubAllEnvs());

describe('store files of the site root', () => {
  it('are missing until the owner sets them', () => {
    vi.stubEnv('ANDROID_SHA256_CERT_FINGERPRINTS', '');
    vi.stubEnv('APPLE_TEAM_ID', '');
    vi.stubEnv('ADMOB_PUBLISHER_ID', '');
    expect(assetLinks()).toBeNull();
    expect(appleAppSiteAssociation()).toBeNull();
    expect(appAdsTxt()).toBeNull();
  });

  it('read fingerprints with or without colons and refuse a malformed one', () => {
    expect(fingerprints(`${PRINT.replaceAll(':', '').toLowerCase()}, ${PRINT}`)).toEqual([PRINT]);
    expect(fingerprints('AB:CD')).toBeNull();
  });

  it('build the files from the values', () => {
    vi.stubEnv('ANDROID_SHA256_CERT_FINGERPRINTS', PRINT);
    vi.stubEnv('APPLE_TEAM_ID', 'abcde12345');
    vi.stubEnv('ADMOB_PUBLISHER_ID', 'ca-app-pub-1234567890123456');
    expect(assetLinks()).toEqual([
      expect.objectContaining({
        target: { namespace: 'android_app', package_name: 'com.dastovia.app', sha256_cert_fingerprints: [PRINT] },
      }),
    ]);
    expect(JSON.stringify(appleAppSiteAssociation())).toContain('ABCDE12345.com.dastovia.app');
    expect(appAdsTxt()).toBe('google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n');
  });
});
