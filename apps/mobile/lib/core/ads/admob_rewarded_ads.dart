import 'dart:async';

import 'package:flutter/foundation.dart';

import 'rewarded_ads.dart';

/// The answer of the consent form of the network (Google UMP).
@immutable
final class UmpAnswer {
  const UmpAnswer({required this.canRequestAds});

  /// False while the form is unanswered or could not be shown: no ad may be requested.
  final bool canRequestAds;
}

/// The IAB TCF v2 values that the consent form stored on the phone. Null fields were not stored.
@immutable
final class TcfValues {
  const TcfValues({this.gdprApplies, this.purposeConsents});

  /// 1 where the GDPR applies to this person, 0 where it does not.
  final int? gdprApplies;

  /// One `0` or `1` per TCF purpose, purpose 1 first.
  final String? purposeConsents;

  /// Whether the consent form stored an answer for a person to whom the GDPR applies.
  bool get hasFormAnswer => gdprApplies == 1;

  /// Personalised ads need purposes 1 (store on the device), 3 (create a personalised profile) and 4 (use it). Only an
  /// answer stored for a person to whom the GDPR applies counts; nothing stored is no consent.
  bool get grantsPersonalizedAds {
    final consents = purposeConsents;
    if (gdprApplies != 1 || consents == null) return false;
    bool given(int purpose) => consents.length >= purpose && consents[purpose - 1] == '1';
    return given(1) && given(3) && given(4);
  }
}

/// How a rewarded ad did not load: the code of the network and whether it was a missing fill or the connection.
@immutable
final class AdMobLoadError {
  const AdMobLoadError({required this.code, required this.reason});

  final int code;
  final AdFailure reason;
}

/// What one loaded rewarded ad says once [AdMobLoadedAd.show] runs.
@immutable
final class AdMobShowCallbacks {
  const AdMobShowCallbacks({
    required this.onShown,
    required this.onEarned,
    required this.onDismissed,
    required this.onFailedToShow,
  });

  final VoidCallback onShown;
  final VoidCallback onEarned;
  final VoidCallback onDismissed;
  final void Function(int code) onFailedToShow;
}

/// One rewarded ad that the network loaded.
abstract interface class AdMobLoadedAd {
  /// The values the network signs into its server-side verification callback (BR-503).
  Future<void> setServerSideVerification({required String userId, required String customData});

  Future<void> show(AdMobShowCallbacks callbacks);

  Future<void> dispose();
}

/// The parts of the AdMob plugin and of the phone that [AdMobRewardedAds] uses: [GoogleMobileAdsPlatform] in the app, a fake
/// in the tests, which never shows a real ad.
abstract interface class AdMobPlatform {
  /// Whether this build carries an AdMob app id. A release build made without one has none (android/app/build.gradle.kts,
  /// ios/Flutter/Release.xcconfig).
  Future<bool> appIdConfigured();

  /// Asks the network whether a consent form is needed here and shows it if so.
  Future<UmpAnswer> gatherConsent();

  Future<TcfValues> tcf();

  /// Starts the SDK. Called once, after the consent form (Google's order).
  Future<void> initialize();

  /// Loads one rewarded ad; exactly one of the two callbacks is called.
  void loadRewarded({
    required String adUnitId,
    required bool nonPersonalized,
    required void Function(AdMobLoadedAd ad) onLoaded,
    required void Function(AdMobLoadError error) onFailed,
  });
}

/// AdMob, the first network of the apps (BR-520, ARCHITECTURE 23), through `google_mobile_ads`.
///
/// Without an AdMob app id in the build it answers [AdSdkStatus.awaitingConfiguration] and asks the SDK for nothing: the
/// server then lists no ad offer either, and the app shows none. The ad unit comes from the server for each ad session; the
/// controller asks only for Google's test units outside release builds. Nothing here says that an ad was watched: only the
/// server-side verification callback of the network opens an episode (BR-506).
final class AdMobRewardedAds implements RewardedAds {
  AdMobRewardedAds(this._platform, {TargetPlatform? platform}) : _os = platform;

  final AdMobPlatform _platform;
  final TargetPlatform? _os;

  Future<AdSdkStatus>? _status;
  Future<void>? _started;

  /// The ad that loads or plays now; a new [show] ends an older one.
  _Attempt? _current;

  @override
  bool get isTest => false;

  bool get _isMobile =>
      !kIsWeb &&
      switch (_os ?? defaultTargetPlatform) {
        TargetPlatform.android || TargetPlatform.iOS => true,
        _ => false,
      };

  @override
  Future<AdSdkStatus> status() => _status ??= _readStatus();

