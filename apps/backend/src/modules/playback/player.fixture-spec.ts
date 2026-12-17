import {
  routes,
  type PlaybackGrant,
  type PlaybackTokenRequest,
  type ProgressEvent,
} from '@platform/contracts';
import type { User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TestApp, TestClient } from '../../../test/harness';
import { iso } from '../../kernel/util/time';
import type { TestEpisode } from '../access/titles.fixture-spec';
import { SessionsService } from '../auth/sessions.service';

const { playback, auth } = routes;

/** The app on one phone: every phone has a device of its own, like after a real sign-in. */
export async function phoneOf(app: TestApp, user: User, model = 'Pixel 9'): Promise<TestClient> {
  const client = app.client({ platform: 'ANDROID' });
  const device = await app.prisma.device.create({
    data: { installIdHash: randomUUID().replaceAll('-', '').repeat(2), platform: 'ANDROID', model },
  });
  const { accessToken } = await app.as(
    { kind: 'system', name: 'test' },
    () =>
      app.prisma.inTransaction((tx) =>
        app.get(SessionsService).open(tx, {
          sessionId: randomUUID(),
          userId: user.id,
          deviceId: device.id,
          mfaVerified: false,
        }),
      ),
    { platform: 'ANDROID' },
  );
  client.bearer = accessToken;
  return client;
}

export async function guestOf(app: TestApp): Promise<{ client: TestClient; guestSessionId: string }> {
  const client = app.client({ platform: 'ANDROID' });
  const { id, token } = await client.call(auth.createGuestSession, { body: {} });
  client.guestToken = token;
  return { client, guestSessionId: id };
}

export const play = (
  client: TestClient,
  episode: Pick<TestEpisode, 'id'>,
  body: Partial<PlaybackTokenRequest> = {},
): Promise<PlaybackGrant> =>
  client.call(playback.createPlaybackToken, { params: { episodeId: episode.id }, body });

export const beat = (client: TestClient, { playbackSessionId }: PlaybackGrant) =>
  client.call(playback.sendHeartbeat, { body: { playbackSessionId } });

/** A report of the running player, made now. */
export const at = (
  app: TestApp,
  grant: Pick<PlaybackGrant, 'episodeId' | 'playbackSessionId'>,
  positionMs: number,
  over: Partial<ProgressEvent> = {},
): ProgressEvent => ({
  episodeId: grant.episodeId,
  playbackSessionId: grant.playbackSessionId,
  positionMs,
  watchedMs: 0,
  clientTs: iso(app.clock.now()),
  ...over,
});

export const report = (client: TestClient, ...events: ProgressEvent[]) =>
  client.call(playback.reportProgress, { body: { events } });
