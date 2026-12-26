'use client';

import { Section } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { SpendLimitsLine } from '@/features/spend-limits/SpendLimitsLine';
import { Integrations } from './Integrations';
import { UnencryptedAddressWarning } from './SellerParts';
import { VIDEO_SELLERS, isVideoSeller } from './sellers';

/**
 * The two sellers of the paid model HappyWan, fal.ai first (D-045): their keys, and under them what is still missing before
 * the owner can shoot with it, the spending limits and the studio itself.
 */
export function VideoSellers() {
  const e = useEconomyText();
  return (
    <Section id="video-sellers" title={e('sellersTitle')} body={e('sellersBody')} bodyVisible>
      <UnencryptedAddressWarning />
      <Integrations only={isVideoSeller} order={VIDEO_SELLERS} />
      <SpendLimitsLine />
    </Section>
  );
}
