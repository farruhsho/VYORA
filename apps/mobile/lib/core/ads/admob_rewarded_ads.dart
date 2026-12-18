import 'rewarded_ads.dart';

/// AdMob, the first network of the apps (BR-520, ARCHITECTURE 23).
///
/// Awaiting configuration: this build has no AdMob plugin (`google_mobile_ads`, IMPLEMENTATION_PLAN section 7) and there is
/// no AdMob app id until the founder opens an account. The server lists no ad offer while its provider waits too, and the
/// app shows none. Nothing here pretends that an ad was shown or watched.
final class AdMobRewardedAds implements RewardedAds {
  const AdMobRewardedAds();

  static const _code = 'AWAITING_CONFIGURATION';

  @override
  bool get isTest => false;

  @override
  Future<AdSdkStatus> status() async => AdSdkStatus.awaitingConfiguration;

  @override
  Future<AdConsent> consent() async => AdConsent.unavailable;

  @override
  Stream<AdEvent> show(RewardedAdRequest request) =>
      Stream.value(const AdFailed(AdFailure.error, code: _code));

  @override
  Future<void> cancel() async {}
}
