import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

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

  Widget _number(BuildContext context, TextStyle style, Color color) {
    final format = AppFormat.of(context);
    final balance = this.balance;
    if (balance == null) {
      return SizedBox(
        width: style.fontSize! * 2,
        child: AppSkeleton(height: style.fontSize),
      );
    }
    return TweenAnimationBuilder<double>(
      tween: Tween(end: balance.toDouble()),
      duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : AppDurations.slow,
      curve: AppEasings.standard,
      builder: (context, value, _) => Text(format.number(value.round()), style: style.copyWith(color: color)),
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
  const AppAdOffer({this.left, this.limit, this.hours, this.isPermanent = false, this.blockedReason});

  final int? left;
  final int? limit;

  /// How long it stays open; null = unknown or permanent.
  final int? hours;
  final bool isPermanent;

  /// "You've used today's ad unlocks. Back tomorrow." The button stays visible and is disabled.
  final String? blockedReason;
}

@immutable
final class AppLockedView {
  const AppLockedView({
    required this.kind,
    this.episodeNumber,
    this.requiresAccount = false,
    this.price,
    this.balance,
    this.approximatePrice,
    this.ad,
    this.hasPlans = false,
    this.isWalletFrozen = false,
    this.opensAt,
  });

  final AppLockKind kind;

  /// Null = a film.
  final int? episodeNumber;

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
}

enum AppLockedStatus { ready, loading, unlocking, offline }

/// COMPONENTS 5.3. Shows what the resolver answered. It never decides about access, has no timers and no urgency, and "Not
/// now" is always there.
class AppLockedEpisodePanel extends StatelessWidget {
  const AppLockedEpisodePanel({
    required this.view,
    required this.onDismiss,
    this.status = AppLockedStatus.ready,
    this.notice,
    this.onUnlock,
    this.onGetCoins,
    this.onWatchAd,
    this.onSeePlans,
    this.onSignUp,
    this.onSignIn,
    super.key,
  });

  /// Null while the offers load.
  final AppLockedView? view;
  final AppLockedStatus status;

  /// What changed or failed: "The price changed to 70 coins."
  final String? notice;
  final ValueChanged<int>? onUnlock;

  /// With the number of coins that are missing.
  final ValueChanged<int>? onGetCoins;
  final VoidCallback? onWatchAd;
  final VoidCallback? onSeePlans;
  final VoidCallback? onSignUp;
  final VoidCallback? onSignIn;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final view = this.view;
    final body = view == null ? null : _body(context, view);
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Center(
          child: Container(
            width: AppComponentSizes.lockedEpisodeLockBadgeSize,
            height: AppComponentSizes.lockedEpisodeLockBadgeSize,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: t.lockedEpisodeLockBadgeBg, shape: BoxShape.circle),
            child: AppIconView(
              AppIcons.lock,
              size: AppComponentSizes.lockedEpisodeLockIconSize,
              color: t.lockedEpisodeLockIcon,
            ),
          ),
        ),
        const SizedBox(height: AppSpacing.s4),
        if (view != null)
          Semantics(
            header: true,
            child: Text(
              view.episodeNumber == null ? l10n.lockedFilmTitle : l10n.lockedTitle(view.episodeNumber!),
              textAlign: TextAlign.center,
              style: context.text.titleLg.copyWith(color: t.lockedEpisodeTitle),
            ),
          ),
        if (body != null) ...[
          const SizedBox(height: AppSpacing.s2),
          Text(
            body,
            textAlign: TextAlign.center,
            style: context.text.bodyMd.copyWith(color: t.lockedEpisodeBody),
          ),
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
        else
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: AppComponentSizes.lockedEpisodeCtaGap,
            children: _actions(context, view),
          ),
        const SizedBox(height: AppSpacing.s2),
        Center(
          child: AppButton(label: l10n.actionNotNow, variant: AppButtonVariant.link, onPressed: onDismiss),
        ),
      ],
    );
  }

  String? _body(BuildContext context, AppLockedView view) {
    final l10n = context.l10n;
    final format = AppFormat.of(context);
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
        if (view.requiresAccount) return l10n.lockedGuest;
        if (view.isWalletFrozen) return l10n.lockedWalletReview;
        final (price, balance) = (view.price, view.balance);
        if (price == null || balance == null) return null;
        return l10n.lockedHave(format.coins(balance), format.coins(price));
    }
  }

  List<Widget> _actions(BuildContext context, AppLockedView view) {
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    final canAct = status == AppLockedStatus.ready;
    final isUnlocking = status == AppLockedStatus.unlocking;
    if (view.kind case AppLockKind.region || AppLockKind.rating || AppLockKind.account) return const [];

    AppButton wide(
      String label, {
      required VoidCallback? onPressed,
      AppButtonVariant variant = AppButtonVariant.secondary,
      AppIcon? icon,
      bool loading = false,
      String? hint,
    }) => AppButton(
      label: label,
      variant: variant,
      size: AppButtonSize.lg,
      fullWidth: true,
      iconStart: icon,
      loading: loading,
      hint: hint,
      onPressed: canAct || loading ? onPressed : null,
    );

    if (view.requiresAccount) {
      return [
        wide(l10n.accountCreate, variant: AppButtonVariant.primary, onPressed: onSignUp),
        wide(l10n.accountSignIn, onPressed: onSignIn),
      ];
    }
    final price = view.price;
    final balance = view.balance;
    final ad = view.ad;
    final hasCoinWay = price != null && balance != null && !view.isWalletFrozen;
    return [
      if (hasCoinWay)
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: AppSpacing.s1,
          children: [
            if (balance >= price)
              wide(
                l10n.unlockForCoins(format.coins(price)),
                variant: AppButtonVariant.primary,
                loading: isUnlocking,
                onPressed: onUnlock == null ? null : () => onUnlock!(price),
              )
            else
              wide(
                l10n.unlockGetCoins,
                variant: AppButtonVariant.primary,
                onPressed: onGetCoins == null ? null : () => onGetCoins!(price - balance),
              ),
            if (view.approximatePrice case final amount?)
              Text(
                l10n.unlockApprox(amount),
                textAlign: TextAlign.center,
                style: context.text.bodySm.copyWith(color: context.tokens.textSecondary),
              ),
          ],
        ),
      if (ad != null)
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: AppSpacing.s1,
          children: [
            wide(
              l10n.unlockWatchAd,
              icon: AppIcons.watchAd,
              variant: hasCoinWay ? AppButtonVariant.secondary : AppButtonVariant.primary,
              hint: ad.blockedReason,
              onPressed: ad.blockedReason == null ? onWatchAd : null,
            ),
            _AdNote(ad),
          ],
        ),
      if (view.hasPlans)
        wide(
          l10n.unlockPlans,
          variant: !hasCoinWay && ad == null ? AppButtonVariant.primary : AppButtonVariant.premium,
          icon: AppIcons.premium,
          onPressed: onSeePlans,
        ),
    ];
  }
}

