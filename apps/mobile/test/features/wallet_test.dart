import 'dart:convert';

import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/generated/contract.g.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/fake_engine.dart';
import '../support/money_json.dart';

/// Coins the person already has, the wallet, the plan and what is unlocked (W2-6, SCREENS V11, V12, V16, V19). The app
/// sells nothing: no screen has a price of money, a shop or a link to a web payment.
void main() {
  late AppHarness app;

  String at(Duration fromNow) => encodeDateTime(DateTime.now().add(fromNow));

  void signedIn() {
    app
      ..storeAccount()
      ..answers.addAll({'GET /me': meJson(), 'GET /feed': feedPageJson([])});
  }

  /// Nothing on a page of the app sells or leads to a payment.
  void sellsNothing() {
    for (final text in ['Get coins', 'Buy', 'See plans', 'Upgrade', 'Subscribe']) {
      expect(find.textContaining(text), findsNothing, reason: text);
    }
  }

  group('coins on a locked episode', () {
    late FakeEngines engines;

    void serve({int coins = 100}) {
      signedIn();
      app.answers.addAll({
        'GET /feed': feedPageJson([feedItemJson(0, locked: true)]),
        'GET /episodes/f0/access': adAccessJson('f0', coins: coins),
        'POST /episodes/f0/playback-token': grantFor('f0'),
        'POST /playback/heartbeat': {'leaseExpiresAt': at(const Duration(minutes: 1))},
        'POST /progress': progressResultJson(1),
        'POST /feed/feedback': <String, Object?>{},
        'POST /episodes/f0/unlock': {
          'status': 'UNLOCKED',
          'debited': 60,
          'wallet': walletJson(balance: coins - 60),
          'playback': null,
        },
      });
    }

    setUp(() => engines = FakeEngines());

    testWidgets('coins the person has open the episode at the price shown', (tester) async {
      app = AppHarness(tester);
      serve();
      await app.start(engines: engines);
      expect(find.text('Balance: 100 coins'), findsOneWidget);
      await tester.tap(find.text('Unlock for 60 coins'));
      await app.settle();

      final unlock = app.sent('POST /episodes/f0/unlock').single;
      expect(jsonDecode(unlock.body), {'expectedPrice': 60});
      expect(unlock.headers[ApiHeaders.idempotencyKey], isNotEmpty);
      expect(find.text('Episode 1 is yours. Balance: 40 coins'), findsOneWidget);
      expect(find.text('Episode 1 is locked'), findsNothing);
      expect(app.sent('POST /episodes/f0/playback-token'), hasLength(1));
      sellsNothing();
      await app.stop();
    });

    testWidgets('a changed price is said and asked again; nothing is taken at the old one', (tester) async {
      app = AppHarness(tester);
      serve();
      app.answers['POST /episodes/f0/unlock'] = (http.Request _) {
        app.answers['GET /episodes/f0/access'] = adAccessJson('f0', coins: 100, price: 70);
        return (409, 'PRICE_CHANGED', {'currentPrice': 70});
      };
      await app.start(engines: engines);
      await tester.tap(find.text('Unlock for 60 coins'));
      await app.settle();
      expect(find.text('The price changed to 70 coins.'), findsOneWidget);
      expect(find.text('Unlock for 70 coins'), findsOneWidget);
      expect(app.sent('POST /episodes/f0/playback-token'), isEmpty);

      app.answers['POST /episodes/f0/unlock'] = {
        'status': 'UNLOCKED',
        'debited': 70,
        'wallet': walletJson(balance: 30),
        'playback': null,
      };
      await tester.tap(find.text('Unlock for 70 coins'));
      await app.settle();
      final [first, second] = app.sent('POST /episodes/f0/unlock').toList();
      expect(jsonDecode(second.body), {'expectedPrice': 70});
      expect(
        second.headers[ApiHeaders.idempotencyKey],
        isNot(first.headers[ApiHeaders.idempotencyKey]),
        reason: 'another price is another request',
      );
      expect(find.text('Episode 1 is yours. Balance: 30 coins'), findsOneWidget);
      await app.stop();
    });

    testWidgets('a lost answer is asked again with the same key, so nothing is taken twice', (tester) async {
      app = AppHarness(tester);
      serve();
      final answer = app.answers['POST /episodes/f0/unlock'];
      var lost = true;
      app.answers['POST /episodes/f0/unlock'] = (http.Request _) {
        if (lost) throw http.ClientException('connection lost');
        return answer;
      };
      await app.start(engines: engines);
      await tester.tap(find.text('Unlock for 60 coins'));
      await app.settle();
      expect(find.text("We can't reach the server. Check your connection and try again."), findsOneWidget);

      lost = false;
      await tester.tap(find.text('Unlock for 60 coins'));
      await app.settle();
      final keys = {
        for (final request in app.sent('POST /episodes/f0/unlock'))
          request.headers[ApiHeaders.idempotencyKey],
      };
      expect(keys, hasLength(1));
      expect(find.text('Episode 1 is yours. Balance: 40 coins'), findsOneWidget);
      await app.stop();
    });

    testWidgets('too few coins: the server says so, and the sheet shows what the person has', (tester) async {
      app = AppHarness(tester);
      serve();
      app.answers['POST /episodes/f0/unlock'] = (http.Request _) {
        app.answers['GET /episodes/f0/access'] = adAccessJson('f0', coins: 10);
        return (402, 'INSUFFICIENT_COINS');
      };
      await app.start(engines: engines);
      await tester.tap(find.text('Unlock for 60 coins'));
      await app.settle();
      expect(find.text("You don't have enough coins."), findsOneWidget);
      expect(find.text('You have 10 coins. This episode needs 60 coins.'), findsOneWidget);
      expect(find.text('Unlock for 60 coins'), findsNothing);
      sellsNothing();
      await app.stop();
    });
  });

  group('wallet', () {
    Object? ledger(http.Request request) => switch (request.url.queryParameters['type']) {
      null => {
        'items': [
          ledgerEntryJson(),
          ledgerEntryJson(
            id: 'l2',
            type: 'BONUS_CREDIT',
            source: 'AD_REWARD',
            amount: 10,
            balanceAfter: 100,
            episode: null,
          ),
          ledgerEntryJson(
            id: 'l3',
            type: 'PURCHASE_CREDIT',
            source: 'PURCHASE',
            amount: 80,
            balanceAfter: 90,
            episode: null,
          ),
        ],
        'nextCursor': null,
      },
      _ => {'items': <Object?>[], 'nextCursor': null},
    };

    testWidgets('the balance as the server counts it, the last rows, and the whole history by kind', (
      tester,
    ) async {
      app = AppHarness(tester);
      signedIn();
      app.answers.addAll({
        'GET /wallet': walletJson(balance: 100, purchased: 80, bonus: 20, test: 5),
        'GET /wallet/ledger': ledger,
      });
      await app.start(size: const Size(390, 1200));
      await app.go('/wallet');
      expect(app.location, '/wallet');
      expect(find.text('100'), findsOneWidget);
      expect(find.text('Purchased 80 · Bonus 20'), findsOneWidget);
      expect(find.text('Of which test coins: 5 coins. They work only for testing.'), findsOneWidget);
      expect(find.text('Episode 3 unlocked'), findsOneWidget);
      expect(find.text('Night Shift'), findsOneWidget);
      expect(find.text('Ad reward'), findsOneWidget);
      expect(find.text('Coins bought'), findsOneWidget);
      expect(find.text("Coins open episodes. They can't be exchanged for money."), findsOneWidget);
      expect(app.sent('GET /wallet/ledger').single.url.queryParameters['limit'], '5');
      sellsNothing();

      await tester.tap(find.text('See all'));
      await app.settle();
      expect(app.location, '/wallet/history');
      expect(find.text('Episode 3 unlocked'), findsOneWidget);
      await tester.tap(find.text('Spent'));
      await app.settle();
      expect(app.sent('GET /wallet/ledger').last.url.queryParameters['type'], 'SPENT');
      expect(find.text('Nothing here'), findsOneWidget);
      await app.stop();
    });

    testWidgets('a row opens its details: the coins a spend used and the reference to copy', (tester) async {
      app = AppHarness(tester);
      signedIn();
      final copied = <Object?>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') copied.add((call.arguments as Map<Object?, Object?>)['text']);
        return null;
      });
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );
      app.answers.addAll({
        'GET /wallet': walletJson(),
        'GET /wallet/ledger': {
          'items': [
            ledgerEntryJson(
              parts: [
                {'bucket': 'BONUS', 'amount': -20},
                {'bucket': 'PURCHASED', 'amount': -40},
              ],
            ),
          ],
          'nextCursor': null,
        },
      });
      await app.start(size: const Size(390, 1200));
      await app.go('/wallet');
      await tester.tap(find.text('Episode 3 unlocked'));
      await app.settle();

      expect(find.text('Episode 3 unlocked'), findsNWidgets(2), reason: 'the row and the title of its sheet');
      expect(find.text('Paid with'), findsOneWidget);
      expect(find.text('Bonus coins: 20 coins'), findsOneWidget);
      expect(find.text('Purchased coins: 40 coins'), findsOneWidget);
      expect(find.text('Reference op-l1'), findsOneWidget);
      await tester.tap(find.text('Copy reference'));
      await app.settle();
      expect(copied, ['op-l1']);
      expect(find.text('Reference copied'), findsOneWidget);
      sellsNothing();
      await app.stop();
    });

    testWidgets('without a connection the wallet keeps the last balance and says when it was true', (
      tester,
    ) async {
      app = AppHarness(tester);
      signedIn();
      app.answers.addAll({'GET /wallet': walletJson(balance: 100), 'GET /wallet/ledger': ledger});
      await app.start(size: const Size(390, 1200));
      await app.go('/wallet');
      expect(find.text('100'), findsOneWidget);
      expect(find.textContaining('Updated'), findsNothing);

      app.isOffline = true;
      await tester.fling(find.text('Purchased 80 · Bonus 20'), const Offset(0, 400), 1000);
      await app.settle();
      await app.settle();
      expect(app.sent('GET /wallet'), hasLength(2), reason: 'pulled to ask again');
      expect(find.text('100'), findsOneWidget);
      expect(
        find.textContaining(RegExp(r'^Updated \d{1,2}:\d{2}\s[AP]M$')),
        findsOneWidget,
        reason: 'the time of today',
      );
      expect(find.text('Try again'), findsNothing);

      app.isOffline = false;
      await tester.fling(find.text('Purchased 80 · Bonus 20'), const Offset(0, 400), 1000);
      await app.settle();
      await app.settle();
      expect(find.textContaining('Updated'), findsNothing, reason: 'the balance of now again');
      await app.stop();
    });

    testWidgets('a wallet that cannot load says so and loads again', (tester) async {
      app = AppHarness(tester);
      signedIn();
      app.answers.addAll({'GET /wallet': 503, 'GET /wallet/ledger': ledger});
      await app.start();
      await app.go('/wallet');
      expect(find.text('Try again'), findsOneWidget);
      app.answers['GET /wallet'] = walletJson();
      await tester.tap(find.text('Try again'));
      await app.settle();
      expect(find.text('100'), findsOneWidget);
      await app.stop();
    });

    testWidgets('the wallet belongs to an account', (tester) async {
      app = AppHarness(tester);
      app.answers['GET /feed'] = feedPageJson([]);
      await app.start();
      await app.go('/wallet');
      expect(app.location, startsWith('/auth'));
      await app.stop();
    });
  });

  group('plan', () {
    JsonMap entitlement({String state = 'ACTIVE', String store = 'GOOGLE', String? manageUrl}) => {
      'id': 'e1',
      'source': 'SUBSCRIPTION',
      'state': state,
      'tier': 'STANDARD',
      'planId': 'p-standard',
      'planName': 'Standard',
      'store': store,
      'autoRenew': true,
      'isTrial': false,
      'startsAt': at(const Duration(days: -10)),
      'periodEnd': at(const Duration(days: 20)),
      'graceEndsAt': null,
      'pausedUntil': null,
      'accessUntil': null,
      'subscriptionId': 'sub-1',
      'nextPlanName': null,
      'manageUrl': manageUrl,
    };

    JsonMap overview(List<JsonMap> items) => {
      'isActive': items.isNotEmpty,
      'accessUntil': null,
      'tier': items.isEmpty ? 'FREE' : 'STANDARD',
      'benefits': {
        'contentAccess': items.isEmpty ? 'FREE_ONLY' : 'ALL',
        'adExperience': items.isEmpty ? 'FULL_ADS' : 'AD_FREE',
        'earlyAccess': items.isNotEmpty,
        'maxQualityHeight': items.isEmpty ? 720 : 1080,
        'maxStreams': items.isEmpty ? 1 : 2,
        'maxDevices': 4,
        'downloadsAllowed': false,
      },
      'items': items,
    };

    testWidgets('a plan of Google Play: its state, what it gives, and where it is managed', (tester) async {
      final launched = <Object?>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('plugins.flutter.io/url_launcher'),
        (call) async {
          launched.add((call.arguments as Map<Object?, Object?>)['url']);
          return true;
        },
      );
      app = AppHarness(tester);
      signedIn();
      const manage = 'https://play.google.com/store/account/subscriptions?sku=standard';
      app.answers['GET /me/entitlements'] = overview([entitlement(manageUrl: manage)]);
      await app.start(size: const Size(390, 1200));
      await app.go('/premium');
      expect(find.text('Standard'), findsOneWidget);
      expect(find.text('Active'), findsOneWidget);
      expect(find.textContaining('Renews on'), findsOneWidget);
      for (final benefit in [
        'Every episode and film',
        'No ads',
        'New episodes before everyone',
        'Video up to 1080p',
        'Watch on 2 screens at a time',
      ]) {
        expect(find.text(benefit), findsOneWidget, reason: benefit);
      }
      sellsNothing();
      await tester.tap(find.text('Manage in Google Play'));
      await app.settle();
      expect(launched, [manage]);
      await app.stop();
    });

    testWidgets('a plan paid on the web is shown, without a way to its payment page', (tester) async {
      app = AppHarness(tester);
      signedIn();
      app.answers['GET /me/entitlements'] = overview([
        entitlement(state: 'GRACE', store: 'STRIPE', manageUrl: 'https://billing.example.test/portal'),
      ]);
      await app.start(size: const Size(390, 1200));
      await app.go('/premium');
      expect(find.text('Payment problem'), findsOneWidget);
      expect(find.textContaining("The last payment didn't go through."), findsOneWidget);
      expect(find.textContaining('Manage in'), findsNothing);
      sellsNothing();
      await app.stop();
    });

    testWidgets('without a plan it says Free', (tester) async {
      app = AppHarness(tester);
      signedIn();
      app.answers['GET /me/entitlements'] = overview([]);
      await app.start();
      await app.go('/premium');
      expect(find.text('Free'), findsOneWidget);
      expect(find.text('Free episodes'), findsOneWidget);
      sellsNothing();
      await app.stop();
    });
  });

  testWidgets('Unlocked lists each series, and how and until when each episode was opened', (tester) async {
    app = AppHarness(tester);
    signedIn();
    final until = DateTime.now().add(const Duration(hours: 40));
    app.answers.addAll({
      'GET /me/unlocks': {
        'items': [
          {'series': seriesRefJson, 'episodeCount': 2, 'lastUnlockedAt': at(const Duration(hours: -2))},
        ],
        'nextCursor': null,
      },
      'GET /me/unlocks/s1': {
        'items': [
          {
            'episode': {'id': 's1-e3', 'number': 3, 'title': null, 'durationMs': 120000, 'thumbnail': null},
            'source': 'COINS',
            'coinsSpent': 60,
            'unlockedAt': at(const Duration(days: -3)),
            'accessUntil': null,
          },
          {
            'episode': {'id': 's1-e4', 'number': 4, 'title': null, 'durationMs': 120000, 'thumbnail': null},
            'source': 'REWARDED_AD',
            'coinsSpent': 0,
            'unlockedAt': at(const Duration(hours: -2)),
            'accessUntil': encodeDateTime(until),
          },
        ],
        'nextCursor': null,
      },
    });
    await app.start(size: const Size(390, 1200));
    await app.go('/my-list/unlocked');
    expect(find.text('Night Shift'), findsOneWidget);
    expect(find.text('2 episodes unlocked'), findsOneWidget);
    expect(app.sent('GET /me/unlocks/s1'), isEmpty, reason: 'only when opened');

    await tester.tap(find.text('Show episodes'));
    await app.settle();
    expect(find.text('Ep 3'), findsOneWidget);
    expect(find.text('Coins'), findsOneWidget);
    expect(find.textContaining('Ad · until '), findsOneWidget);

    await tester.tap(find.text('Ep 3'));
    await app.settle();
    expect(app.location, '/series/night-shift/ep/3');
    await app.stop();
  });

  testWidgets('the profile of an account shows its coins and leads to the wallet and the plan', (
    tester,
  ) async {
    app = AppHarness(tester);
    signedIn();
    app.answers.addAll({
      'GET /wallet': walletJson(balance: 140),
      'GET /wallet/ledger': {'items': <Object?>[], 'nextCursor': null},
    });
    await app.start(size: const Size(390, 1200));
    await app.go('/profile');
    expect(find.text('140'), findsOneWidget);
    expect(find.text('Your plan'), findsOneWidget);
    sellsNothing();
    await tester.tap(find.text('Wallet'));
    await app.settle();
    expect(app.location, '/wallet');
    expect(find.text('No coin activity yet'), findsNothing, reason: 'the short list says it in one line');
    expect(find.text('Coins you buy, earn and spend show up here.'), findsOneWidget);
    await app.stop();
  });
}
