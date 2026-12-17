import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/app/start_values.dart';
import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/features/settings/playback_preferences.dart';
import 'package:app_mobile/generated/models.g.dart';
import 'package:app_mobile/player/feed_controller.dart';
import 'package:app_mobile/player/vertical_feed.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/fake_engine.dart';
import '../support/stub_server.dart' show accountSession, guestSession, preferences;

void main() {
  late AppHarness app;
  late FakeEngines engines;

  /// 30 videos in three pages of ten; every [lockedEvery]th one is locked.
  void serveFeed({int? lockedEvery}) {
    JsonMap page(http.Request request) {
      final from = int.parse(request.url.queryParameters['cursor'] ?? '0');
      return feedPageJson([
        for (var index = from; index < from + 10; index++)
          feedItemJson(index, locked: lockedEvery != null && index % lockedEvery == lockedEvery - 1),
      ], nextCursor: from + 10 < 30 ? '${from + 10}' : null);
    }

    app.answers.addAll({
      'GET /feed': page,
      for (var index = 0; index < 30; index++) 'POST /episodes/f$index/playback-token': grantFor('f$index'),
      for (var index = 0; index < 30; index++)
        'GET /episodes/f$index/access': lockedAccessJson('f$index', number: 1),
      'POST /playback/heartbeat': {
        'leaseExpiresAt': encodeDateTime(DateTime.now().add(const Duration(minutes: 1))),
      },
      'POST /progress': progressResultJson(1),
      'POST /feed/feedback': <String, Object?>{},
    });
  }

  Future<void> swipe(WidgetTester tester) async {
    await tester.fling(find.byType(VerticalFeed), const Offset(0, -500), 1500);
    await app.settle();
  }

  setUp(() => engines = FakeEngines());

  testWidgets('scrolling 30 videos never holds more than three players', (tester) async {
    app = AppHarness(tester);
    serveFeed();
    await app.start(engines: engines);
    for (var index = 1; index < 30; index++) {
      await swipe(tester);
      expect(engines.alive, lessThanOrEqualTo(FeedController.maxPlayers), reason: 'at video $index');
    }
    expect(engines.mostAlive, lessThanOrEqualTo(FeedController.maxPlayers));
    expect(engines.of('f29').state.value.isPlaying, isTrue, reason: 'the last page arrived and plays');
    expect(app.sent('GET /feed'), hasLength(3));
    await app.stop();
    expect(engines.alive, 0);
  });

  testWidgets('with Data Saver the next video is not loaded ahead', (tester) async {
    app = AppHarness(tester);
    await app.local.write(StartValues.dataSaverKey, 'true');
    serveFeed();
    await app.start(engines: engines);
    for (var index = 0; index < 3; index++) {
      expect(engines.of('f$index').state.value.isPlaying, isTrue);
      expect(
        app.sent('POST /episodes/f${index + 1}/playback-token'),
        isEmpty,
        reason: 'nothing ahead of $index',
      );
      await swipe(tester);
    }
    await app.stop();
  });

  testWidgets('a locked video never asks for a token; Not now keeps the picture and says it once', (
    tester,
  ) async {
    app = AppHarness(tester);
    serveFeed(lockedEvery: 2);
    await app.start(engines: engines);
    await swipe(tester);
    expect(find.text('Episode 1 is locked'), findsOneWidget);
    expect(app.sent('GET /episodes/f1/access'), hasLength(1));
    await tester.tap(find.text('Not now'));
    await app.settle();
    expect(find.text('Open episode 1'), findsOneWidget);
    expect(app.sent('POST /feed/feedback').single.body, contains('DISMISS_LOCKED'));
    await swipe(tester);
    await swipe(tester);
    for (final locked in ['f1', 'f3', 'f5']) {
      expect(app.sent('POST /episodes/$locked/playback-token'), isEmpty, reason: locked);
    }
    await app.stop();
  });

  testWidgets('without a guest session the feed says so, and "Try again" brings it', (tester) async {
    app = AppHarness(tester);
    serveFeed();
    app.answers['POST /guest-sessions'] = 503;
    await app.start(engines: engines);
    await tester.pump(const Duration(seconds: 5)); // the session tries three more times
    await app.settle();
    expect(find.text("We couldn't load this page"), findsOneWidget);
    expect(app.sent('GET /feed'), isEmpty);

    app.answers['POST /guest-sessions'] = guestSession();
    await tester.tap(find.text('Try again'));
    await app.settle();
    expect(app.sent('GET /feed'), hasLength(1));
    expect(engines.of('f0').state.value.isPlaying, isTrue);
    await app.stop();
  });

  testWidgets('offline, the feed shows what it has under the offline banner', (tester) async {
    app = AppHarness(tester);
    serveFeed();
    await app.start(engines: engines, connectivity: () => ['none']);
    expect(find.text("You're offline. What you do now is saved and sent later."), findsOneWidget);
    expect(engines.of('f0').state.value.isPlaying, isTrue);
    await app.stop();
  });

  testWidgets('the data saver of the server is obeyed, and is not passed on to the next person', (
    tester,
  ) async {
    app = AppHarness(tester);
    serveFeed();
    app.answers['GET /me/preferences'] = {...preferences('en'), 'dataSaverEnabled': true};
    await app.start(engines: engines);
    await swipe(tester);
    expect(engines.of('f1').state.value.isPlaying, isTrue);
    expect(app.sent('POST /episodes/f2/playback-token'), isEmpty, reason: 'nothing ahead');
    expect(await app.local.read(StartValues.dataSaverKey), 'true', reason: 'kept for the next start');

    // Another person: the old setting goes at once; the new one comes from the server.
    app.answers['GET /me/preferences'] = preferences('en');
    await app.scope.read(sessionManagerProvider).signedIn(AuthSession.fromJson(accountSession()));
    await app.settle();
    expect(app.scope.read(dataSaverProvider), isFalse);
    expect(app.sent('GET /me/preferences'), hasLength(2));
    await app.stop();
  });
}
