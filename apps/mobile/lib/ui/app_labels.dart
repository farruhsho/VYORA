import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_format.dart';
import 'app_icons.dart';
import 'pressable.dart';

enum AppBadgeVariant { neutral, premium, coin, fresh, free, hot, ai }

/// COMPONENTS 4.2. Always has a text.
class AppBadge extends StatelessWidget {
  const AppBadge({required this.label, this.variant = AppBadgeVariant.neutral, this.icon, super.key});

  final String label;
  final AppBadgeVariant variant;
  final AppIcon? icon;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final (background, foreground) = switch (variant) {
      AppBadgeVariant.neutral => (t.badgeNeutralBg, t.badgeNeutralFg),
      AppBadgeVariant.premium => (t.badgePremiumBg, t.badgePremiumFg),
      AppBadgeVariant.coin => (t.badgeCoinBg, t.badgeCoinFg),
      AppBadgeVariant.fresh => (t.badgeNewBg, t.badgeNewFg),
      AppBadgeVariant.free => (t.badgeFreeBg, t.badgeFreeFg),
      AppBadgeVariant.hot => (t.badgeHotBg, t.badgeHotFg),
      AppBadgeVariant.ai => (t.badgeAiBg, t.badgeAiFg),
    };
    final icon = this.icon ?? (variant == AppBadgeVariant.premium ? AppIcons.premium : null);
    return Container(
      constraints: const BoxConstraints(minHeight: AppComponentSizes.badgeHeight),
      padding: const EdgeInsets.symmetric(horizontal: AppComponentSizes.badgePaddingX, vertical: 1),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(AppComponentSizes.badgeRadius),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: AppSpacing.s1,
        children: [
          if (icon != null) AppIconView(icon, size: 12, color: foreground),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: context.text.labelSm.copyWith(color: foreground),
            ),
          ),
        ],
      ),
    );
  }
}

/// COMPONENTS 4.3. A toggle with [selected], removable with [onRemove].
class AppChip extends StatelessWidget {
  const AppChip({
    required this.label,
    this.onPressed,
    this.selected,
    this.icon,
    this.onRemove,
    this.removeLabel,
    super.key,
  }) : assert(onRemove == null || removeLabel != null, 'A removable chip needs "Remove Romance"');

  final String label;
  final VoidCallback? onPressed;
  final bool? selected;
  final AppIcon? icon;
  final VoidCallback? onRemove;
  final String? removeLabel;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final isSelected = selected ?? false;
    final foreground = isSelected ? t.chipSelectedFg : t.chipFg;
    Widget body(Set<WidgetState> states) => Container(
      constraints: const BoxConstraints(minHeight: AppComponentSizes.chipHeight),
      padding: const EdgeInsets.symmetric(
        horizontal: AppComponentSizes.chipPaddingX,
        vertical: AppSpacing.s1,
      ),
      decoration: BoxDecoration(
        color: isSelected
            ? t.chipSelectedBg
            : states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)
            ? t.chipBgHover
            : t.chipBg,
        borderRadius: BorderRadius.circular(AppComponentSizes.chipRadius),
        border: Border.all(color: isSelected ? t.chipSelectedBg : t.chipBorder),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: AppComponentSizes.chipGap,
        children: [
          if (icon case final icon?) AppIconView(icon, size: AppSizes.iconXs, color: foreground),
          Flexible(
            child: Text(label, style: context.text.labelMd.copyWith(color: foreground)),
          ),
          if (onRemove != null) AppIconView(AppIcons.close, size: AppSizes.iconXs, color: foreground),
        ],
      ),
    );
    final press = onRemove ?? onPressed;
    if (press == null) return body(const {});
    return Pressable(
      onPressed: press,
      label: onRemove == null ? null : removeLabel,
      toggled: onRemove == null ? selected : null,
      radius: AppComponentSizes.chipRadius,
      minTarget: AppSizes.touchTarget,
      builder: (context, states) => body(states),
    );
  }
}

enum AppAvatarSize {
  sm(AppSizes.avatarSm),
  md(AppSizes.avatarMd),
  lg(AppSizes.avatarLg),
  xl(AppSizes.avatarXl);

  const AppAvatarSize(this.pixels);

  final double pixels;
}

/// COMPONENTS 4.4. Initials until there is a picture. Give a [label] only where the name is not written beside it.
class AppAvatar extends StatelessWidget {
  const AppAvatar({
    required this.name,
    this.image,
    this.size = AppAvatarSize.md,
    this.isPremium = false,
    this.label,
    super.key,
  });

  final String name;
  final ImageProvider? image;
  final AppAvatarSize size;
  final bool isPremium;
  final String? label;

  static String initials(String name) => name
      .trim()
      .split(RegExp(r'\s+'))
      .take(2)
      .map((word) => word.characters.firstOrNull ?? '')
      .join()
      .toUpperCase();

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final fallback = Center(
      child: Text(
        size == AppAvatarSize.sm ? initials(name).characters.firstOrNull ?? '' : initials(name),
        textScaler: TextScaler.noScaling,
        style: context.text.labelLg.copyWith(fontSize: size.pixels * 0.38, height: 1, color: t.textPrimary),
      ),
    );
    return Semantics(
      label: label,
      image: label != null,
      child: ExcludeSemantics(
        child: SizedBox.square(
          dimension: size.pixels,
          child: Stack(
            clipBehavior: Clip.none,
            fit: StackFit.expand,
            children: [
              ClipOval(
                child: ColoredBox(
                  color: t.surfaceRaised,
                  child: image == null
                      ? fallback
                      : Image(image: image!, fit: BoxFit.cover, errorBuilder: (_, _, _) => fallback),
                ),
              ),
              if (isPremium)
                PositionedDirectional(
                  end: -2,
                  bottom: -2,
                  child: Container(
                    padding: const EdgeInsets.all(2),
                    decoration: BoxDecoration(color: t.bgBase, shape: BoxShape.circle),
                    child: AppIconView(AppIcons.premium, size: size.pixels * 0.3, color: t.featurePremium),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// COMPONENTS 4.6. A price in coins, or the finished text of a store.
class AppPriceTag extends StatelessWidget {
  const AppPriceTag.coins(int this.coins, {this.compact = false, this.color, this.isLarge = false, super.key})
    : text = null,
      isFree = false;

  /// [text] comes from the store or payment provider, for example "4,99 €/month".
  const AppPriceTag.money(String this.text, {this.color, this.isLarge = false, super.key})
    : coins = null,
      compact = false,
      isFree = false;

  const AppPriceTag.free({this.isLarge = false, super.key})
    : coins = null,
      text = null,
      color = null,
      compact = false,
      isFree = true;

  final int? coins;
  final String? text;
  final bool compact;
  final bool isFree;
  final bool isLarge;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final format = AppFormat.of(context);
    final style = isLarge ? context.text.numericMd : context.text.labelLg;
    if (isFree) return Text(context.l10n.badgeFree, style: style.copyWith(color: t.statusSuccessFg));
    if (text case final text?) return Text(text, style: style.copyWith(color: color ?? t.textPrimary));
    return Semantics(
      label: format.coins(coins!),
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: AppSpacing.s1,
        children: [
          AppCoinIcon(size: isLarge ? AppSizes.iconSm : AppSizes.iconXs, color: color ?? t.featureCoin),
          Flexible(
            child: Text(
              compact ? format.number(coins!) : format.coins(coins!),
              style: style.copyWith(
                color: color ?? t.textPrimary,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
