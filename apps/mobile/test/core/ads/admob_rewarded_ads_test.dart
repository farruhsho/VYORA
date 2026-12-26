import 'dart:async';
import 'dart:io';

import 'package:app_mobile/core/ads/admob_rewarded_ads.dart';
import 'package:app_mobile/core/ads/google_mobile_ads_platform.dart';
import 'package:app_mobile/core/ads/rewarded_ads.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/fake_admob_platform.dart';

const _request = RewardedAdRequest(
  adUnitId: 'ca-app-pub-3940256099942544/5224354917',
  userId: 'ssv-user-1',
  customData: 'ad-session-1',
  nonPersonalized: false,
);

String _describe(AdEvent event) => switch (event) {
  AdShown() => 'shown',
  AdEarned() => 'earned',
  AdClosed() => 'closed',
  AdFailed(:final reason, :final code) => 'failed ${reason.name} $code',
};

void main() {
  late FakeAdMobPlatform platform;
  late AdMobRewardedAds ads;
  setUp(() {
    platform = FakeAdMobPlatform();
    ads = AdMobRewardedAds(platform, platform: TargetPlatform.android);
  });

  /// Collects the events of [stream] and whether it ended.
  (List<String>, bool Function()) listen(Stream<AdEvent> stream) {
    final events = <String>[];
    var done = false;
    stream.listen((event) => events.add(_describe(event)), onDone: () => done = true);
    return (events, () => done);
  }

  group('status', () {
    test('ready only with an AdMob app id in the build', () async {
      expect(await ads.status(), AdSdkStatus.ready);
      expect(ads.isTest, isFalse);
      platform.configured = false;
      expect(
        await AdMobRewardedAds(platform, platform: TargetPlatform.android).status(),
        AdSdkStatus.awaitingConfiguration,
      );
    });

    test('a build without the native channel, or another system, waits for configuration', () async {
      platform.configError = StateError('MissingPluginException');
      expect(await ads.status(), AdSdkStatus.awaitingConfiguration);
      expect(
        await AdMobRewardedAds(FakeAdMobPlatform(), platform: TargetPlatform.windows).status(),
        AdSdkStatus.awaitingConfiguration,
      );
    });

    test('without an app id it asks the SDK for nothing: no form, no start, no ad', () async {
      platform.configured = false;
      expect(await ads.consent(consentRequired: true), AdConsent.unavailable);
      final (events, isDone) = listen(ads.show(_request));
      await pumpEventQueue();
      expect(events, ['failed error AWAITING_CONFIGURATION']);
      expect(isDone(), isTrue);
      expect(platform.initializations, 0);
      expect(platform.loads, isEmpty);
    });
  });

  group('consent (UMP and IAB TCF)', () {
    test(
      'no form applies here: personal ads, and no answer to report; the SDK starts once, after the form',
      () async {
        expect(await ads.consent(consentRequired: false), AdConsent.notNeeded, reason: 'nothing stored');
        platform.tcfValues = const TcfValues(gdprApplies: 0, purposeConsents: '0');
        expect(await ads.consent(consentRequired: false), AdConsent.notNeeded);
        expect(platform.initializations, 1);
      },
    );

    test('all purposes given in the form: personalised', () async {
      platform.tcfValues = const TcfValues(gdprApplies: 1, purposeConsents: '1111111111');
      expect(await ads.consent(consentRequired: true), AdConsent.personalized);
      expect(await ads.consent(consentRequired: false), AdConsent.personalized);
    });

    test('personal ads refused in the form: non-personalised, still an ad', () async {
      platform.tcfValues = const TcfValues(gdprApplies: 1, purposeConsents: '1100000000');
      expect(await ads.consent(consentRequired: true), AdConsent.nonPersonalized);
      platform.tcfValues = const TcfValues(gdprApplies: 1);
      expect(
        await ads.consent(consentRequired: false),
        AdConsent.nonPersonalized,
        reason: 'the GDPR applies and no answer is stored',
      );
    });

    test('the server says a form is required and none was answered: never personalised', () async {
      // No GDPR message set up in the AdMob console, or the channel returned nothing: nothing stored is no consent.
      expect(await ads.consent(consentRequired: true), AdConsent.nonPersonalized);
      platform.tcfValues = const TcfValues(gdprApplies: 0, purposeConsents: '1111111111');
      expect(await ads.consent(consentRequired: true), AdConsent.nonPersonalized);
      platform.tcfValues = const TcfValues(purposeConsents: '1111111111');
      expect(await ads.consent(consentRequired: true), AdConsent.nonPersonalized);
    });

    test('a form that cannot be answered, or a failing SDK, allows no ad', () async {
      platform.ump = const UmpAnswer(canRequestAds: false);
      expect(await ads.consent(consentRequired: false), AdConsent.unavailable);
      expect(platform.initializations, 0);
      platform
        ..ump = const UmpAnswer(canRequestAds: true)
        ..umpError = StateError('UMP 2');
      expect(await ads.consent(consentRequired: false), AdConsent.unavailable);
      platform
        ..umpError = null
        ..initError = StateError('init');
      expect(await ads.consent(consentRequired: false), AdConsent.unavailable);
      platform.initError = null;
      expect(
        await ads.consent(consentRequired: false),
        AdConsent.notNeeded,
        reason: 'a failed start is tried again',
      );
    });
  });

  group('one rewarded ad', () {
    test(
      'loads the unit of the request with the values of the server-side verification, then plays it',
      () async {
        final (events, isDone) = listen(ads.show(_request));
        await pumpEventQueue();
        expect(platform.loads.single, (unit: _request.adUnitId, nonPersonalized: false));
        final ad = FakeAdMobAd();
        platform.loaded(ad);
        await pumpEventQueue();
        expect(ad.ssv, (
          userId: 'ssv-user-1',
          customData: 'ad-session-1',
        ), reason: 'admob-ssv.handler.ts reads them');
        ad.callbacks!
          ..onShown()
          ..onEarned()
          ..onDismissed();
        await pumpEventQueue();
        expect(events, ['shown', 'earned', 'closed']);
        expect((isDone(), ad.disposed), (true, true));
      },
    );

    test('asks for a non-personalised ad when the request says so', () async {
      listen(
        ads.show(
          const RewardedAdRequest(adUnitId: 'unit', userId: 'u', customData: 'c', nonPersonalized: true),
        ),
      );
      await pumpEventQueue();
      expect(platform.loads.single.nonPersonalized, isTrue);
    });

    test('closed before the end: closed without earned', () async {
      final (events, _) = listen(ads.show(_request));
      await pumpEventQueue();
      final ad = FakeAdMobAd();
      platform.loaded(ad);
      await pumpEventQueue();
      ad.callbacks!
        ..onShown()
        ..onDismissed();
      await pumpEventQueue();
      expect(events, ['shown', 'closed']);
    });

    test('load errors keep the code of the network', () async {
      final (events, isDone) = listen(ads.show(_request));
      await pumpEventQueue();
      platform.failed(const AdMobLoadError(code: 3, reason: AdFailure.noFill));
      await pumpEventQueue();
      expect(events, ['failed noFill ADMOB_LOAD_3']);
      expect(isDone(), isTrue);
    });

    test('an ad that cannot be shown, or a throwing plugin, fails and is let go', () async {
      var (events, _) = listen(ads.show(_request));
      await pumpEventQueue();
      final ad = FakeAdMobAd();
      platform.loaded(ad);
      await pumpEventQueue();
      ad.callbacks!.onFailedToShow(1);
      await pumpEventQueue();
      expect(events, ['failed error ADMOB_SHOW_1']);
      expect(ad.disposed, isTrue);

      (events, _) = listen(ads.show(_request));
      await pumpEventQueue();
      final broken = FakeAdMobAd()..showError = StateError('plugin');
      platform.loaded(broken);
      await pumpEventQueue();
      expect(events, ['failed error ADMOB_SHOW_EXCEPTION']);
      expect(broken.disposed, isTrue);
    });

    test('a cancel while it loads ends the stream without an event and lets the late ad go unseen', () async {
      final (events, isDone) = listen(ads.show(_request));
      await pumpEventQueue();
      await ads.cancel();
      await pumpEventQueue();
      expect(events, isEmpty);
      expect(isDone(), isTrue);
      final late = FakeAdMobAd();
      platform.loaded(late);
      await pumpEventQueue();
      expect((late.callbacks, late.ssv, late.disposed), (null, null, true));
    });

    test('a cancel once the ad is on the screen leaves it to the person', () async {
      final (events, isDone) = listen(ads.show(_request));
      await pumpEventQueue();
      final ad = FakeAdMobAd();
      platform.loaded(ad);
      await pumpEventQueue();
      ad.callbacks!.onShown();
      await ads.cancel();
      ad.callbacks!
        ..onEarned()
        ..onDismissed();
      await pumpEventQueue();
      expect(events, ['shown', 'earned', 'closed']);
      expect(isDone(), isTrue);
    });

    test('a failed start of the SDK is an ad error', () async {
      platform.initError = StateError('init');
      final (events, _) = listen(ads.show(_request));
      await pumpEventQueue();
      expect(events, ['failed error ADMOB_INIT_FAILED']);
      expect(platform.loads, isEmpty);
    });
  });

  test('load error codes of each system', () {
    expect(loadFailureOf(3, TargetPlatform.android), AdFailure.noFill);
    expect(loadFailureOf(2, TargetPlatform.android), AdFailure.network);
    expect(loadFailureOf(0, TargetPlatform.android), AdFailure.error);
    expect(loadFailureOf(1, TargetPlatform.iOS), AdFailure.noFill);
    expect(loadFailureOf(2, TargetPlatform.iOS), AdFailure.network);
    expect(loadFailureOf(9, TargetPlatform.iOS), AdFailure.error);
  });

  group('native configuration', () {
    const sample = 'ca-app-pub-3940256099942544~3347511713';
    String read(String path) => File(path).readAsStringSync();

    test("Android: Google's sample app id only in debug and profile; release takes ADMOB_APP_ID", () {
      for (final type in ['debug', 'profile']) {
        expect(read('android/app/src/$type/AndroidManifest.xml'), contains(sample), reason: type);
      }
      final main = read('android/app/src/main/AndroidManifest.xml');
      expect(main, contains(r'android:value="${admobAppId}"'));
      expect(main, isNot(contains(sample)));
      final gradle = read('android/app/build.gradle.kts');
      expect(gradle, contains('ADMOB_APP_ID'));
      expect(gradle, contains('src/noAdmob/AndroidManifest.xml'));
      expect(read('android/app/src/noAdmob/AndroidManifest.xml'), contains('tools:node="remove"'));
    });

    test("iOS: GADApplicationIdentifier from the build settings, Google's SKAdNetwork id", () {
      final plist = read('ios/Runner/Info.plist');
      expect(plist, contains('<key>GADApplicationIdentifier</key>\n\t<string>\$(ADMOB_APP_ID)</string>'));
      expect(plist, contains('cstr6suwn9.skadnetwork'));
      expect(read('ios/Flutter/Debug.xcconfig'), contains(sample));
      expect(read('ios/Flutter/Release.xcconfig'), isNot(contains(sample)));
    });
  });
}
