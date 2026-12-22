/** Routes of the playback domain. Schemas: ../playback.ts. */
import { LanguageCodeSchema, NoContentSchema, idParams, pageQuery } from '../common';
import {
  AccessResultSchema,
  EpisodeDownloadRequestSchema,
  EpisodeDownloadSchema,
  HistoryPageSchema,
  PlaybackContinuePageSchema,
  PlaybackGrantSchema,
  PlaybackHeartbeatRequestSchema,
  PlaybackHeartbeatResultSchema,
  PlaybackPreviewRequestSchema,
  PlaybackStoppedStreamsSchema,
  PlaybackStreamListSchema,
  PlaybackTokenRequestSchema,
  ProgressBatchRequestSchema,
  ProgressBatchResultSchema,
} from '../playback';
import { defineRoutes } from '../route';

const localizedPage = pageQuery({ locale: LanguageCodeSchema.optional() });

export const playbackRoutes = defineRoutes('playback', {
  // ---- access and token ----
  getEpisodeAccess: {
    method: 'GET',
    path: '/episodes/:episodeId/access',
    auth: 'guest',
    description:
      'What the resolver decides for this actor, with the offers of the locked sheet (BR-201..204)',
    params: idParams('episodeId'),
    response: AccessResultSchema,
  },
  createPlaybackToken: {
    method: 'POST',
    path: '/episodes/:episodeId/playback-token',
    auth: 'guest',
    description: 'Start or renew playback. Issued only when the resolver answers ALLOW (BR-200, PLAY-001)',
    params: idParams('episodeId'),
    body: PlaybackTokenRequestSchema,
    response: PlaybackGrantSchema,
    rateLimit: 'telemetry',
    errors: [
      'ENTITLEMENT_REQUIRED',
      'NOT_PUBLISHED',
      'GEO_BLOCKED',
      'RATING_RESTRICTED',
      'ACCOUNT_RESTRICTED',
      'STREAM_LIMIT',
    ],
  },
  createEpisodeDownload: {
    method: 'POST',
    path: '/episodes/:episodeId/download',
    auth: 'user',
    description:
      'Short-lived link to an MP4 of the episode, for a person whose plan includes downloads and who may watch it',
    params: idParams('episodeId'),
    body: EpisodeDownloadRequestSchema,
    response: EpisodeDownloadSchema,
    rateLimit: 'heavy',
    audited: true,
    errors: [
      'DOWNLOADS_NOT_IN_PLAN',
      'DOWNLOAD_LIMIT_REACHED',
      'ENTITLEMENT_REQUIRED',
      'NOT_PUBLISHED',
      'GEO_BLOCKED',
      'RATING_RESTRICTED',
      'ACCOUNT_RESTRICTED',
      'SERVICE_UNAVAILABLE',
    ],
  },
  createPreviewToken: {
    method: 'POST',
    path: '/episodes/:episodeId/preview-token',
    auth: { permission: 'content.preview' },
    description: 'Staff preview of an episode in any state; skips the resolver and is logged (BR-206)',
    params: idParams('episodeId'),
    body: PlaybackPreviewRequestSchema,
    response: PlaybackGrantSchema,
    audited: true,
    errors: ['INVALID_STATE'],
  },

  // ---- progress and streams ----
  reportProgress: {
    method: 'POST',
    path: '/progress',
    auth: 'guest',
    description:
      'Progress reports, live or from the offline queue. Repeating a batch changes nothing (BR-760..763)',
    body: ProgressBatchRequestSchema,
    response: ProgressBatchResultSchema,
    rateLimit: 'telemetry',
  },
  sendHeartbeat: {
    method: 'POST',
    path: '/playback/heartbeat',
    auth: 'guest',
    description:
      'Keep the stream lease. STREAM_LIMIT = stop playing: another device took the place (BR-1421)',
    body: PlaybackHeartbeatRequestSchema,
    response: PlaybackHeartbeatResultSchema,
    rateLimit: 'telemetry',
    errors: ['STREAM_LIMIT'],
  },
  endPlaybackSession: {
    method: 'POST',
    path: '/playback/sessions/:playbackSessionId/end',
    auth: 'guest',
    description: 'Release the stream lease when the player closes; otherwise it ends by itself after 60 s',
    params: idParams('playbackSessionId'),
    response: NoContentSchema,
    status: 204,
    rateLimit: 'telemetry',
  },
  listStreams: {
    method: 'GET',
    path: '/playback/streams',
    auth: 'user',
    description: 'What plays on this account right now',
    response: PlaybackStreamListSchema,
  },
  stopOtherStreams: {
    method: 'POST',
    path: '/playback/streams/stop-others',
    auth: 'user',
    description: 'End the streams of all other devices ("Stop other streams")',
    response: PlaybackStoppedStreamsSchema,
  },

  // ---- history ----
  listHistory: {
    method: 'GET',
    path: '/me/history',
    auth: 'guest',
    description: 'Watched episodes, newest first (V19)',
    query: localizedPage,
    response: HistoryPageSchema,
  },
  deleteHistoryItem: {
    method: 'DELETE',
    path: '/me/history/:episodeId',
    auth: 'guest',
    description:
      'Remove one episode from the history. The client waits for its Undo toast before it calls this',
    params: idParams('episodeId'),
    response: NoContentSchema,
    status: 204,
  },
  clearHistory: {
    method: 'DELETE',
    path: '/me/history',
    auth: 'guest',
    description: 'Clear the whole history (PROF-003). Unlocks stay',
    response: NoContentSchema,
    status: 204,
  },
  listContinueWatching: {
    method: 'GET',
    path: '/me/continue-watching',
    auth: 'guest',
    description: 'One row per unfinished series with the episode to resume (V21, J-18)',
    query: localizedPage,
    response: PlaybackContinuePageSchema,
  },
  deleteContinueWatching: {
    method: 'DELETE',
    path: '/me/continue-watching/:seriesId',
    auth: 'guest',
    description: 'Hide a series from this list until it is watched again. Progress and history stay',
    params: idParams('seriesId'),
    response: NoContentSchema,
    status: 204,
  },
});
