/**
 * Files the app stores and ad networks read from the site root. Each one comes from server env and answers 404 until the
 * owner sets it (awaiting configuration): a wrong file is worse than none. See docs/STORE_SUBMISSION.md.
 *
 * ANDROID_PACKAGE_NAME             default com.dastovia.app
 * ANDROID_SHA256_CERT_FINGERPRINTS comma separated, from Play Console > App integrity > App signing (and the upload key)
 * APPLE_TEAM_ID                    10 characters, Apple Developer > Membership
 * APPLE_BUNDLE_ID                  default com.dastovia.app
 * ADMOB_PUBLISHER_ID               pub-XXXXXXXXXXXXXXXX, AdMob > Settings > Account information
 */

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const TEAM_ID = /^[A-Z0-9]{10}$/;
const BUNDLE_ID = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const PUBLISHER_ID = /^pub-\d{10,20}$/;

const env = (name: string): string => process.env[name]?.trim() ?? '';

/** Accepts `AB:CD:…` or the same without colons, any case. Null when any value is malformed. */
export function fingerprints(value: string): string[] | null {
  const items = value
    .split(',')
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean)
    .map((item) => (item.includes(':') ? item : (item.match(/.{1,2}/g) ?? []).join(':')));
  if (items.length === 0 || items.some((item) => !FINGERPRINT.test(item))) return null;
  return [...new Set(items)];
}

export function assetLinks(): object[] | null {
  const prints = fingerprints(env('ANDROID_SHA256_CERT_FINGERPRINTS'));
  const packageName = env('ANDROID_PACKAGE_NAME') || 'com.dastovia.app';
  if (!prints || !BUNDLE_ID.test(packageName)) return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
      target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: prints },
    },
  ];
}

/** Universal links for series and episode pages, and shared web credentials. */
export function appleAppSiteAssociation(): object | null {
  const team = env('APPLE_TEAM_ID').toUpperCase();
  const bundle = env('APPLE_BUNDLE_ID') || 'com.dastovia.app';
  if (!TEAM_ID.test(team) || !BUNDLE_ID.test(bundle)) return null;
  const appId = `${team}.${bundle}`;
  return {
    applinks: {
      details: [
        {
          appIDs: [appId],
          components: [
            { '/': '/*/series/*', comment: 'series and episodes' },
            { '/': '/*/feed*', comment: 'the feed' },
          ],
        },
      ],
    },
    webcredentials: { apps: [appId] },
  };
}

/** IAB app-ads.txt line of the AdMob account. The certification id f08c47fec0942fa0 is Google's own. */
export function appAdsTxt(): string | null {
  const publisher = env('ADMOB_PUBLISHER_ID').replace(/^ca-app-/, '');
  if (!PUBLISHER_ID.test(publisher)) return null;
  return `google.com, ${publisher}, DIRECT, f08c47fec0942fa0\n`;
}
