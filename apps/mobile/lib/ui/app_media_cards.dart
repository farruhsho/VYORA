import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_format.dart';
import 'app_icon_button.dart';
import 'app_icons.dart';
import 'app_labels.dart';
import 'app_layout.dart';
import 'pressable.dart';

/// Picture of a series or an episode: its main colour at once, the picture when it arrives, the title when it cannot load.
class AppPicture extends StatelessWidget {
  const AppPicture({required this.image, this.color, this.fallbackTitle, this.radius = 0, super.key});

  final ImageProvider? image;
  final Color? color;
  final String? fallbackTitle;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final fallback = fallbackTitle == null
        ? const SizedBox.expand()
        : Center(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.s2),
              child: Text(
                fallbackTitle!,
                textAlign: TextAlign.center,
                maxLines: 4,
                overflow: TextOverflow.ellipsis,
                style: context.text.titleSm.copyWith(color: t.textSecondary),
              ),
            ),
          );
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: ColoredBox(
        color: color ?? t.posterPlaceholder,
        child: image == null
            ? fallback
            : Image(
                image: image!,
                fit: BoxFit.cover,
                width: double.infinity,
                height: double.infinity,
                excludeFromSemantics: true,
                errorBuilder: (_, _, _) => fallback,
                frameBuilder: (context, child, frame, wasLoaded) => wasLoaded
                    ? child
                    : AnimatedOpacity(
                        opacity: frame == null ? 0 : 1,
                        duration: AppMotion.adaptive(context, AppDurations.fade),
                        child: child,
                      ),
              ),
      ),
    );
  }

  /// "#1B2030" from the API; null when it is missing or not a colour.
  static Color? parseColor(String? hex) {
    final value = hex != null && hex.length == 7 && hex.startsWith('#')
        ? int.tryParse(hex.substring(1), radix: 16)
        : null;
    return value == null ? null : Color(0xFF000000 | value);
  }
}

/// What a card shows of a series. Screens fill it from the models of the API.
@immutable
final class AppSeriesView {
  const AppSeriesView({
    required this.title,
    required this.meta,
    this.image,
    this.color,
    this.badges = const [],
    this.progress,
  });

  final String title;

  /// "62 episodes · Romance"
  final String meta;
  final ImageProvider? image;
  final Color? color;
  final List<AppBadge> badges;

  /// 0 to 1, for series that were started.
  final double? progress;
}

enum _PosterForm { tall, ranked, hero, row }

/// COMPONENTS 4.1. The whole card is one button with one name.
class AppSeriesPoster extends StatelessWidget {
  /// For rails ([width] 112) and grids (no width).
  const AppSeriesPoster(this.series, {required this.onPressed, this.width, super.key})
    : _form = _PosterForm.tall,
      rank = null;

  /// Trending: the place stands beside the poster.
  const AppSeriesPoster.ranked(this.series, {required int this.rank, required this.onPressed, super.key})
    : _form = _PosterForm.ranked,
      width = AppComponentSizes.posterWidthMobile;

  /// 16:9 at the top of Discover.
  const AppSeriesPoster.hero(this.series, {required this.onPressed, super.key})
    : _form = _PosterForm.hero,
      rank = null,
      width = null;

  /// Search result.
  const AppSeriesPoster.row(this.series, {required this.onPressed, super.key})
    : _form = _PosterForm.row,
      rank = null,
      width = null;

  final AppSeriesView series;
  final VoidCallback onPressed;
  final double? width;
  final int? rank;
  final _PosterForm _form;

