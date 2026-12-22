import type {
  FinanceCreateFxRateRequest,
  FinanceCreateTaxRateRequest,
  FinanceFxRate,
  FinanceTaxRate,
  Page,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type FxRate, type TaxRate } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { decodeCursor, toPage } from '../../kernel/util/pagination';
import { iso } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { addDays } from './report-period';

const day = (date: Date): string => date.toISOString().slice(0, 10);
const asDate = (value: string): Date => new Date(`${value}T00:00:00Z`);

/**
 * Tax rates behind the tax estimate (BR-894) and exchange rates to USD (BR-415). Both are entered by a person with their
 * source and are never edited: a new tax rate ends the one before it on the day before; a stored exchange rate stays,
 * because payments were converted with it.
 */
@Injectable()
export class RatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  async taxRates(): Promise<{ items: FinanceTaxRate[] }> {
    const rows = await this.prisma.taxRate.findMany({
      orderBy: [{ countryCode: 'asc' }, { kind: 'asc' }, { effectiveFrom: 'desc' }],
    });
    const staff = await this.staffRefs(this.prisma, rows.flatMap((row) => (row.createdById ? [row.createdById] : [])));
    return { items: rows.map((row) => taxView(row, staff)) };
  }

  async createTaxRate(body: FinanceCreateTaxRateRequest): Promise<FinanceTaxRate> {
    const actor = this.context.user();
    return this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`tax:${body.countryCode}:${body.kind}`}, 0))`;
      const same = await tx.taxRate.findUnique({
        where: {
          countryCode_kind_effectiveFrom: { countryCode: body.countryCode, kind: body.kind, effectiveFrom: asDate(body.effectiveFrom) },
        },
      });
      if (same) throw new AppError('UNIQUE_CONSTRAINT');
      // Rates are added in the order of time: a rate that starts before a later one would rewrite the past.
      const later = await tx.taxRate.findFirst({
        where: { countryCode: body.countryCode, kind: body.kind, effectiveFrom: { gt: asDate(body.effectiveFrom) } },
      });
      if (later) throw new AppError('CONFLICT');
      const previous = await tx.taxRate.findFirst({
        where: { countryCode: body.countryCode, kind: body.kind, effectiveTo: null },
        orderBy: { effectiveFrom: 'desc' },
      });
      if (previous) {
        const end = addDays(body.effectiveFrom, -1);
        if (end <= day(previous.effectiveFrom)) throw new AppError('CONFLICT');
        await tx.taxRate.update({ where: { id: previous.id }, data: { effectiveTo: asDate(end) } });
      }
      const row = await tx.taxRate.create({
        data: {
          countryCode: body.countryCode,
          kind: body.kind,
          rateBps: body.rateBps,
          effectiveFrom: asDate(body.effectiveFrom),
          source: body.source,
          createdById: actor.userId,
          createdAt: this.clock.now(),
        },
      });
      this.audit.record(tx, {
        action: 'finance.tax_rate.create',
        entityType: 'tax_rate',
        entityId: row.id,
        before: previous ? { previousId: previous.id, previousRateBps: previous.rateBps, previousEffectiveTo: null } : undefined,
        after: { countryCode: row.countryCode, kind: row.kind, rateBps: row.rateBps, effectiveFrom: body.effectiveFrom, source: row.source },
      });
      return taxView(row, await this.staffRefs(tx, [actor.userId]));
    });
  }

  async fxRates(query: {
    currency?: string;
    from?: string;
    to?: string;
    cursor?: string;
    limit: number;
    sort?: string;
  }): Promise<Page<FinanceFxRate>> {
    const ascending = query.sort === 'rateDate';
    const direction = ascending ? 'asc' : 'desc';
    const cursor = decodeCursor(query.cursor);
    const op = ascending ? 'gt' : 'lt';
    const after: Prisma.FxRateWhereInput = cursor
      ? {
          OR: [
            { rateDate: { [op]: asDate(String(cursor[0])) } },
            { rateDate: asDate(String(cursor[0])), id: { [op]: cursor[1] } },
          ],
        }
      : {};
    const rows = await this.prisma.fxRate.findMany({
      where: {
        AND: [
          query.currency ? { currency: query.currency } : {},
          query.from ? { rateDate: { gte: asDate(query.from) } } : {},
          query.to ? { rateDate: { lte: asDate(query.to) } } : {},
          after,
        ],
      },
      orderBy: [{ rateDate: direction }, { id: direction }],
      take: query.limit + 1,
    });
    return toPage(rows, query.limit, (row) => [day(row.rateDate), row.id], fxView);
  }

  async createFxRate(body: FinanceCreateFxRateRequest): Promise<FinanceFxRate> {
    return this.prisma.inTransaction(async (tx) => {
      const same = await tx.fxRate.findUnique({
        where: { rateDate_currency: { rateDate: asDate(body.rateDate), currency: body.currency } },
      });
      if (same) throw new AppError('UNIQUE_CONSTRAINT');
      const row = await tx.fxRate.create({
        data: {
          rateDate: asDate(body.rateDate),
          currency: body.currency,
          usdPerUnit: new Prisma.Decimal(body.usdPerUnit),
          source: body.source,
          createdAt: this.clock.now(),
        },
      });
      this.audit.record(tx, {
        action: 'finance.fx_rate.create',
        entityType: 'fx_rate',
        entityId: row.id,
        after: { rateDate: body.rateDate, currency: body.currency, usdPerUnit: body.usdPerUnit, source: body.source },
      });
      return fxView(row);
    });
  }

  private async staffRefs(db: Tx | PrismaService, ids: string[]): Promise<Map<string, { id: string; displayName: string }>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const users = await db.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, profile: { select: { displayName: true } } },
    });
    return new Map(users.map((user) => [user.id, { id: user.id, displayName: user.profile?.displayName ?? `#${user.id.slice(-8)}` }]));
  }
}

function taxView(row: TaxRate, staff: Map<string, { id: string; displayName: string }>): FinanceTaxRate {
  return {
    id: row.id,
    countryCode: row.countryCode,
    kind: row.kind,
    rateBps: row.rateBps,
    effectiveFrom: day(row.effectiveFrom),
    effectiveTo: row.effectiveTo ? day(row.effectiveTo) : null,
    source: row.source,
    createdBy: row.createdById ? (staff.get(row.createdById) ?? null) : null,
    createdAt: iso(row.createdAt),
  };
}

function fxView(row: FxRate): FinanceFxRate {
  return {
    id: row.id,
    rateDate: day(row.rateDate),
    currency: row.currency,
    usdPerUnit: row.usdPerUnit.toFixed(),
    source: row.source,
    createdAt: iso(row.createdAt),
  };
}
