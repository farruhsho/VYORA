import type { PermissionName } from '@platform/contracts/dist/permissions';
import {
  Activity,
  Bell,
  BookmarkCheck,
  Bookmark,
  Bot,
  Boxes,
  CalendarDays,
  ChartColumn,
  CircleHelp,
  ClipboardCheck,
  Clapperboard,
  Coins,
  Compass,
  Copyright,
  Cpu,
  CreditCard,
  FileClock,
  Film,
  FlaskConical,
  Gauge,
  Gift,
  Globe,
  HardDrive,
  History,
  House,
  Images,
  KeyRound,
  Languages,
  LayoutDashboard,
  ListVideo,
  Megaphone,
  MessageSquareText,
  Mic,
  Network,
  Palette,
  Plus,
  Receipt,
  Search,
  SearchCheck,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Tags,
  Ticket,
  TrendingUp,
  Undo2,
  UserRound,
  UserRoundCog,
  UsersRound,
  Wallet,
  type LucideIcon,
  Wand2,
} from 'lucide-react';
import type { SourceMessages } from '@/i18n/messages';

export interface NavItem {
  /** Without the locale for viewer pages: the shell adds it. */
  href: string;
  label: `nav.${keyof SourceMessages['nav'] & string}`;
  icon: LucideIcon;
  /** Shown when the person holds one of these. The API checks every call again. */
  permission?: readonly PermissionName[];
  /**
   * True once the page exists. A missing page is never linked, and `nav.test.ts` fails when this flag and the files under
   * `app/` disagree. Building a screen is: add the page, set this to true.
   */
  ready: boolean;
}

export interface NavGroup {
  label?: NavItem['label'];
  items: readonly NavItem[];
}

/** The five tabs of the product, in the decided order (NAVIGATION N-D1). */
export const VIEWER_TABS: readonly NavItem[] = [
  { href: '/feed', label: 'nav.forYou', icon: House, ready: true },
  { href: '/discover', label: 'nav.discover', icon: Compass, ready: true },
  { href: '/rewards', label: 'nav.rewards', icon: Coins, ready: false },
  { href: '/my-list', label: 'nav.myList', icon: Bookmark, ready: true },
  { href: '/profile', label: 'nav.profile', icon: UserRound, ready: true },
];

/** Only in the desktop rail. */
export const VIEWER_EXTRA: readonly NavItem[] = [
  { href: '/search', label: 'nav.search', icon: Search, ready: true },
  { href: '/notifications', label: 'nav.notifications', icon: Bell, ready: false },
];
export const VIEWER_FOOTER: readonly NavItem[] = [
  { href: '/support', label: 'nav.support', icon: CircleHelp, ready: false },
];

export const STUDIO_NAV: readonly NavGroup[] = [
  {
    items: [
      {
        href: '/studio',
        label: 'nav.projects',
        icon: Clapperboard,
        permission: ['studio.project.read'],
        ready: true,
      },
      {
        href: '/studio/generate',
        label: 'nav.generator',
        icon: Wand2,
        permission: ['studio.generate'],
        ready: true,
      },
      {
        href: '/studio/new',
        label: 'nav.newSeries',
        icon: Plus,
        permission: ['studio.project.create'],
        ready: false,
      },
      {
        href: '/studio/quality',
        label: 'nav.quality',
        icon: SearchCheck,
        permission: ['studio.project.read'],
        ready: false,
      },
      {
        href: '/studio/queue',
        label: 'nav.queue',
        icon: ListVideo,
        permission: ['studio.generate', 'ai.queue.manage'],
        ready: true,
      },
      {
        href: '/studio/models',
        label: 'nav.models',
        icon: Boxes,
        permission: ['studio.generate', 'ai.registry.read'],
        ready: true,
      },
      {
        href: '/studio/history',
        label: 'nav.history',
        icon: History,
        permission: ['studio.project.read'],
        ready: false,
      },
      {
        href: '/studio/costs',
        label: 'nav.costs',
        icon: Wallet,
        permission: ['ai.budget.read'],
        ready: false,
      },
      {
        href: '/studio/voices',
        label: 'nav.voices',
        icon: Mic,
        permission: ['studio.project.read'],
        ready: false,
      },
      {
        href: '/studio/templates',
        label: 'nav.templates',
        icon: MessageSquareText,
        permission: ['ai.prompt.read'],
        ready: false,
      },
    ],
  },
];

const admin = (
  path: string,
  label: NavItem['label'],
  icon: LucideIcon,
  permission: readonly PermissionName[],
  ready = false,
): NavItem => ({ href: `/admin${path}`, label, icon, permission, ready });

