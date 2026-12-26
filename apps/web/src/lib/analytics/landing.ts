import type { RecordMarketingLandingRequest } from '@platform/contracts';
import { newId } from '@/lib/utils/id';

/**
 * The first page of a visit and the labels of the link that led here (UR-08). It is kept in the memory of this page
 * only: no cookie, no storage. The server ties it to the guest session where the rules of consent allow that, and counts
 * it without any id of a person elsewhere. `visitId` is made anew for every page load and says nothing about the person.
 */
let landing: RecordMarketingLandingRequest | null | undefined;
let sending: Promise<void> | undefined;
let linkedLater = false;

const MAX_LABEL = 64;
const MAX_PATH = 1024;

/** What the server should know about this address and the page before it. Null = the visit goes on, nothing new began. */
export function landingOf(
  address: URL,
  referrer: string,
  navigation: string | undefined,
): RecordMarketingLandingRequest | null {
  // A reload and "back" open a page of a visit that was counted already.
  if (navigation === 'reload' || navigation === 'back_forward') return null;
  const from = URL.canParse(referrer) ? new URL(referrer) : null;
  if (from?.origin === address.origin) return null;
  const label = (name: string) => address.searchParams.get(name)?.trim().slice(0, MAX_LABEL) || undefined;
  return {
    landingPath: address.pathname.length > MAX_PATH ? '/' : address.pathname,
    referrerHost: from?.hostname.slice(0, 255) || undefined,
    utmSource: label('utm_source'),
    utmMedium: label('utm_medium'),
    utmCampaign: label('utm_campaign'),
  };
}

/** Call it before anything can change the address. Only the first call of a page counts. */
export function noteLanding(): void {
  if (landing !== undefined) return;
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const found = landingOf(new URL(window.location.href), document.referrer, entry?.type);
  landing = found && { ...found, visitId: newId() };
}

async function send(body: RecordMarketingLandingRequest): Promise<void> {
  // Loaded on first use, like the sender of events.
  const { sendLanding } = await import('./landing-sender');
  await sendLanding(body);
}

/** Once per page, as soon as the server knows who asks. */
export function reportLanding(): void {
  if (landing) sending ??= send(landing);
}

/**
 * The person allowed statistics where silence means no: from now on the visit may be tied to the session. It is sent with
 * the same `visitId`, so the server does not count it twice.
 */
export async function linkLanding(): Promise<void> {
  if (!landing || linkedLater) return;
  linkedLater = true;
  await sending;
  await send(landing);
}

/** For tests. */
export function resetLanding(): void {
  landing = undefined;
  sending = undefined;
  linkedLater = false;
}
