import type { LegalVersionRef } from '@platform/contracts';
import { LegalDocumentParamSchema } from '@platform/contracts/dist/users';
import type { z } from 'zod';

export type LegalDocumentName = z.infer<typeof LegalDocumentParamSchema>;

/** Documents every visitor can open. The others belong to screens that do not exist yet. */
export const PUBLIC_DOCUMENTS: readonly LegalDocumentName[] = ['terms', 'privacy'];

export const parseDocument = (value: string): LegalDocumentName | undefined =>
  LegalDocumentParamSchema.safeParse(value).data;

const NAME: Record<LegalVersionRef['docType'], LegalDocumentName> = {
  TERMS: 'terms',
  PRIVACY: 'privacy',
  COMMUNITY_GUIDELINES: 'guidelines',
  OPEN_SOURCE_LICENSES: 'licenses',
  CREATOR_TERMS: 'creator-terms',
  COIN_REFUND_POLICY: 'coin-refunds',
};
export const documentName = (type: LegalVersionRef['docType']): LegalDocumentName => NAME[type];

const TITLE = {
  terms: 'account.docTerms',
  privacy: 'account.docPrivacy',
  guidelines: 'account.docGuidelines',
  licenses: 'account.docLicenses',
  'creator-terms': 'account.docCreator',
  'coin-refunds': 'account.docRefunds',
} as const satisfies Record<LegalDocumentName, string>;
export const documentTitle = (name: LegalDocumentName) => TITLE[name];