/// How many are left and how long one lasts, or why it is not possible now. Said before the ad, not after it.
class _AdNote extends StatelessWidget {
  const _AdNote(this.ad);

  final AppAdOffer ad;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final (left, limit) = (ad.left, ad.limit);
    final lines = [
      if (ad.blockedReason case final reason?)
        reason
      else ...[
        if (ad.isPermanent)
          l10n.unlockAdForever
        else if (ad.hours case final hours?)
          l10n.unlockAdHours(hours),
        if (left != null && limit != null) l10n.unlockAdLeft('$left', '$limit'),
      ],
    ];
    return Column(
      children: [
        for (final line in lines)
          Text(
            line,
            textAlign: TextAlign.center,
            style: context.text.bodySm.copyWith(color: context.tokens.textSecondary),
          ),
      ],
    );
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

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final format = AppFormat.of(context);
    final sign = amount > 0 ? '+' : '−';
    return Semantics(
      container: true,
      onLongPressHint: reference == null ? null : context.l10n.ledgerReference(reference!),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onLongPress: reference == null
            ? null
            : () async {
                await Clipboard.setData(ClipboardData(text: reference!));
                onCopied?.call();
              },
        child: Padding(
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
                  style: context.text.numericMd.copyWith(
                    color: amount > 0 ? t.statusSuccessFg : t.textPrimary,
                  ),
                ),
                Text(
                  context.l10n.ledgerBalanceAfter(format.number(balanceAfter)),
                  style: context.text.caption.copyWith(color: t.textTertiary),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

enum AppPremiumState { active, grace, onHold, paused, expired, pending }

/// COMPONENTS 7 PremiumStatusCard.
class AppPremiumStatusCard extends StatelessWidget {
  const AppPremiumStatusCard({
    required this.planName,
    required this.state,
    required this.actionLabel,
    required this.onAction,
    this.renewsAt,
    this.accessUntil,
    super.key,
  });

  final String planName;
  final AppPremiumState state;

  /// "Manage in App Store"
  final String actionLabel;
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
          AppButton(label: actionLabel, onPressed: onAction),
        ],
      ),
    );
  }
}
