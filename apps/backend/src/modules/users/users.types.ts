import type { ContentRating } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Tx } from '../../prisma/prisma.service';
import type { Actor } from '../../kernel/context/actor';
import { Registry } from '../../kernel/registry/registry';

/** What every screen needs to know about the person or device behind a request. */
export interface ViewerContext {
  actor: Actor;
  countryCode: string | null;
  isTest: boolean;
  ageYears: number | null;
  isMinor: boolean;
  /** BR-1402, `guest.max_rating` */
  maxRating: ContentRating;
  uiLocale: string;
  contentLanguages: string[];
  /** BR-1404 */
  personalizedAds: boolean;
}

export interface ExportFile {
  /** Path in the archive, for example `wallet/ledger.json`. */
  path: string;
  content: string | Buffer;
}
/** The personal data of one module: what goes into an export, and how it disappears (BR-1430, BR-1432). */
export interface UserDataContributor {
  readonly key: string;
  export(userId: string): AsyncIterable<ExportFile>;
  /** Runs before the account loses its name. Payments and ledger rows stay without personal data (NFR-RET). */
  erase(tx: Tx, userId: string): Promise<void>;
}
@Injectable()
export class UserDataContributors extends Registry<UserDataContributor> {
  constructor() {
    super('UserDataContributors');
  }
}
