/**
 * A scene belongs to the version of the script it was made from. When another version is the approved one, or the approval
 * was taken back, the scene is history: it is shown as such on the board and is not part of the film.
 */
export const isOfReplacedScript = (scriptVersion: {
  version: number;
  script: { approvedVersionNo: number | null };
}): boolean => scriptVersion.script.approvedVersionNo !== scriptVersion.version;
