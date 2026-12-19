import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../l10n/generated/app_localizations.dart';
import '../theme/app_theme.dart';
import 'app_button.dart';
import 'app_feedback.dart';
import 'app_format.dart';
import 'app_icons.dart';
import 'app_labels.dart';
import 'app_layout.dart';
import 'app_media_cards.dart';
import 'pressable.dart';

/// COMPONENTS 4.5. The number always comes from the server (WAL-003); this widget only shows it and counts to a new value.
class AppCoinBalance extends StatelessWidget {
  /// For top bars.
  const AppCoinBalance.chip({required this.balance, this.onPressed, super.key})
    : _isHeader = false,
      split = null,
      note = null,
      debt = 0,
      isFrozen = false;

  /// For the wallet. [split]: "Purchased 420 · Bonus 80". [note]: what expires, or how old the number is.
  const AppCoinBalance.header({
    required this.balance,
    this.split,
    this.note,
    this.debt = 0,
    this.isFrozen = false,
    super.key,
  }) : _isHeader = true,
       onPressed = null;

  /// Null while it loads.
  final int? balance;
  final String? split;
  final String? note;

  /// Coins the person owes after a refund (BR-710).
  final int debt;
  final bool isFrozen;
  final VoidCallback? onPressed;
  final bool _isHeader;

  @override
  Widget build(BuildContext context) => _isHeader ? _header(context) : _chip(context);

  /// A child of the row of the balance. A long balance with text at 200 % is scaled down to the width of a small phone
  /// instead of running off it (QUALITY_BAR); it is never scaled up.
  Widget _number(BuildContext context, TextStyle style, Color color) {
    final format = AppFormat.of(context);
    final balance = this.balance;
    return Flexible(
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: balance == null
            ? SizedBox(
                width: style.fontSize! * 2,
                child: AppSkeleton(height: style.fontSize),
              )
            : TweenAnimationBuilder<double>(
                tween: Tween(end: balance.toDouble()),
                duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : AppDurations.slow,
                curve: AppEasings.standard,
                builder: (context, value, _) =>
                    Text(format.number(value.round()), style: style.copyWith(color: color)),
              ),
      ),
    );
  }

  Widget _chip(BuildContext context) {
    final t = context.tokens;
    final label = balance == null
        ? context.l10n.loading
        : context.l10n.balanceLabel(AppFormat.of(context).coins(balance!));
    final chip = Container(
      constraints: const BoxConstraints(minHeight: 32),
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s3, vertical: AppSpacing.s1),
      decoration: BoxDecoration(color: t.accentSubtle, borderRadius: BorderRadius.circular(AppRadii.full)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: AppSpacing.s1,
        children: [
          AppCoinIcon(size: AppSizes.iconXs, color: t.featureCoin),
          _number(context, context.text.numericMd, t.featureCoin),
        ],
      ),
    );
    return Semantics(
      liveRegion: true,
      child: onPressed == null
          ? Semantics(label: label, excludeSemantics: true, child: chip)
          : Pressable(onPressed: onPressed, label: label, radius: AppRadii.full, builder: (_, _) => chip),
    );
  }

  Widget _header(BuildContext context) {
    final t = context.tokens;
    final format = AppFormat.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: AppSpacing.s1,
      children: [
        Semantics(
          liveRegion: true,
          label: balance == null ? context.l10n.loading : context.l10n.balanceLabel(format.coins(balance!)),
          excludeSemantics: true,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: AppSpacing.s2,
            children: [
              AppCoinIcon(size: AppSizes.iconXl, color: t.featureCoin),
              _number(context, context.text.numericLg, t.textPrimary),
            ],
          ),
        ),
        if (split case final split?) Text(split, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
        if (note case final note?) Text(note, style: context.text.bodySm.copyWith(color: t.textTertiary)),
        if (debt > 0)
          Text(
            context.l10n.balanceDebt(format.coins(debt)),
            style: context.text.bodyMd.copyWith(color: t.statusWarningFg),
          ),
        if (isFrozen)
          Padding(
            padding: const EdgeInsets.only(top: AppSpacing.s2),
            child: AppBanner(body: context.l10n.balanceUnderReview, variant: AppBannerVariant.warning),
          ),
      ],
    );
  }
}

/// Why an episode is closed to this person, and which ways in the server offers.
enum AppLockKind {
  /// Coins, an ad or a plan.
  offers,

  /// Only a plan opens this series (BR-111).
  planOnly,

