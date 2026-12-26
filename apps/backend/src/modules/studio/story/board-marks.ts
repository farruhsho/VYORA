import type { Tx } from '../../../prisma/prisma.service';

/**
 * Scenes and shots of a script version that a person removed from the board (`script_versions.removed_from_board`): «2» is
 * the whole scene, «2.3» one shot. Neither the board nor the film asks for them again. Both writes are one statement, so two
 * people who remove shots at the same time never lose a mark.
 */
export const partName = (sceneNumber: number, shotNumber?: number): string =>
  shotNumber === undefined ? String(sceneNumber) : `${sceneNumber}.${shotNumber}`;

export async function markRemoved(tx: Tx, scriptVersionId: string, part: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE script_versions
    SET removed_from_board = array_append(array_remove(removed_from_board, ${part}), ${part})
    WHERE id = ${scriptVersionId}::uuid`;
}

/** The part is on the board (again). A scene takes the marks of its shots with it. */
export async function unmarkRemoved(tx: Tx, scriptVersionId: string, part: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE script_versions
    SET removed_from_board = ARRAY(
      SELECT mark FROM unnest(removed_from_board) AS mark
      WHERE mark <> ${part} AND split_part(mark, '.', 1) <> ${part}
    )
    WHERE id = ${scriptVersionId}::uuid`;
}
