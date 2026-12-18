import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/ads/rewarded_ads.dart';
import '../../core/api/api_exception.dart';
import '../../core/uuid.dart';
import '../../generated/contract.g.dart';
import '../../generated/models.g.dart';
import '../../l10n/error_texts.dart';
import '../../l10n/generated/app_localizations.dart';
import '../../player/feed_item.dart';
import '../../player/locked_stage.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_format.dart';
import '../../ui/app_money.dart';
import '../common/page_states.dart';
import '../playback/locked_view.dart';
import '../series/series_data.dart';
import '../unlock/ad_unlock.dart';
import '../unlock/unlock_data.dart';

/// The sheet of a locked episode (V11) with the offers of the server. The app decides nothing: it shows what
/// `playback.getEpisodeAccess` answered and opens the episode only on the word of the server.
///
/// The app sells nothing and links to no web payment (BR-400, ARCHITECTURE 23): it opens with coins the person already has
/// or with one rewarded ad. "Get coins" and "See plans" have no screen in the app, so they have no button.
class LockedOffers extends ConsumerStatefulWidget {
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

  /// The server now lets this person watch: after a sign-in, coins or an ad.
  final VoidCallback onOpened;

  /// Where sign-up and sign-in lead back to: the address of this episode with the sheet open.
  final String? returnTo;
  final int? freeEpisodeCount;

  @override
  ConsumerState<LockedOffers> createState() => _LockedOffersState();
}

class _LockedOffersState extends ConsumerState<LockedOffers> {
  /// Made when the sheet opens and sent again with every retry of the same unlock, so a lost answer never debits twice
  /// (J-07 F4). A definite answer ends it.
  String _unlockKey = newUuid();
  bool _isUnlocking = false;
  String? _notice;

  String get _episodeId => widget.item.episodeId;

  Future<void> _unlock(int price) async {
    if (_isUnlocking) return;
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    setState(() {
      _isUnlocking = true;
      _notice = null;
    });
    try {
      final result = await ref
          .read(apiProvider)
          .wallet
          .unlockEpisode(
            episodeId: _episodeId,
            body: UnlockRequest(expectedPrice: price),
            idempotencyKey: _unlockKey,
          );
      _unlockKey = newUuid();
      if (!mounted) return;
      unawaited(HapticFeedback.lightImpact());
      final balance = format.coins(result.wallet.balance);
      final number = widget.item.episodeNumber;
      AppToasts.show(
        context,
        AppToast(
          number == null ? l10n.unlockedFilmToast(balance) : l10n.unlockedToast(number, balance),
          variant: AppToastVariant.success,
        ),
      );
      _opened();
    } on ApiException catch (e) {
      // Without an answer the server may have done it: the next tap asks again with the same key.
      if (!e.isConnectionProblem) _unlockKey = newUuid();
      if (!mounted) return;
      if (e.code == ApiErrorCode.alreadyEntitled) {
        _opened();
        return;
      }
      setState(() => _notice = _unlockFailure(e, l10n, format));
      if (e.code
          case ApiErrorCode.priceChanged ||
              ApiErrorCode.insufficientCoins ||
              ApiErrorCode.walletFrozen ||
              ApiErrorCode.unlockMethodUnavailable) {
        ref.invalidate(episodeAccessProvider(_episodeId));
      }
    } finally {
      if (mounted) setState(() => _isUnlocking = false);
    }
  }

  static String _unlockFailure(ApiException e, AppLocalizations l10n, AppFormat format) {
    final price = e.detail<int>('currentPrice');
    return switch (e.code) {
      ApiErrorCode.priceChanged when price != null => l10n.lockedPriceChanged(format.coins(price)),
      _ => errorText(l10n, e),
    };
  }

  void _opened() {
    ref
      ..invalidate(walletProvider)
      ..invalidate(seriesEpisodesProvider);
    widget.onOpened();
  }

  void _adChanged(AdUnlockState? previous, AdUnlockState next) {
    if (!mounted || previous?.step == next.step) return;
    final l10n = context.l10n;
    switch (next.step) {
      case AdUnlockStep.starting:
        setState(() => _notice = null);
      case AdUnlockStep.unlocked:
        unawaited(HapticFeedback.lightImpact());
        AppToasts.show(context, AppToast(_adUnlocked(l10n, next.quota), variant: AppToastVariant.reward));
        _opened();
      case AdUnlockStep.failed:
        setState(() => _notice = adProblemText(l10n, next));
      case _:
    }
  }

