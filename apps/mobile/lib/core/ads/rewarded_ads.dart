import 'package:flutter/foundation.dart';

/// Whether this build can show a rewarded ad at all.
enum AdSdkStatus {
  ready,

  /// No network account, app id or plugin in this build: no ad offer appears (R-CONF).
  awaitingConfiguration,
}

/// The answer of the consent form of the network (BR-1404). Refusing personal ads still allows an ad.
///
/// Only [personalized] and [nonPersonalized] are answers of a form; the app reports them to the server, which records them
/// as consents. [notNeeded] is no answer: nothing is reported.
enum AdConsent {
  /// The form holds a consent to personal ads.
  personalized,

  /// The person refused personal ads, or the law asks for a form here and no answer of it is stored: the request asks for
  /// non-personalised ones.
  nonPersonalized,

  /// No form applies to this person here: personal ads, and no answer to report.
  notNeeded,

  /// The form could not be shown or answered: no ad may be requested now.
  unavailable,
}

/// Why an ad did not play.
enum AdFailure { noFill, network, error }

/// What the SDK says while one ad runs. None of it opens anything: only the server does (BR-506).
sealed class AdEvent {
  const AdEvent();
}

/// The ad is on the screen.
final class AdShown extends AdEvent {
  const AdShown();
}

/// The SDK says the ad was watched to the end. A claim of the device, not a proof.
final class AdEarned extends AdEvent {
  const AdEarned();
}

/// The person closed the ad, after the end or before it. The last event of a shown ad.
final class AdClosed extends AdEvent {
  const AdClosed();
}

/// The ad did not load or could not be shown. The last event.
final class AdFailed extends AdEvent {
  const AdFailed(this.reason, {this.code});

  final AdFailure reason;

  /// The error code of the network, for the report to the server.
  final String? code;
}

/// One rewarded ad with the values of the server-side verification of the network (BR-503).
@immutable
final class RewardedAdRequest {
  const RewardedAdRequest({
    required this.adUnitId,
    required this.userId,
    required this.customData,
    required this.nonPersonalized,
  });

  final String adUnitId;

  /// `ssv.userId` of the ad session; the network signs it into its callback.
  final String userId;

  /// `ssv.customData`, the id of the ad session.
  final String customData;
  final bool nonPersonalized;
}

/// The ad network SDK as the app needs it. AdMob in the product ([AdMobRewardedAds]); a fake flagged [isTest] in tests.
abstract interface class RewardedAds {
  /// Only a fake of the tests. A production build refuses to show ads through it.
  bool get isTest;

  Future<AdSdkStatus> status();

  /// Shows the consent form of the network where the law asks for one. Never throws.
  ///
  /// [consentRequired] is what the offer of the server says (BR-1404): where it is true, only a stored consent to
  /// purposes 1, 3 and 4 gives [AdConsent.personalized], and the answer is never [AdConsent.notNeeded].
  Future<AdConsent> consent({required bool consentRequired});

  /// Loads and shows one ad. The stream ends after [AdClosed] or [AdFailed].
  Stream<AdEvent> show(RewardedAdRequest request);

  /// Stops an ad that is still loading. Its stream ends without an event.
  Future<void> cancel();
}

/// Google's public test units for rewarded ads. Debug builds never request any other unit.
const googleTestRewardedUnits = {
  TargetPlatform.android: 'ca-app-pub-3940256099942544/5224354917',
  TargetPlatform.iOS: 'ca-app-pub-3940256099942544/1712485313',
};

/// The unit to request for a placement of the server, or null when this build may not show it: a debug build always takes
/// Google's test unit, a release build refuses a test unit (W2-2 acceptance 6).
String? adUnitFor({
  required String placementUnit,
  required bool isTestUnit,
  required bool useTestUnits,
  required TargetPlatform platform,
}) {
  if (useTestUnits) return googleTestRewardedUnits[platform];
  return isTestUnit ? null : placementUnit;
}
