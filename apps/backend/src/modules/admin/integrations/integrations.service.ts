import {
  API_PREFIX,
  hasPermission,
  integrationPermission,
  type AdminConfigureIntegrationRequest,
  type AdminIntegration,
  type AdminIntegrationTest,
  type AdminReasonRequest,
  type IntegrationStatus,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../../common/errors/app-error';
import { AppConfig } from '../../../config/app-config.service';
import { AuditService } from '../../../kernel/audit/audit.service';
import { CacheService } from '../../../kernel/cache/cache.service';
import { Clock } from '../../../kernel/clock/clock';
import { ContextService } from '../../../kernel/context/request-context';
import { IntegrationVault } from '../../../kernel/integrations/integration-vault';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../../kernel/ports/ports';
import { iso, isoOrNull } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { AiAdapterRegistry } from '../../ai/ai-adapter.registry';
import { PaymentProvidersService } from '../../billing/payment-providers.service';
import { OwnerAlerts } from '../alerts/owner-alerts';
import { GATEWAY, GATEWAY_PREFIX, INTEGRATIONS, vaultName, type IntegrationSpec } from './catalog';

const TEST_ACTION = 'integrations.test';
const CREDENTIAL_ACTIONS = ['integrations.credentials.set', 'integrations.credentials.revoke'];

interface TestRecord {
  ok: boolean;
  /** False when this build has no free call for the service: such a record says nothing about the credentials. */
  tested?: boolean;
  message: string | null;
}

/**
 * Credentials of external services (A32 Integrations, D-007). They are written once and never shown again: the page gets
 * the state, the names of the fields and a hint such as `…a1B2`. Payment and ad providers belong to the owner.
 */
@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vault: IntegrationVault,
    private readonly providers: PaymentProvidersService,
    private readonly aiAdapters: AiAdapterRegistry,
    private readonly alerts: OwnerAlerts,
    private readonly audit: AuditService,
    private readonly cache: CacheService,
    private readonly config: AppConfig,
    private readonly context: ContextService,
    private readonly ports: PortsService,
    private readonly clock: Clock,
  ) {}

  async list(): Promise<{ items: AdminIntegration[] }> {
    const actor = this.context.user();
    const gateways = await this.prisma.paymentProvider.findMany({
      where: { store: 'GATEWAY' },
      select: { key: true, adapterKey: true },
      orderBy: { key: 'asc' },
    });
    // A gateway without code in this build would only collect a key that nothing reads.
    const keys = [
      ...Object.keys(INTEGRATIONS),
      ...gateways
        .filter(({ adapterKey }) => this.providers.hasAdapter(adapterKey))
        .map(({ key }) => `${GATEWAY_PREFIX}${key}`),
    ].filter((key) => hasPermission(actor.permissions, integrationPermission(key)));
    return { items: await Promise.all(keys.map((key) => this.view(key))) };
  }

  /** Only the named fields change. A null deletes one value; the others stay as they are. */
  async configure(key: string, request: AdminConfigureIntegrationRequest): Promise<AdminIntegration> {
    const spec = await this.authorize(key, 'integrations.credentials.set');
    const known = new Set(spec.fields.map(({ name }) => name));
    const unknown = Object.keys(request.values).filter((name) => !known.has(name));
    if (unknown.length > 0 || Object.keys(request.values).length === 0) {
      throw new AppError(
        'VALIDATION_FAILED',
        (unknown.length > 0 ? unknown : ['']).map((name) => ({
          path: `values${name ? `.${name}` : ''}`,
          code: 'custom',
          message: name ? 'This service has no such field' : 'Name at least one field',
        })),
      );
    }
    const refused = spec.fields.flatMap(({ name, check }) => {
      const value = request.values[name];
      const message = check && typeof value === 'string' ? check(value.trim()) : null;
      return message ? [{ path: `values.${name}`, code: 'custom', message }] : [];
    });
    if (refused.length > 0) throw new AppError('VALIDATION_FAILED', refused);
    const set: Record<string, string> = {};
    const removed: string[] = [];
    for (const [name, value] of Object.entries(request.values)) {
      if (value === null) removed.push(vaultName(name));
      else set[vaultName(name)] = value.trim();
    }
    const reason = { reasonCode: 'OTHER' as const, reasonText: '' };
    await this.prisma.inTransaction(async (tx) => {
      await this.vault.set(tx, key, set, reason);
      if (removed.length > 0) await this.removeFields(tx, key, removed);
      await this.alerts.security(
        tx,
        Object.keys(set).length > 0 ? 'CREDENTIALS_SET' : 'CREDENTIALS_REMOVED',
        key,
      );
    });
    await this.afterChange(key);
    return this.view(key);
  }

  async disconnect(key: string, reason: AdminReasonRequest): Promise<AdminIntegration> {
    await this.authorize(key, 'integrations.credentials.revoke');
    await this.prisma.inTransaction(async (tx) => {
      await this.vault.revoke(tx, key, reason);
      await this.alerts.security(tx, 'CREDENTIALS_REMOVED', key);
    });
    await this.afterChange(key);
    return this.view(key);
  }

  /** A call that costs nothing. Its result is kept as an audit record, which the page shows as the last check. */
  async test(key: string): Promise<AdminIntegrationTest> {
    const spec = await this.authorize(key, TEST_ACTION);
    if (!(await this.isComplete(key, spec))) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: key });
    }
    const started = performance.now();
    const { ok, message, tested } = await this.probe(key, spec);
    const latencyMs = tested ? Math.round(performance.now() - started) : null;
    const checkedAt = this.clock.now();
    await this.prisma.inTransaction(async (tx) => {
      this.audit.record(tx, {
        action: TEST_ACTION,
        entityType: 'integration',
        entityId: key,
        after: { ok, tested, latencyMs, message: message.slice(0, 500) },
      });
    });
    return { ok, latencyMs, message, checkedAt: iso(checkedAt) };
  }

  private async probe(
    key: string,
    spec: IntegrationSpec,
  ): Promise<{ ok: boolean; message: string; tested: boolean }> {
    const seller = spec.aiAdapter ? this.aiAdapters.get(spec.aiAdapter) : null;
    if (seller) {
      // Asks for a task that does not exist: the seller answers whether the key is right, and nothing is generated.
      const { ok, message } = await seller.test();
      this.aiAdapters.forget();
      return { ok, message: message ?? (ok ? 'Ключ принят. Генерация не запускалась' : ''), tested: true };
    }
    if (!key.startsWith(GATEWAY_PREFIX)) {
      return {
        ok: false,
        message: 'This build has no free connection test for this service yet',
        tested: false,
      };
    }
    const provider = await this.providers.byKey(key.slice(GATEWAY_PREFIX.length));
    try {
      return { ...(await this.providers.adapterOf(provider).testConnection(provider)), tested: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error), tested: true };
    }
  }

  /** Known key and the permission of exactly this key. A refusal is recorded like one of the route guard. */
  private async authorize(key: string, action: string): Promise<IntegrationSpec> {
    const spec = await this.specOf(key);
    const actor = this.context.user();
    const permission = integrationPermission(key);
    if (!hasPermission(actor.permissions, permission)) {
      await this.audit.recordDenied({ action, entityType: 'integration', entityId: key });
      throw new AppError('FORBIDDEN', { permission });
    }
    return spec;
  }

  private async specOf(key: string): Promise<IntegrationSpec> {
    if (Object.hasOwn(INTEGRATIONS, key)) return INTEGRATIONS[key]!;
    if (key.startsWith(GATEWAY_PREFIX)) {
      const provider = await this.prisma.paymentProvider.findFirst({
        where: { key: key.slice(GATEWAY_PREFIX.length), store: 'GATEWAY' },
        select: { adapterKey: true },
      });
      if (provider && this.providers.hasAdapter(provider.adapterKey)) return GATEWAY;
    }
    throw notFound('integration');
  }

  /**
   * Deletes single values. The vault rotates and revokes whole sets only; this is the same update on fewer names, and the
   * cache entry the vault reads through is dropped after the commit like the vault does.
   */
  private async removeFields(tx: Tx, key: string, names: readonly string[]): Promise<void> {
    const { count } = await tx.integrationCredential.updateMany({
      where: {
        integrationKey: key,
        name: { in: [...names] },
        isTestMode: !this.config.isProduction,
        status: 'ACTIVE',
      },
      data: { status: 'REVOKED', revokedAt: this.clock.now() },
    });
    this.audit.record(tx, {
      action: 'integrations.credentials.revoke',
      entityType: 'integration',
      entityId: key,
      after: { fields: [...names], revoked: count, isTestMode: !this.config.isProduction },
    });
    this.prisma.afterCommit(tx, () => this.cache.delete(`vault:${key}`));
  }

  private async afterChange(key: string): Promise<void> {
    // The webhook intake of a gateway reads its state from memory.
    if (key.startsWith(GATEWAY_PREFIX)) await this.providers.refresh();
    // The model list keeps the answer «configured» for a moment.
    if (INTEGRATIONS[key]?.aiAdapter) this.aiAdapters.forget();
  }

  private async isComplete(key: string, spec: IntegrationSpec): Promise<boolean> {
    const fields = await this.fields(key, spec);
    return fields.every((field) => !field.isRequired || field.isSet);
  }

  private async fields(key: string, spec: IntegrationSpec): Promise<AdminIntegration['fields']> {
    const stored = new Map((await this.vault.describe(key)).map((row) => [row.name, row]));
    const values = await this.vault.get(key);
    return spec.fields.map((field) => {
      const name = vaultName(field.name);
      const saved = stored.get(name);
      // A value that can no longer be decrypted has to be entered again.
      const row = values?.[name] === undefined ? undefined : saved;
      const fromEnv = !saved && field.env !== undefined && hasValue(this.config.get(field.env));
      const value = row ? values?.[name] : undefined;
      return {
        name: field.name,
        isRequired: field.isRequired,
        isSecret: field.isSecret,
        isSet: Boolean(row) || fromEnv,
        display: row ? (field.isSecret ? row.maskedHint : (value ?? null)) : null,
        source: fromEnv ? 'ENVIRONMENT' : 'ADMIN',
      };
    });
  }

  private async view(key: string): Promise<AdminIntegration> {
    const spec = await this.specOf(key);
    const fields = await this.fields(key, spec);
    const complete = fields.every((field) => !field.isRequired || field.isSet);
    const records = await this.prisma.auditLog.findMany({
      where: {
        entityType: 'integration',
        entityId: key,
        action: { in: [TEST_ACTION, ...CREDENTIAL_ACTIONS] },
      },
      orderBy: { seq: 'desc' },
      take: 20,
      select: { action: true, after: true, occurredAt: true, actorUserId: true, result: true },
    });
    const changes = records.filter(({ action, result }) => action !== TEST_ACTION && result === 'SUCCESS');
    const tests = records.filter(
      ({ action, result, after }) =>
        action === TEST_ACTION && result === 'SUCCESS' && (after as TestRecord | null)?.tested !== false,
    );
    const lastTest = tests[0];
    // A test before the last change of the credentials says nothing about the new ones.
    const current =
      lastTest && (!changes[0] || lastTest.occurredAt >= changes[0].occurredAt) ? lastTest : undefined;
    const result = current?.after as TestRecord | undefined;
    const lastChange = changes[0];
    const people = lastChange?.actorUserId
      ? await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs([lastChange.actorUserId])
      : new Map<string, { id: string; displayName: string }>();
    const person = lastChange?.actorUserId ? people.get(lastChange.actorUserId) : undefined;
    return {
      key,
      status: await this.statusOf(key, complete, result),
      isTestMode: !this.config.isProduction,
      fields,
      webhookUrl: this.webhookUrl(key),
      lastCheckedAt: isoOrNull(lastTest?.occurredAt ?? null),
      lastError: result && !result.ok ? result.message : null,
      updatedBy: person ? { id: person.id, displayName: person.displayName } : null,
      updatedAt: isoOrNull(lastChange?.occurredAt ?? null),
    };
  }

  private async statusOf(
    key: string,
    complete: boolean,
    test: TestRecord | undefined,
  ): Promise<IntegrationStatus> {
    if (key.startsWith(GATEWAY_PREFIX)) {
      // Merchant id, switch and production rules of the provider decide as well (BR-806).
      return this.providers.effectiveStatus(await this.providers.byKey(key.slice(GATEWAY_PREFIX.length)));
    }
    if (!complete) return 'AWAITING_CONFIGURATION';
    if (test && !test.ok) return 'ERROR';
    if (INTEGRATIONS[key]?.aiAdapter) return 'ACTIVE';
    return this.config.isProduction ? 'ACTIVE' : 'SANDBOX';
  }

  /** The signed callbacks of a bank gateway, to register at the provider. The other services send none to this build. */
  private webhookUrl(key: string): string | null {
    if (!key.startsWith(GATEWAY_PREFIX)) return null;
    const base = `${this.config.get('PUBLIC_API_URL').replace(/\/+$/, '')}${API_PREFIX}`;
    return `${base}/webhooks/payments/${key.slice(GATEWAY_PREFIX.length)}`;
  }
}

const hasValue = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && value !== '';
