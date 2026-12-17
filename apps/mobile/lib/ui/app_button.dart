import 'dart:async';

import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_dialog.dart';
import 'app_icons.dart';
import 'pressable.dart';

enum AppButtonVariant { primary, secondary, ghost, danger, premium, link }

enum AppButtonSize { sm, md, lg }

/// COMPONENTS 1.1. One primary button per view. Labels wrap and are never cut off.
class AppButton extends StatelessWidget {
  const AppButton({
    required this.label,
    required this.onPressed,
    this.variant = AppButtonVariant.secondary,
    this.size = AppButtonSize.md,
    this.iconStart,
    this.iconEnd,
    this.trailing,
    this.loading = false,
    this.fullWidth = false,
    this.hint,
    this.confirm,
    this.autofocus = false,
    this.notes = const [],
    super.key,
  });

  const AppButton.primary({
    required this.label,
    required this.onPressed,
    this.size = AppButtonSize.md,
    this.iconStart,
    this.iconEnd,
    this.trailing,
    this.loading = false,
    this.fullWidth = false,
    this.hint,
    this.confirm,
    this.autofocus = false,
    this.notes = const [],
    super.key,
  }) : variant = AppButtonVariant.primary;

  /// Verb plus object: "Unlock episode".
  final String label;

  /// Null = disabled. Say next to the button why, and repeat it in [hint].
  final VoidCallback? onPressed;
  final AppButtonVariant variant;
  final AppButtonSize size;
  final AppIcon? iconStart;
  final AppIcon? iconEnd;

  /// For example an `AppPriceTag` behind the label.
  final Widget? trailing;

  /// Keeps label and width; presses are ignored.
  final bool loading;
  final bool fullWidth;
  final String? hint;

  /// Asks first.
  final AppConfirm? confirm;
  final bool autofocus;

  /// Price, duration and conditions under the label, inside the button, so they are read before the tap (QUALITY_BAR 3).
  /// The label then starts at the edge instead of the centre.
  final List<String> notes;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final (minHeight, paddingX, iconSize) = switch (size) {
      AppButtonSize.sm => (
        AppComponentSizes.buttonHeightSm,
        AppComponentSizes.buttonPaddingXSm,
        AppComponentSizes.buttonIconSizeSm,
      ),
      AppButtonSize.md => (
        AppComponentSizes.buttonHeightMd,
        AppComponentSizes.buttonPaddingXMd,
        AppComponentSizes.buttonIconSizeMd,
      ),
      AppButtonSize.lg => (
        AppComponentSizes.buttonHeightLg,
        AppComponentSizes.buttonPaddingXLg,
        AppComponentSizes.buttonIconSizeLg,
      ),
    };
    final isLink = variant == AppButtonVariant.link;
    final startIcon = iconStart ?? (variant == AppButtonVariant.premium ? AppIcons.premium : null);
    final press = loading || onPressed == null ? null : () => unawaited(_press(context));

