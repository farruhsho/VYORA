'use client';

import type { AdminLegalDocument, LegalDocType } from '@platform/contracts';
import { LAUNCH_LOCALES } from '@platform/contracts/dist/common';
import { LegalDocTypeSchema } from '@platform/contracts/dist/generated/enums';
import { useQuery } from '@tanstack/react-query';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import type { SelectOption } from '@/components/ui/Select';
import { useLanguageName } from '@/features/admin-content/parts';
import { documentName, documentTitle } from '@/features/legal/documents';
import { useI18n } from '@/i18n/provider';
import { api, keys } from './api';

export type DocumentState = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED';

/** A draft; published and in force; or published with a date still ahead (the old text applies until then). */
export function documentState(
  row: Pick<AdminLegalDocument, 'publishedAt' | 'effectiveAt'>,
  now = Date.now(),
) {
  if (!row.publishedAt) return 'DRAFT' as const;
  return Date.parse(row.effectiveAt) > now ? ('SCHEDULED' as const) : ('PUBLISHED' as const);
}

const TONE: Record<DocumentState, BadgeVariant> = {
  DRAFT: 'warning',
  SCHEDULED: 'info',
  PUBLISHED: 'success',
};
const STATE_KEY = {
  DRAFT: 'legalAdmin.statusDraft',
  SCHEDULED: 'legalAdmin.statusScheduled',
  PUBLISHED: 'legalAdmin.statusPublished',
} as const;

export function StateBadge({ row }: { row: Pick<AdminLegalDocument, 'publishedAt' | 'effectiveAt'> }) {
  const { t } = useI18n();
  const state = documentState(row);
  return <Badge variant={TONE[state]} label={t(STATE_KEY[state])} />;
}

/** "Terms of use", in the language of the staff member. */
export function useDocTypeName() {
  const { t } = useI18n();
  return (type: LegalDocType) => t(documentTitle(documentName(type)));
}

export function useDocTypeOptions(): SelectOption[] {
  const name = useDocTypeName();
  return LegalDocTypeSchema.options.map((value) => ({ value, label: name(value) }));
}

/** The launch languages, named in the language of the staff member, with the code for the ones that look alike. */
export function useLocaleOptions(): SelectOption[] {
  const language = useLanguageName();
  return LAUNCH_LOCALES.map(({ code }) => ({ value: code, label: `${language(code)} (${code})` }));
}

export const LAUNCH_CODES: readonly string[] = LAUNCH_LOCALES.map(({ code }) => code);

/** Upper bound on pages read for one version (100 rows each), so a cursor bug cannot loop forever. */
const MAX_VERSION_PAGES = 200;

/**
 * The other languages of the same version of a document, this one included. The list route has no version
 * filter, so this reads every page of the document type: a version older than the first 100 rows must still list
 * all its languages, because the publish dialog counts them on an irreversible confirmation.
 */
export function useVersionTexts(doc: Pick<AdminLegalDocument, 'docType' | 'version'> | undefined) {
  return useQuery({
    queryKey: keys.version(doc?.docType ?? '', doc?.version ?? ''),
    enabled: doc !== undefined,
    queryFn: async ({ signal }) => {
      const rows: AdminLegalDocument[] = [];
      let cursor: string | undefined;
      for (let read = 0; read < MAX_VERSION_PAGES; read += 1) {
        const page = await api.admin.listLegalDocuments(
          { query: { docType: doc!.docType, limit: 100, ...(cursor ? { cursor } : {}) } },
          { signal },
        );
        rows.push(...page.items.filter((row) => row.version === doc!.version));
        if (!page.nextCursor) return rows;
        cursor = page.nextCursor;
      }
      // Better an error than a wrong language count on the publish confirmation.
      throw new Error('Too many legal texts to list the languages of this version');
    },
  });
}
