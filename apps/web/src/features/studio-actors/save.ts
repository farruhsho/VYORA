/** Brings the pictures of an actor on the server in line with the dialog. */
import { ApiError } from '@/lib/api/errors';
import { actorsApi, readPictures } from './api';

export interface PicturePlan {
  /** Kind of the new pictures of this group. */
  kind: 'FACE_FRONT' | 'FULL_BODY';
  assetIds: readonly string[];
  main: string | null;
  /** The person chose another main picture. Otherwise the pictures keep the place they have. */
  mainChanged: boolean;
}

/**
 * Reads what the server has and sends only the difference. So after a lost connection the same press goes on where the last
 * one stopped, and nothing is added twice. A picture that somebody else added meanwhile stays.
 */
export async function savePictures(
  characterId: string,
  plans: readonly PicturePlan[],
  removed: ReadonlySet<string>,
): Promise<void> {
  if (removed.size === 0 && plans.every(({ assetIds }) => assetIds.length === 0)) return;
  const have = new Map((await readPictures(characterId)).map((reference) => [reference.asset.id, reference]));
  for (const { id: referenceId, asset } of have.values()) {
    if (!removed.has(asset.id)) continue;
    try {
      await actorsApi.deleteReference({ params: { referenceId } });
    } catch (error) {
      // Somebody took it away already.
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
    // Taken away and added again, for example to the other group: it is a new picture then.
    have.delete(asset.id);
  }
  for (const { kind, assetIds, main, mainChanged } of plans) {
    for (const assetId of assetIds)
      if (!have.has(assetId))
        await actorsApi.addReference({
          params: { characterId },
          body: { assetId, kind, isPrimary: assetId === main },
        });
    const chosen = main === null ? undefined : have.get(main);
    if (chosen && mainChanged)
      await actorsApi.updateReference({
        params: { referenceId: chosen.id },
        body: { kind, isPrimary: true },
      });
  }
}
