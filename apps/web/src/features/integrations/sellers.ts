import type { AdminIntegration } from '@platform/contracts';
import type { EconomyKey } from '@/features/economy/text';

/** The sellers of HappyWan, in the order the owner is offered them (D-045). */
export const VIDEO_SELLERS = ['fal-ai', 'alibaba-model-studio'] as const;
export type VideoSeller = (typeof VIDEO_SELLERS)[number];

/** The one with a single value to enter: a beginner is led there first. */
export const FIRST_SELLER: VideoSeller = 'fal-ai';

export const isVideoSeller = (key: string): key is VideoSeller =>
  (VIDEO_SELLERS as readonly string[]).includes(key);

/** Where to find one value: a short line and the official page. */
export interface FieldGuide {
  where: EconomyKey;
  link: EconomyKey;
  href: string;
  /** Shown when the server refuses the value. */
  refused: EconomyKey;
}

/** Official pages, read on 2026-12-23. */
export const SELLER_GUIDE: Readonly<Record<VideoSeller, Readonly<Record<string, FieldGuide>>>> = {
  'fal-ai': {
    apiKey: {
      where: 'sellerFalKey',
      link: 'sellerFalKeyLink',
      href: 'https://fal.ai/dashboard/keys',
      refused: 'sellerFalKeyRefused',
    },
  },
  'alibaba-model-studio': {
    region: {
      where: 'sellerRegion',
      link: 'sellerRegionLink',
      href: 'https://www.alibabacloud.com/help/en/model-studio/base-url',
      refused: 'sellerRegionRefused',
    },
    workspaceId: {
      where: 'sellerWorkspace',
      link: 'sellerWorkspaceLink',
      href: 'https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/workspace',
      refused: 'sellerWorkspaceRefused',
    },
    apiKey: {
      where: 'sellerAlibabaKey',
      link: 'sellerAlibabaKeyLink',
      href: 'https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key',
      refused: 'sellerAlibabaKeyRefused',
    },
  },
};

/** Pages that explain the money of a seller: its account has to be topped up before the first take. */
export const SELLER_MONEY: Readonly<
  Record<VideoSeller, { text: EconomyKey; link: EconomyKey; href: string }>
> = {
  'fal-ai': {
    text: 'sellerFalMoney',
    link: 'sellerFalMoneyLink',
    href: 'https://fal.ai/dashboard/billing',
  },
  'alibaba-model-studio': {
    text: 'sellerAlibabaMoney',
    link: 'sellerAlibabaMoneyLink',
    href: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing',
  },
};

/** Regions where Alibaba sells HappyWan to us, Singapore first. The API accepts no other value. */
export const SELLER_REGIONS = [
  { value: 'ap-southeast-1', label: 'sellerRegionSingapore' },
  { value: 'ap-northeast-1', label: 'sellerRegionTokyo' },
  { value: 'eu-central-1', label: 'sellerRegionFrankfurt' },
] as const satisfies readonly { value: string; label: EconomyKey }[];
export const DEFAULT_SELLER_REGION = SELLER_REGIONS[0].value;

export const regionLabel = (value: string | null): EconomyKey | null =>
  SELLER_REGIONS.find((region) => region.value === value)?.label ?? null;

/** A choice from a list instead of a text field. */
export const isRegionField = (integration: Pick<AdminIntegration, 'key'>, field: string): boolean =>
  integration.key === 'alibaba-model-studio' && field === 'region';
