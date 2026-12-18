import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/ads/rewarded_ads.dart';
import '../../core/session/session_manager.dart';
import '../../generated/models.g.dart';
import '../common/page_states.dart';

/// What the resolver says about one episode for the current person (BR-200). Asked again after a sign-in.
final episodeAccessProvider = FutureProvider.autoDispose.family<AccessResult, String>((ref, episodeId) async {
  await sessionReady(ref);
  return ref.watch(apiProvider).playback.getEpisodeAccess(episodeId: episodeId);
});

/// The coins of the person signed in, as the server counts them (WAL-001). Null for a guest, who has no wallet.
final walletProvider = FutureProvider.autoDispose<Wallet?>((ref) async {
  await sessionReady(ref);
  if (ref.watch(sessionProvider) is! SessionAccount) return null;
  return ref.watch(apiProvider).wallet.getWallet();
});

/// Whether this build can show a rewarded ad. The fake of the tests never counts in a production build.
final adSdkStatusProvider = FutureProvider<AdSdkStatus>((ref) async {
  final ads = ref.watch(rewardedAdsProvider);
  if (ads.isTest && !ref.watch(environmentProvider).isDev) return AdSdkStatus.awaitingConfiguration;
  return ads.status();
});

/// A debug or profile build requests only Google's test units; a release build only real ones (W2-2 acceptance 6).
final adTestUnitsProvider = Provider<bool>((_) => !kReleaseMode);
