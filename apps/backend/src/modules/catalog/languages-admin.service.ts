import type { LanguageSettings, UpdateLanguageRequest } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { iso } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CatalogService } from './catalog.service';
import { countSeriesByLanguage } from './track-languages';

/** The switches this screen may change (UpdateLanguageRequestSchema). The interface switch waits for U-12. */
const SWITCHES = ['enabled', 'isContentLanguage'] as const;
type Switch = (typeof SWITCHES)[number];

/**
 * Interface languages the apps fall back to: Russian first, English for every text that has no translation. Switching
 * one of them off would leave screens without words.
 */
const FALLBACK_LANGUAGES: ReadonlySet<string> = new Set(['ru', 'en-US']);

interface Usage {
  code: string;
  publishedTrackCount: number;
  originalSeriesCount: number;
}

/** A08, the language half: what each language is used for, and its switches (W4-6). Adding a language waits (U-12). */
@Injectable()
export class LanguagesAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
  ) {}

  async list(db: Tx = this.prisma): Promise<{ items: LanguageSettings[] }> {
    const [languages, usage, series] = await Promise.all([
      db.language.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      this.usage(db),
      countSeriesByLanguage(db),
    ]);
    return {
      items: languages.map((language) => {
        const used = usage.get(language.code);
        const counts = series.get(language.code);
        return {
          code: language.code,
          englishName: language.englishName,
          nativeName: language.nativeName,
          script: language.script,
          direction: language.direction,
          isUiLocale: language.isUiLocale,
          isContentLanguage: language.isContentLanguage,
          enabled: language.enabled,
          sortOrder: language.sortOrder,
          maxReadingCps: language.maxReadingCps,
          // The interface texts and fonts live in the apps; the server has no measurement of them.
          uiCompletenessPct: null,
          hasFont: null,
          publishedTrackCount: used?.publishedTrackCount ?? 0,
          originalSeriesCount: used?.originalSeriesCount ?? 0,
          audioSeriesCount: counts?.audio ?? 0,
          subtitleSeriesCount: counts?.subtitles ?? 0,
          updatedAt: iso(language.updatedAt),
        };
      }),
    };
  }

  async update(code: string, request: UpdateLanguageRequest): Promise<LanguageSettings> {
    const { reasonCode, reasonText } = request;
    if ((reasonCode === undefined) !== (reasonText === undefined)) {
      const missing = reasonCode === undefined ? 'reasonCode' : 'reasonText';
      throw invalid(missing, 'A reason needs its code and its words');
    }
    if (SWITCHES.every((name) => request[name] === undefined)) {
      throw invalid('enabled', 'Nothing to change');
    }
    await this.prisma.inTransaction(async (tx) => {
      const [language] = await tx.$queryRaw<{ code: string }[]>`
        SELECT code FROM languages WHERE code = ${code} FOR UPDATE`;
      if (!language) throw notFound('language');
      const before = await tx.language.findUniqueOrThrow({ where: { code } });
      const changed = SWITCHES.filter(
        (name) => request[name] !== undefined && request[name] !== before[name],
      );
      if (changed.length === 0) throw new AppError('INVALID_STATE', { currentState: 'UNCHANGED' });
      const off = changed.filter((name) => request[name] === false);
      if (off.length > 0 && reasonCode === undefined) {
        throw invalid('reasonText', 'Switching a language off needs a reason');
      }
      if (off.length > 0 && FALLBACK_LANGUAGES.has(code)) {
        throw new AppError('INVALID_STATE', { currentState: 'FALLBACK_LANGUAGE' });
      }
      // Content in the language stays public: its tracks are unpublished first, one by one, with their own checks.
      if (off.length > 0) {
        const used = (await this.usage(tx, code)).get(code);
        if (used && (used.publishedTrackCount > 0 || used.originalSeriesCount > 0)) {
          throw new AppError('INVALID_STATE', { currentState: 'IN_USE' });
        }
      }
      const data: Partial<Record<Switch, boolean>> = {};
      for (const name of changed) data[name] = request[name] as boolean;
      await tx.language.update({ where: { code }, data });
      this.audit.record(tx, {
        action: 'localization.language.update',
        entityType: 'language',
        entityId: code,
        before: Object.fromEntries(changed.map((name) => [name, before[name]])),
        after: data,
        ...(reasonCode !== undefined && reasonText !== undefined ? { reasonCode, reasonText } : {}),
      });
      this.catalog.forget(tx, null);
    });
    const { items } = await this.list();
    return items.find((item) => item.code === code)!;
  }

  /** Published tracks and the titles whose original language it is, per language, counted in the database. */
  private async usage(db: Tx, code?: string): Promise<Map<string, Usage>> {
    const only = code === undefined ? Prisma.empty : Prisma.sql`WHERE l.code = ${code}`;
    const rows = await db.$queryRaw<Usage[]>`
      SELECT l.code,
             ((SELECT count(*) FROM audio_tracks t WHERE t.language_code = l.code AND t.state = 'PUBLISHED')
            + (SELECT count(*) FROM subtitle_tracks t WHERE t.language_code = l.code AND t.state = 'PUBLISHED'))::int
               AS "publishedTrackCount",
             (SELECT count(*) FROM series s WHERE s.original_language_code = l.code AND s.deleted_at IS NULL)::int
               AS "originalSeriesCount"
      FROM languages l ${only}`;
    return new Map(rows.map((row) => [row.code, row]));
  }
}

const invalid = (field: string, message: string) =>
  new AppError('VALIDATION_FAILED', [{ path: `body.${field}`, code: 'custom', message }]);
