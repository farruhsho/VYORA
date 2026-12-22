import type {
  ExpenseCategory,
  ExpenseSource,
  FinanceCreateExpenseRequest,
  FinanceExpenseRecord,
  MetricBasis,
  Page,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type ExpenseRecord } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { StaffOperationsService } from '../../kernel/staff-operations/staff-operations.service';
import { decodeCursor, toPage } from '../../kernel/util/pagination';
import { iso } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { exponentOf } from '../billing/freedompay.protocol';

const day = (date: Date): string => date.toISOString().slice(0, 10);
const dayOrNull = (date: Date | null): string | null => (date ? day(date) : null);
const asDate = (value: string): Date => new Date(`${value}T00:00:00Z`);

type StaffRefs = Map<string, { id: string; displayName: string }>;

/**
 * Booked costs (A25): invoices and estimates that a person records. This is bookkeeping, not a movement of money. The
 * table is append-only: a mistake is cancelled with a negative record that points at it, then booked again.
 */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly staffOperations: StaffOperationsService,
    private readonly clock: Clock,
  ) {}

  async list(query: {
    category?: ExpenseCategory[];
    source?: ExpenseSource;
    basis?: MetricBasis;
    seriesId?: string;
    projectId?: string;
    includeTest: boolean;
    from?: string;
    to?: string;
    sort?: string;
    cursor?: string;
    limit: number;
  }): Promise<Page<FinanceExpenseRecord>> {
    const byAmount = query.sort?.replace('-', '') === 'usdMicros';
    const direction = query.sort?.startsWith('-') === false ? 'asc' : 'desc';
    const op = direction === 'asc' ? 'gt' : 'lt';
    const cursor = decodeCursor(query.cursor);
    const after: Prisma.ExpenseRecordWhereInput = !cursor
      ? {}
      : byAmount
        ? {
            OR: [
              { usdMicros: { [op]: BigInt(String(cursor[0])) } },
              { usdMicros: BigInt(String(cursor[0])), id: { [op]: cursor[1] } },
            ],
          }
        : {
            OR: [
              { incurredOn: { [op]: asDate(String(cursor[0])) } },
              { incurredOn: asDate(String(cursor[0])), id: { [op]: cursor[1] } },
            ],
          };
    const rows = await this.prisma.expenseRecord.findMany({
      where: {
        AND: [
          query.includeTest ? {} : { isTest: false },
          query.category ? { category: { in: query.category } } : {},
          query.source ? { source: query.source } : {},
          query.basis ? { basis: query.basis } : {},
          query.seriesId ? { seriesId: query.seriesId } : {},
          query.projectId ? { projectId: query.projectId } : {},
          query.from ? { incurredOn: { gte: asDate(query.from) } } : {},
          query.to ? { incurredOn: { lte: asDate(query.to) } } : {},
          after,
        ],
      },
      orderBy: byAmount ? [{ usdMicros: direction }, { id: direction }] : [{ incurredOn: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const [reversals, staff] = await Promise.all([
      this.reversals(this.prisma, page.map((row) => row.id)),
      this.staffRefs(this.prisma, page.flatMap((row) => (row.createdById ? [row.createdById] : []))),
    ]);
    return toPage(
      rows,
      query.limit,
      (row) => [byAmount ? String(row.usdMicros) : day(row.incurredOn), row.id],
      (row) => view(row, reversals.get(row.id) ?? null, staff),
    );
  }

  /** Converted with the rate of `incurredOn`; without one the record waits (INVALID_STATE). */
  async create(body: FinanceCreateExpenseRequest): Promise<FinanceExpenseRecord> {
    const actor = this.context.user();
    return this.prisma.inTransaction((tx) =>
      this.staffOperations.once(tx, async () => {
        const rate = await this.rate(tx, body.currency, body.incurredOn);
        if (!rate) throw new AppError('INVALID_STATE', { currentState: 'FX_RATE_MISSING' });
        const author = await tx.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { isTestAccount: true } });
        const row = await tx.expenseRecord.create({
          data: {
            category: body.category,
            source: 'MANUAL',
            vendor: body.vendor,
            description: body.description ?? null,
            incurredOn: asDate(body.incurredOn),
            periodStart: body.periodStart ? asDate(body.periodStart) : null,
            periodEnd: body.periodEnd ? asDate(body.periodEnd) : null,
            amountMinor: BigInt(body.amountMinor),
            currency: body.currency,
            usdMicros: usdMicros(body.amountMinor, body.currency, rate),
            fxRateUsd: rate,
            projectId: body.projectId ?? null,
            seriesId: body.seriesId ?? null,
            episodeId: body.episodeId ?? null,
            countryCode: body.countryCode ?? null,
            languageCode: body.languageCode ?? null,
            invoiceRef: body.invoiceRef ?? null,
            documentAssetId: body.documentAssetId ?? null,
            basis: body.basis,
            // A record that a test account books is test data.
            isTest: author.isTestAccount,
            createdById: actor.userId,
            createdAt: this.clock.now(),
          },
        });
        this.audit.record(tx, {
          action: 'finance.expense.record',
          entityType: 'expense_record',
          entityId: row.id,
          after: {
            category: row.category,
            vendor: row.vendor,
            amountMinor: body.amountMinor,
            currency: row.currency,
            usdMicros: String(row.usdMicros),
            basis: row.basis,
            incurredOn: body.incurredOn,
          },
        });
        return view(row, null, await this.staffRefs(tx, [actor.userId]));
      }),
    );
  }

  /** A negative record that cancels `expenseId`. Daily AI totals come from the AI ledger and cannot be cancelled here. */
  async reverse(expenseId: string, reasonText: string): Promise<FinanceExpenseRecord> {
    const actor = this.context.user();
    return this.prisma.inTransaction((tx) =>
      this.staffOperations.once(tx, async () => {
        await tx.$queryRaw`SELECT 1 FROM expense_records WHERE id = ${expenseId}::uuid FOR SHARE`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`expense:${expenseId}`}, 0))`;
        const original = await tx.expenseRecord.findUnique({ where: { id: expenseId } });
        if (!original) throw notFound('expense_record');
        if (original.reversesId) throw new AppError('INVALID_STATE', { currentState: 'REVERSAL' });
        if (original.source === 'AI_COST_ROLLUP') throw new AppError('INVALID_STATE', { currentState: 'AI_COST_ROLLUP' });
        if ((await this.reversals(tx, [expenseId])).has(expenseId)) {
          throw new AppError('INVALID_STATE', { currentState: 'REVERSED' });
        }
        const row = await tx.expenseRecord.create({
          data: {
            category: original.category,
            source: original.source,
            vendor: original.vendor,
            description: reasonText,
            incurredOn: original.incurredOn,
            periodStart: original.periodStart,
            periodEnd: original.periodEnd,
            amountMinor: -original.amountMinor,
            currency: original.currency,
            usdMicros: -original.usdMicros,
            fxRateUsd: original.fxRateUsd,
            projectId: original.projectId,
            seriesId: original.seriesId,
            episodeId: original.episodeId,
            campaignId: original.campaignId,
            channel: original.channel,
            countryCode: original.countryCode,
            languageCode: original.languageCode,
            invoiceRef: original.invoiceRef,
            documentAssetId: original.documentAssetId,
            reversesId: original.id,
            basis: original.basis,
            isTest: original.isTest,
            createdById: actor.userId,
            createdAt: this.clock.now(),
          },
        });
        this.audit.record(tx, {
          action: 'finance.expense.reverse',
          entityType: 'expense_record',
          entityId: original.id,
          before: { amountMinor: String(original.amountMinor), currency: original.currency, usdMicros: String(original.usdMicros) },
          after: { reversalId: row.id, amountMinor: String(row.amountMinor), usdMicros: String(row.usdMicros) },
          reasonText,
        });
        return view(row, null, await this.staffRefs(tx, [actor.userId]));
      }),
    );
  }

  private async rate(tx: Tx, currency: string, incurredOn: string): Promise<Prisma.Decimal | null> {
    if (currency === 'USD') return new Prisma.Decimal(1);
    const row = await tx.fxRate.findFirst({
      where: { currency, rateDate: { lte: asDate(incurredOn) } },
      orderBy: { rateDate: 'desc' },
      select: { usdPerUnit: true },
    });
    return row?.usdPerUnit ?? null;
  }

  private async reversals(db: Tx | PrismaService, ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await db.expenseRecord.findMany({ where: { reversesId: { in: ids } }, select: { id: true, reversesId: true } });
    return new Map(rows.map((row) => [row.reversesId!, row.id]));
  }

  private async staffRefs(db: Tx | PrismaService, ids: string[]): Promise<StaffRefs> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const users = await db.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, profile: { select: { displayName: true } } },
    });
    return new Map(users.map((user) => [user.id, { id: user.id, displayName: user.profile?.displayName ?? `#${user.id.slice(-8)}` }]));
  }
}

/** Minor units x USD per unit, in micro-USD, rounded down. */
export function usdMicros(amountMinor: number, currency: string, rate: Prisma.Decimal): bigint {
  return BigInt(new Prisma.Decimal(amountMinor).mul(rate).mul(1_000_000).div(10 ** exponentOf(currency)).floor().toFixed(0));
}

function view(row: ExpenseRecord, reversedById: string | null, staff: StaffRefs): FinanceExpenseRecord {
  return {
    id: row.id,
    category: row.category,
    source: row.source,
    vendor: row.vendor,
    description: row.description,
    incurredOn: day(row.incurredOn),
    periodStart: dayOrNull(row.periodStart),
    periodEnd: dayOrNull(row.periodEnd),
    amount: { amountMinor: Number(row.amountMinor), currency: row.currency },
    usdMicros: Number(row.usdMicros),
    basis: row.basis,
    projectId: row.projectId,
    seriesId: row.seriesId,
    episodeId: row.episodeId,
    countryCode: row.countryCode,
    languageCode: row.languageCode,
    invoiceRef: row.invoiceRef,
    documentAssetId: row.documentAssetId,
    reversesId: row.reversesId,
    reversedById,
    createdBy: row.createdById ? (staff.get(row.createdById) ?? null) : null,
    isTest: row.isTest,
    createdAt: iso(row.createdAt),
  };
}
