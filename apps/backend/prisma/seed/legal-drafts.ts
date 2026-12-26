import { BRAND } from '@platform/contracts';
import type { LegalDocType, Prisma, PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Drafts of the legal texts in Russian and English, from ./legal/*.md. They are created UNPUBLISHED: every one says
 * "draft, owner approval required" at the top and leaves [brackets] for the owner, who edits and publishes them in the
 * admin (Legal documents). Nothing here is final legal text. The public offer (offer.*.md) waits for its document type.
 */
const FILES: Partial<Record<LegalDocType, { file: string; en: string; ru: string }>> = {
  PRIVACY: { file: 'privacy', en: 'Privacy policy (draft)', ru: 'Политика конфиденциальности (черновик)' },
  TERMS: { file: 'terms', en: 'Terms of service (draft)', ru: 'Условия использования (черновик)' },
  COMMUNITY_GUIDELINES: { file: 'guidelines', en: 'Community guidelines (draft)', ru: 'Правила сообщества (черновик)' },
  COIN_REFUND_POLICY: { file: 'coin-refunds', en: 'Coins and refunds (draft)', ru: 'Монеты и возвраты (черновик)' },
};

const LOCALES = [
  ['en-US', 'en'],
  ['ru', 'ru'],
] as const;

export function legalDraft(file: string, language: 'en' | 'ru', site: string): string {
  return readFileSync(join(__dirname, 'legal', `${file}.${language}.md`), 'utf8')
    .replaceAll('{{BRAND}}', BRAND.name)
    .replaceAll('{{SITE}}', site);
}

/** `version` 1.0 where nothing is published yet, 1.1 next to the development placeholders. */
export async function seedLegalDrafts(db: Db, options: { version: '1.0' | '1.1'; site: string }): Promise<void> {
  const [major, minor] = options.version.split('.').map(Number) as [number, number];
  const data = (Object.entries(FILES) as [LegalDocType, NonNullable<(typeof FILES)[LegalDocType]>][]).flatMap(
    ([docType, spec]) =>
      LOCALES.map(([locale, language]) => ({
        docType,
        version: options.version,
        versionMajor: major,
        versionMinor: minor,
        locale,
        title: language === 'ru' ? spec.ru : spec.en,
        bodyMarkdown: legalDraft(spec.file, language, options.site),
        // Publishing takes the latest date of the drafts, and a major change still waits for the notice period.
        effectiveAt: new Date(),
        publishedAt: null,
      })),
  );
  await db.legalDocument.createMany({ data, skipDuplicates: true });
}