  /// A plan opens it now, the other ways open at `opensAt` (BR-110).
  earlyAccess,
  region,
  rating,
  account,
}

/// One ad opens one episode or film (D-017). The numbers are the server's; the app counts nothing itself.
@immutable
final class AppAdOffer {
  const AppAdOffer({
    this.left,
    this.limit,
    this.hours,
    this.isPermanent = false,
    this.blockedReason,
    this.needsConsent = false,
  });

  final int? left;
  final int? limit;

  /// How long it stays open; null = unknown or permanent.
  final int? hours;
  final bool isPermanent;

  /// "You've used today's ad unlocks. Back tomorrow." The button stays visible and is disabled.
  final String? blockedReason;

  /// The consent form of the network comes first (BR-1404). The button stays on: the tap opens the form.
  final bool needsConsent;
}

@immutable
final class AppLockedView {
  const AppLockedView({
    required this.kind,
    this.episodeNumber,
    this.title,
    this.requiresAccount = false,
    this.price,
    this.balance,
    this.approximatePrice,
    this.ad,
    this.hasPlans = false,
    this.isWalletFrozen = false,
    this.opensAt,
    this.freeEpisodeCount,
  });

  final AppLockKind kind;

  /// Null = a film.
  final int? episodeNumber;

  /// Title of the episode or the film. Null: the sheet is named after the number.
  final String? title;

  /// A guest sees the offers as information and signs up first (BR-203).
  final bool requiresAccount;
  final int? price;
  final int? balance;

  /// "€0.59", from the server only (BR-412).
  final String? approximatePrice;
  final AppAdOffer? ad;
  final bool hasPlans;
  final bool isWalletFrozen;
  final DateTime? opensAt;

  /// Said when no way in can be offered here: what is free instead.
  final int? freeEpisodeCount;
}

enum AppLockedStatus { ready, loading, unlocking, offline }

/// Where a rewarded ad of the sheet stands (SCREENS V15). The episode opens only on the word of the server.
enum AppAdProgress {
  /// "Loading the ad…" with Cancel.
  loading,

  /// The ad of the network covers the screen.
  showing,

  /// The ad ended; the server waits for the proof of the network.
  confirming,

  /// No proof after 30 s. The rest of the sheet works again.
  pending,
}

/// COMPONENTS 5.3 as QUALITY_BAR replaced it: the episode title at the start, a small lock with "Episode 11 is locked" and
/// the balance, then one Lumen button and secondary ones with price and conditions inside. It shows what the resolver
/// answered, never decides about access, has no timers and no urgency, and "Not now" is always there.
///
/// An offer whose handler is null has no screen behind it yet and is left out, so that no button leads nowhere.
class AppLockedEpisodePanel extends StatelessWidget {
  const AppLockedEpisodePanel({
    required this.view,
    required this.onDismiss,
    this.status = AppLockedStatus.ready,
    this.notice,
    this.adProgress,
    this.onCancelAd,
    this.onUnlock,
    this.onGetCoins,
    this.onWatchAd,
    this.onSeePlans,
    this.onSignUp,
    this.onSignIn,
    this.onFreeEpisodes,
    super.key,
  });

  /// Null while the offers load.
  final AppLockedView? view;
  final AppLockedStatus status;

  /// What changed or failed: "The price changed to 70 coins."
  final String? notice;
  final AppAdProgress? adProgress;

  /// "Cancel" while the ad loads.
  final VoidCallback? onCancelAd;
  final ValueChanged<int>? onUnlock;

  /// With the number of coins that are missing.
  final ValueChanged<int>? onGetCoins;
  final VoidCallback? onWatchAd;
  final VoidCallback? onSeePlans;
  final VoidCallback? onSignUp;
  final VoidCallback? onSignIn;

