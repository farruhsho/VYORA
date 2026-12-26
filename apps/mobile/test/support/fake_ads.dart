import 'dart:async';

import 'package:app_mobile/core/ads/rewarded_ads.dart';

/// An ad network for tests, flagged [isTest]: a production build refuses it. It says what [script] says; it never
/// proves a reward, which only the fake server of a test does.
final class FakeRewardedAds implements RewardedAds {
  FakeRewardedAds({this.sdk = AdSdkStatus.ready, this.answer = AdConsent.notNeeded});

  AdSdkStatus sdk;
  AdConsent answer;

  /// The events of the next ad. Null: it keeps loading until [cancel], or until a test calls [emit].
  List<AdEvent>? script = watched;

  static const watched = <AdEvent>[AdShown(), AdEarned(), AdClosed()];

  final requests = <RewardedAdRequest>[];
  int cancels = 0;
  int consentForms = 0;

  /// What the last [consent] was told by the offer.
  bool? consentRequired;

  /// Called when the consent form is asked for.
  void Function()? onConsent;

  /// Thrown by [show] while set, as a broken plugin would.
  Object? showError;
  StreamController<AdEvent>? _ad;

  @override
  bool get isTest => true;

  @override
  Future<AdSdkStatus> status() async => sdk;

  @override
  Future<AdConsent> consent({required bool consentRequired}) async {
    consentForms++;
    this.consentRequired = consentRequired;
    onConsent?.call();
    return answer;
  }

  @override
  Stream<AdEvent> show(RewardedAdRequest request) {
    requests.add(request);
    if (showError case final error?) throw error;
    final ad = _ad = StreamController<AdEvent>();
    script?.forEach(ad.add);
    return ad.stream;
  }

  /// One more event of the ad that runs now.
  void emit(AdEvent event) => _ad?.add(event);

  @override
  Future<void> cancel() async {
    cancels++;
    unawaited(_ad?.close());
  }
}
