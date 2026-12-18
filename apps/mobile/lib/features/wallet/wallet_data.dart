import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../generated/models.g.dart';
import '../../l10n/generated/app_localizations.dart';
import '../../ui/app_format.dart';
import '../../ui/app_icons.dart';
import '../common/page_states.dart';
import '../common/paged.dart';

/// A balance of the server and when the app got it.
typedef KnownWallet = ({Wallet wallet, DateTime at});

/// The last balance the server gave in this run of the app: without a connection the wallet shows it with its time
/// (SCREENS V12 Off). Kept in memory only; another person on this phone starts without one.
final lastWalletProvider = NotifierProvider<LastWallet, KnownWallet?>(LastWallet.new);

final class LastWallet extends Notifier<KnownWallet?> {
  @override
  KnownWallet? build() {
    ref.watch(personProvider);
    return null;
  }

  void keep(Wallet wallet) {
    if (!identical(state?.wallet, wallet)) state = (wallet: wallet, at: DateTime.now());
  }
}

/// The last rows of the ledger for the wallet page.
final recentLedgerProvider = FutureProvider.autoDispose<LedgerPage>((ref) async {
  await sessionReady(ref);
  return ref.watch(apiProvider).wallet.listLedger(limit: 5);
});

/// The whole ledger, newest first, one list per filter tab (null = all rows).
final ledgerProvider = AsyncNotifierProvider.autoDispose
    .family<LedgerNotifier, Paged<LedgerEntry>, LedgerFilter?>(LedgerNotifier.new);

final class LedgerNotifier extends PagedNotifier<LedgerEntry> {
  LedgerNotifier(this.filter);

  final LedgerFilter? filter;

  @override
  Future<(List<LedgerEntry>, String?)> fetch(String? cursor) async {
    final page = await ref.read(apiProvider).wallet.listLedger(type: filter, cursor: cursor);
    return (page.items, page.nextCursor);
  }
}

/// What happened, in the words of the person: "Episode 12 unlocked", "Ad reward", "Bonus coins expired".
String ledgerTitle(AppLocalizations l10n, LedgerEntry entry) {
  switch (entry.type) {
    case CoinTxnType.debtRepayment:
      return l10n.ledgerDebtRepaid;
    case CoinTxnType.refundClawback:
      return l10n.ledgerRefundTaken;
    case CoinTxnType.chargebackClawback:
      return l10n.ledgerChargebackTaken;
    case CoinTxnType.refundReversalCredit:
      return l10n.ledgerRefundReversed;
    case CoinTxnType.forfeit:
      return l10n.ledgerForfeit;
    case _:
  }
  if (entry.episode case final episode? when entry.source == CoinSource.episodeUnlock) {
    return l10n.ledgerEpisodeUnlock(episode.number);
  }
  return switch (entry.source) {
    CoinSource.purchase => l10n.ledgerPurchase,
    CoinSource.planBonus => l10n.ledgerPlanBonus,
    CoinSource.daily => l10n.ledgerDaily,
    CoinSource.task => l10n.ledgerTask,
    CoinSource.adReward => l10n.ledgerAdReward,
    CoinSource.referral => l10n.ledgerReferral,
    CoinSource.promo => l10n.ledgerPromo,
    CoinSource.adminGrant => l10n.ledgerFromTeam,
    CoinSource.compensation => l10n.ledgerCompensation,
    CoinSource.test => l10n.ledgerTest,
    CoinSource.episodeUnlock => l10n.ledgerEpisodeUnlocked,
    CoinSource.filmUnlock => l10n.ledgerFilmUnlocked,
    CoinSource.expiry => l10n.ledgerExpired,
    CoinSource.refund => l10n.ledgerRefund,
    CoinSource.chargeback => l10n.ledgerChargeback,
    CoinSource.debt => l10n.ledgerDebt,
    CoinSource.contentRemoval => l10n.ledgerContentRemoved,
    CoinSource.reversal => l10n.ledgerCorrection,
    CoinSource.merge => l10n.ledgerMerge,
    CoinSource.accountDeletion => l10n.ledgerAccountDeleted,
    CoinSource.unknown => l10n.ledgerOther,
  };
}

/// "Bonus coins: 30 coins": one kind of coins that a spend used. Null for a kind this version does not know.
String? ledgerPartText(AppLocalizations l10n, LedgerEntryPartsItem part) {
  final coins = AppFormat(l10n).coins(part.amount.abs());
  return switch (part.bucket) {
    CoinBucket.bonus => l10n.ledgerPartBonus(coins),
    CoinBucket.purchased => l10n.ledgerPartPurchased(coins),
    CoinBucket.test => l10n.ledgerPartTest(coins),
    CoinBucket.unknown => null,
  };
}

/// The series of an unlock, the expiry of bonus coins, or that the coins are test coins (BR-356).
String? ledgerNote(AppLocalizations l10n, LedgerEntry entry) {
  if (entry.episode case final episode?) return episode.series.title;
  if (entry.currency == CoinCurrency.vyt) return l10n.ledgerTestNote;
  if (entry.expiresAt case final expires? when entry.amount > 0) {
    return l10n.ledgerExpires(AppFormat(l10n).date(expires));
  }
  return null;
}

AppIcon ledgerIcon(LedgerEntry entry) => switch (entry.source) {
  CoinSource.episodeUnlock || CoinSource.filmUnlock => AppIcons.unlocked,
  CoinSource.adReward => AppIcons.watchAd,
  CoinSource.expiry => AppIcons.clock,
  CoinSource.refund ||
  CoinSource.chargeback ||
  CoinSource.reversal ||
  CoinSource.contentRemoval ||
  CoinSource.debt => AppIcons.refund,
  CoinSource.test => AppIcons.info,
  CoinSource.planBonus => AppIcons.premium,
  CoinSource.daily ||
  CoinSource.task ||
  CoinSource.referral ||
  CoinSource.promo ||
  CoinSource.adminGrant ||
  CoinSource.compensation ||
  CoinSource.merge => AppIcons.gift,
  _ => AppIcons.rewards,
};
