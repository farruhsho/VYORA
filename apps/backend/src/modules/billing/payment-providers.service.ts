import type {
  AdminPaymentProvider,
  AdminPaymentProviderList,
  AdminSetPaymentRoutesRequest,
  AdminUpdatePaymentProviderRequest,
  IntegrationStatus,
  PaymentMethodKind,
} from '@platform/contracts';
import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { PaymentProvider, Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import {
  OWNER_ALERTS,
  PortsService,
  type OwnerAlertKind,
  type OwnerAlertsPort,
} from '../../kernel/ports/ports';
import { ContextService } from '../../kernel/context/request-context';
import { SettingsService } from '../../kernel/settings/settings.service';
import { iso, isoOrNull, MINUTE } from '../../kernel/util/time';
import {
  isHostedCheckout,
  PaymentAdapters,
  type HostedCheckoutAdapter,
  type PaymentAdapter,
  type PaymentOption,
  type PaymentOptionsQuery,
  type PaymentProviderView,
} from './billing.types';

/** Integration states in which a provider takes new payments. */
const SELLING: readonly IntegrationStatus[] = ['ACTIVE', 'SANDBOX'];
const SNAPSHOT_MS = MINUTE;

/**
 * Contracts with payment providers and where each one is offered (BR-417). The webhook intake asks for a state without
 * waiting, so the states are also kept in memory and refreshed every minute and after every change.
 */
@Injectable()
export class PaymentProvidersService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PaymentProvidersService.name);
  private states = new Map<string, IntegrationStatus>();
  private readonly views = new Map<string, PaymentProviderView>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: PaymentAdapters,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly config: AppConfig,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly ports: PortsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh().catch((error: unknown) => this.logger.warn(String(error))), SNAPSHOT_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** The last read of a provider, for answers that cannot wait for the database. */
  cachedView(providerKey: string): PaymentProviderView | null {
    return this.views.get(providerKey) ?? null;
  }

  /** State of one gateway contract for the webhook intake, from memory. */
  stateOf(providerKey: string): IntegrationStatus {
    return this.states.get(providerKey) ?? 'AWAITING_CONFIGURATION';
  }

  async refresh(): Promise<void> {
    const rows = await this.prisma.paymentProvider.findMany({ where: { store: 'GATEWAY' } });
    const states = new Map<string, IntegrationStatus>();
    for (const row of rows) {
      const view = viewOf(row);
      this.views.set(row.key, view);
      const adapter = this.adapters.get(row.adapterKey);
      states.set(row.key, adapter ? await this.effectiveStatus(view, adapter) : 'AWAITING_CONFIGURATION');
    }
    this.states = states;
  }

  async byKey(key: string, tx?: Tx): Promise<PaymentProviderView> {
    const row = await (tx ?? this.prisma).paymentProvider.findUnique({ where: { key } });
    if (!row) throw notFound('payment_provider');
    const view = viewOf(row);
    this.views.set(key, view);
    return view;
  }

  /** Whether this build has code for a provider; a contract without one cannot take a payment or use a key. */
  hasAdapter(adapterKey: string): boolean {
    return this.adapters.get(adapterKey) !== undefined;
  }

  adapterOf(provider: PaymentProviderView): PaymentAdapter {
    const adapter = this.adapters.get(provider.adapterKey);
    if (!adapter) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: provider.key });
    return adapter;
  }

  hostedAdapterOf(provider: PaymentProviderView): HostedCheckoutAdapter {
    const adapter = this.adapterOf(provider);
    if (!isHostedCheckout(adapter)) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: provider.key });
    return adapter;
  }

  /**
   * The state the provider really has: AWAITING_CONFIGURATION without credentials, and never SANDBOX in production
   * (BR-806), whatever the row says.
   */
  async effectiveStatus(provider: PaymentProviderView, adapter = this.adapters.get(provider.adapterKey)): Promise<IntegrationStatus> {
    if (!adapter) return 'AWAITING_CONFIGURATION';
    const status = await adapter.status(provider);
    if (status === 'SANDBOX' && this.config.isProduction) return 'DISABLED';
    return status;
  }

  /**
   * Ways to pay for one product type, best first (BR-417): enabled routes of the country, otherwise of every country,
   * whose provider is ready, takes the currency and has a code adapter. Without any: an empty list.
   */
  async optionsFor(query: PaymentOptionsQuery): Promise<PaymentOption[]> {
    if (!(await this.settings.flag('payments.gateway'))) return [];
    const country = query.countryCode ?? 'ZZ';
    const routes = await this.prisma.paymentRoute.findMany({
      where: {
        platform: query.platform,
        productType: query.productType,
        countryCode: { in: [country, 'ZZ'] },
        provider: { store: 'GATEWAY' },
      },
      include: { provider: true },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    // The most exact country wins: rows of the country replace the rows for every country.
    const exact = routes.some((route) => route.countryCode === country);
    const options: PaymentOption[] = [];
    for (const route of routes) {
      if (!route.isEnabled || (exact && route.countryCode !== country)) continue;
      const provider = viewOf(route.provider);
      if (!provider.currencies.includes(query.currency)) continue;
      const adapter = this.adapters.get(provider.adapterKey);
      if (!adapter || !isHostedCheckout(adapter)) continue;
      const status = await this.effectiveStatus(provider, adapter);
      if (!SELLING.includes(status)) continue;
      if (options.some((option) => option.key === provider.key)) continue;
      options.push({
        provider,
        key: provider.key,
        name: provider.displayName,
        methods: provider.methods,
        supportsRenewal: provider.supportsRecurring && adapter.capabilities.savedMethod && !!adapter.chargeSavedMethod,
        isTestMode: status === 'SANDBOX',
      });
    }
    return options;
  }

  /** Is any route of this product type switched on here, whatever the state of its provider? */
  async isRouted(query: Omit<PaymentOptionsQuery, 'currency'>): Promise<boolean> {
    const count = await this.prisma.paymentRoute.count({
      where: {
        platform: query.platform,
        productType: query.productType,
        isEnabled: true,
        countryCode: { in: [query.countryCode ?? 'ZZ', 'ZZ'] },
      },
    });
    return count > 0;
  }

  // ---- owner (A-payment providers) --------------------------------------------------------------

  async list(): Promise<AdminPaymentProviderList> {
    const rows = await this.prisma.paymentProvider.findMany({ include: { routes: true }, orderBy: { key: 'asc' } });
    return {
      items: await Promise.all(rows.map((row) => this.adminView(row))),
      routes: rows.flatMap((row) =>
        row.routes.map((route) => ({
          providerId: route.providerId,
          countryCode: route.countryCode === 'ZZ' ? null : route.countryCode,
          platform: route.platform,
          productType: route.productType,
          priority: route.priority,
          isEnabled: route.isEnabled,
          storePolicyRef: route.storePolicyRef,
        })),
      ),
      adapters: this.adapters.values().map((adapter) => ({
        key: adapter.adapterKey,
        name: adapter.name,
        configFields: [...adapter.configFields],
      })),
    };
  }

  /**
   * SANDBOX is refused in production. ACTIVE needs a connection test that passes now, with the data of this request.
   * The test reads only, so it may run before the transaction.
   */
  async update(id: string, body: AdminUpdatePaymentProviderRequest): Promise<AdminPaymentProvider> {
    const actor = this.context.user();
    const current = await this.prisma.paymentProvider.findUnique({ where: { id } });
    if (!current) throw notFound('payment_provider');
    const { note, status, config, ...fields } = body;
    if (status === 'SANDBOX' && this.config.isProduction) {
      throw new AppError('INVALID_STATE', { currentState: current.status });
    }
    const next: PaymentProviderView = viewOf({
      ...current,
      ...fields,
      config: config ?? current.config,
      status: status ?? current.status,
    });
    let check: { ok: boolean; message: string } | null = null;
    if (status === 'ACTIVE' || status === 'SANDBOX') {
      const adapter = this.adapters.get(current.adapterKey);
      if (!adapter || (await adapter.status(next)) === 'AWAITING_CONFIGURATION') {
        throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: current.key });
      }
      if (status === 'ACTIVE') {
        check = await adapter.testConnection(next);
        if (!check.ok) {
          await this.prisma.paymentProvider.update({
            where: { id },
            data: { lastCheckedAt: this.clock.now(), lastError: check.message.slice(0, 1000) },
          });
          throw new AppError('INVALID_STATE', { currentState: current.status });
        }
      }
    }
    const row = await this.prisma.inTransaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM payment_providers WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('payment_provider');
      const updated = await tx.paymentProvider.update({
        where: { id },
        data: {
          ...fields,
          ...(config ? { config } : {}),
          ...(status ? { status } : {}),
          ...(check ? { lastCheckedAt: this.clock.now(), lastError: null } : {}),
          updatedById: actor.userId,
        },
      });
      this.audit.record(tx, {
        action: 'billing.payment_provider.update',
        entityType: 'payment_provider',
        entityId: id,
        before: providerAudit(current),
        after: providerAudit(updated),
        reasonText: note,
      });
      // Who takes the money of the platform changed: every owner hears (BR-858).
      await this.alertOwners(tx, 'PROVIDER_CHANGED', updated.key);
      return updated;
    });
    await this.refresh();
    return this.adminView(row);
  }

  /** Replaces the routing table of one provider. The database refuses an in-app route without a store programme (BR-400). */
  async setRoutes(id: string, body: AdminSetPaymentRoutesRequest): Promise<AdminPaymentProviderList> {
    const actor = this.context.user();
    const seen = new Set<string>();
    for (const route of body.routes) {
      const key = `${route.countryCode ?? 'ZZ'}|${route.platform}|${route.productType}`;
      if (seen.has(key)) throw new AppError('INVALID_STATE', { currentState: `route ${key} listed twice` });
      seen.add(key);
    }
    await this.prisma.inTransaction(async (tx) => {
      const [provider] = await tx.$queryRaw<{ id: string; key: string; store: string }[]>`
        SELECT id, key, store::text AS store FROM payment_providers WHERE id = ${id}::uuid FOR UPDATE`;
      if (!provider) throw notFound('payment_provider');
      const before = await tx.paymentRoute.findMany({ where: { providerId: id } });
      const keep = new Set(body.routes.map((route) => `${route.countryCode ?? 'ZZ'}|${route.platform}|${route.productType}`));
      const removed = before.filter((route) => !keep.has(`${route.countryCode}|${route.platform}|${route.productType}`));
      if (removed.length > 0) await tx.paymentRoute.deleteMany({ where: { id: { in: removed.map((route) => route.id) } } });
      for (const route of body.routes) {
        const countryCode = route.countryCode ?? 'ZZ';
        const data = {
          priority: route.priority,
          isEnabled: route.isEnabled,
          storePolicyRef: route.storePolicyRef,
          updatedById: actor.userId,
        };
        await tx.paymentRoute.upsert({
          where: {
            countryCode_platform_productType_providerId: {
              countryCode,
              platform: route.platform,
              productType: route.productType,
              providerId: id,
            },
          },
          create: { providerId: id, countryCode, platform: route.platform, productType: route.productType, ...data },
          update: data,
        });
      }
      this.audit.record(tx, {
        action: 'billing.payment_routes.set',
        entityType: 'payment_provider',
        entityId: id,
        before: { routes: before.map(routeAudit) },
        after: { routes: body.routes.map((route) => routeAudit({ ...route, countryCode: route.countryCode ?? 'ZZ' })) },
        reasonText: body.note,
      });
      await this.alertOwners(tx, 'PROVIDER_CHANGED', `${provider.key}:routes`);
    });
    return this.list();
  }

  private async adminView(row: PaymentProvider): Promise<AdminPaymentProvider> {
    const view = viewOf(row);
    return {
      id: row.id,
      key: row.key,
      store: row.store,
      adapterKey: row.adapterKey,
      status: await this.effectiveStatus(view),
      displayName: row.displayName,
      methods: row.methods,
      supportsThreeDs: row.supportsThreeDs,
      supportsAuthCapture: row.supportsAuthCapture,
      supportsRefunds: row.supportsRefunds,
      supportsPartialRefunds: row.supportsPartialRefunds,
      supportsRecurring: row.supportsRecurring,
      currencies: row.currencies,
      settlementCurrency: row.settlementCurrency,
      settlementDays: row.settlementDays,
      feeBps: row.feeBps,
      feeFixedMinor: row.feeFixedMinor,
      contractRef: row.contractRef,
      config: view.config,
      docsUrl: row.docsUrl,
      notes: row.notes,
      lastCheckedAt: isoOrNull(row.lastCheckedAt),
      lastError: row.lastError,
      updatedAt: iso(row.updatedAt),
    };
  }

  /** Through `admin`, when it is part of the application (BR-858). */
  private async alertOwners(tx: Tx, kind: OwnerAlertKind, subject: string): Promise<void> {
    await this.ports.find<OwnerAlertsPort>(OWNER_ALERTS)?.security(tx, kind, subject);
  }
}

