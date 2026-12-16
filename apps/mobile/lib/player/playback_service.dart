import 'package:http/http.dart' as http;
import 'package:video_player/video_player.dart' show Caption, WebVTTCaptionFile;

import '../core/api/api_exception.dart';
import '../core/api/api_route.dart';
import '../core/progress/progress_queue.dart';
import '../generated/api.g.dart';
import '../generated/models.g.dart';

/// The server side of playing: right to play, stream lease, progress, subtitles.
final class PlaybackService {
  PlaybackService({
    required this.api,
    required this.queue,
    required this.owner,
    this.networkMode = _unknownNetwork,
    http.Client? httpClient,
  }) : _http = httpClient ?? http.Client();

  final PlaybackApi api;
  final ProgressQueue queue;

  /// `SessionState.ownerKey` now.
  final String? Function() owner;
  final NetworkMode Function() networkMode;
  final http.Client _http;

  static NetworkMode _unknownNetwork() => NetworkMode.unknown;

  /// On a data saver the next video is not loaded in advance.
  bool get mayPreload => networkMode() != NetworkMode.dataSaver;

  /// Asks for the right to play one episode. The server checks access every time; a locked episode has no address.
  Future<PlaybackGrant> grant(String episodeId, {String? sessionId, CancelSignal? cancel}) =>
      api.createPlaybackToken(
        episodeId: episodeId,
        body: PlaybackTokenRequest(playbackSessionId: sessionId, networkMode: networkMode()),
        cancel: cancel,
      );

  Future<void> heartbeat(String sessionId) =>
      api.sendHeartbeat(body: PlaybackHeartbeatRequest(playbackSessionId: sessionId));

  Future<int> stopOtherStreams() async => (await api.stopOtherStreams()).stopped;

  /// Gives the lease back, so that another device can play at once. It ends by itself when this does not arrive.
  Future<void> end(String sessionId) async {
    try {
      await api.endPlaybackSession(playbackSessionId: sessionId);
    } on ApiException {
      return;
    }
  }

  Future<void> report({
    required PlaybackGrant grant,
    required Duration position,
    required Duration watched,
    String? audioLanguage,
  }) async {
    final person = owner();
    if (person == null) return;
    await queue.add(
      ProgressRecord(
        owner: person,
        episodeId: grant.episodeId,
        playbackSessionId: grant.playbackSessionId,
        position: position,
        watched: watched,
        audioLanguage: audioLanguage,
        at: DateTime.now().toUtc(),
      ),
    );
  }

  Future<void> sendReports() => queue.flush();

  /// WebVTT file of the grant. Throws when it cannot be loaded; the video goes on without subtitles then.
  Future<List<Caption>> subtitles(PlaybackSubtitleTrack track) async {
    final response = await _http.get(Uri.parse(track.url)).timeout(const Duration(seconds: 15));
    if (response.statusCode != 200) throw http.ClientException('HTTP ${response.statusCode}');
    return WebVTTCaptionFile(response.body).captions;
  }
}

/// Text to show at [position], or null.
String? subtitleAt(List<Caption> captions, Duration position) {
  for (final caption in captions) {
    if (caption.start > position) return null;
    if (position < caption.end) return caption.text.trim();
  }
  return null;
}
