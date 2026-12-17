import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show SemanticsRole;
import 'package:flutter/services.dart';

import '../theme/app_theme.dart';
import 'app_button.dart';
import 'app_icon_button.dart';
import 'app_icons.dart';
import 'pressable.dart';

@immutable
final class AppTab<T extends Object> {
  const AppTab(this.value, this.label, {this.hasDot = false, this.isEnabled = true});

  final T value;
  final String label;
  final bool hasDot;
  final bool isEnabled;
}

/// underline: sections of a page. segmented: two to four equal choices. pill: areas of Discover. media: over video.
enum AppTabsVariant { underline, segmented, pill, media }

/// COMPONENTS 3.1. Scrolls sideways when the labels do not fit.
class AppTabs<T extends Object> extends StatelessWidget {
  const AppTabs({
    required this.tabs,
    required this.value,
    required this.onChanged,
    this.variant = AppTabsVariant.underline,
    super.key,
  });

  final List<AppTab<T>> tabs;
  final T value;
  final ValueChanged<T> onChanged;
  final AppTabsVariant variant;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final children = [
      for (final tab in tabs) _ScrollIntoView(isActive: tab.value == value, child: _tab(context, tab)),
    ];
    final Widget row;
    if (variant == AppTabsVariant.segmented) {
      row = Container(
        padding: const EdgeInsets.symmetric(horizontal: 3),
        decoration: BoxDecoration(color: t.surface2, borderRadius: BorderRadius.circular(AppRadii.control)),
        child: Row(children: [for (final child in children) Expanded(child: child)]),
      );
    } else {
      row = SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          spacing: variant == AppTabsVariant.pill ? AppSpacing.s2 : AppSpacing.s4,
          children: children,
        ),
      );
    }
    return variant == AppTabsVariant.underline
        ? Container(
            width: double.infinity,
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: t.borderSubtle)),
            ),
            child: row,
          )
        : row;
  }

  Widget _tab(BuildContext context, AppTab<T> tab) {
    final t = context.tokens;
    final selected = tab.value == value;
    final isMedia = variant == AppTabsVariant.media;
    final color = !tab.isEnabled
        ? t.textDisabled
        : switch (variant) {
            AppTabsVariant.pill when selected => t.chipSelectedFg,
            AppTabsVariant.pill => t.chipFg,
            AppTabsVariant.media => selected ? t.mediaText : t.mediaTextSecondary,
            _ => selected ? t.textPrimary : t.textSecondary,
          };
    final label = Text(
      tab.label,
      textAlign: TextAlign.center,
      style: (isMedia ? context.text.titleSm : context.text.labelMd).copyWith(
        color: color,
        shadows: isMedia ? const [Shadow(color: AppMediaColors.playDisc, blurRadius: 6)] : null,
      ),
    );
    final content = !tab.hasDot
        ? label
        : Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 6,
            children: [
              Flexible(child: label),
              const AppDot(),
            ],
          );
    final duration = AppMotion.adaptive(context, AppDurations.base);
    return Pressable(
      onPressed: tab.isEnabled ? () => onChanged(tab.value) : null,
      selected: selected,
      label: tab.hasDot ? context.l10n.tabHasNews(tab.label) : tab.label,
      radius: variant == AppTabsVariant.pill ? AppRadii.full : AppRadii.sm,
      builder: (context, _) => switch (variant) {
        AppTabsVariant.underline || AppTabsVariant.media => AnimatedContainer(
          duration: duration,
          constraints: const BoxConstraints(minHeight: AppSizes.touchTarget),
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s1),
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(
                color: selected ? (isMedia ? t.mediaText : t.accentDefault) : Colors.transparent,
                width: 2,
              ),
            ),
          ),
          child: Center(widthFactor: 1, heightFactor: 1, child: content),
        ),
        AppTabsVariant.segmented => AnimatedContainer(
          duration: duration,
          constraints: const BoxConstraints(minHeight: 38),
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s2, vertical: AppSpacing.s1),
          decoration: BoxDecoration(
            color: selected ? t.surfaceRaised : Colors.transparent,
            borderRadius: BorderRadius.circular(AppRadii.sm),
          ),
          child: Center(heightFactor: 1, child: content),
        ),
        AppTabsVariant.pill => Container(
          constraints: const BoxConstraints(minHeight: AppComponentSizes.chipHeight),
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4, vertical: AppSpacing.s1),
          decoration: BoxDecoration(
            color: selected ? t.chipSelectedBg : t.chipBg,
            borderRadius: BorderRadius.circular(AppRadii.full),
            border: Border.all(color: selected ? t.chipSelectedBg : t.chipBorder),
          ),
          child: Center(widthFactor: 1, heightFactor: 1, child: content),
        ),
      },
    );
  }
}