  /// The page with the episodes that can be watched.
  final VoidCallback? onFreeEpisodes;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final view = this.view;
    final state = view == null
        ? null
        : view.episodeNumber == null
        ? l10n.lockedFilmTitle
        : l10n.lockedTitle(view.episodeNumber!);
    final body = view == null ? null : _body(context, view);
    final actions = view == null ? const <Widget>[] : _actions(context, view);
    final isClosedForGood = switch (view?.kind) {
      AppLockKind.region || AppLockKind.rating || AppLockKind.account => true,
      _ => false,
    };
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (view?.title case final title?)
          Semantics(
            header: true,
            child: Text(title, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.displayMd),
          ),
        if (state != null)
          Padding(
            padding: const EdgeInsets.only(top: AppSpacing.s1),
            child: Wrap(
              spacing: AppSpacing.s4,
              runSpacing: AppSpacing.s1,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Semantics(
                  header: view?.title == null,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    spacing: AppSpacing.s2,
                    children: [
                      AppIconView(AppIcons.lock, size: AppSizes.iconSm, color: t.lockedEpisodeLockIcon),
                      Flexible(
                        child: Text(
                          state,
                          style: (view?.title == null ? context.text.titleLg : context.text.bodyMd).copyWith(
                            color: view?.title == null ? t.lockedEpisodeTitle : t.lockedEpisodeBody,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                if (_balance(context, view!) case final balance?)
                  Text(
                    balance,
                    style: context.text.bodyMd.copyWith(
                      color: t.lockedEpisodeTitle,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
              ],
            ),
          ),
        if (body != null) ...[
          const SizedBox(height: AppSpacing.s3),
          Text(body, style: context.text.bodyMd.copyWith(color: t.lockedEpisodeBody)),
        ],
        if (status == AppLockedStatus.offline) ...[
          const SizedBox(height: AppSpacing.s4),
          AppBanner(body: l10n.offlineTitle, variant: AppBannerVariant.warning, icon: AppIcons.offline),
        ] else if (notice case final notice?) ...[
          const SizedBox(height: AppSpacing.s4),
          AppBanner(body: notice, variant: AppBannerVariant.warning),
        ],
        const SizedBox(height: AppSpacing.s5),
        if (view == null)
          Semantics(
            label: l10n.loading,
            child: const Column(
              spacing: AppComponentSizes.lockedEpisodeCtaGap,
              children: [
                AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
                AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
              ],
            ),
          )
        else if (actions.isNotEmpty)
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: AppComponentSizes.lockedEpisodeCtaGap,
            children: actions,
          ),
        if (_adLine(context) case final line?) ...[
          const SizedBox(height: AppSpacing.s3),
          Semantics(
            liveRegion: true,
            child: Text(line, style: context.text.bodyMd.copyWith(color: t.lockedEpisodeBody)),
          ),
        ],
        const SizedBox(height: AppSpacing.s2),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: adProgress == AppAdProgress.loading && onCancelAd != null
              ? AppButton(
                  label: l10n.actionCancel,
                  variant: AppButtonVariant.ghost,
                  size: AppButtonSize.lg,
                  onPressed: onCancelAd,
                )
              : AppButton(
                  label: isClosedForGood ? l10n.actionClose : l10n.actionNotNow,
                  variant: AppButtonVariant.ghost,
                  size: AppButtonSize.lg,
                  onPressed: onDismiss,
                ),
        ),
      ],
    );
  }

  /// What the ad is doing now, under the buttons and read out when it changes.
  String? _adLine(BuildContext context) => switch (adProgress) {
    AppAdProgress.loading => context.l10n.adLoading,
    AppAdProgress.showing => context.l10n.adShowing,
    AppAdProgress.confirming => context.l10n.adConfirming,
    AppAdProgress.pending => context.l10n.adPending,
    null => null,
  };

  /// "Balance: 140 coins", only where coins are a way in.
  String? _balance(BuildContext context, AppLockedView view) {
    final balance = view.balance;
    if (view.kind != AppLockKind.offers || view.price == null || balance == null || view.isWalletFrozen) {
      return null;
    }
    if (view.requiresAccount || onUnlock == null && onGetCoins == null) return null;
    return context.l10n.balanceLabel(AppFormat.of(context).coins(balance));
  }

  String? _body(BuildContext context, AppLockedView view) {
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    final free = view.freeEpisodeCount;
    switch (view.kind) {
      case AppLockKind.region:
        return l10n.lockedRegion;
      case AppLockKind.rating:
        return l10n.lockedRating;
      case AppLockKind.account:
        return l10n.lockedAccount;
      case AppLockKind.planOnly:
        return l10n.lockedPremiumOnly;
      case AppLockKind.earlyAccess:
        return view.opensAt == null ? l10n.lockedPremiumOnly : l10n.lockedEarly(format.date(view.opensAt!));
      case AppLockKind.offers:
        if (view.isWalletFrozen) return l10n.lockedWalletReview;
        if (view.requiresAccount && onSignUp != null && _opensAfterSignUp(view)) return l10n.lockedGuest;
        if (_hasWayIn(view) || free == null || free <= 0) return null;
        return l10n.lockedFreeEpisodes(free);
    }
  }

  /// An offer that an account could take here: only then is signing up a way in.
  bool _opensAfterSignUp(AppLockedView view) =>
      (view.price != null && (onUnlock != null || onGetCoins != null)) ||
      (view.ad != null && onWatchAd != null) ||
      (view.hasPlans && onSeePlans != null);

  bool _hasWayIn(AppLockedView view) =>
      (view.price != null && view.balance != null && (onUnlock != null || onGetCoins != null)) ||
      (view.ad != null && onWatchAd != null) ||
      (view.hasPlans && onSeePlans != null);

  List<Widget> _actions(BuildContext context, AppLockedView view) {
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    final adProgress = this.adProgress;
    final isAdRunning = adProgress != null && adProgress != AppAdProgress.pending;
    final canAct = status == AppLockedStatus.ready && !isAdRunning;
    final isUnlocking = status == AppLockedStatus.unlocking;
    if (view.kind case AppLockKind.region || AppLockKind.rating || AppLockKind.account) return const [];

    AppButton wide(
      String label, {
      required VoidCallback? onPressed,
      AppButtonVariant variant = AppButtonVariant.secondary,
      AppIcon? icon,
      bool loading = false,
      bool isStep = false,
      List<String> notes = const [],
    }) => AppButton(
      label: label,
      variant: variant,
      size: AppButtonSize.lg,
      fullWidth: true,
      iconStart: icon,
      iconEnd: isStep && variant != AppButtonVariant.primary ? AppIcons.forward : null,
      loading: loading,
      notes: notes,
      hint: notes.isEmpty ? null : notes.join('. '),
      onPressed: canAct || loading ? onPressed : null,
    );

    // An account opens nothing by itself: without an offer behind it, the sheet does not ask for one.
    if (view.requiresAccount && _opensAfterSignUp(view)) {
      final signUp = onSignUp;
      final signIn = onSignIn;
      if (signUp == null || signIn == null) return const [];
      return [
        wide(
          l10n.accountCreate,
          variant: AppButtonVariant.primary,
          icon: AppIcons.profile,
          onPressed: signUp,
        ),
        wide(l10n.accountSignIn, onPressed: signIn, isStep: true),
      ];
    }
    final price = view.price;
    final balance = view.balance;
    final ad = view.ad;
    final canPay = price != null && balance != null && !view.isWalletFrozen;
    final unlock = canPay && balance >= price ? onUnlock : null;
    final getCoins = canPay && balance < price ? onGetCoins : null;
    final watchAd = ad == null ? null : onWatchAd;
    final hasCoinWay = unlock != null || getCoins != null;
    final buttons = <Widget>[
      if (unlock != null)
        wide(
          l10n.unlockForCoins(format.coins(price!)),
          variant: AppButtonVariant.primary,
          icon: AppIcons.unlocked,
          loading: isUnlocking,
          notes: [if (view.approximatePrice case final amount?) l10n.unlockApprox(amount)],
          onPressed: () => unlock(price),
        )
      else if (getCoins != null)
        wide(
          l10n.unlockGetCoins,
          variant: AppButtonVariant.primary,
          icon: AppIcons.rewards,
          isStep: true,
          notes: [l10n.lockedHave(format.coins(balance!), format.coins(price!))],
          onPressed: () => getCoins(price - balance),
        ),
      if (canPay && balance < price && getCoins == null && onUnlock != null)
        Text(
          l10n.lockedHave(format.coins(balance), format.coins(price)),
          style: context.text.bodyMd.copyWith(color: context.tokens.lockedEpisodeBody),
        ),
      if (watchAd != null)
        wide(
          l10n.unlockWatchAd,
          icon: AppIcons.watchAd,
          variant: hasCoinWay ? AppButtonVariant.secondary : AppButtonVariant.primary,
          notes: adProgress == AppAdProgress.pending ? [l10n.adWaitingProof] : _adNotes(l10n, ad!),
          loading: isAdRunning,
          onPressed: ad!.blockedReason == null && adProgress == null ? watchAd : null,
        ),
      if (view.hasPlans && onSeePlans != null)
        wide(
          l10n.unlockPlans,
          variant: !hasCoinWay && watchAd == null ? AppButtonVariant.primary : AppButtonVariant.premium,
          icon: AppIcons.premium,
          isStep: true,
          onPressed: onSeePlans,
        ),
    ];
    if (!buttons.any((button) => button is AppButton) && onFreeEpisodes != null) {
      buttons.add(wide(l10n.lockedSeeFree, onPressed: onFreeEpisodes, isStep: true));
    }
    return buttons;
  }

  /// How long one ad opens it and how many are left, or why not now. Said before the ad, not after it.
  static List<String> _adNotes(AppLocalizations l10n, AppAdOffer ad) {
    if (ad.blockedReason case final reason?) return [reason];
    final (left, limit) = (ad.left, ad.limit);
    return [
      if (ad.needsConsent) l10n.adBlockedConsent,
      if (ad.isPermanent) l10n.unlockAdForever else if (ad.hours case final hours?) l10n.unlockAdHours(hours),
      if (left != null && limit != null) l10n.unlockAdLeft('$left', '$limit'),
    ];
  }
}

/// COMPONENTS 7 CoinPackCard. [price] is the text of the store, shown as it is.
class AppCoinPackCard extends StatelessWidget {
  const AppCoinPackCard({
    required this.coins,
    required this.price,
    required this.onBuy,
    this.offer,
    this.coversShortfall = false,
    this.loading = false,
    super.key,
  });

