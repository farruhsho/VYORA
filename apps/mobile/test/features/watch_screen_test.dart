import 'dart:async';

import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/player/feed_controller.dart';
import 'package:app_mobile/player/vertical_feed.dart';
import 'package:app_mobile/router/app_router.dart';
import 'package:app_mobile/ui/app_media_cards.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/fake_engine.dart';
import '../support/stub_server.dart' show preferences;

void main() {
  late AppHarness app;
  late FakeEngines engines;

  void serve({int episodes = 5, int? lockedFrom, int feedItems = 0}) {
    app.answers.addAll({
      'GET /feed': feedPageJson([for (var index = 0; index < feedItems; index++) feedItemJson(index)]),
      'GET /series/night-shift': seriesDetailsJson(episodes: episodes),
      'GET /series/s1/episodes': episodeListJson(count: episodes, lockedFrom: lockedFrom),
      'GET /series/s1/viewer-state': viewerStateJson(),
      'GET /series/s1/related': {'items': <Object?>[], 'nextCursor': null, 'totalCount': 0},
      for (var number = 1; number <= episodes; number++)
        'POST /episodes/s1-e$number/playback-token': grantFor('s1-e$number'),
      for (var index = 0; index < feedItems; index++)
        'POST /episodes/f$index/playback-token': grantFor('f$index'),
      'POST /playback/heartbeat': {
        'leaseExpiresAt': encodeDateTime(DateTime.now().add(const Duration(minutes: 1))),
      },
      'POST /progress': progressResultJson(1),
    });
  }

  /// The page of the player on the screen, counted from 0.
  double? shownPage(WidgetTester tester) => tester.widget<PageView>(find.byType(PageView)).controller?.page;

  setUp(() => engines = FakeEngines());

  testWidgets('an episode chosen in the Episodes sheet is the one on the screen', (tester) async {
    app = AppHarness(tester);
    serve();
    await app.start(engines: engines);
    await app.go('/series/night-shift/ep/1');
    expect(engines.of('s1-e1').state.value.isPlaying, isTrue);

    await tester.tap(find.text('Episodes').first);
    await app.settle();
    await tester.tap(
      find.descendant(of: find.byType(AppEpisodeTile), matching: find.text('Episode 4')).first,
    );
    await app.settle();

    expect(app.location, '/series/night-shift/ep/4');
    expect(shownPage(tester), 3, reason: 'the picture follows the sound');
    expect(engines.of('s1-e4').state.value.isPlaying, isTrue);
    expect(engines.playing, 1);

    // The next swipe goes on from there, not from the old page.
    await tester.fling(find.byType(VerticalFeed), const Offset(0, -500), 1500);
    await app.settle();
    expect(app.location, '/series/night-shift/ep/5');
    await app.stop();
  });

  testWidgets(
    'player, its series page, another episode: a second player page, and still three decoders at most',
    (tester) async {
      app = AppHarness(tester);
      serve();
      await app.start(engines: engines);
      await app.go('/series/night-shift/ep/1');
      final router = app.scope.read(routerProvider);
      // As "See free episodes" or the series title in the player do.
      unawaited(router.push<void>('/series/night-shift'));
      await app.settle();
      expect(engines.alive, 0, reason: 'a covered player gives its decoders back');
      unawaited(router.push<void>('/series/night-shift/ep/2'));
      await app.settle();

      expect(tester.takeException(), isNull);
      expect(app.location, '/series/night-shift/ep/2');
      expect(engines.of('s1-e2').state.value.isPlaying, isTrue);
      expect(engines.mostAlive, lessThanOrEqualTo(FeedController.maxPlayers));

      // Back to the first player: it plays again, alone.
      router.pop();
      await app.settle();
      router.pop();
      await app.settle();
      expect(app.location, '/series/night-shift/ep/1');
      expect(engines.of('s1-e1').state.value.isPlaying, isTrue);
      expect(engines.alive, lessThanOrEqualTo(FeedController.maxPlayers));
      expect(engines.mostAlive, lessThanOrEqualTo(FeedController.maxPlayers));
      await app.stop();
    },
  );

  testWidgets(
    'a player over the feed never makes more than three decoders, and the feed goes on where it was',
    (tester) async {
      app = AppHarness(tester);
      serve(feedItems: 5);
      await app.start(engines: engines);
      expect(engines.alive, 2, reason: 'the first video and the next one');
      engines.of('f0').change(position: const Duration(seconds: 42));
      await app.settle();

      unawaited(app.scope.read(routerProvider).push<void>('/series/night-shift/ep/2'));
      await app.settle();
      expect(engines.of('s1-e2').state.value.isPlaying, isTrue);
      expect(engines.alive, lessThanOrEqualTo(FeedController.maxPlayers));
      expect(
        engines.mostAlive,
        lessThanOrEqualTo(FeedController.maxPlayers),
        reason: 'also while the page came in',
      );

      app.scope.read(routerProvider).pop();
      await app.settle();
      expect(app.location, '/feed');
      final feed = engines.of('f0');
      expect(feed.state.value.isPlaying, isTrue);
      expect(feed.startedAt, const Duration(seconds: 42), reason: 'where it was, not from the start');
      expect(engines.mostAlive, lessThanOrEqualTo(FeedController.maxPlayers));
      await app.stop();
    },
  );

  testWidgets('"Try again" after the episode list failed loads the list again', (tester) async {
    app = AppHarness(tester);
    serve();
    var failures = 1;
    final list = app.answers['GET /series/s1/episodes'];
    app.answers['GET /series/s1/episodes'] = (http.Request _) => failures-- > 0 ? 503 : list;
    await app.start(engines: engines);
    await app.go('/series/night-shift/ep/1');
    expect(find.text('Try again'), findsOneWidget);

    await tester.tap(find.text('Try again'));
    await app.settle();
    expect(app.sent('GET /series/s1/episodes'), hasLength(2));
    expect(find.text('Try again'), findsNothing);
    expect(engines.of('s1-e1').state.value.isPlaying, isTrue);
    await app.stop();
  });

  testWidgets('the next episode starts by itself only when the person left that on', (tester) async {
    app = AppHarness(tester);
    serve();
    app.answers['GET /me/preferences'] = {...preferences('en'), 'autoplayEnabled': false};
    await app.start(engines: engines);
    await app.go('/series/night-shift/ep/1');
    engines.of('s1-e1').change(isPlaying: false, isEnded: true);
    await tester.pump(const Duration(seconds: 5));
    await app.settle();
    expect(app.location, '/series/night-shift/ep/1', reason: 'it waits');
    expect(find.textContaining('Next episode in'), findsNothing);
    await tester.tap(find.text('Next episode'));
    await app.settle();
    expect(app.location, '/series/night-shift/ep/2');
    await app.stop();
  });

  testWidgets('with autoplay on, a countdown leads to the next episode', (tester) async {
    app = AppHarness(tester);
    serve();
    app.answers['GET /me/preferences'] = preferences('en');
    await app.start(engines: engines);
    await app.go('/series/night-shift/ep/1');
    engines.of('s1-e1').change(isPlaying: false, isEnded: true);
    await tester.pump();
    expect(find.text('Next episode in 3 seconds'), findsOneWidget);
    await tester.pump(const Duration(seconds: 4));
    await app.settle();
    expect(app.location, '/series/night-shift/ep/2');
    await app.stop();
  });

  testWidgets('"Reduce motion" of the app turns animations off like the system setting', (tester) async {
    app = AppHarness(tester);
    serve();
    app.answers['GET /me/preferences'] = {...preferences('en'), 'reduceMotion': true};
    await app.start(engines: engines);
    final context = tester.element(find.byType(Scaffold).first);
    expect(MediaQuery.disableAnimationsOf(context), isTrue);
    await app.stop();
  });

  testWidgets('an episode without the preferred audio says so once and plays in the original', (
    tester,
  ) async {
    app = AppHarness(tester);
    serve();
    app.answers['POST /episodes/s1-e1/playback-token'] = {...grantFor('s1-e1'), 'missingAudioLanguage': 'de'};
    await app.start(engines: engines);
    await app.go('/series/night-shift/ep/1');
    expect(engines.of('s1-e1').state.value.isPlaying, isTrue);
    expect(
      find.text('This episode has no Deutsch audio, so it plays in the original language.'),
      findsOneWidget,
    );
    await app.stop();
  });
}
