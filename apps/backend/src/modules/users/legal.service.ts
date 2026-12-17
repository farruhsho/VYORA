import type {
  AcceptLegalDocumentsRequest,
  AdminCreateLegalDocumentRequest,
  AdminLegalDocument,
  AdminUpdateLegalDocumentRequest,
  LegalDocType,
  LegalDocument as LegalDocumentView,
  LegalVersionRef,
} from '@platform/contracts';
import { LAUNCH_LOCALES } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { LegalDocument, Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import type { LegalStatePort } from '../../kernel/ports/ports';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, addMs, iso, isoOrNull } from '../../kernel/util/time';
import type { RegistrationPolicyPort } from '../auth/auth.types';
import { DirectoryService } from './directory.service';

/** J-04 step 3 */
const REQUIRED: readonly LegalDocType[] = ['TERMS', 'PRIVACY'];
const DEFAULT_LOCALE = 'en-US';
const TTL_SECONDS = 60;

type Version = Pick<LegalDocument, 'docType' | 'version' | 'versionMajor' | 'versionMinor'>;
export type PendingDocument = LegalVersionRef & { blocking: boolean };

/** Versioned legal texts and who accepted them (BR-1410 to BR-1412). */
@Injectable()
export class LegalService implements LegalStatePort, RegistrationPolicyPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly audit: AuditService,
    private readonly directory: DirectoryService,
    private readonly settings: SettingsService,
  ) {}

  // ---- for everybody ----

  /** The current version in the asked language, else in English, else in any language. */
  async current(docType: LegalDocType, locale?: string): Promise<LegalDocumentView> {
    const version = (await this.currentVersions()).find((item) => item.docType === docType);
    if (!version) throw notFound('legal document');
    const texts = await this.prisma.legalDocument.findMany({
      where: { docType, version: version.version, publishedAt: { not: null } },
    });
    const text =
      texts.find((item) => item.locale === locale) ??
      texts.find((item) => item.locale === DEFAULT_LOCALE) ??
      texts.sort((a, b) => a.locale.localeCompare(b.locale))[0]!;
    return {
      docType,
      version: text.version,
      locale: text.locale as LegalDocumentView['locale'],
      title: text.title,
      bodyMarkdown: text.bodyMarkdown,
      effectiveAt: iso(text.effectiveAt),
    };
  }

  async requiredDocuments(): Promise<LegalVersionRef[]> {
    const versions = (await this.currentVersions()).filter(({ docType }) => REQUIRED.includes(docType));
    // One of them alone is not enough to open the registration.
    return versions.length === REQUIRED.length ? versions.map(toRef) : [];
  }

  /** Versions this person has not accepted yet. A minor change is only a notice (BR-1411). */
  async pending(userId: string): Promise<PendingDocument[]> {
    const required = (await this.currentVersions()).filter(({ docType }) => REQUIRED.includes(docType));
    if (required.length === 0) return [];
    const accepted = await this.prisma.legalAcceptance.findMany({
      where: { userId, docType: { in: [...REQUIRED] } },
      select: { docType: true, legalDocument: { select: { versionMajor: true, versionMinor: true } } },
    });
    return required.flatMap((version) => {
      const mine = accepted
        .filter((item) => item.docType === version.docType)
        .map((item) => item.legalDocument);
      const hasMajor = mine.some((item) => item.versionMajor >= version.versionMajor);
      const isCurrent = mine.some((item) => compare(item, version) >= 0);
      return isCurrent ? [] : [{ ...toRef(version), blocking: !hasMajor }];
    });
  }

  async hasPending(userId: string): Promise<boolean> {
    return (await this.pendingBlocking(userId)).length > 0;
  }

  async pendingBlocking(userId: string): Promise<LegalVersionRef[]> {
    return (await this.pending(userId))
      .filter(({ blocking }) => blocking)
      .map(({ docType, version }) => ({ docType, version }));
  }

  async accept(userId: string, { documents, locale }: AcceptLegalDocumentsRequest): Promise<void> {
    await this.prisma.inTransaction((tx) => this.store(tx, userId, documents, locale));
  }

  /** Part of the registration and of `accept`. The acceptance is the evidence, so it is never changed. */
  async store(tx: Tx, userId: string, documents: readonly LegalVersionRef[], locale: string): Promise<void> {
    const now = this.clock.now();
    const { platform, ipHash } = this.context.get();
    for (const { docType, version } of documents) {
      const texts = await tx.legalDocument.findMany({
        where: { docType, version, publishedAt: { not: null }, effectiveAt: { lte: now } },
      });
      const text =
        texts.find((item) => item.locale === locale) ??
        texts.find((item) => item.locale === DEFAULT_LOCALE) ??
        texts[0];
      if (!text) throw notFound('legal document');
      await tx.legalAcceptance.createMany({
        data: [
          {
            userId,
            legalDocumentId: text.id,
            docType,
            version,
            locale: text.locale,
            platform,
            ipHash,
            acceptedAt: now,
          },
        ],
        skipDuplicates: true,
      });
    }
    this.audit.recordSelfService(tx, {
      action: 'users.legal.accept',
      entityType: 'user',
      entityId: userId,
      after: { documents: documents.map(({ docType, version }) => `${docType} ${version}`) },
    });
  }

  /** Newest published and effective version of every document. */
  private currentVersions(): Promise<Version[]> {
    return this.cache.wrap(
      'legal:current',
      TTL_SECONDS,
      async () => {
        const rows = await this.prisma.legalDocument.findMany({
          where: { publishedAt: { not: null }, effectiveAt: { lte: this.clock.now() } },
          select: { docType: true, version: true, versionMajor: true, versionMinor: true },
          distinct: ['docType', 'version'],
        });
        const newest = new Map<LegalDocType, Version>();
        for (const row of rows) {
          const best = newest.get(row.docType);
          if (!best || compare(row, best) > 0) newest.set(row.docType, row);
        }
        return [...newest.values()];
      },
      ['legal'],
    );
  }

  // ---- for staff (A32) ----

  async list(query: {
    docType?: LegalDocType;
    locale?: string;
    isPublished?: boolean;
    cursor?: string;
    limit: number;
  }) {
    const where: Prisma.LegalDocumentWhereInput = {
      ...(query.docType ? { docType: query.docType } : {}),
      ...(query.locale ? { locale: query.locale } : {}),
      ...(query.isPublished === undefined ? {} : { publishedAt: query.isPublished ? { not: null } : null }),
      AND: [keysetWhere('createdAt', decodeDateCursor(query.cursor), 'desc')],
    };
    const rows = await this.prisma.legalDocument.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const views = new Map((await this.views(rows)).map((view) => [view.id, view]));
    return toPage(
      rows,
      query.limit,
      (row) => [iso(row.createdAt), row.id],
      (row) => views.get(row.id)!,
    );
  }

  async details(id: string) {
    const row = await this.prisma.legalDocument.findUnique({ where: { id } });
    if (!row) throw notFound('legal document');
    const [view] = await this.views([row]);
    return { ...view!, bodyMarkdown: row.bodyMarkdown };
  }

  async create(actorId: string, request: AdminCreateLegalDocumentRequest) {
    const [versionMajor, versionMinor] = request.version.split('.').map(Number) as [number, number];
    const id = await this.prisma.inTransaction(async (tx) => {
      await this.requireDraftVersion(tx, request);
      const row = await tx.legalDocument.create({
        data: {
          ...request,
          effectiveAt: new Date(request.effectiveAt),
          versionMajor,
          versionMinor,
          createdById: actorId,
          createdAt: this.clock.now(),
        },
      });
      this.record(tx, 'legal.document.create', row);
      return row.id;
    });
    return this.details(id);
  }

  async update(id: string, request: AdminUpdateLegalDocumentRequest) {
    const { effectiveAt, ...text } = request;
    await this.prisma.inTransaction(async (tx) => {
      const before = await this.draft(tx, id);
      const row = await tx.legalDocument.update({
        where: { id },
        data: { ...text, ...(effectiveAt ? { effectiveAt: new Date(effectiveAt) } : {}) },
      });
      this.record(tx, 'legal.document.update', row, before);
    });
    return this.details(id);
  }

  async remove(id: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const row = await this.draft(tx, id);
      await tx.legalDocument.delete({ where: { id } });
      this.record(tx, 'legal.document.delete', row);
    });
  }

  /**
   * All languages of a version go live together, with one effective date: the latest of the drafts. A major change of a text
   * that applies today starts at the earliest `legal.terms_notice_days` from now; the old text applies until then (BR-1411).
   */
  async publish({ docType, version }: LegalVersionRef) {
    const now = this.clock.now();
    const rows = await this.prisma.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM legal_documents WHERE doc_type = ${docType}::"legal_doc_type" AND version = ${version} FOR UPDATE`;
      const drafts = await tx.legalDocument.findMany({ where: { docType, version } });
      if (drafts.length === 0) throw notFound('legal document');
      if (drafts.some(({ publishedAt }) => publishedAt !== null)) {
        throw new AppError('INVALID_STATE', { currentState: 'PUBLISHED' });
      }
      const current = await tx.legalDocument.count({
        where: { docType, publishedAt: { not: null }, versionMajor: { lt: drafts[0]!.versionMajor } },
      });
      const dates = drafts.map(({ effectiveAt }) => effectiveAt.getTime());
      if (current > 0) {
        const notice = await this.settings.getInTx(tx, 'legal.terms_notice_days');
        dates.push(addMs(now, notice * DAY).getTime());
      }
      const latest = new Date(Math.max(...dates));
      await tx.legalDocument.updateMany({
        where: { docType, version },
        data: { publishedAt: now, effectiveAt: latest },
      });
      this.record(tx, 'legal.version.publish', { ...drafts[0]!, publishedAt: now, effectiveAt: latest });
      this.prisma.afterCommit(tx, () => this.cache.invalidateTag('legal'));
      return tx.legalDocument.findMany({ where: { docType, version }, orderBy: { locale: 'asc' } });
    });
    const documents = await this.views(rows);
    const present = new Set(rows.map(({ locale }) => locale));
    return {
      documents,
      missingLocales: LAUNCH_LOCALES.map(({ code }) => code).filter((code) => !present.has(code)),
      usersToAccept: documents[0]?.isMajorChange
        ? await this.prisma.user.count({ where: { status: { in: ['ACTIVE', 'SUSPENDED'] } } })
        : 0,
    };
  }

  private async views(rows: readonly LegalDocument[]): Promise<AdminLegalDocument[]> {
    const people = await this.directory.refs(rows.flatMap(({ createdById }) => createdById ?? []));
    const acceptances = await this.prisma.legalAcceptance.groupBy({
      by: ['legalDocumentId'],
      where: { legalDocumentId: { in: rows.map(({ id }) => id) } },
      _count: true,
    });
    const published = await this.prisma.legalDocument.findMany({
      where: { docType: { in: rows.map(({ docType }) => docType) }, publishedAt: { not: null } },
      select: { docType: true, versionMajor: true, versionMinor: true },
      distinct: ['docType', 'version'],
    });
    return rows.map((row) => {
      const older = published.filter((item) => item.docType === row.docType && compare(item, row) < 0);
      const creator = row.createdById ? people.get(row.createdById) : undefined;
      return {
        id: row.id,
        docType: row.docType,
        version: row.version,
        isMajorChange: older.every((item) => item.versionMajor < row.versionMajor),
        locale: row.locale as AdminLegalDocument['locale'],
        title: row.title,
        effectiveAt: iso(row.effectiveAt),
        publishedAt: isoOrNull(row.publishedAt),
        acceptances: acceptances.find(({ legalDocumentId }) => legalDocumentId === row.id)?._count ?? 0,
        createdBy: creator ? { id: creator.id, displayName: creator.displayName } : null,
        updatedAt: iso(row.updatedAt),
      };
    });
  }

  private async draft(tx: Tx, id: string): Promise<LegalDocument> {
    await tx.$queryRaw`SELECT id FROM legal_documents WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await tx.legalDocument.findUnique({ where: { id } });
    if (!row) throw notFound('legal document');
    if (row.publishedAt) throw new AppError('INVALID_STATE', { currentState: 'PUBLISHED' });
    return row;
  }

  /** A language that comes later would change a version people have already accepted. */
  private async requireDraftVersion(tx: Tx, { docType, version }: LegalVersionRef): Promise<void> {
    const published = await tx.legalDocument.count({
      where: { docType, version, publishedAt: { not: null } },
    });
    if (published > 0) throw new AppError('INVALID_STATE', { currentState: 'PUBLISHED' });
  }

  private record(tx: Tx, action: string, row: LegalDocument, before?: LegalDocument): void {
    const facts = ({ docType, version, locale, title, effectiveAt }: LegalDocument) => ({
      docType,
      version,
      locale,
      title,
      effectiveAt: iso(effectiveAt),
    });
    this.audit.record(tx, {
      action,
      entityType: 'legal_document',
      entityId: row.id,
      ...(before ? { before: facts(before) } : {}),
      after: facts(row),
    });
  }
}

const toRef = ({ docType, version }: Version): LegalVersionRef => ({ docType, version });
const compare = (
  a: Pick<Version, 'versionMajor' | 'versionMinor'>,
  b: Pick<Version, 'versionMajor' | 'versionMinor'>,
): number => a.versionMajor - b.versionMajor || a.versionMinor - b.versionMinor;
