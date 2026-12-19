import '../../generated/models.g.dart';
import '../../l10n/generated/app_localizations.dart';
import '../../ui/app_format.dart';
import '../../ui/app_money.dart';

/// The answer of the access resolver as the locked panel shows it. Null when the episode is open.
///
/// Nothing is decided here: every way in, every price and every limit is one that the server listed.
AppLockedView? lockedView(AccessResult result, AppLocalizations l10n, {DateTime? now}) {
  switch (result.decision) {
    case AccessDecisionAllow():
      return null;
    case AccessDecisionDeny(:final reason):
      return AppLockedView(
        episodeNumber: result.number,
        kind: switch (reason) {
          AccessDecisionDenyReason.geoBlocked || AccessDecisionDenyReason.notPublished => AppLockKind.region,
          AccessDecisionDenyReason.ratingRestricted => AppLockKind.rating,
          AccessDecisionDenyReason.accountRestricted ||
          AccessDecisionDenyReason.unknown => AppLockKind.account,
        },
      );
    case AccessDecisionLocked(:final requiresAccount, :final offers):
      return _withOffers(
        result,
        l10n,
        offers,
        AppLockKind.offers,
        requiresAccount: requiresAccount,
        now: now,
      );
    case AccessDecisionLockedPremium(:final requiresAccount, :final reason, :final opensAt, :final offers):
      final isEarly = reason == AccessDecisionLockedPremiumReason.earlyRelease;
      return _withOffers(
        result,
        l10n,
        offers.whereType<AccessOfferPremium>().toList(),
        isEarly ? AppLockKind.earlyAccess : AppLockKind.planOnly,
        requiresAccount: requiresAccount,
        opensAt: opensAt,
        now: now,
      );
    case AccessDecisionUnknown():
      // A newer server has a rule that this version does not know: closed, without an offer that may be wrong.
      return AppLockedView(episodeNumber: result.number, kind: AppLockKind.account);
  }
}

AppLockedView _withOffers(
  AccessResult result,
  AppLocalizations l10n,
  List<AccessOffer> offers,
  AppLockKind kind, {
  required bool requiresAccount,
  DateTime? opensAt,
  DateTime? now,
}) {
  final coins = offers.whereType<AccessOfferCoins>().firstOrNull;
  final ad = offers.whereType<AccessOfferRewardedAd>().firstOrNull;
  final money = coins?.approximateMoney;
  return AppLockedView(
    kind: kind,
    episodeNumber: result.number,
    requiresAccount: requiresAccount,
    price: coins?.price,
    balance: result.spendableCoins,
    approximatePrice: money == null
        ? null
        : AppFormat(l10n).approximateMoney(money.amountMinor, money.currency),
    ad: ad == null
        ? null
        : AppAdOffer(
            left: ad.quota?.remainingToday,
            limit: ad.quota?.dailyLimit,
            hours: switch (ad.duration) {
              AccessDurationPeriod(:final hours) => hours,
              _ => null,
            },
            isPermanent: ad.duration is AccessDurationPermanent,
            blockedReason: _blockedReason(ad, l10n, now ?? DateTime.now()),
            needsConsent: ad.consentRequired,
          ),
    hasPlans: offers.any((offer) => offer is AccessOfferPremium),
    isWalletFrozen: result.isWalletFrozen,
    opensAt: opensAt,
  );
}

String? _blockedReason(AccessOfferRewardedAd ad, AppLocalizations l10n, DateTime now) {
  final retryAt = ad.retryAt;
  final minutes = retryAt == null ? null : (retryAt.difference(now).inSeconds / 60).ceil();
  final quota = ad.quota;
  return switch (ad.blockedBy) {
    null => null,
    // The button stays off and names the time of the next day (BR-216).
    AccessRewardBlock.limitDaily when quota != null => l10n.adBlockedUntil(
      AppFormat(l10n).number(quota.dailyLimit),
      AppFormat(l10n).soon(retryAt ?? quota.resetsAt, now),
    ),
    AccessRewardBlock.limitDaily => l10n.adBlockedDay,
    AccessRewardBlock.limitWeekly || AccessRewardBlock.limitTitle => l10n.adBlockedLimit,
    AccessRewardBlock.cooldown when minutes != null && minutes > 0 => l10n.adBlockedMinutes(minutes),
    AccessRewardBlock.attemptInProgress => l10n.adBlockedRunning,
    // No longer sent ([AccessOfferRewardedAd.consentRequired] says it); never a block: the tap shows the form (BR-1404).
    AccessRewardBlock.consentRequired => null,
    _ => l10n.adBlockedNow,
  };
}
