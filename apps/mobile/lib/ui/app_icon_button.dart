import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_button.dart';
import 'app_icons.dart';
import 'pressable.dart';

/// standard: transparent. tonal: on surface 3. media: over video, on a dark disc.
enum AppIconButtonVariant { standard, tonal, media }

/// COMPONENTS 1.2.
class AppIconButton extends StatelessWidget {
  const AppIconButton({
    required this.icon,
    required this.label,
    required this.onPressed,
    this.variant = AppIconButtonVariant.standard,
    this.selected,
    this.hasDot = false,
    this.loading = false,
    this.iconSize = AppSizes.iconMd,
    super.key,
  });

  final AppIcon icon;

  /// Name for screen readers. Stays the same when a toggle changes.
  final String label;
  final VoidCallback? onPressed;
  final AppIconButtonVariant variant;

  /// Null = not a toggle.
  final bool? selected;
  final bool hasDot;
  final bool loading;
  final double iconSize;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final isMedia = variant == AppIconButtonVariant.media;
    final box = isMedia ? AppComponentSizes.playerHitTarget : AppSizes.touchTarget;
    return Pressable(
      onPressed: loading ? null : onPressed,
      label: label,
      toggled: selected,
      radius: AppRadii.full,
      minTarget: box,
      builder: (context, states) {
        final overlay = states.contains(WidgetState.pressed)
            ? tokens.overlayPressed
            : states.contains(WidgetState.hovered)
            ? tokens.overlayHover
            : Colors.transparent;
        final color = onPressed == null && !loading
            ? tokens.textDisabled
            : isMedia
            ? tokens.mediaIcon
            : tokens.textPrimary;
        return Container(
          width: box,
          height: box,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: switch (variant) {
              AppIconButtonVariant.standard => overlay,
              AppIconButtonVariant.tonal => Color.alphaBlend(overlay, tokens.surface3),
              AppIconButtonVariant.media => Color.alphaBlend(overlay, AppMediaColors.disc),
            },
          ),
          child: loading
              ? AppSpinner(size: iconSize - 4, color: color)
              : Stack(
                  clipBehavior: Clip.none,
                  children: [
                    AppIconView(icon, size: iconSize, color: color, filled: selected ?? false),
                    if (hasDot) PositionedDirectional(top: -2, end: -2, child: AppDot(border: tokens.bgBase)),
                  ],
                ),
        );
      },
    );
  }
}

/// Black behind icons and texts over a picture. Not a token of the design system yet (COMPONENTS 1.2, 6.1).
abstract final class AppMediaColors {
  static const disc = Color(0x52000000);
  static const playDisc = Color(0x7A000000);
}

/// "Something new". Always say it in the label of the widget that carries it.
class AppDot extends StatelessWidget {
  const AppDot({this.border, super.key});

  final Color? border;

  @override
  Widget build(BuildContext context) => Container(
    width: 10,
    height: 10,
    decoration: BoxDecoration(
      color: context.tokens.accentDefault,
      shape: BoxShape.circle,
      border: border == null ? null : Border.all(color: border!, width: 1.5),
    ),
  );
}

/// Button of the rail beside a video: icon 28 and the count below it.
class AppRailButton extends StatefulWidget {
  const AppRailButton({
    required this.icon,
    required this.label,
    required this.onPressed,
    this.selected,
    this.selectedColor,
    this.caption,
    this.semanticValue,
    super.key,
  });

  final AppIcon icon;
  final String label;
  final VoidCallback? onPressed;
  final bool? selected;
  final Color? selectedColor;

  /// "12.4K", or a short name when there is no count.
  final String? caption;

  /// The full count for screen readers: "12,400 likes".
  final String? semanticValue;

  @override
  State<AppRailButton> createState() => _AppRailButtonState();
}

class _AppRailButtonState extends State<AppRailButton> with SingleTickerProviderStateMixin {
  late final AnimationController _bounce = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 240),
  );

  @override
  void didUpdateWidget(AppRailButton old) {
    super.didUpdateWidget(old);
    final turnedOn = (widget.selected ?? false) && !(old.selected ?? false);
    if (turnedOn && !MediaQuery.disableAnimationsOf(context)) _bounce.forward(from: 0);
  }

  @override
  void dispose() {
    _bounce.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final selected = widget.selected ?? false;
    final value = widget.semanticValue;
    return Pressable(
      onPressed: widget.onPressed,
      label: value == null ? widget.label : '${widget.label}, $value',
      toggled: widget.selected,
      minTarget: AppComponentSizes.playerHitTarget,
      builder: (context, states) => Opacity(
        opacity: states.contains(WidgetState.pressed) ? AppOpacity.muted : 1,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          spacing: AppSpacing.sHalf,
          children: [
            ScaleTransition(
              scale: TweenSequence<double>([
                TweenSequenceItem(tween: Tween(begin: 1, end: 1.15), weight: 1),
                TweenSequenceItem(tween: Tween(begin: 1.15, end: 1), weight: 1),
              ]).animate(CurvedAnimation(parent: _bounce, curve: AppEasings.cinematic)),
              child: DecoratedBox(
                decoration: const BoxDecoration(
                  shape: BoxShape.circle,
                  boxShadow: [BoxShadow(color: AppMediaColors.disc, blurRadius: 16)],
                ),
                child: AppIconView(
                  widget.icon,
                  size: AppComponentSizes.playerIconSize,
                  filled: selected,
                  color: selected ? widget.selectedColor ?? tokens.playerIcon : tokens.playerIcon,
                ),
              ),
            ),
            if (widget.caption case final caption?)
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 72),
                child: Text(
                  caption,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: context.text.caption.copyWith(
                    color: tokens.playerText,
                    fontFeatures: const [FontFeature.tabularFigures()],
                    shadows: const [
                      Shadow(color: AppMediaColors.playDisc, blurRadius: 2),
                      Shadow(color: AppMediaColors.playDisc, blurRadius: 8),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