export function viewOf(row: PaymentProvider): PaymentProviderView {
  const config: Record<string, string> = {};
  if (row.config && typeof row.config === 'object' && !Array.isArray(row.config)) {
    for (const [name, value] of Object.entries(row.config)) if (typeof value === 'string') config[name] = value;
  }
  return {
    id: row.id,
    key: row.key,
    displayName: row.displayName,
    store: row.store,
    adapterKey: row.adapterKey,
    status: row.status,
    methods: row.methods as PaymentMethodKind[],
    supportsThreeDs: row.supportsThreeDs,
    supportsAuthCapture: row.supportsAuthCapture,
    supportsRefunds: row.supportsRefunds,
    supportsPartialRefunds: row.supportsPartialRefunds,
    supportsRecurring: row.supportsRecurring,
    currencies: row.currencies,
    countries: row.countries,
    config,
    feeBps: row.feeBps,
    feeFixedMinor: row.feeFixedMinor,
  };
}

const providerAudit = (row: PaymentProvider): Prisma.InputJsonObject => ({
  status: row.status,
  displayName: row.displayName,
  methods: row.methods,
  currencies: row.currencies,
  supportsRefunds: row.supportsRefunds,
  supportsPartialRefunds: row.supportsPartialRefunds,
  supportsRecurring: row.supportsRecurring,
  feeBps: row.feeBps,
  feeFixedMinor: row.feeFixedMinor,
  config: row.config as Prisma.InputJsonObject,
  contractRef: row.contractRef,
});

const routeAudit = (route: {
  countryCode: string;
  platform: string;
  productType: string;
  priority: number;
  isEnabled: boolean;
  storePolicyRef: string | null;
}): Prisma.InputJsonObject => ({
  countryCode: route.countryCode,
  platform: route.platform,
  productType: route.productType,
  priority: route.priority,
  isEnabled: route.isEnabled,
  storePolicyRef: route.storePolicyRef,
});
