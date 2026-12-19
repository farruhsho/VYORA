import 'package:app_mobile/core/ads/rewarded_ads.dart';
import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/features/unlock/ad_unlock.dart';
import 'package:app_mobile/l10n/generated/app_localizations.dart';
import 'package:app_mobile/ui/app_button.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/fake_ads.dart';
import '../support/fake_engine.dart';
import '../support/money_json.dart';

/// The money pages of W2-6 and the states of the ad on a locked episode, with system text at 200 % on a small phone and
/// in a right-to-left language: nothing overflows or throws, and the end of every page can be reached (QUALITY_BAR).
void main() {
  late AppHarness app;
  late Set<String> problems;
  late void Function(FlutterErrorDetails)? original;
  var place = '';

  String at(Duration fromNow) => encodeDateTime(DateTime.now().add(fromNow));

  void release() => FlutterError.onError = original;

  void collect() {
    problems = {};
    original = FlutterError.onError;
    addTearDown(release);
    FlutterError.onError = (details) {
      // A failed expectation of the test itself is reported as usual.
      if (details.library != 'rendering library') return original?.call(details);
      final line = RegExp(r'lib/[\w/]+\.dart:\d+').firstMatch(details.toString())?[0];
      problems.add('$place: ${details.exceptionAsString().split('\n').first} ($line)');
    };
  }

  /// Drags every scrollable of the page to its end, the way a thumb would.
  Future<void> scrollThrough(WidgetTester tester, Size size) async {
    for (var page = 0; page < 10; page++) {
      final lists = find.byType(Scrollable);
      if (lists.evaluate().isEmpty) return;
      await tester.drag(lists.last, Offset(0, -size.height * 0.7), warnIfMissed: false);
      await tester.pump(const Duration(milliseconds: 200));
    }
  }

  void signedIn() {
    app
      ..storeAccount()
      ..answers.addAll({'GET /me': meJson(), 'GET /feed': feedPageJson([])});
  }

  final cases = [
    ('Russian, 200 %, small phone', AppLanguage.russian, const Size(320, 568), 2.0),
    ('Arabic', AppLanguage.arabic, const Size(390, 844), 1.0),
  ];

  for (final (name, language, size, scale) in cases) {
    testWidgets('the wallet, its history, the plan, Unlocked and the profile: $name', (tester) async {
      collect();
      app = AppHarness(tester);
      signedIn();
      app.answers.addAll({
        'GET /wallet': {
          ...walletJson(balance: 1234567, purchased: 1000000, bonus: 234567, test: 50, debt: 120),
          'status': 'FROZEN',
          'nextExpiry': {'coins': 200, 'expiresAt': at(const Duration(days: 9))},
        },
        'GET /wallet/ledger': (http.Request _) => {
          'items': [
            ledgerEntryJson(),
            ledgerEntryJson(id: 'l2', type: 'BONUS_CREDIT', source: 'AD_REWARD', amount: 10, episode: null),
            ledgerEntryJson(id: 'l3', type: 'EXPIRY', source: 'EXPIRY', amount: -200, episode: null),
            ledgerEntryJson(
              id: 'l4',
              type: 'PURCHASE_CREDIT',
              source: 'PURCHASE',
              amount: 999999,
              episode: null,
            ),
          ],
          'nextCursor': null,
        },
        'GET /me/entitlements': {
          'isActive': true,
          'accessUntil': null,
          'tier': 'PREMIUM',
          'benefits': {
            'contentAccess': 'ALL',
            'adExperience': 'AD_FREE',
            'earlyAccess': true,
            'maxQualityHeight': 2160,
            'maxStreams': 4,
            'maxDevices': 6,
            'downloadsAllowed': false,
          },
          'items': [
            {
              'id': 'e1',
              'source': 'SUBSCRIPTION',
              'state': 'GRACE',
              'tier': 'PREMIUM',
              'planId': 'p-premium',
              'planName': 'Premium with a rather long name for a plan',
              'store': 'GOOGLE',
              'autoRenew': true,
              'isTrial': false,
              'startsAt': at(const Duration(days: -10)),
              'periodEnd': at(const Duration(days: 20)),
              'graceEndsAt': at(const Duration(days: 3)),
              'pausedUntil': null,
              'accessUntil': null,
              'subscriptionId': 'sub-1',
              'nextPlanName': 'Standard',
              'manageUrl': 'https://play.google.com/store/account/subscriptions?sku=premium',
            },
          ],
        },
        'GET /me/unlocks': {
          'items': [
            {
              'series': {
                ...seriesRefJson,
                'title': 'A night shift that lasts much longer than any night should',
              },
              'episodeCount': 128,
              'lastUnlockedAt': at(const Duration(hours: -2)),
            },
          ],
          'nextCursor': null,
        },
        'GET /me/unlocks/s1': {
          'items': [
            for (final (number, source, until) in [
              (3, 'COINS', null),
              (4, 'REWARDED_AD', at(const Duration(hours: 40))),
              (5, 'PROMO', null),
            ])
              {
                'episode': {
                  'id': 's1-e$number',
                  'number': number,
                  'title': 'The long way home through the city at night',
                  'durationMs': 120000,
                  'thumbnail': null,
                },
                'source': source,
                'coinsSpent': source == 'COINS' ? 60 : 0,
                'unlockedAt': at(const Duration(days: -3)),
                'accessUntil': until,
              },
          ],
          'nextCursor': null,
        },
      });
      await app.start(language: language, size: size, textScale: scale);

      for (place in ['/wallet', '/wallet/history', '/premium', '/my-list/unlocked', '/profile']) {
        await app.go(place);
        expect(app.location, place);
        if (place == '/my-list/unlocked') {
          final open = find.text(lookupAppLocalizations(language.locale).unlockedShow);
          await tester.ensureVisible(open);
          await tester.tap(open);
          await app.settle();
          expect(app.sent('GET /me/unlocks/s1'), hasLength(1));
        }
        await scrollThrough(tester, size);
      }
      await app.stop();
      release();
      expect(problems, isEmpty);
    });

    testWidgets('every state of the ad on a locked episode: $name', (tester) async {
      collect();
      final ads = FakeRewardedAds()..script = null;
      app = AppHarness(tester);
      app
        ..storeAccount()
        ..answers.addAll({
          'GET /me': meJson(),
          'GET /feed': feedPageJson([feedItemJson(0, locked: true)]),
          'GET /episodes/f0/access': adAccessJson('f0', coins: 12, price: 60, blockedBy: 'CONSENT_REQUIRED'),
          'POST /playback/heartbeat': {'leaseExpiresAt': at(const Duration(minutes: 1))},
          'POST /feed/feedback': <String, Object?>{},
          'GET /ads/config': adConfigJson(),
          'POST /ads/rewarded/sessions': adSessionJson(created: true),
          'POST /ads/rewarded/sessions/ad-1/report': adSessionJson(),
          'GET /ads/rewarded/sessions/ad-1': adSessionJson(),
        });
      await app.start(language: language, size: size, textScale: scale, engines: FakeEngines(), ads: ads);
      final l10n = lookupAppLocalizations(language.locale);
      final adButton = find.widgetWithText(AppButton, l10n.unlockWatchAd);

      /// The state is on the sheet: its button and the line that names it.
      Future<void> look(String state, String line) async {
        place = state;
        expect(adButton, findsOneWidget, reason: state);
        expect(find.textContaining(line), findsWidgets, reason: state);
        await scrollThrough(tester, size);
      }

      Future<void> tapAd() async {
        await tester.ensureVisible(adButton);
        await tester.pump();
        await tester.tap(adButton, warnIfMissed: false);
        await app.settle();
      }

      await look('consent first, too few coins', l10n.adBlockedConsent);
      await tapAd();
      await look('loading with Cancel', l10n.adLoading);
      expect(find.text(l10n.actionCancel), findsOneWidget);

      ads
        ..emit(const AdShown())
        ..emit(const AdEarned())
        ..emit(const AdClosed());
      await app.settle();
      await look('confirming', l10n.adConfirming);

      for (var i = 0; i < 15; i++) {
        await tester.pump(AdUnlockController.pollEvery);
      }
      await app.settle();
      await look('waiting for the proof', l10n.adPending);

      app.answers['GET /ads/rewarded/sessions/ad-1'] = adSessionJson(
        status: 'EXPIRED',
        unlock: 'FAILED',
        failure: 'VERIFICATION_TIMEOUT',
      );
      await tester.pump(AdUnlockController.slowPollEvery);
      await app.settle();
      await look('not confirmed', l10n.adExpired);

      final resetsAt = DateTime.now().add(const Duration(hours: 5));
      app.answers.addAll({
        'GET /episodes/f0/access': adAccessJson(
          'f0',
          coins: 12,
          used: 15,
          blockedBy: 'LIMIT_DAILY',
          resetsAt: resetsAt,
        ),
        'POST /ads/rewarded/sessions': (http.Request _) =>
            (429, 'REWARD_LIMIT_REACHED', {'period': 'DAY', 'resetsAt': encodeDateTime(resetsAt)}),
      });
      await tapAd();
      await look('limit of the day', l10n.adBlockedUntil('15', '\u0000').split('\u0000').first);
      expect(
        tester.widget<AppButton>(adButton).onPressed,
        isNull,
        reason: 'the button is off until the next day',
      );

      await app.stop();
      release();
      expect(problems, isEmpty);
    });
  }
}