    return Pressable(
      onPressed: press,
      hint: hint,
      autofocus: autofocus,
      radius: AppComponentSizes.buttonRadius,
      builder: (context, states) {
        final disabled = onPressed == null;
        final colors = _ButtonColors.of(tokens, variant, states, disabled: disabled);
        final labelText = Text(
          label,
          textAlign: TextAlign.center,
          style: (size == AppButtonSize.sm ? context.text.labelMd : context.text.labelLg).copyWith(
            color: colors.foreground,
            decoration: isLink ? TextDecoration.underline : null,
            decorationColor: colors.foreground,
          ),
        );
        if (notes.isNotEmpty) {
          return _withNotes(
            context,
            colors,
            labelText,
            iconSize: iconSize,
            minHeight: minHeight,
            states: states,
          );
        }
        final (spinnerSize, spinnerGap) = size == AppButtonSize.lg ? (16.0, 8.0) : (12.0, 4.0);
        final isRtl = Directionality.of(context) == TextDirection.rtl;
        final content = Row(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          spacing: AppComponentSizes.buttonGap,
          children: [
            if (startIcon != null)
              loading
                  ? SizedBox.square(
                      dimension: iconSize,
                      child: Center(
                        child: AppSpinner(size: iconSize - 4, color: colors.foreground),
                      ),
                    )
                  : AppIconView(startIcon, size: iconSize, color: colors.icon),
            Flexible(
              // Without an icon the spinner uses the padding, so the width stays the same.
              child: loading && startIcon == null
                  ? Transform.translate(
                      offset: Offset((spinnerSize + spinnerGap) / 2 * (isRtl ? -1 : 1), 0),
                      child: Stack(
                        clipBehavior: Clip.none,
                        alignment: Alignment.center,
                        children: [
                          labelText,
                          PositionedDirectional(
                            start: -spinnerSize - spinnerGap,
                            child: AppSpinner(size: spinnerSize, color: colors.foreground),
                          ),
                        ],
                      ),
                    )
                  : labelText,
            ),
            if (trailing case final trailing?) trailing,
            if (iconEnd case final icon?) AppIconView(icon, size: iconSize, color: colors.icon),
          ],
        );
        return AnimatedScale(
          scale: states.contains(WidgetState.pressed) ? 0.98 : 1,
          duration: AppMotion.adaptive(context, AppDurations.instant),
          child: Container(
            width: fullWidth ? double.infinity : null,
            constraints: BoxConstraints(minHeight: isLink ? 0 : minHeight),
            padding: EdgeInsets.symmetric(horizontal: isLink ? 0 : paddingX, vertical: AppSpacing.s1),
            decoration: BoxDecoration(
              color: colors.background,
              borderRadius: BorderRadius.circular(AppComponentSizes.buttonRadius),
              border: colors.border == null
                  ? null
                  : Border.all(color: colors.border!, width: AppComponentSizes.buttonBorderWidth),
            ),
            child: fullWidth || !isLink ? Center(widthFactor: 1, heightFactor: 1, child: content) : content,
          ),
        );
      },
    );
  }

  Widget _withNotes(
    BuildContext context,
    _ButtonColors colors,
    Text label, {
    required double iconSize,
    required double minHeight,
    required Set<WidgetState> states,
  }) {
    final startIcon = iconStart ?? (variant == AppButtonVariant.premium ? AppIcons.premium : null);
    final noteColor = onPressed == null ? colors.foreground : colors.foreground.withValues(alpha: 0.8);
    return AnimatedScale(
      scale: states.contains(WidgetState.pressed) ? 0.98 : 1,
      duration: AppMotion.adaptive(context, AppDurations.instant),
      child: Container(
        width: fullWidth ? double.infinity : null,
        constraints: BoxConstraints(minHeight: minHeight),
        padding: const EdgeInsetsDirectional.fromSTEB(
          AppSpacing.s4,
          AppSpacing.s3,
          AppSpacing.s3,
          AppSpacing.s3,
        ),
        decoration: BoxDecoration(
          color: colors.background,
          borderRadius: BorderRadius.circular(AppComponentSizes.buttonRadius),
          border: colors.border == null
              ? null
              : Border.all(color: colors.border!, width: AppComponentSizes.buttonBorderWidth),
        ),
        child: Row(
          spacing: AppSpacing.s3,
          children: [
            if (startIcon != null)
              loading
                  ? AppSpinner(size: iconSize - 4, color: colors.foreground)
                  : AppIconView(startIcon, size: iconSize, color: colors.icon),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  Text(label.data!, style: label.style),
                  for (final note in notes) Text(note, style: context.text.bodySm.copyWith(color: noteColor)),
                ],
              ),
            ),
            if (trailing case final trailing?) trailing,
            if (iconEnd case final icon?) AppIconView(icon, size: iconSize, color: colors.icon),
          ],
        ),
      ),
    );
  }

  Future<void> _press(BuildContext context) async {
    final question = confirm;
    if (question != null && !await showAppConfirm(context, question)) return;
    onPressed?.call();
  }
}

final class _ButtonColors {
  const _ButtonColors(this.background, this.foreground, {this.border, Color? icon})
    : icon = icon ?? foreground;

  final Color? background;
  final Color foreground;
  final Color icon;
  final Color? border;

  static _ButtonColors of(
    AppTokens t,
    AppButtonVariant variant,
    Set<WidgetState> states, {
    required bool disabled,
  }) {
    if (disabled) {
      return switch (variant) {
        AppButtonVariant.link || AppButtonVariant.ghost => _ButtonColors(null, t.buttonDisabledFg),
        _ => _ButtonColors(t.buttonDisabledBg, t.buttonDisabledFg, border: t.buttonDisabledBorder),
      };
    }
    Color pick(Color normal, Color hover, Color pressed) => states.contains(WidgetState.pressed)
        ? pressed
        : states.contains(WidgetState.hovered)
        ? hover
        : normal;
    return switch (variant) {
      AppButtonVariant.primary => _ButtonColors(
        pick(t.buttonPrimaryBg, t.buttonPrimaryBgHover, t.buttonPrimaryBgPressed),
        t.buttonPrimaryFg,
      ),
      AppButtonVariant.secondary || AppButtonVariant.premium => _ButtonColors(
        pick(t.buttonSecondaryBg, t.buttonSecondaryBgHover, t.buttonSecondaryBgPressed),
        t.buttonSecondaryFg,
        border: t.buttonSecondaryBorder,
        icon: variant == AppButtonVariant.premium ? t.featurePremium : null,
      ),
      AppButtonVariant.ghost => _ButtonColors(
        pick(t.buttonGhostBg, t.buttonGhostBgHover, t.buttonGhostBgPressed),
        t.buttonGhostFg,
      ),
      AppButtonVariant.danger => _ButtonColors(
        pick(t.buttonDangerBg, t.buttonDangerBgHover, t.buttonDangerBgPressed),
        t.buttonDangerFg,
      ),
      AppButtonVariant.link => _ButtonColors(null, t.textLink),
    };
  }
}

class AppSpinner extends StatelessWidget {
  const AppSpinner({this.size = 24, this.color, this.label, super.key});

  final double size;
  final Color? color;

  /// Read aloud; leave out next to a text that says the same.
  final String? label;

  @override
  Widget build(BuildContext context) {
    final spinner = SizedBox.square(
      dimension: size,
      child: CircularProgressIndicator(
        strokeWidth: size >= 24 ? 2.5 : 2,
        color: color ?? context.tokens.accentDefault,
      ),
    );
    return label == null
        ? ExcludeSemantics(child: spinner)
        : Semantics(
            label: label,
            liveRegion: true,
            child: ExcludeSemantics(child: spinner),
          );
  }
}