  Future<AdSdkStatus> _readStatus() async {
    if (!_isMobile) return AdSdkStatus.awaitingConfiguration;
    try {
      return await _platform.appIdConfigured() ? AdSdkStatus.ready : AdSdkStatus.awaitingConfiguration;
    } on Object {
      // No channel: a build without the native part, or a test.
      return AdSdkStatus.awaitingConfiguration;
    }
  }

  @override
  Future<AdConsent> consent({required bool consentRequired}) async {
    if (await status() != AdSdkStatus.ready) return AdConsent.unavailable;
    try {
      final answer = await _platform.gatherConsent();
      if (!answer.canRequestAds) return AdConsent.unavailable;
      await _start();
      final tcf = await _platform.tcf();
      // A form answered here: what it says.
      if (tcf.hasFormAnswer) {
        return tcf.grantsPersonalizedAds ? AdConsent.personalized : AdConsent.nonPersonalized;
      }
      // The server says the law asks for a form, and none was answered (no GDPR message set up in the AdMob console yet,
      // or nothing stored): no consent, so a non-personalised ad.
      if (consentRequired) return AdConsent.nonPersonalized;
      return AdConsent.notNeeded;
    } on Object {
      return AdConsent.unavailable;
    }
  }

  Future<void> _start() {
    final started = _started ??= _platform.initialize();
    // A start that failed is tried again by the next ad.
    return started.catchError((Object error) {
      _started = null;
      throw error;
    });
  }

  @override
  Stream<AdEvent> show(RewardedAdRequest request) {
    _current?.end();
    final attempt = _current = _Attempt();
    unawaited(_load(attempt, request));
    return attempt.events.stream;
  }

  Future<void> _load(_Attempt attempt, RewardedAdRequest request) async {
    try {
      if (await status() != AdSdkStatus.ready) {
        return attempt.fail(const AdFailed(AdFailure.error, code: 'AWAITING_CONFIGURATION'));
      }
      await _start();
    } on Object {
      return attempt.fail(const AdFailed(AdFailure.error, code: 'ADMOB_INIT_FAILED'));
    }
    if (attempt.isOver) return;
    try {
      _platform.loadRewarded(
        adUnitId: request.adUnitId,
        nonPersonalized: request.nonPersonalized,
        onLoaded: (ad) => unawaited(_play(attempt, ad, request)),
        onFailed: (error) => attempt.fail(AdFailed(error.reason, code: 'ADMOB_LOAD_${error.code}')),
      );
    } on Object {
      attempt.fail(const AdFailed(AdFailure.error, code: 'ADMOB_LOAD_EXCEPTION'));
    }
  }

  Future<void> _play(_Attempt attempt, AdMobLoadedAd ad, RewardedAdRequest request) async {
    attempt.ad = ad;
    if (attempt.isOver) return attempt.release();
    try {
      await ad.setServerSideVerification(userId: request.userId, customData: request.customData);
      if (attempt.isOver) return attempt.release();
      // From here the ad is the network's: a cancel no longer takes it away.
      attempt.isShowing = true;
      await ad.show(
        AdMobShowCallbacks(
          onShown: () => attempt.add(const AdShown()),
          onEarned: () => attempt.add(const AdEarned()),
          onDismissed: () => attempt.finish(const AdClosed()),
          onFailedToShow: (code) => attempt.finish(AdFailed(AdFailure.error, code: 'ADMOB_SHOW_$code')),
        ),
      );
    } on Object {
      attempt.finish(const AdFailed(AdFailure.error, code: 'ADMOB_SHOW_EXCEPTION'));
    }
  }

  @override
  Future<void> cancel() async {
    final attempt = _current;
    // An ad on the screen is the network's: the person closes it.
    if (attempt == null || attempt.isShowing) return;
    attempt.end();
  }
}

/// One ad from load to close.
final class _Attempt {
  final events = StreamController<AdEvent>();
  AdMobLoadedAd? ad;
  bool isShowing = false;
  bool get isOver => events.isClosed;

  void add(AdEvent event) {
    if (!isOver) events.add(event);
  }

  /// Ends with [event] before the ad was on the screen.
  void fail(AdFailed event) => finish(event);

  /// The last event; the ad is let go.
  void finish(AdEvent event) {
    add(event);
    end();
  }

  /// Ends the stream without an event.
  void end() {
    if (!isOver) unawaited(events.close());
    release();
  }

  void release() {
    final loaded = ad;
    ad = null;
    if (loaded != null) unawaited(loaded.dispose().catchError((Object _) {}));
  }
}
