import 'dart:async';

import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_button.dart';
import 'app_icon_button.dart';
import 'app_icons.dart';

/// COMPONENTS 4.13. Says what happened and offers one helpful next step.
class AppEmptyState extends StatelessWidget {
  const AppEmptyState({
    required this.icon,
    required this.title,
    required this.body,
    this.action,
    this.secondaryAction,
    this.reference,
    super.key,
  });

  final AppIcon icon;
  final String title;
  final String body;
  final AppButton? action;
  final AppButton? secondaryAction;

  /// "Reference: …" of a failed request, for support. Can be selected and copied.
  final String? reference;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.s6),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 400),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              AppIconView(icon, size: AppSizes.iconXl, color: tokens.textSecondary),
              const SizedBox(height: AppSpacing.s4),
              Semantics(
                header: true,
                child: Text(
                  title,
                  textAlign: TextAlign.center,
                  style: context.text.titleMd.copyWith(color: tokens.textPrimary),
                ),
              ),
              const SizedBox(height: AppSpacing.s2),
              Text(
                body,
                textAlign: TextAlign.center,
                style: context.text.bodyMd.copyWith(color: tokens.textSecondary),
              ),
              if (action case final action?) ...[const SizedBox(height: AppSpacing.s5), action],
              if (secondaryAction case final action?) ...[const SizedBox(height: AppSpacing.s3), action],
              if (reference case final reference?) ...[
                const SizedBox(height: AppSpacing.s5),
                SelectableText(
                  reference,
                  textAlign: TextAlign.center,
                  style: context.text.monoMd.copyWith(color: tokens.textTertiary),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

enum AppBannerVariant { info, success, warning, danger, premium }

/// COMPONENTS 4.14. Stays until the reason is gone.
class AppBanner extends StatelessWidget {
  const AppBanner({
    required this.body,
    this.title,
    this.variant = AppBannerVariant.info,
    this.icon,
    this.actionLabel,
    this.onAction,
    this.onDismiss,
    super.key,
  });

  final String? title;
  final String body;
  final AppBannerVariant variant;
  final AppIcon? icon;
  final String? actionLabel;
  final VoidCallback? onAction;
  final VoidCallback? onDismiss;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final (background, foreground, defaultIcon) = switch (variant) {
      AppBannerVariant.info => (t.statusInfoSubtle, t.statusInfoFg, AppIcons.info),
      AppBannerVariant.success => (t.statusSuccessSubtle, t.statusSuccessFg, AppIcons.checkCircle),
      AppBannerVariant.warning => (t.statusWarningSubtle, t.statusWarningFg, AppIcons.alert),
      AppBannerVariant.danger => (t.statusDangerSubtle, t.statusDangerFg, AppIcons.error),
      AppBannerVariant.premium => (t.featurePremiumSubtle, t.featurePremium, AppIcons.premium),
    };
    return Semantics(
      container: true,
      liveRegion: true,
      child: Container(
        padding: const EdgeInsetsDirectional.fromSTEB(
          AppSpacing.s4,
          AppSpacing.s3,
          AppSpacing.s2,
          AppSpacing.s3,
        ),
        decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(AppRadii.card)),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.sHalf),
              child: AppIconView(icon ?? defaultIcon, size: AppSizes.iconSm, color: foreground),
            ),
            const SizedBox(width: AppSpacing.s3),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (title case final title?)
                    Text(title, style: context.text.titleSm.copyWith(color: t.textPrimary)),
                  Text(body, style: context.text.bodyMd.copyWith(color: t.textPrimary)),
                  if (actionLabel case final label?)
                    AppButton(label: label, variant: AppButtonVariant.link, onPressed: onAction),
                ],
              ),
            ),
            if (onDismiss != null)
              AppIconButton(
                icon: AppIcons.close,
                iconSize: AppSizes.iconSm,
                label: context.l10n.actionDismiss,
                onPressed: onDismiss,
              ),
          ],
        ),
      ),
    );
  }
}

enum AppSkeletonShape { text, poster, cover, row }

/// COMPONENTS 4.12. Appears after 300 ms, so quick answers do not flash. Announce loading once on the container.
class AppSkeleton extends StatefulWidget {
  const AppSkeleton({this.shape = AppSkeletonShape.text, this.width, this.height, super.key});

  final AppSkeletonShape shape;
  final double? width;
  final double? height;

  @override
  State<AppSkeleton> createState() => _AppSkeletonState();
}

class _AppSkeletonState extends State<AppSkeleton> with SingleTickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 700), // there and back: 1.4 s
  );
  Timer? _delay;
  bool _visible = false;

  @override
  void initState() {
    super.initState();
    _delay = Timer(AppDurations.skeletonDelay, () => setState(() => _visible = true));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _pulse.stop();
    } else if (!_pulse.isAnimating) {
      _pulse.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _delay?.cancel();
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    Widget block({double? aspect, double radius = AppRadii.xs, double? height}) {
      final box = AnimatedBuilder(
        animation: _pulse,
        builder: (context, _) => Container(
          width: widget.width,
          height: widget.height ?? height,
          decoration: BoxDecoration(
            color: _visible ? Color.lerp(tokens.surface2, tokens.surface3, _pulse.value) : Colors.transparent,
            borderRadius: BorderRadius.circular(radius),
          ),
        ),
      );
      return aspect == null ? box : AspectRatio(aspectRatio: aspect, child: box);
    }

    return ExcludeSemantics(
      child: switch (widget.shape) {
        AppSkeletonShape.text => block(height: 16),
        AppSkeletonShape.poster => block(aspect: AppAspect.poster, radius: AppComponentSizes.posterRadius),
        AppSkeletonShape.cover => block(aspect: AppAspect.cover, radius: AppComponentSizes.posterRadius),
        AppSkeletonShape.row => block(height: 56, radius: AppRadii.card),
      },
    );
  }
}

