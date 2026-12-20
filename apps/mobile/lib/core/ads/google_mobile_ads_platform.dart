import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:google_mobile_ads/google_mobile_ads.dart';

import 'admob_rewarded_ads.dart';
import 'rewarded_ads.dart';

/// [AdMobPlatform] through the `google_mobile_ads` plugin and the `app/ad_config` channel of the app
/// (android/app/src/main/kotlin/.../MainActivity.kt, ios/Runner/AppDelegate.swift). Only the app uses it; tests use a fake.
final class GoogleMobileAdsPlatform implements AdMobPlatform {
  const GoogleMobileAdsPlatform();

  static const _config = MethodChannel('app/ad_config');

  @override
  Future<bool> appIdConfigured() async => await _config.invokeMethod<bool>('appIdConfigured') ?? false;

  @override
  Future<TcfValues> tcf() async {
    final values = await _config.invokeMapMethod<String, Object?>('tcf') ?? const {};
    return TcfValues(
      gdprApplies: switch (values['gdprApplies']) {
        final int value => value,
        _ => null,
      },
      purposeConsents: switch (values['purposeConsents']) {
        final String value => value,
        _ => null,
      },
    );
  }

  @override
  Future<UmpAnswer> gatherConsent() async {
    final updated = Completer<void>();
    ConsentInformation.instance.requestConsentInfoUpdate(
      ConsentRequestParameters(),
      updated.complete,
      (error) => updated.completeError(StateError('UMP ${error.errorCode}: ${error.message}')),
    );
    try {
      await updated.future;
      final shown = Completer<void>();
      await ConsentForm.loadAndShowConsentFormIfRequired((error) => shown.complete());
      await shown.future;
    } on Object {
      // An answer given earlier still holds when the form cannot be loaded now (Google's guidance).
    }
    return UmpAnswer(canRequestAds: await ConsentInformation.instance.canRequestAds());
  }

  @override
  Future<void> initialize() => MobileAds.instance.initialize();

  @override
  void loadRewarded({
    required String adUnitId,
    required bool nonPersonalized,
    required void Function(AdMobLoadedAd ad) onLoaded,
    required void Function(AdMobLoadError error) onFailed,
  }) {
    unawaited(
      RewardedAd.load(
        adUnitId: adUnitId,
        request: AdRequest(nonPersonalizedAds: nonPersonalized),
        rewardedAdLoadCallback: RewardedAdLoadCallback(
          onAdLoaded: (ad) => onLoaded(_LoadedRewardedAd(ad)),
          onAdFailedToLoad: (error) => onFailed(
            AdMobLoadError(code: error.code, reason: loadFailureOf(error.code, defaultTargetPlatform)),
          ),
        ),
      ),
    );
  }
}

/// The meaning of a load error code of the SDK. Android: AdRequest.ERROR_CODE_*; iOS: GADErrorCode.
@visibleForTesting
AdFailure loadFailureOf(int code, TargetPlatform platform) => switch ((platform, code)) {
  (TargetPlatform.android, 2) => AdFailure.network,
  (TargetPlatform.android, 3) => AdFailure.noFill,
  (TargetPlatform.iOS, 1) => AdFailure.noFill,
  (TargetPlatform.iOS, 2) => AdFailure.network,
  _ => AdFailure.error,
};

final class _LoadedRewardedAd implements AdMobLoadedAd {
  _LoadedRewardedAd(this._ad);

  final RewardedAd _ad;

  @override
  Future<void> setServerSideVerification({required String userId, required String customData}) =>
      _ad.setServerSideOptions(ServerSideVerificationOptions(userId: userId, customData: customData));

  @override
  Future<void> show(AdMobShowCallbacks callbacks) {
    _ad.fullScreenContentCallback = FullScreenContentCallback(
      onAdShowedFullScreenContent: (_) => callbacks.onShown(),
      onAdDismissedFullScreenContent: (_) => callbacks.onDismissed(),
      onAdFailedToShowFullScreenContent: (_, error) => callbacks.onFailedToShow(error.code),
    );
    return _ad.show(onUserEarnedReward: (_, _) => callbacks.onEarned());
  }

  @override
  Future<void> dispose() => _ad.dispose();
}
