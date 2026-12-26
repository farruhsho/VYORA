import 'dart:async';

import 'package:app_mobile/core/ads/admob_rewarded_ads.dart';

/// The AdMob plugin as the tests drive it. It never loads or shows a real ad.
final class FakeAdMobPlatform implements AdMobPlatform {
  bool configured = true;
  Object? configError;
  UmpAnswer ump = const UmpAnswer(canRequestAds: true);
  Object? umpError;
  TcfValues tcfValues = const TcfValues();
  int initializations = 0;
  Object? initError;

  final loads = <({String unit, bool nonPersonalized})>[];
  void Function(AdMobLoadedAd ad)? _loaded;
  void Function(AdMobLoadError error)? _failed;

  @override
  Future<bool> appIdConfigured() async {
    if (configError case final error?) throw error;
    return configured;
  }

  @override
  Future<UmpAnswer> gatherConsent() async {
    if (umpError case final error?) throw error;
    return ump;
  }

  @override
  Future<TcfValues> tcf() async => tcfValues;

  @override
  Future<void> initialize() async {
    initializations++;
    if (initError case final error?) throw error;
  }

  @override
  void loadRewarded({
    required String adUnitId,
    required bool nonPersonalized,
    required void Function(AdMobLoadedAd ad) onLoaded,
    required void Function(AdMobLoadError error) onFailed,
  }) {
    loads.add((unit: adUnitId, nonPersonalized: nonPersonalized));
    _loaded = onLoaded;
    _failed = onFailed;
  }

  void loaded(FakeAdMobAd ad) => _loaded!(ad);
  void failed(AdMobLoadError error) => _failed!(error);
}

final class FakeAdMobAd implements AdMobLoadedAd {
  ({String userId, String customData})? ssv;
  AdMobShowCallbacks? callbacks;
  bool disposed = false;
  Object? showError;

  @override
  Future<void> setServerSideVerification({required String userId, required String customData}) async {
    ssv = (userId: userId, customData: customData);
  }

  @override
  Future<void> show(AdMobShowCallbacks callbacks) async {
    if (showError case final error?) throw error;
    this.callbacks = callbacks;
  }

  @override
  Future<void> dispose() async => disposed = true;
}
