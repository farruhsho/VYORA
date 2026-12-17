import type { MediaAsset } from '@platform/contracts';
import type { Prisma } from '@prisma/client';
import type { AudioFacts, VideoFacts } from '../ffmpeg/probe';

/** Why a file was refused. Every cause has its own code, so the person knows what to change. */
export type RejectionCode =
  | 'SIZE_MISMATCH'
  | 'HASH_MISMATCH'
  | 'ARCHIVE'
  | 'SVG'
  | 'TYPE_MISMATCH'
  | 'UNREADABLE'
  | 'INCOMPLETE'
  | 'DAMAGED'
  | 'NO_PICTURE'
  | 'NO_SOUND'
  | 'NOT_VERTICAL'
  | 'TOO_SMALL'
  | 'TOO_LARGE'
  | 'TOO_LONG'
  | 'HDR'
  | 'SUBTITLES_INVALID'
  | 'INFECTED'
  | 'SCANNER_UNAVAILABLE'
  | 'TOO_SLOW'
  | 'FAILED';

export class FileRejected extends Error {
  constructor(
    readonly code: RejectionCode,
    message: string,
  ) {
    super(message);
    this.name = 'FileRejected';
  }
}

export type ValidationCheck = MediaAsset['validation'][number];

/** What the checks measured. Later steps read it, so a file is probed once. */
export interface StoredFacts {
  video?: VideoFacts | null;
  audio?: AudioFacts | null;
  cueCount?: number;
  /** `#rrggbb` */
  dominantColor?: string;
  /** Smaller WebP pictures that exist for this file, from small to large. */
  pictures?: { width: number; height: number }[];
}
/** `media_assets.validation_report` */
export interface ValidationReport {
  checks: ValidationCheck[];
  rejection: { code: RejectionCode; message: string } | null;
  facts: StoredFacts;
  /** Declared by the person who uploads, compared with the content. */
  expected?: { sha256: string };
}

export const EMPTY_REPORT: ValidationReport = { checks: [], rejection: null, facts: {} };

export const readReport = (value: Prisma.JsonValue | null): ValidationReport => ({
  ...EMPTY_REPORT,
  ...(value as Partial<ValidationReport> | null),
});
export const writeReport = (report: ValidationReport): Prisma.InputJsonObject =>
  report as unknown as Prisma.InputJsonObject;
