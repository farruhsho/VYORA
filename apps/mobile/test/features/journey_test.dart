import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/core/session/session_manager.dart';
import 'package:app_mobile/generated/contract.g.dart';
import 'package:app_mobile/player/vertical_feed.dart';
import 'package:app_mobile/ui/app_button.dart';
import 'package:app_mobile/ui/app_form.dart';
import 'package:app_mobile/ui/app_media_cards.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/fake_engine.dart';
import '../support/stub_server.dart';

/// The viewer journey of wave 1 on a fake API: home, series, play, next, register, merge, continue.
void main() {
  testWidgets('a guest finds a series, watches, signs up, keeps the progress and continues', (tester) async {
    final engines = FakeEngines();
    final app = AppHarness(tester);
    app.answers.addAll({
      'GET /feed': feedPageJson([feedItemJson(0)]),
      'GET /home': homeJson(),
      'GET /me/continue-watching': {'items': <Object?>[], 'nextCursor': null},
      'GET /series/night-shift': seriesDetailsJson(),
      'GET /series/s1/episodes': episodeListJson(lockedFrom: 3),
      'GET /series/s1/viewer-state': viewerStateJson(),
      'GET /series/s1/related': {'items': <Object?>[], 'nextCursor': null, 'totalCount': 0},
      for (final episode in ['f0', 's1-e1', 's1-e2', 's1-e3'])
        'POST /episodes/$episode/playback-token': grantFor(episode),
      'GET /episodes/s1-e3/access': lockedAccessJson('s1-e3'),
      'POST /playback/heartbeat': {
        'leaseExpiresAt': encodeDateTime(DateTime.now().add(const Duration(minutes: 1))),
      },
      // No connection for the progress until the registration: it waits on the phone.
      'POST /progress': 503,
      'GET /auth/config': authConfigJson(),
      'GET /me': meJson(),
      'POST /auth/register': {'status': 'AUTHENTICATED', 'session': accountSession()},
      'GET /me/guest-merge/preview': {
        'offer': {
          'guestSessionId': 'guest-1',
          'counts': {'episodesInProgress': 1, 'historyItems': 2, 'favorites': 0, 'likes': 0},
        },
      },
      'POST /me/guest-merge': {
        'status': 'MERGED',
        'merged': {'episodesInProgress': 1, 'historyItems': 2, 'favorites': 0, 'likes': 0},
      },
    });
    await app.start(engines: engines);
    expect(app.location, '/feed');

    // Home: the rails of Discover.
    await tester.tap(find.text('Discover'));
    await app.settle();
    expect(find.text('Trending now'), findsOneWidget);
    await tester.tap(find.byType(AppSeriesPoster).first);
    await app.settle();
    expect(app.location, '/series/night-shift');

    // Series: the first episode plays.
    await tester.tap(find.text('Watch episode 1'));
    await app.settle();
    expect(app.location, '/series/night-shift/ep/1');
    expect(engines.of('s1-e1').state.value.isPlaying, isTrue);

    // Next: one swipe, and the address follows.
    await tester.fling(find.byType(VerticalFeed), const Offset(0, -500), 1500);
    await app.settle();
    expect(app.location, '/series/night-shift/ep/2');
    expect(engines.of('s1-e2').state.value.isPlaying, isTrue);
    expect(app.sent('POST /episodes/s1-e3/playback-token'), isEmpty, reason: 'the next one is locked');
    engines.of('s1-e2').change(position: const Duration(seconds: 30));
    await tester.pump(const Duration(seconds: 10));
    expect(app.sent('POST /progress'), isNotEmpty);
    expect(await app.scope.read(progressQueueProvider).length, greaterThan(0), reason: 'kept for later');

    // Register from the profile, in three steps.
    await app.go('/profile');
    await tester.tap(find.text('Create a free account'));
    await app.settle();
    expect(app.location, startsWith('/register'));
    await tester.enterText(find.byType(EditableText).at(0), 'mira@example.com');
    await tester.enterText(find.byType(EditableText).at(1), 'long enough password');
    await tester.tap(find.text('Continue'));
    await app.settle();
    await tester.tap(find.byType(AppSelect<int>).first);
    await app.settle();
    await tester.tap(find.text('March').last);
    await app.settle();
    await tester.tap(find.byType(AppSelect<int>).last);
    await app.settle();
    final year = '${DateTime.now().year - 25}';
    await tester.scrollUntilVisible(find.text(year).last, 200, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.text(year).last);
    await app.settle();
    await tester.tap(find.text('Continue'));
    await app.settle();
    await tester.tap(find.text('I accept the Terms of Use'));
    await tester.tap(find.text('I accept the Privacy Policy'));
    await app.settle();
    app.answers['POST /progress'] = progressResultJson(1);
    await tester.tap(find.widgetWithText(AppButton, 'Create a free account'));
    await app.settle();

    final registration = app.sent('POST /auth/register').single;
    expect(registration.body, contains('"birthMonth":"${DateTime.now().year - 25}-03"'));
    expect(registration.body, contains('"marketingEmailOptIn":false'));
    expect(app.scope.read(sessionProvider), isA<SessionAccount>());
    // What the guest watched went out as the guest, before the account asked what there is to keep.
    final order = [for (final request in app.requests) '${request.method} ${request.url.path.substring(7)}'];
    final sentProgress = app.requests.lastWhere((request) => request.url.path.endsWith('/progress'));
    expect(sentProgress.headers['Authorization'], isNull, reason: 'not yet the account');
    expect(sentProgress.headers[ApiHeaders.guestToken], 'guest-token-1');
    expect(order.lastIndexOf('POST /progress'), greaterThan(order.indexOf('POST /auth/register')));
    expect(order.lastIndexOf('POST /progress'), lessThan(order.indexOf('GET /me/guest-merge/preview')));
    expect(await app.scope.read(progressQueueProvider).length, 0);

    // Merge: the guest's watching goes into the account.
    expect(app.location, startsWith('/merge'));
    await tester.tap(find.text('Keep my progress'));
    await app.settle();
    expect(app.sent('POST /me/guest-merge').single.body, contains('"accept":true'));
    expect(app.location, '/profile');

    // Continue where the guest stopped.
    app.answers['GET /me/continue-watching'] = continueJson();
    app.answers['POST /episodes/s1-e2/playback-token'] = grantFor('s1-e2', startMs: 30000);
    await app.go('/my-list');
    await app.settle();
    await tester.tap(find.byType(AppContinueCard).first);
    await app.settle();
    expect(app.location, '/series/night-shift/ep/2');
    expect(
      engines.of('s1-e2').startedAt,
      const Duration(seconds: 30),
      reason: 'where the server says it stopped',
    );
    expect(engines.of('s1-e2').state.value.isPlaying, isTrue);
    await app.stop();
  });
}
