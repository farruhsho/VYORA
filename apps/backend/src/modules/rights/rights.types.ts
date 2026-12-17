/** What the rights are asked for: one file, or an episode with every file it uses. */
export type RightsSubject =
  | { type: 'ASSET'; assetId: string }
  | { type: 'EPISODE'; episodeId: string };
export interface RightsCoverage {
  ok: boolean;
  /** Countries that every record allows. */
  territories: string[] | 'WORLDWIDE';
  /** Readable reasons, empty when `ok`. */
  problems: string[];
}
export type VoiceUse = 'CLONE' | 'TRANSLATE' | 'LIP_SYNC';