/// Brings the selected tab into the visible part of its row, without moving the page around it.
class _ScrollIntoView extends StatefulWidget {
  const _ScrollIntoView({required this.isActive, required this.child});

  final bool isActive;
  final Widget child;

  @override
  State<_ScrollIntoView> createState() => _ScrollIntoViewState();
}

class _ScrollIntoViewState extends State<_ScrollIntoView> {
  @override
  void initState() {
    super.initState();
    if (widget.isActive) _scroll(Duration.zero);
  }

  @override
  void didUpdateWidget(_ScrollIntoView old) {
    super.didUpdateWidget(old);
    if (widget.isActive && !old.isActive) _scroll(AppMotion.adaptive(context, AppDurations.base));
  }

  void _scroll(Duration duration) => WidgetsBinding.instance.addPostFrameCallback((_) {
    if (!mounted) return;
    final position = Scrollable.maybeOf(context, axis: Axis.horizontal)?.position;
    final box = context.findRenderObject();
    // A page under another one is not laid out; its tabs are scrolled when it shows again.
    if (position == null || box is! RenderBox || !box.hasSize) return;
    unawaited(position.ensureVisible(box, alignment: 0.5, duration: duration, curve: AppEasings.standard));
  });

  @override
  Widget build(BuildContext context) => widget.child;
}

/// One area of the app, in the tab bar and in the rail.
@immutable
final class AppDestination {
  const AppDestination({required this.icon, required this.label, this.hasDot = false});

  final AppIcon icon;
  final String label;
  final bool hasDot;
}

/// COMPONENTS 3.2. Labels are always visible and may take two lines.
class AppBottomTabBar extends StatelessWidget {
  const AppBottomTabBar({
    required this.destinations,
    required this.currentIndex,
    required this.onSelected,
    super.key,
  });

  final List<AppDestination> destinations;
  final int currentIndex;

