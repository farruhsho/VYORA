import 'dart:async';
import 'dart:convert';

import 'package:app_mobile/app/environment.dart';
import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/core/ads/admob_rewarded_ads.dart';
import 'package:app_mobile/core/ads/rewarded_ads.dart';
import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/features/unlock/ad_unlock.dart';
import 'package:app_mobile/features/unlock/unlock_data.dart';
import 'package:app_mobile/generated/contract.g.dart';
import 'package:app_mobile/ui/app_button.dart';
import 'package:app_mobile/ui/app_feedback.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:intl/intl.dart';

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/fake_admob_platform.dart';
import '../support/fake_ads.dart';
import '../support/fake_engine.dart';
import '../support/money_json.dart';

/// One rewarded ad opens one episode (W2-6, SCREENS V15). The fake network may say anything; only the fake server opens.
void main() {
  late AppHarness app;
  late FakeEngines engines;
  late FakeRewardedAds ads;

  const watchAd = 'Watch an ad to unlock';
  const locked = 'Episode 1 is locked';
  const opened = 'Episode 1 is open. 14 of 15 ad unlocks left today.';
  const adFailed = "The ad couldn't play. Try again.";
  const notAvailable = "Ads aren't available right now.";

  /// The server has the proof of the network: the episode is open and one unlock of today is used.
  Object? Function(http.Request) confirmed({String id = 'ad-1'}) => (_) {
    app.answers['GET /episodes/f0/access'] = openAccessJson('f0');
    return adSessionJson(id: id, status: 'CREDITED', unlock: 'UNLOCKED', used: 1);
  };

  /// A signed-in person whose feed starts with a locked episode; the server confirms the ad at its first look.
  void serve() {
    app
      ..storeAccount()
      ..answers.addAll({
        'GET /me': meJson(),
        'GET /feed': feedPageJson([feedItemJson(0, locked: true)]),
        'GET /episodes/f0/access': adAccessJson('f0'),
        'POST /episodes/f0/playback-token': grantFor('f0'),
        'POST /playback/heartbeat': {
          'leaseExpiresAt': encodeDateTime(DateTime.now().add(const Duration(minutes: 1))),
        },
        'POST /progress': progressResultJson(1),
        'POST /feed/feedback': <String, Object?>{},
        'GET /ads/config': adConfigJson(),
        'POST /ads/rewarded/sessions': adSessionJson(created: true),
        'POST /ads/rewarded/sessions/ad-1/report': adSessionJson(),
        'GET /ads/rewarded/sessions/ad-1': confirmed(),
      });
  }

  /// The events the app reported for one attempt, in order.
  List<String> reports([String id = 'ad-1']) => [
    for (final request in app.sent('POST /ads/rewarded/sessions/$id/report'))
      '${(jsonDecode(request.body) as Map<String, Object?>)['event']}',
  ];

  Future<void> tapWatchAd(WidgetTester tester) async {
    await tester.tap(find.text(watchAd));
    await app.settle();
  }

  /// After a try that opened nothing, the next one works.
  Future<void> nextTryOpens(WidgetTester tester) async {
    ads.script = FakeRewardedAds.watched;
    app.answers.addAll({
      'POST /ads/rewarded/sessions': adSessionJson(id: 'ad-2', created: true),
      'POST /ads/rewarded/sessions/ad-2/report': adSessionJson(id: 'ad-2'),
      'GET /ads/rewarded/sessions/ad-2': confirmed(id: 'ad-2'),
    });
    await tapWatchAd(tester);
    await tester.pump(AdUnlockController.pollEvery);
    await app.settle();
    expect(find.text(opened), findsOneWidget);
    expect(app.sent('POST /episodes/f0/playback-token'), hasLength(1));
  }

  AppButton adButton(WidgetTester tester) =>
      tester.widget<AppButton>(find.widgetWithText(AppButton, watchAd));

  /// An attempt that this phone started for episode f0 earlier and kept.
  void keptAttempt() => app.local.values[AdUnlockController.attemptKey] = jsonEncode({
    'session': 'ad-1',
    'episode': 'f0',
    'owner': 'u:user-1',
  });

  /// The one report of the attempt [id], as sent.
  String reportBody([String id = 'ad-1']) => app.sent('POST /ads/rewarded/sessions/$id/report').single.body;

  setUp(() {
    engines = FakeEngines();
    ads = FakeRewardedAds();
  });

  testWidgets('a confirmed ad opens the episode and says what is left today', (tester) async {
    app = AppHarness(tester);
    serve();
    await app.start(engines: engines, ads: ads);
    expect(find.text(locked), findsOneWidget);
    expect(find.text('15 of 15 ad unlocks left today'), findsOneWidget);

    await tapWatchAd(tester);
    expect(find.text('Confirming your ad…'), findsOneWidget);
    expect(
      app.sent('POST /episodes/f0/playback-token'),
      isEmpty,
      reason: 'the SDK said "earned", the server not yet',
    );

    await tester.pump(AdUnlockController.pollEvery);
    await app.settle();
    expect(find.text(opened), findsOneWidget);
    expect(find.text(locked), findsNothing);
    expect(app.sent('POST /episodes/f0/playback-token'), hasLength(1));
    expect(engines.of('f0').state.value.isPlaying, isTrue);

    expect(reports(), ['SHOWN', 'EARNED'], reason: 'reported in the order the SDK said them');
    final start = app.sent('POST /ads/rewarded/sessions').single;
    expect(start.body, contains('"episodeId":"f0"'));
    expect(ads.consentRequired, isFalse, reason: 'what the offer of the server says');
    expect(
      (jsonDecode(start.body) as Map<String, Object?>).containsKey('adConsent'),
      isFalse,
      reason: 'no form applies here: no consent is reported, none is invented',
    );
    expect(start.headers[ApiHeaders.idempotencyKey], isNotEmpty);
    final request = ads.requests.single;
    expect(
      request.adUnitId,
      googleTestRewardedUnits[TargetPlatform.android],
      reason: 'a debug build: test ads only',
    );
    expect((request.userId, request.customData), ('ssv-user-1', 'ad-1'));
    expect(request.nonPersonalized, isFalse);
    expect(await app.local.read(AdUnlockController.attemptKey), isNull, reason: 'nothing left to find again');
    await app.stop();
  });

  testWidgets(
    'the SDK says earned but no proof comes: confirming, then waiting, then expired, still locked',
    (tester) async {
      app = AppHarness(tester);
      serve();
      app.answers['GET /ads/rewarded/sessions/ad-1'] = adSessionJson(unlock: 'VERIFICATION_PENDING');
      await app.start(engines: engines, ads: ads);
      await tapWatchAd(tester);
      expect(find.text('Confirming your ad…'), findsOneWidget);

      for (var poll = 0; poll < AdUnlockController.fastPolls; poll++) {
        await tester.pump(AdUnlockController.pollEvery);
      }
      await app.settle();
      expect(app.sent('GET /ads/rewarded/sessions/ad-1'), hasLength(AdUnlockController.fastPolls));
      expect(
        find.text('We are confirming your ad. The episode opens as soon as it is confirmed.'),
        findsOneWidget,
      );
      expect(find.text(locked), findsOneWidget);
      expect(find.text('Not now'), findsOneWidget, reason: 'the person may go on');

      app.answers['GET /ads/rewarded/sessions/ad-1'] = adSessionJson(
        status: 'EXPIRED',
        unlock: 'EXPIRED',
        failure: 'VERIFICATION_TIMEOUT',
      );
      await tester.pump(AdUnlockController.slowPollEvery);
      await app.settle();
      expect(
        find.text("We couldn't confirm the ad, so the episode is still locked. Try again."),
        findsOneWidget,
      );
      expect(find.text(locked), findsOneWidget);
      expect(app.sent('POST /episodes/f0/playback-token'), isEmpty);
      expect(adButton(tester).onPressed, isNotNull, reason: 'another ad may be tried');
      await app.stop();
    },
  );

  testWidgets('a proof that arrives late still opens the episode, also after the waiting', (tester) async {
    app = AppHarness(tester);
    serve();
    app.answers['GET /ads/rewarded/sessions/ad-1'] = adSessionJson(unlock: 'VERIFICATION_PENDING');
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    for (var poll = 0; poll < AdUnlockController.fastPolls; poll++) {
      await tester.pump(AdUnlockController.pollEvery);
    }
    await app.settle();
    expect(adButton(tester).onPressed, isNull, reason: 'one attempt at a time');

    app.answers['GET /ads/rewarded/sessions/ad-1'] = confirmed();
    await tester.pump(AdUnlockController.slowPollEvery);
    await app.settle();
    expect(find.text(opened), findsOneWidget);
    expect(app.sent('POST /episodes/f0/playback-token'), hasLength(1));
    await app.stop();
  });

  testWidgets('no ad from the network says so, counts nothing, and the next try works', (tester) async {
    app = AppHarness(tester);
    serve();
    ads.script = [const AdFailed(AdFailure.noFill, code: '3')];
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('No ads available right now. Try again later.'), findsOneWidget);
    expect(reports(), ['NO_FILL']);
    expect(app.sent('POST /ads/rewarded/sessions/ad-1/report').single.body, contains('"errorCode":"3"'));
    expect(app.sent('GET /ads/rewarded/sessions/ad-1'), isEmpty);
    await nextTryOpens(tester);
    await app.stop();
  });

  testWidgets('an ad closed before the end opens nothing, and the next try works', (tester) async {
    app = AppHarness(tester);
    serve();
    ads.script = [const AdShown(), const AdClosed()];
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('Watch the full ad to unlock the episode.'), findsOneWidget);
    expect(reports(), ['SHOWN', 'DISMISSED']);
    expect(app.sent('POST /episodes/f0/playback-token'), isEmpty);
    await nextTryOpens(tester);
    await app.stop();
  });

  testWidgets('without a connection it says so; the next try sends the same key and works', (tester) async {
    app = AppHarness(tester);
    serve();
    var lost = true;
    app.answers['POST /ads/rewarded/sessions'] = (http.Request _) {
      if (lost) throw http.ClientException('connection lost');
      return adSessionJson(created: true);
    };
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('You need a connection to watch ads. Check it and try again.'), findsOneWidget);
    expect(ads.requests, isEmpty, reason: 'no ad without an attempt of the server');

    lost = false;
    await tapWatchAd(tester);
    await tester.pump(AdUnlockController.pollEvery);
    await app.settle();
    expect(find.text(opened), findsOneWidget);
    final keys = {
      for (final request in app.sent('POST /ads/rewarded/sessions'))
        request.headers[ApiHeaders.idempotencyKey],
    };
    expect(
      keys,
      hasLength(1),
      reason: 'the lost answer may have created it: the server sees the same attempt',
    );
    await app.stop();
  });

  testWidgets('the connection lost during the ad says so, and the next try works', (tester) async {
    app = AppHarness(tester);
    serve();
    ads.script = [const AdShown(), const AdFailed(AdFailure.network, code: '2')];
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('You need a connection to watch ads. Check it and try again.'), findsOneWidget);
    expect(reports(), ['SHOWN', 'ERROR']);
    await nextTryOpens(tester);
    await app.stop();
  });

  testWidgets('the app killed during the ad: the attempt is found again, said, and the next try works', (
    tester,
  ) async {
    app = AppHarness(tester);
    serve();
    ads.script = [const AdShown()];
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('The ad is playing.'), findsOneWidget);
    expect(await app.local.read(AdUnlockController.attemptKey), contains('ad-1'));

    // Killed: what was in memory is gone, the stores of the phone stay.
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 30));
    final before = app;
    app = AppHarness(tester);
    app.local.values.addAll(before.local.values);
    app.secure.values.addAll(before.secure.values);
    app.answers
      ..addAll(before.answers)
      ..['GET /ads/rewarded/sessions/ad-1'] = adSessionJson(unlock: 'AD_SHOWN');
    ads = FakeRewardedAds();
    engines = FakeEngines();
    await app.start(engines: engines, ads: ads);

    expect(find.text('The ad stopped when the app closed. Try again.'), findsOneWidget);
    expect(reports(), ['DISMISSED']);
    expect(await app.local.read(AdUnlockController.attemptKey), isNull);
    await nextTryOpens(tester);
    await app.stop();
  });

  testWidgets('the app killed after the ad: the proof that comes later opens the episode on the next start', (
    tester,
  ) async {
    app = AppHarness(tester)..storeAccount();
    serve();
    app.local.values[AdUnlockController.attemptKey] = jsonEncode({
      'session': 'ad-1',
      'episode': 'f0',
      'owner': 'u:user-1',
    });
    app.answers['GET /ads/rewarded/sessions/ad-1'] = adSessionJson(unlock: 'VERIFICATION_PENDING');
    await app.start(engines: engines, ads: ads);
    expect(find.text('Confirming your ad…'), findsOneWidget);

    app.answers['GET /ads/rewarded/sessions/ad-1'] = confirmed();
    await tester.pump(AdUnlockController.pollEvery);
    await app.settle();
    expect(find.text(opened), findsOneWidget);
    expect(ads.requests, isEmpty, reason: 'no second ad for the same unlock');
    await app.stop();
  });

  testWidgets('Cancel while the ad loads ends the attempt unused; an ad that never loads stops after 10 s', (
    tester,
  ) async {
    app = AppHarness(tester);
    serve();
    ads.script = null;
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('Loading the ad…'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await app.settle();
    expect(find.text('Loading the ad…'), findsNothing);
    expect(find.text('Not now'), findsOneWidget);
    expect(reports(), ['CANCELLED']);
    expect(ads.cancels, 1);
    expect(find.byType(AppBanner), findsNothing, reason: 'a cancel is no failure');

    await tapWatchAd(tester);
    await tester.pump(AdUnlockController.loadTimeout);
    await app.settle();
    expect(find.text("The ad couldn't play. Try again."), findsOneWidget);
    expect(reports(), ['CANCELLED', 'ERROR']);
    expect(app.sent('POST /ads/rewarded/sessions/ad-1/report').last.body, contains('LOAD_TIMEOUT'));
    await app.stop();
  });

  testWidgets(
    'the limit of the day: the server refuses, the button goes off and names the time of the next day',
    (tester) async {
      app = AppHarness(tester);
      serve();
      final resetsAt = DateTime.now().add(const Duration(hours: 5));
      app.answers['GET /episodes/f0/access'] = adAccessJson('f0', used: 14);
      // The last one of the day went on another phone a moment ago.
      app.answers['POST /ads/rewarded/sessions'] = (http.Request _) {
        app.answers['GET /episodes/f0/access'] = adAccessJson(
          'f0',
          used: 15,
          blockedBy: 'LIMIT_DAILY',
          resetsAt: resetsAt,
        );
        return (
          429,
          'REWARD_LIMIT_REACHED',
          {'period': 'DAY', 'limit': 15, 'used': 15, 'resetsAt': encodeDateTime(resetsAt)},
        );
      };
      await app.start(engines: engines, ads: ads);
      expect(find.text('1 of 15 ad unlocks left today'), findsOneWidget);
      await tapWatchAd(tester);

      // The day ends at midnight of the reset zone, not of the person: the message and the button name the same time.
      final time = DateFormat.jm('en_US').format(resetsAt);
      expect(find.text("You've used all 15 ad unlocks for today. More from $time."), findsNWidgets(2));
      expect(find.textContaining('Back tomorrow'), findsNothing);
      expect(adButton(tester).onPressed, isNull);
      expect(ads.requests, isEmpty);
      await app.stop();
    },
  );

  testWidgets('a weekly limit says so, never "tomorrow"', (tester) async {
    app = AppHarness(tester);
    serve();
    app.answers['POST /ads/rewarded/sessions'] = (
      429,
      'REWARD_LIMIT_REACHED',
      {
        'period': 'WEEK',
        'limit': 40,
        'used': 40,
        'resetsAt': encodeDateTime(DateTime.now().add(const Duration(days: 3))),
      },
    );
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text("You've reached the ad limit for now. Coins and plans still work."), findsOneWidget);
    expect(find.textContaining('tomorrow'), findsNothing);
    expect(ads.requests, isEmpty);
    await app.stop();
  });

  testWidgets('another ad of this account still runs: it says so and starts none', (tester) async {
    app = AppHarness(tester);
    serve();
    app.answers['POST /ads/rewarded/sessions'] = (409, 'SESSION_IN_PROGRESS', {'adSessionId': 'ad-9'});
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('Finish your current ad first.'), findsOneWidget);
    expect(ads.requests, isEmpty);
    await app.stop();
  });

  testWidgets("the attempt still running is this phone's own: the app follows it, and no second ad plays", (
    tester,
  ) async {
    app = AppHarness(tester)..storeAccount();
    serve();
    keptAttempt();
    // At the start the server could not be asked, so the attempt stays kept.
    app.answers['GET /ads/rewarded/sessions/ad-1'] = 503;
    app.answers['POST /ads/rewarded/sessions'] = (409, 'SESSION_IN_PROGRESS', {'adSessionId': 'ad-1'});
    await app.start(engines: engines, ads: ads);
    expect(find.text(locked), findsOneWidget);

    app.answers['GET /ads/rewarded/sessions/ad-1'] = adSessionJson(unlock: 'VERIFICATION_PENDING');
    await tapWatchAd(tester);
    expect(find.text('Confirming your ad…'), findsOneWidget);
    expect(find.text('Finish your current ad first.'), findsNothing);

    app.answers['GET /ads/rewarded/sessions/ad-1'] = confirmed();
    await tester.pump(AdUnlockController.pollEvery);
    await app.settle();
    expect(find.text(opened), findsOneWidget);
    expect(ads.requests, isEmpty);
    await app.stop();
  });

  testWidgets('already open when the ad starts: no ad, no message, the episode plays', (tester) async {
    app = AppHarness(tester);
    serve();
    // Opened with coins on another phone a moment ago.
    app.answers['POST /ads/rewarded/sessions'] = (http.Request _) {
      app.answers['GET /episodes/f0/access'] = openAccessJson('f0', source: 'COINS');
      return (409, 'ALREADY_ENTITLED', {'until': null});
    };
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(ads.requests, isEmpty);
    expect(find.byType(AppBanner), findsNothing);
    expect(find.text(locked), findsNothing);
    expect(app.sent('POST /episodes/f0/playback-token'), hasLength(1));
    await app.stop();
  });

  for (final (status, code) in [(403, 'AD_NOT_ELIGIBLE'), (409, 'UNLOCK_METHOD_UNAVAILABLE')]) {
    testWidgets('$code at the start: ads are not available, and the offers are asked again', (tester) async {
      app = AppHarness(tester);
      serve();
      app.answers['POST /ads/rewarded/sessions'] = (status, code);
      await app.start(engines: engines, ads: ads);
      final asked = app.sent('GET /episodes/f0/access').length;
      await tapWatchAd(tester);
      expect(find.text(notAvailable), findsOneWidget);
      expect(app.sent('GET /episodes/f0/access').length, greaterThan(asked));
      expect(ads.requests, isEmpty);
      await app.stop();
    });
  }

  testWidgets('any other refusal of the server says it in its own words', (tester) async {
    app = AppHarness(tester);
    serve();
    app.answers['POST /ads/rewarded/sessions'] = (403, 'EMAIL_NOT_VERIFIED');
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('Confirm your email first.'), findsOneWidget);
    expect(ads.requests, isEmpty);
    expect(adButton(tester).onPressed, isNotNull);
    await app.stop();
  });

  testWidgets('an error of the ad SDK says so, reports its code, and the next try works', (tester) async {
    app = AppHarness(tester);
    serve();
    ads.script = [const AdFailed(AdFailure.error, code: '0')];
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text(adFailed), findsOneWidget);
    expect(reports(), ['ERROR']);
    expect(reportBody(), contains('"errorCode":"0"'));
    await nextTryOpens(tester);
    await app.stop();
  });

  testWidgets('a plugin that throws ends the attempt, reports it, and leaves nothing busy', (tester) async {
    app = AppHarness(tester);
    serve();
    ads.showError = PlatformException(code: 'internal-error');
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text(adFailed), findsOneWidget);
    expect(reports(), ['ERROR']);
    expect(reportBody(), contains('SDK_EXCEPTION'));
    expect(
      app.scope.read(errorReporterProvider).recent.map((report) => report.context),
      contains('rewarded ad'),
    );
    expect(await app.local.read(AdUnlockController.attemptKey), isNull);
    ads.showError = null;
    await nextTryOpens(tester);
    await app.stop();
  });

  testWidgets('a store of the phone that fails ends the attempt the same way', (tester) async {
    app = AppHarness(tester);
    serve();
    await app.start(engines: engines, ads: ads);
    app.local.writeError = StateError('store full');
    await tapWatchAd(tester);
    expect(find.text(adFailed), findsOneWidget);
    expect(ads.requests, isEmpty);
    expect(reportBody(), contains('CLIENT_EXCEPTION'));
    expect(adButton(tester).onPressed, isNotNull, reason: 'nothing stays busy');
    app.local.writeError = null;
    await nextTryOpens(tester);
    await app.stop();
  });

  testWidgets(
    'Cancel while the start is on its way: the next tap is a new attempt, and only the old one is cancelled',
    (tester) async {
      app = AppHarness(tester);
      serve();
      final slow = Completer<void>();
      app.answers.addAll({
        'POST /ads/rewarded/sessions': (http.Request _) {
          app.answers['POST /ads/rewarded/sessions'] = adSessionJson(id: 'ad-2', created: true);
          return slow.future.then((_) => adSessionJson(created: true));
        },
        'POST /ads/rewarded/sessions/ad-2/report': adSessionJson(id: 'ad-2'),
        'GET /ads/rewarded/sessions/ad-2': confirmed(id: 'ad-2'),
      });
      await app.start(engines: engines, ads: ads);
      await tapWatchAd(tester);
      expect(find.text('Loading the ad…'), findsOneWidget);
      await tester.tap(find.text('Cancel'));
      await app.settle();
      await tapWatchAd(tester);
      slow.complete();
      await app.settle();
      await tester.pump(AdUnlockController.pollEvery);
      await app.settle();

      expect(find.text(opened), findsOneWidget);
      final keys = {
        for (final request in app.sent('POST /ads/rewarded/sessions'))
          request.headers[ApiHeaders.idempotencyKey],
      };
      expect(keys, hasLength(2), reason: 'the server never hands the cancelled attempt to the new tap');
      expect(reports('ad-2'), ['SHOWN', 'EARNED']);
      expect(reports(), ['CANCELLED']);
      await app.stop();
    },
  );

  testWidgets('an unlock found again days later is no news: the record goes, no toast, and the lock stays', (
    tester,
  ) async {
    app = AppHarness(tester)..storeAccount();
    serve();
    keptAttempt();
    app.answers['GET /ads/rewarded/sessions/ad-1'] = adSessionJson(
      status: 'CREDITED',
      unlock: 'UNLOCKED',
      used: 1,
      unlockedAgo: const Duration(days: 3),
    );
    await app.start(engines: engines, ads: ads);
    expect(find.text(locked), findsOneWidget);
    expect(find.textContaining('is open'), findsNothing);
    expect(app.sent('POST /episodes/f0/playback-token'), isEmpty);
    expect(
      app.sent('GET /episodes/f0/access').length,
      greaterThan(1),
      reason: 'only the resolver says what is open',
    );
    expect(await app.local.read(AdUnlockController.attemptKey), isNull);
    expect(adButton(tester).onPressed, isNotNull);
    await app.stop();
  });

  testWidgets('an unlock found again within the hour is said once, with its counts', (tester) async {
    app = AppHarness(tester)..storeAccount();
    serve();
    keptAttempt();
    app.answers['GET /ads/rewarded/sessions/ad-1'] = confirmed();
    await app.start(engines: engines, ads: ads);
    expect(find.text(opened), findsOneWidget);
    expect(await app.local.read(AdUnlockController.attemptKey), isNull);
    await app.stop();
  });

  testWidgets('an episode open by another way forgets the attempt kept for it', (tester) async {
    app = AppHarness(tester)..storeAccount();
    serve();
    keptAttempt();
    app.answers
      ..['GET /ads/rewarded/sessions/ad-1'] = 503
      ..['GET /episodes/f0/access'] = openAccessJson('f0', source: 'COINS');
    await app.start(engines: engines, ads: ads);
    expect(app.sent('POST /episodes/f0/playback-token'), hasLength(1));
    expect(await app.local.read(AdUnlockController.attemptKey), isNull);
    await app.stop();
  });

  testWidgets('consent comes first; refusing personal ads still unlocks, with a non-personalised ad', (
    tester,
  ) async {
    app = AppHarness(tester);
    serve();
    ads.answer = AdConsent.nonPersonalized;
    int? startsBeforeConsent;
    ads.onConsent = () => startsBeforeConsent = app.sent('POST /ads/rewarded/sessions').length;
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    await tester.pump(AdUnlockController.pollEvery);
    await app.settle();
    expect(startsBeforeConsent, 0);
    expect(ads.requests.single.nonPersonalized, isTrue);
    expect(find.text(opened), findsOneWidget);
    await app.stop();
  });

  testWidgets(
    'where the law asks for consent, the tap shows the form first; refusing personal ads still unlocks',
    (tester) async {
      app = AppHarness(tester);
      serve();
      app.answers['GET /episodes/f0/access'] = adAccessJson('f0', consentRequired: true);
      ads.answer = AdConsent.nonPersonalized;
      int? startsBeforeConsent;
      ads.onConsent = () => startsBeforeConsent = app.sent('POST /ads/rewarded/sessions').length;
      await app.start(engines: engines, ads: ads);
      expect(find.text('Choose your ad settings first.'), findsOneWidget);
      expect(adButton(tester).onPressed, isNotNull, reason: 'the tap opens the consent form');

      await tapWatchAd(tester);
      await tester.pump(AdUnlockController.pollEvery);
      await app.settle();
      expect((ads.consentForms, startsBeforeConsent), (1, 0));
      expect(ads.requests.single.nonPersonalized, isTrue);
      expect(
        (jsonDecode(app.sent('POST /ads/rewarded/sessions').single.body)
            as Map<String, Object?>)['adConsent'],
        'NON_PERSONALIZED',
      );
      expect(find.text(opened), findsOneWidget);
      await app.stop();
    },
  );

  /// The body of the one start of an attempt.
  Map<String, Object?> startBody() =>
      jsonDecode(app.sent('POST /ads/rewarded/sessions').single.body) as Map<String, Object?>;

  testWidgets('a form answered with consent to personal ads: the answer goes with the start (BR-1404)', (
    tester,
  ) async {
    app = AppHarness(tester);
    serve();
    ads.answer = AdConsent.personalized;
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    await tester.pump(AdUnlockController.pollEvery);
    await app.settle();
    expect(startBody()['adConsent'], 'PERSONALIZED');
    expect(ads.requests.single.nonPersonalized, isFalse);
    expect(find.text(opened), findsOneWidget);
    await app.stop();
  });

  testWidgets('where the offer asks for consent and no form answer exists, the ad is non-personalised', (
    tester,
  ) async {
    app = AppHarness(tester);
    serve();
    app.answers['GET /episodes/f0/access'] = adAccessJson('f0', consentRequired: true);
    // A network that says no form applies: the offer of the server still decides.
    ads.answer = AdConsent.notNeeded;
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    await tester.pump(AdUnlockController.pollEvery);
    await app.settle();
    expect(ads.consentRequired, isTrue);
    expect(startBody()['adConsent'], 'NON_PERSONALIZED');
    expect(ads.requests.single.nonPersonalized, isTrue);
    await app.stop();
  });

  group('through AdMob with its plugin faked', () {
    late FakeAdMobPlatform platform;

    /// Plays the ad that the fake plugin loaded to its end, as the network would.
    Future<void> playLoadedAd(WidgetTester tester) async {
      final ad = FakeAdMobAd();
      platform.loaded(ad);
      await app.settle();
      ad.callbacks!
        ..onShown()
        ..onEarned()
        ..onDismissed();
      await app.settle();
      await tester.pump(AdUnlockController.pollEvery);
      await app.settle();
    }

    setUp(() => platform = FakeAdMobPlatform());

    testWidgets(
      'consent required by the offer, nothing stored by the form: NON_PERSONALIZED in the ad and the start',
      (tester) async {
        app = AppHarness(tester);
        serve();
        app.answers['GET /episodes/f0/access'] = adAccessJson('f0', consentRequired: true);
        platform.tcfValues = const TcfValues();
        await app.start(
          engines: engines,
          ads: AdMobRewardedAds(platform, platform: TargetPlatform.android),
        );
        await tapWatchAd(tester);
        expect(startBody()['adConsent'], 'NON_PERSONALIZED');
        expect(platform.loads.single.nonPersonalized, isTrue);
        await playLoadedAd(tester);
        expect(find.text(opened), findsOneWidget);
        await app.stop();
      },
    );

    testWidgets('no consent required and no form shown: personal ads, and no adConsent in the start', (
      tester,
    ) async {
      app = AppHarness(tester);
      serve();
      platform.tcfValues = const TcfValues();
      await app.start(
        engines: engines,
        ads: AdMobRewardedAds(platform, platform: TargetPlatform.android),
      );
      await tapWatchAd(tester);
      expect(startBody().containsKey('adConsent'), isFalse);
      expect(platform.loads.single.nonPersonalized, isFalse);
      await playLoadedAd(tester);
      expect(find.text(opened), findsOneWidget);
      await app.stop();
    });
  });

  testWidgets('a consent form that cannot be answered stops before any attempt', (tester) async {
    app = AppHarness(tester);
    serve();
    ads.answer = AdConsent.unavailable;
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(find.text('Choose your ad settings first.'), findsOneWidget);
    expect(app.sent('POST /ads/rewarded/sessions'), isEmpty);
    await app.stop();
  });

  testWidgets('the server asks for non-personalised ads for this person', (tester) async {
    app = AppHarness(tester);
    serve();
    app.answers['GET /ads/config'] = adConfigJson(nonPersonalizedOnly: true);
    await app.start(engines: engines, ads: ads);
    await tapWatchAd(tester);
    expect(ads.requests.single.nonPersonalized, isTrue);
    await app.stop();
  });

  testWidgets('without AdMob configured the app offers no ad, and coins it has still show', (tester) async {
    app = AppHarness(tester);
    serve();
    await app.start(engines: engines);
    expect(find.text(locked), findsOneWidget);
    expect(find.text(watchAd), findsNothing);
    expect(find.text('You have 0 coins. This episode needs 60 coins.'), findsOneWidget);
    expect(find.text('Get coins'), findsNothing, reason: 'the app sells nothing');
    expect(find.text('See plans'), findsNothing);
    await app.stop();
  });

  testWidgets(
    'a release build refuses a test unit of the server: no ad, the attempt reported, no ad offered now',
    (tester) async {
      app = AppHarness(tester);
      serve();
      app.answers['POST /ads/rewarded/sessions'] = adSessionJson(created: true, testUnit: true);
      await app.start(engines: engines, ads: ads, overrides: [adTestUnitsProvider.overrideWithValue(false)]);
      await tapWatchAd(tester);
      expect(ads.requests, isEmpty);
      expect(reports(), ['ERROR']);
      expect(reportBody(), contains('TEST_UNIT_REFUSED'));
      expect(find.text(notAvailable), findsOneWidget);
      await app.stop();
    },
  );

  testWidgets('a production build refuses the fake ad network of the tests', (tester) async {
    app = AppHarness(tester);
    serve();
    await app.start(engines: engines, ads: ads, flavor: AppFlavor.prod);
    expect(find.text(locked), findsOneWidget);
    expect(find.text(watchAd), findsNothing);
    await app.stop();
  });

  group('the unit of an ad', () {
    test('a debug build takes Google\'s test unit of its platform', () {
      for (final platform in [TargetPlatform.android, TargetPlatform.iOS]) {
        final unit = adUnitFor(
          placementUnit: 'real',
          isTestUnit: false,
          useTestUnits: true,
          platform: platform,
        );
        expect(unit, googleTestRewardedUnits[platform]);
        expect(unit, startsWith('ca-app-pub-3940256099942544/'));
      }
    });

    test('a release build takes the unit of the server and refuses a test unit', () {
      const android = TargetPlatform.android;
      expect(
        adUnitFor(placementUnit: 'real', isTestUnit: false, useTestUnits: false, platform: android),
        'real',
      );
      expect(
        adUnitFor(placementUnit: 'test', isTestUnit: true, useTestUnits: false, platform: android),
        isNull,
      );
    });
  });
}
