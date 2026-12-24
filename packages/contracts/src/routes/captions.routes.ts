/** Subtitles of an episode from the words of its script. Schemas: ../captions-schema.ts. Conventions: ../../README.md. */
import { EpisodeCaptionsSchema, SaveCaptionsRequestSchema } from '../captions-schema';
import { idParams } from '../common';
import { defineRoutes } from '../route';

export const captionsRoutes = defineRoutes('captions', {
  getEpisodeCaptions: {
    method: 'GET',
    path: '/studio/episodes/:episodeId/captions',
    auth: { permission: 'studio.project.read' },
    description:
      'Subtitle lines of the newest finished film: from the script, or as a person has saved them for this film',
    params: idParams('episodeId'),
    response: EpisodeCaptionsSchema,
  },
  saveEpisodeCaptions: {
    method: 'PUT',
    path: '/studio/episodes/:episodeId/captions',
    // The same as for a subtitle file that somebody uploads: it becomes a track of the episode.
    auth: { permission: 'content.edit' },
    description:
      'Save the lines a person has looked at: makes the .srt file and the subtitle track of the original language',
    params: idParams('episodeId'),
    body: SaveCaptionsRequestSchema,
    response: EpisodeCaptionsSchema,
    idempotent: true,
    audited: true,
    errors: ['INVALID_STATE'],
  },
});