  /// Also called for the active tab: go back to its start.
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Container(
      decoration: BoxDecoration(
        color: t.surface1,
        border: Border(top: BorderSide(color: t.borderSubtle)),
      ),
      child: SafeArea(
        top: false,
        child: Semantics(
          role: SemanticsRole.navigation,
          explicitChildNodes: true,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final (index, destination) in destinations.indexed)
                Expanded(
                  child: _DestinationButton(
                    destination,
                    selected: index == currentIndex,
                    onPressed: () => onSelected(index),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// COMPONENTS 3.2, from 840 px on.
class AppNavRail extends StatelessWidget {
  const AppNavRail({
    required this.destinations,
    required this.currentIndex,
    required this.onSelected,
    super.key,
  });

  final List<AppDestination> destinations;
  final int currentIndex;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Container(
      width: AppSizes.sidebarCollapsed + AppSpacing.s4,
      decoration: BoxDecoration(
        color: t.surface1,
        border: BorderDirectional(end: BorderSide(color: t.borderSubtle)),
      ),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(vertical: AppSpacing.s4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: AppSpacing.s2,
            children: [
              for (final (index, destination) in destinations.indexed)
                _DestinationButton(
                  destination,
                  selected: index == currentIndex,
                  onPressed: () => onSelected(index),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DestinationButton extends StatelessWidget {
  const _DestinationButton(this.destination, {required this.selected, required this.onPressed});

  final AppDestination destination;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final color = selected ? t.textPrimary : t.textTertiary;
    return Pressable(
      onPressed: onPressed,
      selected: selected,
      label: destination.hasDot ? context.l10n.tabHasNews(destination.label) : destination.label,
      radius: AppRadii.sm,
      minTarget: AppSizes.tabbarHeight,
      builder: (context, states) => Opacity(
        opacity: states.contains(WidgetState.pressed) ? AppOpacity.muted : 1,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            spacing: 2,
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  AppIconView(destination.icon, color: color, filled: selected),
                  if (destination.hasDot)
                    PositionedDirectional(top: -2, end: -4, child: AppDot(border: t.surface1)),
                ],
              ),
              // Five labels share one line, so they grow to 1.3 at most; screen readers read the full name anyway.
              MediaQuery.withClampedTextScaling(
                maxScaleFactor: 1.3,
                child: Text(
                  destination.label,
                  maxLines: 2,
                  textAlign: TextAlign.center,
                  overflow: TextOverflow.ellipsis,
                  style: context.text.caption.copyWith(color: color, height: 1.15),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// COMPONENTS 3.2. Use [AppTopBar.media] over video.
class AppTopBar extends StatelessWidget implements PreferredSizeWidget {
  const AppTopBar({this.title, this.center, this.actions = const [], this.onBack, super.key})
    : isOverVideo = false;

  const AppTopBar.media({this.title, this.center, this.actions = const [], this.onBack, super.key})
    : isOverVideo = true;

  final String? title;

  /// Instead of a title, for example the tabs of the feed.
  final Widget? center;

  /// At most three icon buttons, or the balance.
  final List<Widget> actions;

  /// Null = show the arrow when there is a page to go back to.
  final VoidCallback? onBack;
  final bool isOverVideo;

  @override
  Size get preferredSize => const Size.fromHeight(AppSizes.topbarHeight);

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final canGoBack = onBack != null || (ModalRoute.canPopOf(context) ?? false);
    final bar = AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: SafeArea(
        bottom: false,
        // The bar has a fixed height on every page, so its text stops growing at 1.5.
        child: MediaQuery.withClampedTextScaling(
          maxScaleFactor: 1.5,
          child: Container(
            constraints: const BoxConstraints(minHeight: AppSizes.topbarHeight),
            padding: EdgeInsetsDirectional.only(
              start: canGoBack ? AppSpacing.s1 : AppSpacing.s4,
              end: AppSpacing.s1,
            ),
            child: Row(
              children: [
                if (canGoBack)
                  AppIconButton(
                    icon: AppIcons.back,
                    label: context.l10n.actionBack,
                    variant: isOverVideo ? AppIconButtonVariant.media : AppIconButtonVariant.standard,
                    onPressed: onBack ?? () => Navigator.maybePop(context),
                  ),
                if (canGoBack) const SizedBox(width: AppSpacing.s1),
                Expanded(
                  child:
                      center ??
                      Semantics(
                        header: true,
                        namesRoute: true,
                        child: Text(
                          title ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: (isOverVideo ? context.text.titleSm : context.text.titleLg).copyWith(
                            color: isOverVideo ? t.mediaText : t.textPrimary,
                          ),
                        ),
                      ),
                ),
                ...actions,
              ],
            ),
          ),
        ),
      ),
    );
    if (!isOverVideo) return ColoredBox(color: t.bgBase, child: bar);
    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [t.playerScrimTop, t.playerScrimTop.withValues(alpha: 0)],
        ),
      ),
      child: bar,
    );
  }
}

/// COMPONENTS 3.3. The button stays for keyboard and switch users; lists may also load when it scrolls into view.
class AppLoadMore extends StatelessWidget {
  const AppLoadMore({required this.hasMore, required this.loading, required this.onLoadMore, super.key});

  final bool hasMore;
  final bool loading;
  final VoidCallback onLoadMore;

  @override
  Widget build(BuildContext context) => !hasMore
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.all(AppSpacing.s4),
          child: Center(
            child: AppButton(label: context.l10n.actionLoadMore, loading: loading, onPressed: onLoadMore),
          ),
        );
}

/// COMPONENTS 3.4 for registration and onboarding: how far one is, in words and as a bar.
class AppStepProgress extends StatelessWidget {
  const AppStepProgress({required this.current, required this.total, super.key})
    : assert(current > 0 && current <= total);

  final int current;
  final int total;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: AppSpacing.s2,
      children: [
        Text(
          context.l10n.stepOf('$current', '$total'),
          style: context.text.labelMd.copyWith(color: t.textSecondary),
        ),
        Row(
          spacing: AppSpacing.s1,
          children: [
            for (var step = 1; step <= total; step++)
              Expanded(
                child: AnimatedContainer(
                  duration: AppMotion.adaptive(context, AppDurations.base),
                  height: 4,
                  decoration: BoxDecoration(
                    color: step <= current ? t.accentDefault : t.surfaceRaised,
                    borderRadius: BorderRadius.circular(AppRadii.full),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}