/** NAVIGATION 10.1. The permissions are those of the routes behind each screen. */
export const ADMIN_NAV: readonly NavGroup[] = [
  {
    label: 'nav.groupOverview',
    items: [
      admin('', 'nav.dashboard', LayoutDashboard, ['analytics.platform.read']),
      admin('/approvals', 'nav.approvals', ClipboardCheck, [
        'ai.spend.approve',
        'finance.refund.manage',
        'marketing.campaign.approve',
        'brand.corporate.approve',
      ]),
    ],
  },
  {
    label: 'nav.groupContent',
    items: [
      admin('/series', 'nav.series', Film, ['content.edit', 'economy.config.read']),
      admin('/episodes', 'nav.episodes', ListVideo, ['content.edit']),
      admin('/publishing', 'nav.publishing', CalendarDays, ['content.publish', 'content.unpublish']),
      admin('/categories', 'nav.categories', Tags, ['content.taxonomy.edit']),
      admin('/languages', 'nav.languages', Languages, ['platform.languages.edit']),
      admin('/assets', 'nav.assets', Boxes, ['content.edit']),
    ],
  },
  {
    label: 'nav.groupPeople',
    items: [
      admin('/users', 'nav.users', UsersRound, ['users.read']),
      admin('/guests', 'nav.guests', UserRound, ['users.read']),
      admin('/roles', 'nav.roles', UserRoundCog, ['roles.manage']),
    ],
  },
  {
    label: 'nav.groupTrust',
    items: [
      admin('/moderation', 'nav.moderation', ShieldAlert, ['moderation.case.manage']),
      admin('/copyright', 'nav.copyright', Copyright, ['moderation.copyright.manage']),
    ],
  },
  {
    label: 'nav.groupAi',
    items: [
      admin('/ai/providers', 'nav.aiProviders', Network, ['ai.registry.read']),
      admin('/ai/models', 'nav.aiModels', Bot, ['ai.registry.read'], true),
      admin('/ai/keys', 'nav.aiKeys', KeyRound, ['ai.credential.manage']),
      admin('/ai/settings', 'nav.aiSettings', SlidersHorizontal, ['ai.registry.read', 'ai.budget.read']),
      admin('/ai/prompts', 'nav.aiPrompts', MessageSquareText, ['ai.prompt.read']),
      admin('/ai/jobs', 'nav.aiJobs', Cpu, ['ai.queue.manage']),
      admin('/ai/benchmarks', 'nav.aiBenchmarks', Gauge, ['ai.benchmark.read']),
    ],
  },
  {
    label: 'nav.groupMonetization',
    items: [
      admin('/economy', 'nav.economy', Coins, ['economy.config.read', 'economy.config.edit'], true),
      admin('/promotions', 'nav.promotions', Ticket, ['economy.config.edit', 'premium.comp.grant']),
      admin('/rewards', 'nav.rewardRules', Gift, ['economy.config.read', 'economy.config.edit'], true),
      admin('/ads', 'nav.ads', Megaphone, ['platform.ads.edit'], true),
      admin(
        '/subscriptions',
        'nav.subscriptions',
        BookmarkCheck,
        ['economy.config.read', 'economy.price.edit', 'finance.user_billing.read'],
        true,
      ),
    ],
  },
  {
    label: 'nav.groupFinance',
    items: [
      admin('/payments', 'nav.payments', CreditCard, [
        'finance.user_billing.read',
        'finance.operations.read',
      ]),
      admin('/refunds', 'nav.refunds', Undo2, ['finance.refund.manage']),
      admin('/finance/revenue', 'nav.revenue', TrendingUp, ['finance.report.read']),
      admin('/finance/expenses', 'nav.expenses', Receipt, [
        'finance.operations.read',
        'finance.expense.record',
      ]),
      admin('/finance/profitability', 'nav.profitability', ChartColumn, ['finance.report.read']),
    ],
  },
  {
    label: 'nav.groupInfrastructure',
    items: [
      admin('/infra/storage', 'nav.storage', HardDrive, ['platform.infra.read']),
      admin('/infra/cdn', 'nav.cdn', Globe, ['platform.infra.read']),
    ],
  },
  {
    label: 'nav.groupGrowth',
    items: [
      admin('/marketing', 'nav.marketing', Megaphone, ['marketing.read']),
      admin('/marketing/campaigns', 'nav.campaigns', Share2, [
        'marketing.campaign.edit',
        'marketing.campaign.approve',
      ]),
      admin('/marketing/calendar', 'nav.calendar', CalendarDays, ['marketing.campaign.edit']),
      admin('/marketing/library', 'nav.library', Images, ['marketing.read']),
      admin('/marketing/experiments', 'nav.experiments', FlaskConical, ['marketing.campaign.edit']),
      admin('/marketing/accounts', 'nav.socialAccounts', Network, [
        'marketing.account.manage',
        'marketing.read',
      ]),
      admin('/seo', 'nav.seo', SearchCheck, ['seo.manage']),
      admin('/brand', 'nav.brandKits', Palette, [
        'brand.corporate.edit',
        'brand.corporate.approve',
        'marketing.read',
      ]),
    ],
  },
  {
    label: 'nav.groupEngagement',
    items: [admin('/notifications', 'nav.notificationCampaigns', Bell, ['notifications.campaign.manage'])],
  },
  {
    label: 'nav.groupInsights',
    items: [
      admin('/reports', 'nav.reports', ChartColumn, ['analytics.platform.read', 'analytics.content.read']),
    ],
  },
  {
    label: 'nav.groupSystem',
    items: [
      admin(
        '/audit',
        'nav.audit',
        FileClock,
        ['audit.read', 'audit.moderation.read', 'audit.finance.read'],
        true,
      ),
      admin(
        '/settings',
        'nav.platformSettings',
        Settings,
        [
          'platform.settings.edit',
          'economy.config.read',
          'economy.config.edit',
          'platform.flags.edit',
          'platform.payment_provider.manage',
          'platform.ads.edit',
          'platform.integration.manage',
        ],
        true,
      ),
      admin('/security', 'nav.securityCenter', ShieldCheck, ['security.center']),
      admin('/system/health', 'nav.systemHealth', Activity, ['system.health.read']),
    ],
  },
];

/** Items of the groups this person may open. Empty groups disappear. */
export function visibleGroups(
  groups: readonly NavGroup[],
  can: (permission: readonly PermissionName[]) => boolean,
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.ready && (!item.permission || can(item.permission))),
    }))
    .filter((group) => group.items.length > 0);
}

/** The entry that is open: the longest address that the current path starts with. */
export function activeHref(items: readonly NavItem[], path: string): string | undefined {
  return items
    .filter((item) => path === item.href || path.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}