  @override
  Widget build(BuildContext context) {
    final badges = series.badges.take(2).toList();
    final name = [
      if (rank != null) '$rank',
      series.title,
      series.meta,
      for (final badge in badges) badge.label,
    ];
    return Pressable(
      onPressed: onPressed,
      label: name.where((part) => part.isNotEmpty).join(', '),
      radius: AppComponentSizes.posterRadius,
      minTarget: 0,
      builder: (context, states) => Opacity(
        opacity: states.contains(WidgetState.pressed) ? AppOpacity.muted : 1,
        child: switch (_form) {
          _PosterForm.tall => SizedBox(width: width, child: _tall(context, badges)),
          _PosterForm.ranked => _ranked(context, badges),
          _PosterForm.hero => _hero(context, badges),
          _PosterForm.row => _row(context, badges),
        },
      ),
    );
  }

  Widget _picture(BuildContext context, double aspect, List<AppBadge> badges) => AspectRatio(
    aspectRatio: aspect,
    child: Stack(
      fit: StackFit.expand,
      children: [
        AppPicture(
          image: series.image,
          color: series.color,
          fallbackTitle: series.title,
          radius: AppComponentSizes.posterRadius,
        ),
        if (badges.isNotEmpty)
          PositionedDirectional(
            top: AppComponentSizes.posterBadgeInset,
            start: AppComponentSizes.posterBadgeInset,
            end: AppComponentSizes.posterBadgeInset,
            child: Wrap(spacing: AppSpacing.s1, runSpacing: AppSpacing.s1, children: badges),
          ),
        if (series.progress case final progress?)
          PositionedDirectional(
            start: AppSpacing.s2,
            end: AppSpacing.s2,
            bottom: AppSpacing.s2,
            child: AppProgressLine(progress),
          ),
      ],
    ),
  );

  List<Widget> _texts(BuildContext context, {int titleLines = 2}) {
    final t = context.tokens;
    return [
      Text(
        series.title,
        maxLines: titleLines,
        overflow: TextOverflow.ellipsis,
        style: context.text.titleSm.copyWith(color: t.posterTitle),
      ),
      if (series.meta.isNotEmpty)
        Text(
          series.meta,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: context.text.caption.copyWith(color: t.posterMeta),
        ),
    ];
  }

  Widget _tall(BuildContext context, List<AppBadge> badges) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    mainAxisSize: MainAxisSize.min,
    children: [
      _picture(context, AppAspect.poster, badges),
      const SizedBox(height: AppSpacing.s2),
      ..._texts(context),
    ],
  );

  Widget _ranked(BuildContext context, List<AppBadge> badges) => Row(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: AppSpacing.s2,
    children: [
      Text('$rank', style: context.text.displayMd.copyWith(color: context.tokens.textTertiary)),
      SizedBox(width: width, child: _tall(context, badges)),
    ],
  );

  Widget _hero(BuildContext context, List<AppBadge> badges) {
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        _picture(context, AppAspect.landscape, badges),
        const SizedBox(height: AppSpacing.s3),
        Text(series.title, style: context.text.displayMd.copyWith(color: t.textPrimary)),
        Text(series.meta, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
      ],
    );
  }

  Widget _row(BuildContext context, List<AppBadge> badges) => Row(
    spacing: AppSpacing.s3,
    children: [
      SizedBox(
        width: 56,
        height: 84,
        child: AppPicture(image: series.image, color: series.color, radius: AppRadii.xs),
      ),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          spacing: AppSpacing.s1,
          children: [
            ..._texts(context),
            if (badges.isNotEmpty) Wrap(spacing: AppSpacing.s1, runSpacing: AppSpacing.s1, children: badges),
          ],
        ),
      ),
    ],
  );
}

/// Watched part of a video. Runs left to right in every language, as on every player.
class AppProgressLine extends StatelessWidget {
  const AppProgressLine(this.value, {this.height = 3, super.key});

  final double value;
  final double height;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Directionality(
      textDirection: TextDirection.ltr,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(height),
        child: SizedBox(
          height: height,
          child: ColoredBox(
            color: t.mediaTrack,
            child: FractionallySizedBox(
              alignment: Alignment.centerLeft,
              widthFactor: value.clamp(0, 1),
              child: ColoredBox(color: t.mediaPlayed),
            ),
          ),
        ),
      ),
    );
  }
}