  final int coins;
  final String price;
  final VoidCallback? onBuy;

  /// Only for a real, configured offer: "+50 bonus coins on your first purchase" (BR-405).
  final String? offer;

  /// The smallest pack that is enough for the episode.
  final bool coversShortfall;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final name = AppFormat.of(context).coins(coins);
    return AppCard(
      isHighlighted: coversShortfall,
      child: AppListRow(
        start: AppCoinIcon(size: AppSizes.iconXl, color: t.featureCoin),
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(name, style: context.text.titleMd.copyWith(color: t.textPrimary)),
            if (offer case final offer?)
              Text(offer, style: context.text.bodySm.copyWith(color: t.statusSuccessFg)),
          ],
        ),
        end: AppButton(
          label: price,
          loading: loading,
          variant: coversShortfall ? AppButtonVariant.primary : AppButtonVariant.secondary,
          hint: name,
          onPressed: onBuy,
        ),
      ),
    );
  }
}

/// COMPONENTS 7 PlanCard. The renewal terms always stand below the price, also on the cards that are not chosen.
class AppPlanCard extends StatelessWidget {
  const AppPlanCard({
    required this.name,
    required this.price,
    required this.terms,
    required this.benefits,
    required this.selected,
    required this.onSelected,
    this.badge,
    super.key,
  });

