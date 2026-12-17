import 'dart:async';

import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/core/errors/error_reporter.dart';
import 'package:app_mobile/core/progress/progress_queue.dart';
import 'package:app_mobile/generated/api.g.dart';
import 'package:app_mobile/generated/contract.g.dart';
import 'package:app_mobile/generated/models.g.dart';
import 'package:app_mobile/player/feed_controller.dart';
import 'package:app_mobile/player/feed_item.dart';
import 'package:app_mobile/player/playback_service.dart';
import 'package:app_mobile/player/playback_session.dart';
import 'package:app_mobile/player/video_engine.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:video_player/video_player.dart' show Caption;

import '../support/fake_api.dart';
import '../support/fake_engine.dart';
import '../support/memory_store.dart';

const _grant = 'playback.createPlaybackToken';

PlayerItem item(int number, {bool isOpen = true}) =>
    PlayerItem(episodeId: 'e$number', seriesTitle: 'Series', meta: 'Ep $number', isOpen: isOpen);

JsonMap grantJson(String episodeId, {int startMs = 0, Duration validFor = const Duration(minutes: 10)}) => {
  'playbackSessionId': 'ps-$episodeId',
  'episodeId': episodeId,
  'seriesId': 's1',
  'accessSource': 'FREE',
  'manifestUrl': 'http://media.test/$episodeId.m3u8',
  'token': 't',
  'expiresAt': encodeDateTime(DateTime.now().add(validFor)),
  'maxHeight': 720,
  'qualities': <Object?>[],
  'audioTracks': <Object?>[],
  'subtitleTracks': <Object?>[],
  'selectedAudioTrackId': null,
  'selectedSubtitleTrackId': null,
  'missingAudioLanguage': null,
  'startPositionMs': startMs,
  'durationMs': 120000,
  'creditsStartMs': null,
  'poster': null,
  'thumbnailsUrl': null,
};

