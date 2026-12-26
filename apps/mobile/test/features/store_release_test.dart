import 'dart:convert';

import 'package:app_mobile/app/environment.dart';
import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/core/ads/rewarded_ads.dart';
import 'package:app_mobile/core/ads/tracking_consent.dart';
import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/core/auth/oauth_client.dart';
import 'package:app_mobile/core/billing/store_billing.dart';
import 'package:app_mobile/core/session/session_manager.dart';
import 'package:app_mobile/features/auth/oauth_buttons.dart';
import 'package:app_mobile/features/wallet/store_purchases.dart';
import 'package:app_mobile/generated/models.g.dart';
import 'package:app_mobile/ui/app_button.dart';
import 'package:app_mobile/ui/app_form.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/fake_ads.dart';
import '../support/fake_store.dart';
import '../support/money_json.dart';
import '../support/stub_server.dart' show accountSession;

/// Store readiness: sign-in with Google and Apple, deletion without a password, Apple's tracking question before an ad,
/// and store sales that stay off until the server allows them.
void main() {
  late AppHarness app;

  String at(Duration fromNow) => encodeDateTime(DateTime.now().add(fromNow));

  JsonMap authConfig({
    String google = 'AVAILABLE',
    String apple = 'AWAITING_CONFIGURATION',
    bool appleRevoked = true,
  }) => {
    ...authConfigJson(),
    'providers': [
      {'provider': 'google', 'status': google, 'clientId': google == 'AVAILABLE' ? 'web-client.apps' : null},
      {
        'provider': 'apple',
        'status': apple,
        'clientId': apple == 'AVAILABLE' ? 'com.example.app' : null,
        'tokenRevokedOnDeletion': appleRevoked,
      },
    ],
  };

  JsonMap overview() => {
    'isActive': false,
    'accessUntil': null,
    'tier': 'FREE',
    'benefits': {
      'contentAccess': 'FREE_ONLY',
      'adExperience': 'FULL_ADS',
      'earlyAccess': false,
      'maxQualityHeight': 720,
      'maxStreams': 1,
      'maxDevices': 4,
      'downloadsAllowed': false,
    },
    'items': <Object?>[],
  };

  JsonMap coinPacks({String availability = 'AVAILABLE', bool binding = true}) => {
    'availability': availability,
    'accountBinding': binding ? {'store': 'GOOGLE', 'obfuscatedAccountId': 'acct-hash-1'} : null,
    'paymentOptions': <Object?>[],
    'withdrawalText': null,
    'items': [
      {
        'id': 'pack-100',
        'coins': 100,
        'bonusCoins': 10,
        'isFirstPurchaseOffer': false,
        'offer': {'store': 'GOOGLE', 'storeProductId': 'coins_100', 'basePlanId': null, 'offerId': null},
      },
    ],
  };

  group('sign-in with Google and Apple', () {
    test(
      'only providers the server has AVAILABLE and the build supports; on iOS Google only together with Apple',
      () {
        final config = AuthConfig.decode(authConfig());
        final google = FakeOAuthClient(supported: {OAuthProviderParam.google, OAuthProviderParam.apple});
        expect(offeredProviders(config, google, isIos: false).map((p) => p.provider), [
          OAuthProviderParam.google,
        ]);
        expect(
          offeredProviders(config, google, isIos: true),
          isEmpty,
          reason: 'App Review 4.8: no Google sign-in on iOS while Sign in with Apple waits for configuration',
        );
        final both = AuthConfig.decode(authConfig(apple: 'AVAILABLE'));
        expect(offeredProviders(both, google, isIos: true).map((p) => p.provider), [
          OAuthProviderParam.apple,
          OAuthProviderParam.google,
        ]);
        final notRevoked = AuthConfig.decode(authConfig(apple: 'AVAILABLE', appleRevoked: false));
        expect(
          offeredProviders(notRevoked, google, isIos: true),
          isEmpty,
          reason:
              'App Review 5.1.1(v): no new Apple sign-in while the server cannot revoke the Apple token at deletion',
        );
        expect(
          offeredProviders(
            notRevoked,
            google,
            isIos: true,
            pairAppleWithGoogle: false,
          ).map((p) => p.provider),
          [OAuthProviderParam.apple, OAuthProviderParam.google],
          reason: 'confirming an existing Apple account before its deletion still works',
        );
        expect(
          offeredProviders(AuthConfig.decode(authConfigJson()), google, isIos: false),
          isEmpty,
          reason: 'awaiting configuration: no button',
        );
        expect(
          offeredProviders(config, FakeOAuthClient(supported: {}), isIos: false),
          isEmpty,
          reason: 'not built into this version',
        );
      },
    );

    testWidgets('no button while the server waits for configuration', (tester) async {
      app = AppHarness(tester);
      app.answers.addAll({
        'GET /feed': feedPageJson([]),
        'GET /auth/config': authConfig(google: 'AWAITING_CONFIGURATION'),
      });
      await app.start(overrides: [oauthClientProvider.overrideWithValue(FakeOAuthClient())]);
      await app.go('/login');
      expect(find.text('Continue with Google'), findsNothing);
      expect(find.text('Email'), findsOneWidget, reason: 'the e-mail form is the way in');
      await app.stop();
    });

    testWidgets('a first sign-in with Google asks for the birth month and documents, then signs in', (
      tester,
    ) async {
      final google = FakeOAuthClient();
      app = AppHarness(tester);
      app.answers.addAll({
        'GET /feed': feedPageJson([]),
        'GET /auth/config': authConfig(),
        'POST /auth/oauth/google': {
          'status': 'PROFILE_REQUIRED',
          'ticket': 'ticket-1',
          'expiresAt': at(const Duration(minutes: 10)),
          'suggestedDisplayName': 'Mira',
        },
        'POST /auth/oauth-registration': {'status': 'AUTHENTICATED', 'session': accountSession()},
        'GET /me': meJson(),
        'GET /me/guest-merge/preview': {'offer': null},
      });
      await app.start(
        size: const Size(390, 1400),
        overrides: [oauthClientProvider.overrideWithValue(google)],
      );
      await app.go('/login');
      await tester.tap(find.text('Continue with Google'));
      await app.settle();

      expect(
        google.asked.single.serverClientId,
        'web-client.apps',
        reason: 'the audience the server accepts',
      );
      final sent = jsonDecode(app.sent('POST /auth/oauth/google').single.body) as Map<String, Object?>;
      expect(sent, {'idToken': 'id-token-google', 'nonce': 'nonce-of-the-test'});
      expect(find.text('Name in your profile'), findsOneWidget);
      expect(app.sent('POST /auth/oauth-registration'), isEmpty);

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
      await tester.tap(find.text('I accept the Terms of Use'));
      await tester.tap(find.text('I accept the Privacy Policy'));
      await app.settle();
      await tester.tap(find.widgetWithText(AppButton, 'Create a free account'));
      await app.settle();

      final profile =
          jsonDecode(app.sent('POST /auth/oauth-registration').single.body) as Map<String, Object?>;
      expect(profile['ticket'], 'ticket-1');
      expect(profile['displayName'], 'Mira');
      expect(profile['birthMonth'], '$year-03');
      expect(profile['acceptedDocuments'], hasLength(2));
      expect(app.scope.read(sessionProvider), isA<SessionAccount>());
      await app.stop();
    });

    testWidgets('a failing provider says so and keeps the e-mail form', (tester) async {
      app = AppHarness(tester);
      app.answers.addAll({'GET /feed': feedPageJson([]), 'GET /auth/config': authConfig()});
      await app.start(
        overrides: [
          oauthClientProvider.overrideWithValue(FakeOAuthClient(failure: OAuthFailure.notConfigured)),
        ],
      );
      await app.go('/login');
      await tester.tap(find.text('Continue with Google'));
      await app.settle();
      expect(
        find.text('This way of signing in is not set up in this version of the app yet. Use your e-mail.'),
        findsOneWidget,
      );
      expect(app.sent('POST /auth/oauth/google'), isEmpty);
      await app.stop();
    });
  });

  group('deleting an account', () {
    void serve({required bool hasPassword}) {
      app
        ..storeAccount()
        ..answers.addAll({
          'GET /feed': feedPageJson([]),
          'GET /me': meJson(),
          'GET /auth/config': authConfig(),
          'GET /me/security': {
            'hasPassword': hasPassword,
            'passwordChangedAt': null,
            'linkedAccounts': [
              {'provider': 'google', 'email': 'mira@example.com', 'linkedAt': at(const Duration(days: -30))},
            ],
            'mfa': {'enabled': false, 'enrolledAt': null, 'recoveryCodesLeft': 0, 'canDisable': true},
          },
          'POST /auth/reauth': {'validUntil': at(const Duration(minutes: 5))},
          'POST /me/deletion': {'deletionScheduledFor': at(const Duration(days: 30))},
          'POST /auth/logout': 204,
        });
    }

    testWidgets('an account without a password confirms with Google, then the deletion is planned', (
      tester,
    ) async {
      final google = FakeOAuthClient();
      app = AppHarness(tester);
      serve(hasPassword: false);
      await app.start(
        size: const Size(390, 1400),
        overrides: [oauthClientProvider.overrideWithValue(google)],
      );
      await app.go('/settings/delete-account');
      expect(find.text('Password'), findsNothing, reason: 'there is no password to ask for');
      expect(find.textContaining('does not cancel a subscription bought in Google Play'), findsOneWidget);
      expect(find.text('Manage subscriptions'), findsOneWidget);

      await tester.tap(find.text('Continue with Google'));
      await app.settle();
      expect(google.asked, isEmpty, reason: 'nothing happens before "I understand"');

      await tester.tap(find.text('I understand that this deletes my account'));
      await app.settle();
      await tester.tap(find.text('Continue with Google'));
      await app.settle();

      final reauth = jsonDecode(app.sent('POST /auth/reauth').single.body) as Map<String, Object?>;
      expect(reauth['method'], 'OAUTH');
      expect(reauth['provider'], 'google');
      expect((reauth['credential']! as Map)['idToken'], 'id-token-google');
      expect(app.sent('POST /me/deletion'), hasLength(1));
      expect(app.location, '/profile');
      await app.stop();
    });

    testWidgets(
      'while the account cannot be read: no password guess, a retry, and the website stays reachable',
      (tester) async {
        app = AppHarness(tester);
        serve(hasPassword: false);
        final security = app.answers.remove('GET /me/security');
        app.answers['GET /me/security'] = 503;
        await app.start(
          size: const Size(390, 1400),
          overrides: [
            oauthClientProvider.overrideWithValue(FakeOAuthClient()),
            environmentProvider.overrideWithValue(
              Environment(
                flavor: AppFlavor.dev,
                apiBaseUrl: Uri.parse('http://localhost:4000'),
                webBaseUrl: Uri.parse('https://dastovia.test'),
              ),
            ),
          ],
        );
        await app.go('/settings/delete-account');
        expect(
          find.text('Password'),
          findsNothing,
          reason: 'an account without a password could not fill it in',
        );
        expect(find.text('Delete my account'), findsNothing);
        expect(find.text('Delete on the website instead'), findsOneWidget);
        expect(find.text('Try again'), findsOneWidget);

        app.answers['GET /me/security'] = security!;
        await tester.tap(find.text('Try again'));
        await app.settle();
        expect(find.text('Continue with Google'), findsOneWidget);
        expect(find.text('Delete on the website instead'), findsOneWidget);
        await app.stop();
      },
    );

    testWidgets('an account with a password keeps the password form', (tester) async {
      app = AppHarness(tester);
      serve(hasPassword: true);
      await app.start(
        size: const Size(390, 1400),
        overrides: [oauthClientProvider.overrideWithValue(FakeOAuthClient())],
      );
      await app.go('/settings/delete-account');
      expect(find.text('Password'), findsOneWidget);
      expect(find.text('Continue with Google'), findsNothing);
      await app.stop();
    });
  });

  group("Apple's tracking question before an ad", () {
    test('a "no" to tracking makes the ad non-personalised; the unlock still runs', () async {
      final ads = FakeRewardedAds(answer: AdConsent.personalized);
      final denied = FakeTracking(TrackingPermission.denied);
      final wrapped = TrackingAwareRewardedAds(ads, denied);
      expect(wrapped.isTest, isTrue, reason: 'the flag of the fake goes through');
      expect(await wrapped.consent(consentRequired: true), AdConsent.nonPersonalized);
      expect((ads.consentForms, denied.asked), (1, 1), reason: 'the consent form first, then ATT');
      expect(wrapped.show(_request), emitsInOrder(FakeRewardedAds.watched));
    });

    test('tracking allowed keeps personal ads; a refused consent form never shows the ATT dialog', () async {
      final allowed = FakeTracking(TrackingPermission.allowed);
      expect(
        await TrackingAwareRewardedAds(
          FakeRewardedAds(answer: AdConsent.personalized),
          allowed,
        ).consent(consentRequired: true),
        AdConsent.personalized,
      );
      final refused = FakeTracking(TrackingPermission.allowed);
      final ads = FakeRewardedAds(answer: AdConsent.nonPersonalized);
      expect(
        await TrackingAwareRewardedAds(ads, refused).consent(consentRequired: true),
        AdConsent.nonPersonalized,
      );
      expect(refused.asked, 0);
      final unavailable = FakeRewardedAds(answer: AdConsent.unavailable);
      expect(
        await TrackingAwareRewardedAds(unavailable, refused).consent(consentRequired: true),
        AdConsent.unavailable,
      );
    });

    test('where no consent form applies the tracking question still comes before a personal ad', () async {
      final denied = FakeTracking(TrackingPermission.denied);
      final ads = FakeRewardedAds(answer: AdConsent.notNeeded);
      expect(
        await TrackingAwareRewardedAds(ads, denied).consent(consentRequired: false),
        AdConsent.nonPersonalized,
      );
      expect(denied.asked, 1);
      final allowed = FakeTracking(TrackingPermission.allowed);
      expect(
        await TrackingAwareRewardedAds(ads, allowed).consent(consentRequired: false),
        AdConsent.notNeeded,
      );
    });

    test('outside iOS there is no tracking question', () async {
      expect(
        await const AppTrackingConsent(platform: TargetPlatform.android).request(),
        TrackingPermission.notApplicable,
      );
    });
  });

  group('store sales', () {
    void signedIn() {
      app
        ..storeAccount()
        ..answers.addAll({
          'GET /me': meJson(),
          'GET /feed': feedPageJson([]),
          'GET /wallet': walletJson(),
          'GET /wallet/ledger': {'items': <Object?>[], 'nextCursor': null},
          'GET /me/entitlements': overview(),
        });
    }

    void noPurchaseButton() {
      for (final text in ['Buy coins', 'Restore purchases', 'Get coins', 'Subscribe']) {
        expect(find.textContaining(text), findsNothing, reason: text);
      }
    }

    test('the server decides: no sale unless AVAILABLE, with the binding and ids of this store', () {
      ProductCoinPackList list(JsonMap json) => ProductCoinPackList.decode(json);
      expect(
        storeOffers(list(coinPacks(availability: 'AWAITING_CONFIGURATION')), StorePlatform.google),
        isNull,
      );
      expect(storeOffers(list(coinPacks(binding: false)), StorePlatform.google), isNull);
      expect(
        storeOffers(list(coinPacks()), StorePlatform.apple),
        isNull,
        reason: 'Google ids are not for iOS',
      );
      final offer = storeOffers(list(coinPacks()), StorePlatform.google)!;
      expect(offer.accountToken, 'acct-hash-1');
      expect(offer.offers.single.storeProductId, 'coins_100');
    });

    for (final (name, answer) in [
      ('awaiting configuration', coinPacks(availability: 'AWAITING_CONFIGURATION', binding: false)),
      ('refused', (503, 'INTEGRATION_AWAITING_CONFIGURATION')),
    ]) {
      testWidgets('sales off ($name): the wallet stays read-only and the store is never asked', (
        tester,
      ) async {
        final store = FakeStoreBilling(prices: {'coins_100': r'$0.99'});
        app = AppHarness(tester);
        signedIn();
        app.answers['GET /store/coin-packs'] = answer;
        await app.start(
          size: const Size(390, 1200),
          overrides: [storeBillingProvider.overrideWithValue(store)],
        );
        await app.go('/wallet');
        expect(find.text("Coins open episodes. They can't be exchanged for money."), findsOneWidget);
        noPurchaseButton();
        expect(find.textContaining(r'$'), findsNothing, reason: 'no price at all');
        expect(store.queries, 0);
        await app.go('/premium');
        noPurchaseButton();
        await app.stop();
      });
    }

    testWidgets('a purchase is completed in the store only after the server credited it', (tester) async {
      final store = FakeStoreBilling(prices: {'coins_100': r'$0.99'});
      app = AppHarness(tester);
      signedIn();
      var serverAnswer = <String, Object?>{};
      app.answers.addAll({
        'GET /store/coin-packs': coinPacks(),
        'POST /payments/google/purchases': (http.Request _) =>
            serverAnswer.isEmpty ? (503, 'SERVICE_UNAVAILABLE') : serverAnswer,
      });
      await app.start(
        size: const Size(390, 1200),
        overrides: [storeBillingProvider.overrideWithValue(store)],
      );
      await app.go('/wallet');
      expect(find.text('Buy coins'), findsOneWidget);
      expect(find.text(r'$0.99'), findsOneWidget, reason: 'the price text of the store');

      await tester.tap(find.text(r'$0.99'));
      await app.settle();
      expect(store.bought.single, (productId: 'coins_100', accountToken: 'acct-hash-1'));

      const paid = StoreTransaction(
        productId: 'coins_100',
        id: 'GPA.1',
        status: StoreTransactionStatus.purchased,
        serverData: 'purchase-token-1',
        needsCompletion: true,
      );
      store.emit(paid);
      await app.settle();
      expect(app.sent('POST /payments/google/purchases'), hasLength(1));
      expect(store.completed, isEmpty, reason: 'the server did not confirm: the store keeps the purchase');
      expect(find.textContaining('could not be confirmed yet'), findsOneWidget);
      await tester.pump(const Duration(seconds: 5));
      await app.settle();

      serverAnswer = {
        'status': 'COMPLETED',
        'payment': null,
        'wallet': walletJson(balance: 200),
        'premium': overview(),
      };
      store.emit(paid);
      await app.settle();
      final sent = app.sent('POST /payments/google/purchases').toList();
      expect(jsonDecode(sent.last.body), {
        'storeProductId': 'coins_100',
        'purchaseToken': 'purchase-token-1',
      });
      expect(
        sent.last.headers['idempotency-key'] ?? sent.last.headers['Idempotency-Key'],
        sent.first.headers['idempotency-key'] ?? sent.first.headers['Idempotency-Key'],
        reason: 'the same transaction is the same request',
      );
      expect(store.completed.single.id, 'GPA.1');
      expect(find.text('Coins added to your wallet.'), findsOneWidget);

      await tester.tap(find.text('Restore purchases'));
      await app.settle();
      expect(store.restores, 1);
      await app.stop();
    });
  });
}

const _request = RewardedAdRequest(adUnitId: 'unit', userId: 'u', customData: 'c', nonPersonalized: true);