  final String name;

  /// "4,99 €/month", from the store.
  final String price;

  /// "Renews monthly until you cancel. Cancel any time in Settings."
  final String terms;
  final List<String> benefits;
  final bool selected;
  final VoidCallback? onSelected;

  /// "Best value" only when it was worked out from the real prices.
  final String? badge;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Pressable(
      onPressed: onSelected,
      checked: selected,
      inMutuallyExclusiveGroup: true,
      radius: AppComponentSizes.cardRadius,
      builder: (context, states) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(AppComponentSizes.cardPadding),
        decoration: BoxDecoration(
          color: states.contains(WidgetState.pressed) ? t.cardBgHover : t.cardBg,
          borderRadius: BorderRadius.circular(AppComponentSizes.cardRadius),
          border: Border.all(color: selected ? t.featurePremium : t.borderDefault, width: selected ? 2 : 1),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: AppSpacing.s2,
          children: [
            Row(
              spacing: AppSpacing.s2,
              children: [
                Expanded(
                  child: Text(name, style: context.text.titleMd.copyWith(color: t.textPrimary)),
                ),
                if (badge case final badge?) AppBadge(label: badge, variant: AppBadgeVariant.premium),
                SizedBox.square(
                  dimension: AppSizes.iconSm,
                  child: selected
                      ? AppIconView(AppIcons.checkCircle, size: AppSizes.iconSm, color: t.featurePremium)
                      : null,
                ),
              ],
            ),
            Text(price, style: context.text.numericLg.copyWith(color: t.textPrimary)),
            Text(terms, style: context.text.bodySm.copyWith(color: t.textSecondary)),
            for (final benefit in benefits)
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: AppSpacing.s2,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: AppIconView(AppIcons.check, size: AppSizes.iconXs, color: t.statusSuccessFg),
                  ),
                  Expanded(
                    child: Text(benefit, style: context.text.bodyMd.copyWith(color: t.textPrimary)),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

/// COMPONENTS 7 LedgerRow.
class AppLedgerRow extends StatelessWidget {
  const AppLedgerRow({
    required this.icon,
    required this.title,
    required this.amount,
    required this.balanceAfter,
    required this.date,
    this.note,
    this.reference,
    this.onCopied,
    this.onPressed,
    super.key,
  });

  final AppIcon icon;
  final String title;

  /// Coins, negative when they were spent.
  final int amount;
  final int balanceAfter;
  final DateTime date;

  /// What it was for, or when bonus coins expire.
  final String? note;

  /// For support; a long press copies it.
  final String? reference;
  final VoidCallback? onCopied;

  /// Opens the details of the row.
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final format = AppFormat.of(context);
    final sign = amount > 0 ? '+' : '−';
    final reference = this.reference;
    final copy = reference == null
        ? null
        : () async {
            await Clipboard.setData(ClipboardData(text: reference));
            onCopied?.call();
          };
    final row = Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.s3),
      child: AppListRow(
        crossAxisAlignment: CrossAxisAlignment.start,
        start: AppIconView(icon, size: AppSizes.iconSm, color: t.textSecondary),
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: context.text.titleSm.copyWith(color: t.textPrimary)),
            if (note case final note?)
              Text(note, style: context.text.bodySm.copyWith(color: t.textSecondary)),
            Text(format.dateTime(date), style: context.text.caption.copyWith(color: t.textTertiary)),
          ],
        ),
        end: Column(
          crossAxisAlignment: hasLargeText(context) ? CrossAxisAlignment.start : CrossAxisAlignment.end,
          children: [
            Text(
              '$sign${format.number(amount.abs())}',
              textDirection: TextDirection.ltr,
              style: context.text.numericMd.copyWith(color: amount > 0 ? t.statusSuccessFg : t.textPrimary),
            ),
            Text(
              context.l10n.ledgerBalanceAfter(format.number(balanceAfter)),
              style: context.text.caption.copyWith(color: t.textTertiary),
            ),
          ],
        ),
      ),
    );
    if (onPressed case final onPressed?) {
      return Pressable(onPressed: onPressed, onLongPress: copy, minTarget: 0, builder: (_, _) => row);
    }
    return Semantics(
      container: true,
      onLongPressHint: reference == null ? null : context.l10n.ledgerReference(reference),
      child: GestureDetector(behavior: HitTestBehavior.opaque, onLongPress: copy, child: row),
    );
  }
}