void main() {
  late FakeApi api;
  late FakeEngines engines;
  late NetworkMode network;
  late FeedController feed;

  FeedController open(List<PlayerItem> items, {int initialIndex = 0}) {
    final playback = PlaybackApi(api);
    final errors = ErrorReporter();
    return feed = FeedController(
      service: PlaybackService(
        api: playback,
        queue: ProgressQueue(store: MemoryStore(), api: () => playback, errors: errors, owner: () => 'g:1'),
        owner: () => 'g:1',
        networkMode: () => network,
      ),
      errors: errors,
      createEngine: engines.create,
      items: items,
      initialIndex: initialIndex,
    );
  }

  setUp(() {
    engines = FakeEngines();
    network = NetworkMode.wifi;
    api = FakeApi()
      ..on(_grant, (call) => grantJson(call.params['episodeId']!))
      ..on(
        'playback.sendHeartbeat',
        (_) => {'leaseExpiresAt': encodeDateTime(DateTime.now().add(const Duration(minutes: 1)))},
      )
      ..on('playback.stopOtherStreams', (_) => {'stopped': 1})
      ..on('playback.reportProgress', (_) {
        return {
          'accepted': 1,
          'rejected': <Object?>[],
          'completedEpisodeIds': <Object?>[],
          'autoUnlocks': <Object?>[],
        };
      });
  });

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 60));
    }
  }

  Future<void> end(WidgetTester tester) async {
    feed.dispose();
    await settle(tester);
    expect(engines.alive, 0, reason: 'every decoder is freed');
  }

  testWidgets('keeps the neighbours ready, plays only the current one', (tester) async {
    open([for (var i = 0; i < 6; i++) item(i)], initialIndex: 2);
    await settle(tester);
    expect(engines.alive, 3);
    expect(engines.playing, 1);
    expect(engines.of('e2').state.value.isPlaying, isTrue);
    expect(feed.sessionOf(1)!.phase, PlaybackPhase.ready);
    expect(feed.sessionOf(3)!.phase, PlaybackPhase.ready);
    await end(tester);
  });

  testWidgets('fast swipes never have more than three players', (tester) async {
    open([for (var i = 0; i < 12; i++) item(i)]);
    for (final index in [1, 2, 3, 4, 5, 4, 3, 8, 9, 2, 3]) {
      feed.moveTo(index);
      await tester.pump(const Duration(milliseconds: 20));
      expect(engines.playing, lessThanOrEqualTo(1));
    }
    await settle(tester);
    await settle(tester);
    expect(engines.mostAlive, lessThanOrEqualTo(FeedController.maxPlayers));
    expect(engines.of('e3').state.value.isPlaying, isTrue);
    expect(engines.playing, 1);
    await end(tester);
  });

  testWidgets('the neighbour waits until the current video is ready', (tester) async {
    engines.gate = Completer<void>();
    open([item(0), item(1)]);
    await settle(tester);
    expect(engines.all, hasLength(1));
    engines.gate!.complete();
    await settle(tester);
    expect(engines.all, hasLength(2));
    await end(tester);
  });

  testWidgets('data saver loads nothing in advance', (tester) async {
    network = NetworkMode.dataSaver;
    open([item(0), item(1)]);
    await settle(tester);
    expect(engines.all, hasLength(1));
    await end(tester);
  });

  testWidgets('a locked item never asks for a stream until the server opened it', (tester) async {
    open([item(0), item(1, isOpen: false)]);
    feed.moveTo(1);
    await settle(tester);
    expect(api.callsTo(_grant).where((call) => call.params['episodeId'] == 'e1'), isEmpty);
    expect(engines.playing, 0);
    feed.replace(item(1));
    await settle(tester);
    expect(engines.of('e1').state.value.isPlaying, isTrue);
    await end(tester);
  });

  testWidgets('pause, background and sound', (tester) async {
    open([item(0), item(1)]);
    await settle(tester);
    feed.setVisible(false);
    await settle(tester);
    expect(engines.playing, 0);
    feed.setVisible(true);
    await settle(tester);
    expect(engines.playing, 1);
    feed.togglePlay();
    await settle(tester);
    feed.setVisible(false);
    feed.setVisible(true);
    await settle(tester);
    expect(engines.playing, 0, reason: 'the person paused it');
    feed.toggleMute();
    expect(engines.all.every((engine) => engine.isMuted), isTrue);
    feed.moveTo(1);
    await settle(tester);
    expect(engines.playing, 1, reason: 'the next video starts');
    await end(tester);
  });

  testWidgets('progress every 10 s, sent every 30 s and at the end; the lease is given back', (tester) async {
    open([item(0)]);
    await settle(tester);
    final engine = engines.of('e0');
    for (var second = 1; second <= 31; second++) {
      engine.change(position: Duration(seconds: second));
      await tester.pump(const Duration(seconds: 1));
    }
    expect(api.callsTo('playback.sendHeartbeat').length, 2, reason: 'at the start and after 30 s');
    final events = api.callsTo('playback.reportProgress').single.body!['events']! as List<Object?>;
    expect(events.single, containsPair('watchedMs', 30000));
    await end(tester);
    expect(api.callsTo('playback.reportProgress'), hasLength(2));
    expect(api.callsTo('playback.endPlaybackSession').single.params['playbackSessionId'], 'ps-e0');
  });

  testWidgets('a broken stream is opened once more by itself, at the same place', (tester) async {
    open([item(0)]);
    await settle(tester);
    engines.of('e0').change(position: const Duration(seconds: 42));
    engines.of('e0').change(failure: VideoFailure.source);
    await settle(tester);
    expect(engines.all, hasLength(2));
    expect(engines.all.last.startedAt, const Duration(seconds: 42));
    expect(engines.playing, 1);
    expect(api.callsTo(_grant).last.body!['playbackSessionId'], 'ps-e0');

    engines.all.last.change(failure: VideoFailure.source);
    await settle(tester);
    expect(feed.currentSession!.phase, PlaybackPhase.failed, reason: 'the second break asks the person');
    feed.connectionRestored();
    await settle(tester);
    expect(feed.currentSession!.phase, PlaybackPhase.ready);
    await end(tester);
  });

  testWidgets('each refusal of the server has its own page', (tester) async {
    const pages = {
      ApiErrorCode.entitlementRequired: PlaybackPhase.locked,
      ApiErrorCode.notPublished: PlaybackPhase.gone,
      ApiErrorCode.networkError: PlaybackPhase.failed,
      ApiErrorCode.streamLimit: PlaybackPhase.streamLimit,
    };
    for (final MapEntry(key: code, value: phase) in pages.entries) {
      api.fail(_grant, code);
      open([item(0)]);
      await settle(tester);
      expect(feed.currentSession!.phase, phase);
      if (phase == PlaybackPhase.streamLimit) {
        api.heal(_grant);
        unawaited(feed.currentSession!.stopOthersAndPlay());
        await settle(tester);
        expect(engines.playing, 1);
      }
      await end(tester);
    }
  });

  testWidgets('another device takes the stream: this one stops', (tester) async {
    open([item(0)]);
    await settle(tester);
    api.fail('playback.sendHeartbeat', ApiErrorCode.streamLimit);
    await tester.pump(const Duration(seconds: 30));
    await settle(tester);
    expect(engines.playing, 0);
    expect(feed.currentSession!.phase, PlaybackPhase.streamLimit);
    await end(tester);
  });

  testWidgets('continues where the server says; asks again before an old token is used', (tester) async {
    api.on(
      _grant,
      (call) => grantJson(
        call.params['episodeId']!,
        startMs: 65000,
        validFor: api.callsTo(_grant).length == 1 ? const Duration(seconds: 20) : const Duration(minutes: 10),
      ),
    );
    open([item(0)]);
    await settle(tester);
    expect(engines.all.first.startedAt, const Duration(seconds: 65));
    expect(api.callsTo(_grant), hasLength(2));
    expect(engines.playing, 1);
    await end(tester);
  });

  testWidgets('an error of the platform player while opening shows the problem, never an endless spinner', (
    tester,
  ) async {
    engines.failure = PlatformException(code: 'VideoError', message: 'decoder');
    open([item(0)]);
    await settle(tester);
    expect(feed.sessionOf(0)!.phase, PlaybackPhase.failed);
    engines.failure = null;
    await end(tester);
  });

  testWidgets('closing while the video starts leaves no player and no timer behind', (tester) async {
    engines.gate = Completer<void>();
    open([item(0), item(1)]);
    await tester.pump();
    feed.dispose();
    engines.gate!.complete();
    await settle(tester);
    expect(engines.playing, 0);
    expect(engines.alive, 0);
    // The test fails by itself when a heartbeat or progress timer is still pending.
  });

  testWidgets('a long video moves to its next token before the old one ends, with one player more at most', (
    tester,
  ) async {
    api.on(_grant, (call) => grantJson(call.params['episodeId']!, validFor: const Duration(seconds: 70)));
    open([item(0), item(1)]);
    await settle(tester);
    final first = engines.of('e0');
    expect(first.state.value.isPlaying, isTrue);

    await tester.pump(const Duration(seconds: 11));
    await settle(tester);
    expect(api.callsTo(_grant).where((call) => call.params['episodeId'] == 'e0'), hasLength(2));
    expect(engines.alive, lessThanOrEqualTo(FeedController.maxPlayers), reason: 'the neighbour made room');

    first.change(position: const Duration(seconds: 20));
    await settle(tester);
    await tester.pump(const Duration(milliseconds: 300));
    expect(first.isClosed, isTrue);
    final second = engines.all.where((engine) => engine.url?.path == '/e0.m3u8' && !engine.isClosed).single;
    expect(second.state.value.isPlaying, isTrue);
    expect(engines.mostAlive, lessThanOrEqualTo(FeedController.maxPlayers));
    await end(tester);
  });

  test('subtitles show at their time', () {
    final captions = [
      for (final (start, end, text) in [(1, 3, 'one'), (4, 6, 'two')])
        Caption(
          number: start,
          start: Duration(seconds: start),
          end: Duration(seconds: end),
          text: text,
        ),
    ];
    expect(subtitleAt(captions, const Duration(seconds: 2)), 'one');
    expect(subtitleAt(captions, const Duration(milliseconds: 3500)), isNull);
    expect(subtitleAt(captions, const Duration(seconds: 5)), 'two');
    expect(subtitleAt(captions, const Duration(seconds: 9)), isNull);
  });
}