  String _adUnlocked(AppLocalizations l10n, AccessRewardQuota? quota) {
    final number = widget.item.episodeNumber;
    if (quota == null) return number == null ? l10n.adUnlockedFilm : l10n.adUnlocked(number);
    final format = AppFormat(l10n);
    final (left, limit) = (format.number(quota.remainingToday), format.number(quota.dailyLimit));
    return number == null ? l10n.adUnlockedFilmLeft(left, limit) : l10n.adUnlockedLeft(number, left, limit);
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final access = ref.watch(episodeAccessProvider(_episodeId));
    ref.listen(episodeAccessProvider(_episodeId), (_, next) {
      if (next.value case final result? when result.decision is AccessDecisionAllow) widget.onOpened();
    });
    final ad = ref.watch(adUnlockProvider(_episodeId));
    ref.listen(adUnlockProvider(_episodeId), _adChanged);
    final canShowAds = ref.watch(adSdkStatusProvider).value == AdSdkStatus.ready;
    final isOnline = ref.watch(onlineProvider);
    final view = access.value == null ? null : lockedView(access.value!, context.l10n);
    final from = widget.returnTo ?? GoRouterState.of(context).uri.toString();
    final slug = item.seriesSlug;
    if (access.hasError && !access.hasValue) {
      return ErrorView(
        error: access.error!,
        onRetry: () => ref.invalidate(episodeAccessProvider(_episodeId)),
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
              freeEpisodeCount: widget.freeEpisodeCount,
            ),
      status: !isOnline
          ? AppLockedStatus.offline
          : _isUnlocking
          ? AppLockedStatus.unlocking
          : AppLockedStatus.ready,
      notice: _notice,
      adProgress: switch (ad.step) {
        AdUnlockStep.starting || AdUnlockStep.loading => AppAdProgress.loading,
        AdUnlockStep.showing => AppAdProgress.showing,
        AdUnlockStep.confirming => AppAdProgress.confirming,
        AdUnlockStep.pending => AppAdProgress.pending,
        _ => null,
      },
      onCancelAd: () => unawaited(ref.read(adUnlockProvider(_episodeId).notifier).cancel()),
      onUnlock: (price) => unawaited(_unlock(price)),
      onWatchAd: canShowAds
          ? () => unawaited(ref.read(adUnlockProvider(_episodeId).notifier).watchAd())
          : null,
      onSignUp: () =>
          context.push(Uri(path: '/auth', queryParameters: {'from': from, 'reason': 'locked'}).toString()),
      onSignIn: () =>
          context.push(Uri(path: '/login', queryParameters: {'next': from, 'reason': 'locked'}).toString()),
      onFreeEpisodes: slug == null ? null : () => context.push('/series/$slug'),
      onDismiss: () {
        LockedStage.closeSheet(context);
        widget.onDismiss();
      },
    );
  }
}

/// What a rewarded ad that opened nothing says. Nothing in it was counted against the day.
String? adProblemText(AppLocalizations l10n, AdUnlockState state, {DateTime? now}) => switch (state.problem) {
  null => null,
  AdUnlockProblem.noFill => l10n.adNoFill,
  AdUnlockProblem.closedEarly => l10n.adClosedEarly,
  AdUnlockProblem.offline => l10n.adOffline,
  AdUnlockProblem.adError => l10n.adFailed,
  AdUnlockProblem.interrupted => l10n.adInterrupted,
  AdUnlockProblem.expired => l10n.adExpired,
  AdUnlockProblem.limitReached => _limitText(l10n, state, now ?? DateTime.now()),
  AdUnlockProblem.inProgress => l10n.adBlockedRunning,
  AdUnlockProblem.consent => l10n.adBlockedConsent,
  AdUnlockProblem.notAvailable => l10n.adBlockedNow,
  AdUnlockProblem.refused => state.error == null ? l10n.adBlockedNow : errorText(l10n, state.error!),
};

/// The limit the server named. The day ends at midnight of the reset zone (BR-216), which is not the person's midnight, so
/// it says the time; a week or a title has its own end.
String _limitText(AppLocalizations l10n, AdUnlockState state, DateTime now) {
  final format = AppFormat(l10n);
  final (error, quota) = (state.error, state.quota);
  final limit = error?.detail<int>('limit');
  final resetsAt = DateTime.tryParse(error?.detail<String>('resetsAt') ?? '');
  return switch (error?.detail<String>('period')) {
    'DAY' when limit != null && resetsAt != null => l10n.adBlockedUntil(
      format.number(limit),
      format.soon(resetsAt, now),
    ),
    'WEEK' || 'TITLE' => l10n.adBlockedLimit,
    // The limit met the proof: the counts of the attempt say which one.
    null when quota != null && quota.remainingToday == 0 => l10n.adBlockedUntil(
      format.number(quota.dailyLimit),
      format.soon(quota.resetsAt, now),
    ),
    null when quota != null => l10n.adBlockedLimit,
    _ => l10n.adBlockedDay,
  };
}
