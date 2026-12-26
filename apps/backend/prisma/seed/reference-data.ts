/**
 * Reference data every environment needs. Safe to repeat: values the owner can change in the panel are only inserted when
 * they are missing, descriptions and the owner's permissions follow the code.
 *
 * Nothing here is a business decision in disguise. Prices do not exist, paid plans and coin packs are switched off, and
 * every provider is AWAITING_CONFIGURATION until the founder decides.
 */
import {
  DEFAULT_ROLE_PERMISSIONS,
  FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  LAUNCH_LOCALES,
  PERMISSION_KEYS,
  ROLES,
  ROLE_KEYS,
  SETTINGS,
  SETTING_KEYS,
  permissionSpec,
  settingSpec,
  type SettingKey,
} from '@platform/contracts';
import type { AdFormat, AdRuleType, Prisma, PrismaClient } from '@prisma/client';
import { GENRES, LANGUAGE_NAMES } from './catalog-data';
import { AD_PROVIDERS, PAYMENT_PROVIDERS, PAYMENT_ROUTES, PLANS } from './commerce-data';
import { seedLegalDrafts } from './legal-drafts';

type Db = PrismaClient | Prisma.TransactionClient;

export interface SeedOptions {
  /** Placeholder legal texts, so that registration works on a developer's machine. Never in production. */
  developmentLegalTexts: boolean;
}

const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

export async function seedReferenceData(db: Db, options: SeedOptions): Promise<void> {
  await seedAccess(db);
  await seedSettings(db);
  await seedCatalog(db);
  await seedCommerce(db);
  if (options.developmentLegalTexts) await seedDevelopmentLegalTexts(db);
  // Unpublished drafts for the owner to review and publish in the admin, in every environment.
  await seedLegalDrafts(db, {
    version: options.developmentLegalTexts ? '1.1' : '1.0',
    site: process.env.PUBLIC_WEB_URL?.replace(/\/$/, '') || 'https://<site>',
  });
}

async function seedAccess(db: Db): Promise<void> {
  for (const key of PERMISSION_KEYS) {
    const spec = permissionSpec(key);
    const data = {
      domain: spec.domain,
      description: key.endsWith(':any')
        ? `${spec.description}. Every resource, not only own ones`
        : spec.description,
      isSensitive: spec.sensitive ?? false,
    };
    await db.permission.upsert({ where: { key }, create: { key, ...data }, update: data });
  }
  // A permission that left the code must not stay grantable.
  await db.permission.deleteMany({ where: { key: { notIn: [...PERMISSION_KEYS] } } });
  const permissionIds = new Map(
    (await db.permission.findMany({ select: { id: true, key: true } })).map(({ id, key }) => [key, id]),
  );

  for (const key of ROLE_KEYS) {
    const role = ROLES[key];
    const existing = await db.role.findUnique({ where: { key } });
    const { id } =
      existing ??
      (await db.role.create({
        data: { key, name: role.name, description: role.description, isSystem: role.isSystem },
      }));
    // The owner always holds everything. Other roles get their defaults once; later the owner's edits count.
    if (existing && key !== 'owner') continue;
    await db.rolePermission.createMany({
      data: DEFAULT_ROLE_PERMISSIONS[key].map((name) => ({
        roleId: id,
        permissionId: permissionIds.get(name)!,
      })),
      skipDuplicates: true,
    });
  }
}

async function seedSettings(db: Db): Promise<void> {
  await db.platformSetting.createMany({
    data: SETTING_KEYS.filter((key) => !settingSpec(key).table).map((key) => ({
      key,
      value: json(settingSpec(key).default),
      description: settingSpec(key).description,
    })),
    skipDuplicates: true,
  });
  await db.featureFlag.createMany({
    data: FEATURE_FLAG_KEYS.map((key) => ({
      key,
      enabled: FEATURE_FLAGS[key].enabled,
      isKillSwitch: FEATURE_FLAGS[key].isKillSwitch,
      description: FEATURE_FLAGS[key].description,
    })),
    skipDuplicates: true,
  });
}

async function seedCatalog(db: Db): Promise<void> {
  await db.language.createMany({
    data: LAUNCH_LOCALES.map(({ code, direction }, index) => ({
      code,
      englishName: LANGUAGE_NAMES[code].english,
      nativeName: LANGUAGE_NAMES[code].native,
      script: LANGUAGE_NAMES[code].script,
      direction,
      sortOrder: index,
      // BR-1106
      maxReadingCps: ['zh-Hans', 'ja', 'ko'].includes(code) ? 10 : 20,
    })),
    skipDuplicates: true,
  });
  for (const [index, { slug, names }] of GENRES.entries()) {
    const { id } = await db.genre.upsert({ where: { slug }, create: { slug, sortOrder: index }, update: {} });
    await db.genreTranslation.createMany({
      data: Object.entries(names).map(([languageCode, name]) => ({ genreId: id, languageCode, name })),
      skipDuplicates: true,
    });
  }
  await db.rankingConfig.createMany({
    data: [
      {
        version: 1,
        weights: json(SETTINGS['rec.weights'].default),
        coldStartWeights: json(SETTINGS['rec.cold_start_weights'].default),
        explorationEveryN: SETTINGS['rec.exploration_every_n'].default,
        isActive: (await db.rankingConfig.count()) === 0,
        activatedAt: new Date(),
      },
    ],
    skipDuplicates: true,
  });
}