/// How an episode is open to this person. Comes from the server and is never worked out here.
enum AppEpisodeAccess { free, unlocked, premium, locked, early }

@immutable
final class AppEpisodeView {
  const AppEpisodeView({
    required this.number,
    required this.access,
    this.title,
    this.duration,
    this.image,
    this.price,
    this.opensAt,
    this.progress,
    this.isCurrent = false,
    this.isWatched = false,
    this.isPriceShown = true,
  });

  final int number;
  final AppEpisodeAccess access;
  final String? title;
  final Duration? duration;
  final ImageProvider? image;

  /// Coins, for locked episodes.
  final int? price;

  /// End of the early-access window.
  final DateTime? opensAt;
  final double? progress;
  final bool isCurrent;
  final bool isWatched;

  /// False when every locked episode costs the same and the page says the price once (QUALITY_BAR 4). The spoken name of
  /// the tile keeps it.
  final bool isPriceShown;
}

/// COMPONENTS 4.1 EpisodeTile.
class AppEpisodeTile extends StatelessWidget {
  /// 56 x 56 with the number, for long series.
  const AppEpisodeTile.number(this.episode, {required this.onPressed, super.key}) : _isRow = false;

  /// Picture, title, duration and state.
  const AppEpisodeTile.row(this.episode, {required this.onPressed, super.key}) : _isRow = true;

  final AppEpisodeView episode;
  final VoidCallback onPressed;
  final bool _isRow;

  String _name(BuildContext context) {
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    final state = switch (episode.access) {
      AppEpisodeAccess.free => l10n.badgeFree,
      AppEpisodeAccess.unlocked => l10n.accessUnlocked,
      AppEpisodeAccess.premium => l10n.badgePremium,
      AppEpisodeAccess.locked when episode.price != null => l10n.accessLockedPrice(
        format.coins(episode.price!),
      ),
      AppEpisodeAccess.locked => l10n.accessLocked,
      AppEpisodeAccess.early when episode.opensAt != null =>
        '${l10n.badgePremium}, ${l10n.accessFrom(format.date(episode.opensAt!))}',
      AppEpisodeAccess.early => l10n.badgePremium,
    };
    return [
      l10n.episodeNumber(episode.number),
      ?episode.title,
      state,
      if (episode.isWatched) l10n.stateWatched,
      if (episode.isCurrent) l10n.statePlaying,
    ].join(', ');
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Pressable(
      onPressed: onPressed,
      label: _name(context),
      selected: episode.isCurrent,
      radius: AppRadii.sm,
      builder: (context, states) => Container(
        decoration: BoxDecoration(
          color: states.contains(WidgetState.pressed) || states.contains(WidgetState.hovered)
              ? t.cardBgHover
              : t.cardBg,
          borderRadius: BorderRadius.circular(AppRadii.sm),
          border: Border.all(
            color: episode.isCurrent ? t.accentDefault : t.cardBorder,
            width: episode.isCurrent ? 2 : 1,
          ),
        ),
        child: Opacity(
          opacity: episode.isWatched && !episode.isCurrent ? AppOpacity.muted : 1,
          child: _isRow ? _row(context) : _square(context),
        ),
      ),
    );
  }