enum AppPremiumState { active, grace, onHold, paused, expired, pending }

/// COMPONENTS 7 PremiumStatusCard.
class AppPremiumStatusCard extends StatelessWidget {
  const AppPremiumStatusCard({
    required this.planName,
    required this.state,
    this.actionLabel,
    this.onAction,
    this.renewsAt,
    this.accessUntil,
    super.key,
  });

  final String planName;
  final AppPremiumState state;

  /// "Manage in Google Play". Without both no button is shown.
  final String? actionLabel;
  final VoidCallback? onAction;
  final DateTime? renewsAt;
  final DateTime? accessUntil;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    final (label, color) = switch (state) {
      AppPremiumState.active => (l10n.premiumActive, t.statusSuccessFg),
      AppPremiumState.grace => (l10n.premiumGrace, t.statusWarningFg),
      AppPremiumState.onHold => (l10n.premiumOnHold, t.statusDangerFg),
      AppPremiumState.paused => (l10n.premiumPaused, t.textSecondary),
      AppPremiumState.expired => (l10n.premiumExpired, t.textSecondary),
      AppPremiumState.pending => (l10n.premiumPending, t.statusInfoFg),
    };
    final date = renewsAt != null
        ? l10n.premiumRenews(format.date(renewsAt!))
        : accessUntil != null
        ? l10n.premiumUntil(format.date(accessUntil!))
        : null;
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: AppSpacing.s2,
        children: [
          AppListRow(
            start: AppIconView(AppIcons.premium, size: AppSizes.iconSm, color: t.featurePremium),
            content: Text(planName, style: context.text.titleMd.copyWith(color: t.textPrimary)),
            end: Text(label, style: context.text.labelMd.copyWith(color: color)),
          ),
          if (date != null) Text(date, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
          if ((actionLabel, onAction) case (final label?, final action?))
            AppButton(label: label, onPressed: action),
        ],
      ),
    );
  }
}
