'use client';

import { ExternalLink } from 'lucide-react';
import { Banner } from '@/components/ui/Banner';
import type { EconomyKey } from '@/features/economy/text';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useUnencryptedAddress } from '@/lib/utils/address';
import { SELLER_GUIDE, SELLER_MONEY, type FieldGuide, type VideoSeller } from './sellers';

/** Where the owner enters keys: the computer that runs the site, where nothing crosses a network. */
export const SAFE_ADMIN_ADDRESS = 'http://localhost:3000/admin';

/** A page of the seller itself, in a new tab. */
export function OfficialLink({ href, label }: { href: string; label: EconomyKey }) {
  const e = useEconomyText();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-link underline-offset-4 hover:underline"
    >
      {e(label)}
      <ExternalLink size={14} strokeWidth={1.75} className="shrink-0" aria-hidden />
      <span className="sr-only">{e('opensNewTab')}</span>
    </a>
  );
}

export function WhereToFind({ guide }: { guide: Pick<FieldGuide, 'where' | 'link' | 'href'> }) {
  const e = useEconomyText();
  return (
    <>
      {e(guide.where)} <OfficialLink href={guide.href} label={guide.link} />
    </>
  );
}

/** One short line per value, each with the official page, and one about the money of this seller. */
export function SellerGuide({ seller }: { seller: VideoSeller }) {
  const money = SELLER_MONEY[seller];
  return (
    <ul
      className="mt-3 grid list-disc gap-1.5 ps-5 text-body-sm text-fg-muted"
      data-testid="app-seller-guide"
    >
      {Object.entries(SELLER_GUIDE[seller]).map(([field, guide]) => (
        <li key={field}>
          <WhereToFind guide={guide} />
        </li>
      ))}
      <li>
        <WhereToFind guide={{ where: money.text, link: money.link, href: money.href }} />
      </li>
    </ul>
  );
}

/**
 * Shown when the page came over plain http from another machine (the home network). A key typed here would cross the
 * network as readable text, so the owner is sent to the computer that runs the site.
 */
export function UnencryptedAddressWarning() {
  const e = useEconomyText();
  const address = useUnencryptedAddress();
  if (!address) return null;
  return (
    <div data-testid="app-unencrypted-address">
      <Banner
        variant="danger"
        live={false}
        title={e('unencryptedTitle')}
        body={
          <>
            <p>{e('unencryptedBody', { address })}</p>
            <p className="mt-1 font-mono break-all text-fg select-all">{SAFE_ADMIN_ADDRESS}</p>
          </>
        }
      />
    </div>
  );
}