enum AppToastVariant { neutral, success, error, reward }

@immutable
final class AppToast {
  const AppToast(this.message, {this.variant = AppToastVariant.neutral, this.actionLabel, this.onAction});

  final String message;
  final AppToastVariant variant;
  final String? actionLabel;
  final VoidCallback? onAction;

  Duration get duration => Duration(seconds: actionLabel == null ? 4 : 8);
}

/// Shows one toast at a time and keeps the others waiting. Sits above the navigator: `AppToasts.show(context, AppToast(...))`.
class AppToasts extends StatefulWidget {
  const AppToasts({required this.child, super.key});

  final Widget child;

  static void show(BuildContext context, AppToast toast) =>
      context.findAncestorStateOfType<_AppToastsState>()!._add(toast);

  @override
  State<AppToasts> createState() => _AppToastsState();
}

class _AppToastsState extends State<AppToasts> {
  final _waiting = <AppToast>[];
  AppToast? _current;
  Timer? _timer;

  void _add(AppToast toast) {
    // The same message twice says nothing new: show it again for its full time.
    if (_current != null && _current!.message != toast.message) {
      _waiting.add(toast);
    } else {
      _show(toast);
    }
  }

  void _show(AppToast toast) {
    setState(() => _current = toast);
    _resume();
  }

  /// Screen readers need longer, and a finger or pointer on the toast stops the clock.
  void _resume() {
    final toast = _current;
    if (toast == null) return;
    _timer?.cancel();
    _timer = Timer(toast.duration * (MediaQuery.accessibleNavigationOf(context) ? 3 : 1), _next);
  }

  void _next() {
    _timer?.cancel();
    setState(() => _current = null);
    if (_waiting.isNotEmpty) _show(_waiting.removeAt(0));
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    final toast = _current;
    return Stack(
      children: [
        widget.child,
        PositionedDirectional(
          start: AppSpacing.s4,
          end: context.isWide ? null : AppSpacing.s4,
          bottom:
              (media.viewInsets.bottom > 0 ? media.viewInsets.bottom : media.viewPadding.bottom) +
              (context.isWide ? AppSpacing.s4 : AppSizes.tabbarHeight + AppSpacing.s3),
          child: AnimatedSwitcher(
            duration: AppMotion.adaptive(context, AppDurations.base),
            transitionBuilder: (child, animation) => FadeTransition(
              opacity: animation,
              child: SlideTransition(
                position: Tween(
                  begin: MediaQuery.disableAnimationsOf(context) ? Offset.zero : const Offset(0, 0.15),
                  end: Offset.zero,
                ).animate(animation),
                child: child,
              ),
            ),
            child: toast == null
                ? const SizedBox.shrink()
                : MouseRegion(
                    key: ObjectKey(toast),
                    onEnter: (_) => _timer?.cancel(),
                    onExit: (_) => _resume(),
                    child: AppToastView(toast, onAction: _next),
                  ),
          ),
        ),
      ],
    );
  }
}

class AppToastView extends StatelessWidget {
  const AppToastView(this.toast, {this.onAction, super.key});

  final AppToast toast;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final icon = switch (toast.variant) {
      AppToastVariant.neutral => null,
      AppToastVariant.success => AppIconView(
        AppIcons.checkCircle,
        size: AppSizes.iconSm,
        color: t.statusSuccessFg,
      ),
      AppToastVariant.error => AppIconView(AppIcons.error, size: AppSizes.iconSm, color: t.statusDangerFg),
      AppToastVariant.reward => AppCoinIcon(size: AppSizes.iconSm, color: t.featureCoin),
    };
    return Semantics(
      container: true,
      liveRegion: true,
      child: Material(
        type: MaterialType.transparency,
        child: Container(
          constraints: const BoxConstraints(maxWidth: 480, minHeight: AppSizes.touchTarget),
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4, vertical: AppSpacing.s2),
          decoration: BoxDecoration(
            color: t.surfaceRaised,
            borderRadius: BorderRadius.circular(AppRadii.card),
            border: Border.all(color: t.borderDefault),
            boxShadow: t.shadowE3,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[icon, const SizedBox(width: AppSpacing.s3)],
              Flexible(
                child: Text(toast.message, style: context.text.bodyMd.copyWith(color: t.textPrimary)),
              ),
              if (toast.actionLabel case final label?) ...[
                const SizedBox(width: AppSpacing.s4),
                AppButton(
                  label: label,
                  variant: AppButtonVariant.link,
                  onPressed: () {
                    toast.onAction?.call();
                    onAction?.call();
                  },
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