/** Platform defaults of the ad rules. `ZZ` is every country without its own row. */
const AD_RULES: readonly (readonly [SettingKey, AdFormat, AdRuleType])[] = [
  ['ads.rewarded.reward_amount', 'REWARDED', 'REWARD_AMOUNT'],
  ['ads.rewarded.hourly_cap', 'REWARDED', 'USER_HOURLY'],
  ['ads.rewarded.daily_cap', 'REWARDED', 'USER_DAILY'],
  ['ads.rewarded.cooldown_s', 'REWARDED', 'COOLDOWN_SECONDS'],
  ['ads.rewarded.device_daily_cap', 'REWARDED', 'DEVICE_DAILY'],
  ['ads.rewarded.session_ttl_min', 'REWARDED', 'SESSION_TTL_MINUTES'],
  ['ads.web_rewarded.hourly_cap', 'REWARDED', 'WEB_HOURLY'],
  ['ads.web_rewarded.daily_cap', 'REWARDED', 'WEB_DAILY'],
  ['ads.interstitial.every_n_boundaries', 'INTERSTITIAL', 'INTERSTITIAL_EVERY_N_BOUNDARIES'],
  ['ads.interstitial.min_gap_min', 'INTERSTITIAL', 'INTERSTITIAL_MIN_GAP_MIN'],
  ['ads.interstitial.minor_min_gap_min', 'INTERSTITIAL', 'INTERSTITIAL_MINOR_MIN_GAP_MIN'],
];

async function seedCommerce(db: Db): Promise<void> {
  await db.adPolicyRule.createMany({
    data: [
      { format: 'REWARDED', ruleType: 'REGION_ENABLED', value: 1 },
      ...AD_RULES.map(([key, format, ruleType]) => ({
        format,
        ruleType,
        value: settingSpec(key).default as number,
      })),
    ],
    skipDuplicates: true,
  });
  await db.adProvider.createMany({ data: [...AD_PROVIDERS], skipDuplicates: true });
  await db.paymentProvider.createMany({ data: [...PAYMENT_PROVIDERS], skipDuplicates: true });
  const providers = new Map(
    (await db.paymentProvider.findMany({ select: { id: true, key: true } })).map(({ id, key }) => [key, id]),
  );
  await db.paymentRoute.createMany({
    data: PAYMENT_ROUTES.flatMap(({ providerKey, ...route }) =>
      (['COIN_PACK', 'SUBSCRIPTION'] as const).map((productType) => ({
        ...route,
        productType,
        providerId: providers.get(providerKey)!,
        isEnabled: false,
      })),
    ),
    skipDuplicates: true,
  });

  await db.subscriptionPlan.createMany({ data: [...PLANS], skipDuplicates: true });
  const plans = await db.subscriptionPlan.findMany({
    where: { code: { in: PLANS.map(({ code }) => code) } },
  });
  await db.product.createMany({
    data: [
      // Off until the founder approves the amounts (BR-405) and enters prices.
      ...SETTINGS['economy.coin_packs'].default.map((pack, index) => ({
        sku: pack.firstPurchaseOnly ? `coins_${pack.coins}_first` : `coins_${pack.coins}`,
        type: 'COIN_PACK' as const,
        coins: pack.coins,
        isFirstPurchaseOffer: pack.firstPurchaseOnly,
        isActive: false,
        sortOrder: index,
      })),
      ...plans
        .filter((plan) => plan.tier !== 'FREE')
        .map((plan) => ({
          sku: plan.code,
          type: 'SUBSCRIPTION' as const,
          planId: plan.id,
          isActive: false,
          sortOrder: 100 + plan.sortOrder,
        })),
    ],
    skipDuplicates: true,
  });
}

/** Marked as placeholders in the title and in every paragraph, so that nobody can take them for legal texts. */
async function seedDevelopmentLegalTexts(db: Db): Promise<void> {
  const since = new Date('2026-01-01T00:00:00Z');
  const titles = {
    TERMS: 'Terms of service',
    PRIVACY: 'Privacy policy',
    COMMUNITY_GUIDELINES: 'Community guidelines',
    OPEN_SOURCE_LICENSES: 'Open source licenses',
    CREATOR_TERMS: 'Creator terms',
    COIN_REFUND_POLICY: 'Coins and refunds',
  } as const;
  await db.legalDocument.createMany({
    data: (Object.keys(titles) as (keyof typeof titles)[]).map((docType) => ({
      docType,
      version: '1.0',
      versionMajor: 1,
      versionMinor: 0,
      locale: 'en-US',
      title: `[DEVELOPMENT PLACEHOLDER] ${titles[docType]}`,
      bodyMarkdown: `**Development placeholder, not a legal text.**\n\nThis page exists so that the application can be tested. The real document must be written and approved before launch.`,
      effectiveAt: since,
      publishedAt: since,
    })),
    skipDuplicates: true,
  });
}