  Widget _square(BuildContext context) {
    final t = context.tokens;
    final mark = switch (episode.access) {
      _ when episode.isWatched => AppIconView(AppIcons.check, size: 14, color: t.textSecondary),
      AppEpisodeAccess.free => null,
      AppEpisodeAccess.unlocked => AppIconView(AppIcons.unlocked, size: 14, color: t.textSecondary),
      AppEpisodeAccess.locked => AppIconView(AppIcons.lock, size: 14, color: t.textSecondary),
      AppEpisodeAccess.premium ||
      AppEpisodeAccess.early => AppIconView(AppIcons.premium, size: 14, color: t.featurePremium),
    };
    return SizedBox(
      width: 56,
      height: 56,
      // The square keeps its size, so its number stops growing at 1.3.
      child: MediaQuery.withClampedTextScaling(
        maxScaleFactor: 1.3,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text(
              '${episode.number}',
              style: context.text.numericMd.copyWith(color: t.textPrimary, height: 1.2),
            ),
            if (mark != null) mark,
          ],
        ),
      ),
    );
  }

  Widget _row(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    return Padding(
      padding: const EdgeInsets.all(AppSpacing.s2),
      child: AppListRow(
        start: SizedBox(
          width: 56,
          height: 84,
          child: Stack(
            fit: StackFit.expand,
            children: [
              AppPicture(image: episode.image, radius: AppRadii.xs),
              if (episode.progress case final progress?)
                Positioned(left: 4, right: 4, bottom: 4, child: AppProgressLine(progress)),
            ],
          ),
        ),
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: AppSpacing.sHalf,
          children: [
            Text(
              l10n.episodeNumber(episode.number),
              style: context.text.titleSm.copyWith(color: t.textPrimary),
            ),
            if (episode.title case final title?)
              Text(
                title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: context.text.bodySm.copyWith(color: t.textSecondary),
              ),
            if (episode.duration case final duration?)
              Text(
                AppFormat.clock(duration),
                textDirection: TextDirection.ltr,
                style: context.text.caption.copyWith(color: t.textTertiary),
              ),
          ],
        ),
        end: _state(context),
      ),
    );
  }

  Widget _state(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    if (episode.isCurrent) {
      return Text(l10n.statePlaying, style: context.text.labelMd.copyWith(color: t.accentText));
    }
    if (episode.isWatched) return AppIconView(AppIcons.check, size: AppSizes.iconSm, color: t.textSecondary);
    return switch (episode.access) {
      AppEpisodeAccess.free => AppBadge(label: l10n.badgeFree, variant: AppBadgeVariant.free),
      AppEpisodeAccess.unlocked => AppIconView(
        AppIcons.unlocked,
        size: AppSizes.iconSm,
        color: t.textSecondary,
      ),
      AppEpisodeAccess.premium => AppBadge(label: l10n.badgePremium, variant: AppBadgeVariant.premium),
      AppEpisodeAccess.early => Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        spacing: AppSpacing.s1,
        children: [
          AppBadge(label: l10n.badgePremium, variant: AppBadgeVariant.premium),
          if (episode.opensAt case final date?)
            Text(
              l10n.accessFrom(AppFormat.of(context).date(date)),
              style: context.text.caption.copyWith(color: t.textSecondary),
            ),
        ],
      ),
      AppEpisodeAccess.locked => Row(
        mainAxisSize: MainAxisSize.min,
        spacing: AppSpacing.s2,
        children: [
          AppIconView(AppIcons.lock, size: AppSizes.iconXs, color: t.textSecondary),
          if (episode.price case final price? when episode.isPriceShown)
            AppPriceTag.coins(price, compact: true),
        ],
      ),
    };
  }
}

/// COMPONENTS 4.1 ContinueWatchingCard.
class AppContinueCard extends StatelessWidget {
  const AppContinueCard({
    required this.series,
    required this.position,
    required this.onResume,
    required this.onMore,
    this.progress,
    this.nextIsLocked = false,
    this.nextPrice,
    super.key,
  });

  final AppSeriesView series;

  /// "Ep 4 · 1:12 left" or "Next: Ep 5".
  final String position;
  final double? progress;
  final bool nextIsLocked;
  final int? nextPrice;
  final VoidCallback onResume;

  /// Opens "Remove from Continue watching" and "Go to series".
  final VoidCallback onMore;

