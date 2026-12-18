import type { MediaRightsInput, MediaRightsRecord } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { CopyrightRecord } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { iso, isoOrNull } from '../../kernel/util/time';
import { MediaAssetsService } from '../media/media-assets.service';
import type { AssetRightsPort, LicenceEnd } from '../media/media.types';
import { RIGHTS_PERMISSIONS } from '../media/permissions';
import type { RightsCoverage, RightsSubject, VoiceUse } from './rights.types';

/** Where files come from and what their licence allows (BR-1015, BR-1335). */
@Injectable()
export class RightsService implements AssetRightsPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly assets: MediaAssetsService,
  ) {}

  // ---- files ----------------------------------------------------------------------------------

  /** One record per file. Writing it again replaces what it says, so an earlier verification is void. */
  async record(
    tx: Tx,
    assetId: string,
    rights: MediaRightsInput,
    byUserId: string | null,
  ): Promise<MediaRightsRecord> {
    const data = {
      rightsType: rights.rightsType,
      licensor: rights.licensor ?? null,
      licenseRef: rights.licenseRef ?? null,
      territories: [...new Set(rights.territories)].sort(),
      startsAt: rights.startsAt ? new Date(rights.startsAt) : null,
      endsAt: rights.endsAt ? new Date(rights.endsAt) : null,
      documentAssetId: rights.documentAssetId ?? null,
      notes: rights.notes ?? null,
    };
    // Two people who save at once must not create two records: no unique index covers it.
    await tx.$queryRaw`SELECT id FROM media_assets WHERE id = ${assetId}::uuid FOR UPDATE`;
    const known = await this.find(assetId, tx);
    const row = known
      ? await tx.copyrightRecord.update({
          where: { id: known.id },
          data: { ...data, verifiedAt: null, verifiedById: null },
        })
      : await tx.copyrightRecord.create({
          data: {
            ...data,
            subjectType: 'MEDIA_ASSET',
            mediaAssetId: assetId,
            createdById: byUserId,
            createdAt: this.clock.now(),
          },
        });
    return recordView(row);
  }

  async ofAsset(assetId: string): Promise<MediaRightsRecord | null> {
    const row = await this.find(assetId);
    return row && recordView(row);
  }

  async licencesEnding({
    after,
    until,
    changedAfter,
    assetIds,
  }: {
    after?: Date;
    until: Date;
    changedAfter?: Date;
    assetIds?: readonly string[];
  }): Promise<LicenceEnd[]> {
    if (assetIds?.length === 0) return [];
    const ids = assetIds ? [...assetIds] : null;
    // A file has one record; should a second one appear, the newest speaks, as in `find`.
    const rows = await this.prisma.$queryRaw<{ asset_id: string; record_id: string; ends_at: Date }[]>`
      SELECT r.media_asset_id AS asset_id, r.id AS record_id, r.ends_at
        FROM copyright_records r
       WHERE r.media_asset_id IS NOT NULL
         AND r.ends_at <= ${until}
         AND (${after ?? null}::timestamptz IS NULL OR r.ends_at > ${after ?? null}::timestamptz
              OR r.updated_at > ${changedAfter ?? null}::timestamptz)
         AND (${ids}::uuid[] IS NULL OR r.media_asset_id = ANY(${ids}::uuid[]))
         AND NOT EXISTS (
           SELECT 1 FROM copyright_records n
            WHERE n.media_asset_id = r.media_asset_id AND (n.created_at, n.id) > (r.created_at, r.id))
       ORDER BY r.ends_at, r.media_asset_id`;
    return rows.map((row) => ({ assetId: row.asset_id, recordId: row.record_id, endsAt: row.ends_at }));
  }

  /** The same for a person who edits the record of a file. */
  async setAssetRights(
    actor: UserActor,
    assetId: string,
    rights: MediaRightsInput,
  ): Promise<MediaRightsRecord> {
    await this.assets.requireAccess(actor, assetId, RIGHTS_PERMISSIONS);
    if (rights.documentAssetId)
      await this.assets.requireAccess(actor, rights.documentAssetId, RIGHTS_PERMISSIONS);
    return this.prisma.inTransaction(async (tx) => {
      const before = await this.find(assetId, tx);
      const record = await this.record(tx, assetId, rights, actor.userId);
      await this.assets.setRightsType(tx, assetId, rights.rightsType);
      this.audit.record(tx, {
        action: 'rights.asset.set',
        entityType: 'media_asset',
        entityId: assetId,
        ...(before ? { before: auditView(recordView(before)) } : {}),
        after: auditView(record),
      });
      return record;
    });
  }

  // ---- checklist (gate G6) --------------------------------------------------------------------

  /** Whether the rights of a file, or of every file of an episode, hold at this moment. */
  async coverage(subject: RightsSubject, at: Date): Promise<RightsCoverage> {
    const assetIds =
      subject.type === 'ASSET' ? [subject.assetId] : await this.assets.ofEpisode(subject.episodeId);
    if (assetIds.length === 0) {
      return { ok: false, territories: [], problems: ['The episode has no files yet'] };
    }
    const [rows, names] = await Promise.all([
      this.prisma.copyrightRecord.findMany({
        where: { mediaAssetId: { in: assetIds } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.assets.names(assetIds),
    ]);
    const records = new Map(rows.map((row) => [row.mediaAssetId!, row]));
    const problems: string[] = [];
    let territories: string[] | 'WORLDWIDE' = 'WORLDWIDE';
    for (const assetId of assetIds) {
      const name = names.get(assetId) ?? assetId;
      const record = records.get(assetId);
      if (!record || record.rightsType === 'UNKNOWN') {
        problems.push(`${name}: nobody recorded where this file comes from`);
        continue;
      }
      if (record.startsAt && record.startsAt > at)
        problems.push(`${name}: the licence starts on ${day(record.startsAt)}`);
      if (record.endsAt && record.endsAt <= at)
        problems.push(`${name}: the licence ended on ${day(record.endsAt)}`);
      if (record.territories.length > 0) {
        const allowed: readonly string[] = record.territories;
        territories =
          territories === 'WORLDWIDE' ? [...allowed] : territories.filter((code) => allowed.includes(code));
      }
    }
    if (territories !== 'WORLDWIDE' && territories.length === 0) {
      problems.push('No country is allowed by all licences together');
    }
    return { ok: problems.length === 0, territories, problems };
  }

  // ---- people ---------------------------------------------------------------------------------

  /** BR-1335: a voice is used only as far as the person agreed. CONSENT_RECORD_REQUIRED otherwise. */
  async requireVoiceConsent(
    consentId: string,
    scope: { projectId: string; languageCode: string; use: VoiceUse },
  ): Promise<void> {
    const consent = await this.prisma.voiceConsent.findUnique({ where: { id: consentId } });
    const allows =
      consent !== null &&
      this.isInForce(consent) &&
      consent.scopeLanguages.includes(scope.languageCode) &&
      (consent.scopeAllProjects || consent.scopeProjectIds.includes(scope.projectId)) &&
      { CLONE: consent.allowsCloning, TRANSLATE: consent.allowsTranslation, LIP_SYNC: consent.allowsLipSync }[
        scope.use
      ];
    if (!allows) throw new AppError('CONSENT_RECORD_REQUIRED');
  }

  /** BR-1015 d: the face of a real person needs a release that covers the project. */
  async requireLikenessRelease(releaseId: string, projectId: string): Promise<void> {
    const release = await this.prisma.likenessRelease.findUnique({ where: { id: releaseId } });
    const allows =
      release !== null &&
      this.isInForce(release) &&
      (release.scopeAllProjects || release.scopeProjectIds.includes(projectId));
    if (!allows) throw new AppError('CONSENT_RECORD_REQUIRED');
  }

  private isInForce(record: {
    status: string;
    revokedAt: Date | null;
    termStart: Date;
    termEnd: Date | null;
  }): boolean {
    const now = this.clock.now();
    return (
      record.status === 'ACTIVE' &&
      record.revokedAt === null &&
      record.termStart <= now &&
      (record.termEnd === null || record.termEnd > now)
    );
  }

  private find(assetId: string, tx?: Tx): Promise<CopyrightRecord | null> {
    return (tx ?? this.prisma).copyrightRecord.findFirst({
      where: { mediaAssetId: assetId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }
}

const day = (date: Date) => iso(date).slice(0, 10);

const recordView = (row: CopyrightRecord): MediaRightsRecord => ({
  id: row.id,
  rightsType: row.rightsType,
  licensor: row.licensor,
  licenseRef: row.licenseRef,
  territories: row.territories,
  startsAt: isoOrNull(row.startsAt),
  endsAt: isoOrNull(row.endsAt),
  documentAssetId: row.documentAssetId,
  notes: row.notes,
  verifiedAt: isoOrNull(row.verifiedAt),
  createdAt: iso(row.createdAt),
});

const auditView = ({
  rightsType,
  licensor,
  licenseRef,
  territories,
  startsAt,
  endsAt,
  verifiedAt,
}: MediaRightsRecord) => ({
  rightsType,
  licensor,
  licenseRef,
  territories,
  startsAt,
  endsAt,
  verifiedAt,
});
