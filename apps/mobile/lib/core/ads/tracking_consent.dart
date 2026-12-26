import 'package:app_tracking_transparency/app_tracking_transparency.dart';
import 'package:flutter/foundation.dart';

import 'rewarded_ads.dart';

/// The answer of App Tracking Transparency (iOS 14.5+). Elsewhere there is no such question.
enum TrackingPermission { allowed, denied, notApplicable }

/// Apple's tracking question. A fake flagged as a test in the tests.
abstract interface class TrackingConsent {
  /// Asks once (iOS shows the system dialog only while the answer is open) and returns the answer.
  Future<TrackingPermission> request();
}

/// `app_tracking_transparency` on iOS; nothing on other platforms.
final class AppTrackingConsent implements TrackingConsent {
  const AppTrackingConsent({this.platform});

  final TargetPlatform? platform;

  @override
  Future<TrackingPermission> request() async {
    if (kIsWeb || (platform ?? defaultTargetPlatform) != TargetPlatform.iOS) {
      return TrackingPermission.notApplicable;
    }
    try {
      var status = await AppTrackingTransparency.trackingAuthorizationStatus;
      if (status == TrackingStatus.notDetermined) {
        status = await AppTrackingTransparency.requestTrackingAuthorization();
      }
      return switch (status) {
        TrackingStatus.authorized => TrackingPermission.allowed,
        // iOS before 14 has no question: personalised ads follow the consent form only.
        TrackingStatus.notSupported => TrackingPermission.notApplicable,
        _ => TrackingPermission.denied,
      };
    } on Object {
      // No answer is a "no".
      return TrackingPermission.denied;
    }
  }
}

/// The ad network with Apple's tracking question in between: first the consent form of the network (UMP), then, only when
/// that allowed personal ads, the ATT dialog, and only then the first ad. A "no" to tracking turns the request into a
/// non-personalised ad; the rewarded unlock itself still works (App Review 5.1.2: no reward may depend on tracking).
final class TrackingAwareRewardedAds implements RewardedAds {
  const TrackingAwareRewardedAds(this._ads, this._tracking);

  final RewardedAds _ads;
  final TrackingConsent _tracking;

  @override
  bool get isTest => _ads.isTest;

  @override
  Future<AdSdkStatus> status() => _ads.status();

  @override
  Future<AdConsent> consent({required bool consentRequired}) async {
    final consent = await _ads.consent(consentRequired: consentRequired);
    // `notNeeded` also means personal ads (no consent form applies here), so Apple's question comes first there too.
    if (consent != AdConsent.personalized && consent != AdConsent.notNeeded) return consent;
    return switch (await _tracking.request()) {
      TrackingPermission.denied => AdConsent.nonPersonalized,
      TrackingPermission.allowed || TrackingPermission.notApplicable => consent,
    };
  }

  @override
  Stream<AdEvent> show(RewardedAdRequest request) => _ads.show(request);

  @override
  Future<void> cancel() => _ads.cancel();
}