  static const double width = 148;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return SizedBox(
      width: context.isWide ? 220 : width,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Pressable(
            onPressed: onResume,
            label: '${series.title}, $position',
            radius: AppComponentSizes.posterRadius,
            minTarget: 0,
            builder: (context, states) => Opacity(
              opacity: states.contains(WidgetState.pressed) ? AppOpacity.muted : 1,
              child: AspectRatio(
                aspectRatio: AppAspect.poster,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    AppPicture(
                      image: series.image,
                      color: series.color,
                      radius: AppComponentSizes.posterRadius,
                    ),
                    Center(
                      child: Container(
                        width: 44,
                        height: 44,
                        alignment: Alignment.center,
                        decoration: const BoxDecoration(
                          color: AppMediaColors.playDisc,
                          shape: BoxShape.circle,
                        ),
                        child: AppIconView(
                          nextIsLocked ? AppIcons.lock : AppIcons.play,
                          size: nextIsLocked ? 20 : 24,
                          filled: true,
                          color: t.mediaIcon,
                        ),
                      ),
                    ),
                    if (nextIsLocked && nextPrice != null)
                      PositionedDirectional(
                        top: AppSpacing.s2,
                        end: AppSpacing.s2,
                        child: AppPriceTag.coins(nextPrice!, compact: true),
                      ),
                    if (progress case final progress?)
                      Positioned(left: 8, right: 8, bottom: 8, child: AppProgressLine(progress)),
                  ],
                ),
              ),
            ),
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: ExcludeSemantics(
                  child: Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.s2),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          series.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: context.text.titleSm.copyWith(color: t.posterTitle),
                        ),
                        Text(
                          position,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: context.text.caption.copyWith(color: t.posterMeta),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              AppIconButton(
                icon: AppIcons.more,
                iconSize: AppSizes.iconSm,
                label: '${context.l10n.actionMore}, ${series.title}',
                onPressed: onMore,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// COMPONENTS 7: title, "See all" and a row that scrolls sideways.
class AppRail extends StatelessWidget {
  const AppRail({required this.title, required this.children, this.onSeeAll, super.key});

  final String title;
  final List<Widget> children;
  final VoidCallback? onSeeAll;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.only(start: AppSpacing.s4, end: AppSpacing.s2),
          child: AppListRow(
            content: Semantics(
              header: true,
              child: Text(title, style: context.text.titleLg.copyWith(color: t.textPrimary)),
            ),
            end: onSeeAll == null
                ? null
                : Pressable(
                    onPressed: onSeeAll,
                    label: '${context.l10n.actionSeeAll}, $title',
                    builder: (context, _) => Padding(
                      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s2),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Flexible(
                            child: Text(
                              context.l10n.actionSeeAll,
                              style: context.text.labelMd.copyWith(color: t.textSecondary),
                            ),
                          ),
                          AppIconView(AppIcons.forward, size: AppSizes.iconXs, color: t.textSecondary),
                        ],
                      ),
                    ),
                  ),
          ),
        ),
        const SizedBox(height: AppSpacing.s2),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: AppSpacing.s3,
            children: children,
          ),
        ),
      ],
    );
  }
}

/// COMPONENTS 4.1 Card.
class AppCard extends StatelessWidget {
  const AppCard({required this.child, this.onPressed, this.isHighlighted = false, super.key});

  final Widget child;
  final VoidCallback? onPressed;
  final bool isHighlighted;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    Widget body(Set<WidgetState> states) => Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppComponentSizes.cardPadding),
      decoration: BoxDecoration(
        color: states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)
            ? t.cardBgHover
            : t.cardBg,
        borderRadius: BorderRadius.circular(AppComponentSizes.cardRadius),
        border: Border.all(
          color: isHighlighted ? t.accentDefault : t.cardBorder,
          width: isHighlighted ? 2 : 1,
        ),
      ),
      child: child,
    );
    return onPressed == null
        ? body(const {})
        : Pressable(
            onPressed: onPressed,
            radius: AppComponentSizes.cardRadius,
            builder: (_, states) => body(states),
          );
  }
}
