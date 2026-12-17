import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../generated/models.g.dart';
import '../../player/feed_item.dart';
import '../../player/locked_stage.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_money.dart';
import '../common/page_states.dart';
import '../playback/locked_view.dart';

/// What the resolver says about one episode for the current person (BR-200). Asked again after a sign-in.
final episodeAccessProvider = FutureProvider.autoDispose.family<AccessResult, String>((ref, episodeId) async {
  await sessionReady(ref);
  return ref.watch(apiProvider).playback.getEpisodeAccess(episodeId: episodeId);
});

/// The sheet of a locked episode with the offers of the server. The app decides nothing: it shows what
/// `playback.getEpisodeAccess` answered, and never asks for a stream of this episode.
///
/// Coins, ads and plans open in wave 2. Until their screens exist, their offers have no button here (IMPLEMENTATION_PLAN 1.6).
class LockedOffers extends ConsumerWidget {
  const LockedOffers({
    required this.item,
    required this.onDismiss,
    required this.onOpened,
    this.returnTo,
    this.freeEpisodeCount,
    super.key,
  });

  final PlayerItem item;
  final VoidCallback onDismiss;

  /// The server now lets this person watch, for example after a sign-in.
  final VoidCallback onOpened;

  /// Where sign-up and sign-in lead back to: the address of this episode with the sheet open.
  final String? returnTo;
  final int? freeEpisodeCount;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final access = ref.watch(episodeAccessProvider(item.episodeId));
    ref.listen(episodeAccessProvider(item.episodeId), (_, next) {
      if (next.value case final result? when result.decision is AccessDecisionAllow) onOpened();
    });
    final isOnline = ref.watch(onlineProvider);
    final view = access.value == null ? null : lockedView(access.value!, context.l10n);
    final from = returnTo ?? GoRouterState.of(context).uri.toString();
    final slug = item.seriesSlug;
    if (access.hasError && !access.hasValue) {
      return ErrorView(
        error: access.error!,
        onRetry: () => ref.invalidate(episodeAccessProvider(item.episodeId)),
      );
    }
    return AppLockedEpisodePanel(
      view: view == null
          ? null
          : AppLockedView(
              kind: view.kind,
              episodeNumber: view.episodeNumber ?? item.episodeNumber,
              title: item.episodeTitle,
              requiresAccount: view.requiresAccount,
              price: view.price,
              balance: view.balance,
              approximatePrice: view.approximatePrice,
              ad: view.ad,
              hasPlans: view.hasPlans,
              isWalletFrozen: view.isWalletFrozen,
              opensAt: view.opensAt,
              freeEpisodeCount: freeEpisodeCount,
            ),
      status: isOnline ? AppLockedStatus.ready : AppLockedStatus.offline,
      onSignUp: () =>
          context.push(Uri(path: '/auth', queryParameters: {'from': from, 'reason': 'locked'}).toString()),
      onSignIn: () =>
          context.push(Uri(path: '/login', queryParameters: {'next': from, 'reason': 'locked'}).toString()),
      onFreeEpisodes: slug == null ? null : () => context.push('/series/$slug'),
      onDismiss: () {
        LockedStage.closeSheet(context);
        onDismiss();
      },
    );
  }
}
