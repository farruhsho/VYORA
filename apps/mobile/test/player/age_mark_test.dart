import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/player/player_watermark.dart';
import 'package:app_mobile/player/vertical_feed.dart';
import 'package:app_mobile/player/video_engine.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/fake_engine.dart';

void main() {
  late AppHarness app;
  late FakeEngines engines;

  void serveFeed() {
    app.answers.addAll({
      'GET /feed': (_) => feedPageJson([for (var index = 0; index < 3; index++) feedItemJson(index)]),
      for (var index = 0; index < 3; index++) 'POST /episodes/f$index/playback-token': grantFor('f$index'),
      'POST /playback/heartbeat': {
        'leaseExpiresAt': encodeDateTime(DateTime.now().add(const Duration(minutes: 1))),
      },
      'POST /progress': progressResultJson(1),
      'POST /feed/feedback': <String, Object?>{},
    });
  }

  setUp(() => engines = FakeEngines());

  bool shown(WidgetTester tester) => tester.widget<RatingMark>(find.byType(RatingMark)).isShown;

  testWidgets(
    'the age mark stands at the start for 5 s, leaves, and stands 3 s again when the episode starts over',
    (tester) async {
      app = AppHarness(tester);
      serveFeed();
      await app.start(engines: engines);
      final engine = engines.of('f0');
      expect(engine.state.value.isPlaying, isTrue);
      expect(shown(tester), isTrue);
      final mark = tester.getSize(
        find.descendant(of: find.byType(RatingMark), matching: find.byType(Container)),
      );
      final frame = tester.getSize(find.byType(RatingMark));
      expect(mark.width * mark.height / (frame.width * frame.height), greaterThanOrEqualTo(0.05));

      engine.change(position: const Duration(milliseconds: 4900));
      await tester.pump();
      expect(shown(tester), isTrue);
      engine.change(position: const Duration(seconds: 5));
      await tester.pump();
      expect(shown(tester), isFalse);

      // Not on a pause, not with the controls.
      engine.change(isPlaying: false);
      await tester.pump();
      expect(shown(tester), isFalse);
      engine.change(isPlaying: true, position: const Duration(seconds: 30));
      await tester.pump();
      expect(shown(tester), isFalse);

      // The same episode from 0: 3 s more.
      engine.change(position: Duration.zero);
      await tester.pump();
      expect(shown(tester), isTrue);
      engine.change(position: const Duration(seconds: 3));
      await tester.pump();
      expect(shown(tester), isFalse);
      await app.stop();
    },
  );

  testWidgets(
    'the age mark does not come back on a new engine of the same episode: a renewed token, a retry',
    (tester) async {
      app = AppHarness(tester);
      serveFeed();
      // A short token: the session renews it and swaps the engine in the middle of the episode.
      app.answers['POST /episodes/f0/playback-token'] = (_) => {
        ...grantFor('f0'),
        'expiresAt': encodeDateTime(DateTime.now().add(const Duration(seconds: 70))),
      };
      await app.start(engines: engines);
      final first = engines.of('f0');
      expect(shown(tester), isTrue);
      first.change(position: const Duration(seconds: 6));
      await tester.pump();
      expect(shown(tester), isFalse);

      await tester.pump(const Duration(seconds: 11));
      await tester.pump(const Duration(milliseconds: 100));
      first.change(position: const Duration(seconds: 20));
      for (var i = 0; i < 5; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(first.isClosed, isTrue, reason: 'the spare engine took over');
      final second = engines.all.where((engine) => engine.url?.path == '/f0.m3u8' && !engine.isClosed).single;
      expect(second.state.value.isPlaying, isTrue);
      expect(shown(tester), isFalse);

      // A broken stream opens once more at the same place: still no mark.
      second.change(failure: VideoFailure.source);
      for (var i = 0; i < 5; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      final third = engines.all.last;
      expect(third, isNot(second));
      expect(third.state.value.isPlaying, isTrue);
      expect(shown(tester), isFalse);
      await app.stop();
    },
  );

  testWidgets('our faint watermark stays on the picture when the controls leave', (tester) async {
    app = AppHarness(tester);
    serveFeed();
    await app.start(engines: engines);
    await tester.pump(const Duration(seconds: 10)); // the controls hide by themselves
    final watermark = find.byType(PlayerWatermark);
    expect(watermark, findsWidgets);
    final widget = tester.widget<PlayerWatermark>(watermark.first);
    final width = tester.getSize(watermark.first).width;
    expect(width, PlayerWatermark.widthFor(widget.frameWidth));
    expect(width, inInclusiveRange(PlayerWatermark.minWidth, PlayerWatermark.maxWidth));
    expect(PlayerWatermark.opacity, inInclusiveRange(0.22, 0.26));
    // Not a part of the controls that fade away.
    expect(find.ancestor(of: watermark.first, matching: find.byType(AnimatedOpacity)), findsNothing);
    await app.stop();
  });
}
