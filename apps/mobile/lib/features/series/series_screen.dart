import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../core/session/session_manager.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_labels.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_navigation.dart';
import '../../ui/app_sheet.dart';
import '../common/catalog_view.dart';
import '../common/page_states.dart';
import 'episode_grid.dart';
import 'series_data.dart';

/// V08: what the series is, where this person stands, its episodes with their state, and series like it.
class SeriesScreen extends ConsumerWidget {
  const SeriesScreen({required this.slug, super.key});

  final String slug;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final series = ref.watch(seriesProvider(slug));
    return Scaffold(
      body: AsyncBody(
        value: series,
        onRetry: () => retryPage(ref, () => ref.invalidate(seriesProvider(slug))),
        loading: const _Loading(),
        data: (context, details) => _SeriesBody(series: details),
      ),
    );
  }
}

class _Loading extends StatelessWidget {
  const _Loading();

  @override
  Widget build(BuildContext context) => const SafeArea(
    child: Padding(
      padding: EdgeInsets.all(AppSpacing.s4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: AppSpacing.s3,
        children: [
          AppSkeleton(shape: AppSkeletonShape.cover),
          AppSkeleton(width: 220),
          AppSkeleton(width: 160),
          AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
          AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
        ],
      ),
    ),
  );
}

class _SeriesBody extends ConsumerStatefulWidget {
  const _SeriesBody({required this.series});

  final SeriesDetails series;

  @override
  ConsumerState<_SeriesBody> createState() => _SeriesBodyState();
}

class _SeriesBodyState extends ConsumerState<_SeriesBody> {
  bool _isSynopsisOpen = false;
  bool _isBusy = false;

  SeriesDetails get _series => widget.series;

  void _play(int number) => context.push(episodePath(_series.slug, number));

  Future<void> _toggleSave(SeriesViewerState state) async {
    final engagement = ref.read(apiProvider).engagement;
    await _change(() async {
      final next = state.isFavorite
          ? await engagement.removeFavorite(seriesId: _series.id)
          : await engagement.addFavorite(seriesId: _series.id);
      if (mounted) {
        AppToasts.show(
          context,
          AppToast(next.isFavorite ? context.l10n.seriesSaved : context.l10n.seriesRemoved),
        );
      }
    });
  }

  Future<void> _toggleFollow(SeriesViewerState state) async {
    if (ref.read(sessionProvider) is! SessionAccount) {
      await context.push(
        Uri(
          path: '/auth',
          queryParameters: {'from': '/series/${_series.slug}', 'reason': 'follow'},
        ).toString(),
      );
      return;
    }
    final engagement = ref.read(apiProvider).engagement;
    await _change(() async {
      if (state.isFollowing) {
        await engagement.unfollowSeries(seriesId: _series.id);
      } else {
        await engagement.followSeries(seriesId: _series.id, body: const FollowRequest());
      }
    });
  }

  Future<void> _change(Future<void> Function() action) async {
    if (_isBusy) return;
    setState(() => _isBusy = true);
    try {
      await action();
      ref.invalidate(seriesViewerStateProvider(_series.id));
    } on ApiException catch (e) {
      if (mounted) showActionError(context, e);
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _showLanguages() => showAppSheet<void>(
    context,
    title: context.l10n.seriesLanguages,
    builder: (context) {
      final l10n = context.l10n;
      final t = context.tokens;
      Widget group(String title, List<String> labels) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: AppSpacing.s2,
        children: [
          Text(title, style: context.text.titleSm.copyWith(color: t.textPrimary)),
          Wrap(
            spacing: AppSpacing.s2,
            runSpacing: AppSpacing.s2,
            children: [for (final label in labels) AppBadge(label: label)],
          ),
        ],
      );
      final languages = _series.languages;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: AppSpacing.s5,
        children: [
          group(l10n.playerAudio, [
            for (final audio in languages.audio)
              audio.isAiVoice ? '${audio.nativeName} · ${l10n.trackAiVoice}' : audio.nativeName,
          ]),
          if (languages.subtitles.isNotEmpty)
            group(l10n.playerSubtitles, [
              for (final subtitles in languages.subtitles)
                subtitles.isMachineTranslated
                    ? '${subtitles.nativeName} · ${l10n.trackAutoTranslated}'
                    : subtitles.nativeName,
            ]),
        ],
      );
    },
  );

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final series = _series;
    final viewer = ref.watch(seriesViewerStateProvider(series.id));
    final episodes = ref.watch(seriesEpisodesProvider(series.id));
    final related = ref.watch(relatedSeriesProvider(series.id));
    final state = viewer.value;
    final resume = state?.resume;
    final isFilm = series.contentType == ContentType.film;
    final width = MediaQuery.sizeOf(context).width;
    final cover = series.cover ?? series.poster;
    final meta = [
      ratingSign(series.rating),
      if (isFilm) l10n.seriesFilm else l10n.episodeCount(series.episodeCount),
      for (final genre in series.genres.take(2)) genre.name_,
    ].where((part) => part.isNotEmpty).join(' · ');
    final disclosure = series.aiDisclosure;

    return CustomScrollView(
      slivers: [
        SliverToBoxAdapter(
          child: Stack(
            children: [
              // Low enough that the first episode row shows on a 390x844 phone (QUALITY_BAR).
              SizedBox(
                height: MediaQuery.sizeOf(context).height * 0.34,
                width: double.infinity,
                child: ExcludeSemantics(
                  child: AppPicture(
                    image: catalogImage(context, cover, width: width),
                    color: catalogColor(cover),
                  ),
                ),
              ),
              Positioned.fill(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [t.bgCanvas.withValues(alpha: 0), t.bgCanvas],
                      stops: const [0.55, 1],
                    ),
                  ),
                ),
              ),
              const Positioned(top: 0, left: 0, right: 0, child: AppTopBar.media()),
            ],
          ),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(AppSpacing.s4, 0, AppSpacing.s4, AppSpacing.s8),
          sliver: SliverList.list(
            children: [
              Text(series.title, style: context.text.displayMd.copyWith(color: t.textPrimary)),
              const SizedBox(height: AppSpacing.s2),
              Text(meta, style: context.text.bodySm.copyWith(color: t.textSecondary)),
              if (seriesBadges(l10n, series.badges, isAiGenerated: series.isAiGenerated) case final badges
                  when badges.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.s3),
                Wrap(spacing: AppSpacing.s2, runSpacing: AppSpacing.s2, children: badges),
              ],
              const SizedBox(height: AppSpacing.s5),
              AppButton.primary(
                label: switch (resume) {
                  _? when isFilm => l10n.seriesContinueFilm,
                  final resume? => l10n.seriesContinue(resume.number),
                  null when isFilm => l10n.seriesPlayFilm,
                  null => l10n.seriesPlayFirst,
                },
                notes: [if (resume != null) resumeText(l10n, resume)],
                size: AppButtonSize.lg,
                fullWidth: true,
                iconStart: AppIcons.play,
                onPressed: () => _play(resume?.number ?? episodes.value?.items.firstOrNull?.number ?? 1),
              ),
              const SizedBox(height: AppSpacing.s3),
              Row(
                spacing: AppSpacing.s3,
                children: [
                  Expanded(
                    child: AppButton(
                      label: state?.isFavorite ?? false ? l10n.seriesSavedState : l10n.playerSave,
                      variant: AppButtonVariant.secondary,
                      iconStart: AppIcons.bookmark,
                      fullWidth: true,
                      onPressed: state == null || _isBusy ? null : () => unawaited(_toggleSave(state)),
                    ),
                  ),
                  Expanded(
                    child: AppButton(
                      label: state?.isFollowing ?? false ? l10n.playerFollowing : l10n.playerFollow,
                      variant: AppButtonVariant.secondary,
                      iconStart: state?.isFollowing ?? false ? AppIcons.check : null,
                      fullWidth: true,
                      onPressed: state == null || _isBusy ? null : () => unawaited(_toggleFollow(state)),
                    ),
                  ),
                ],
              ),
              if (!isFilm) ...[
                const SizedBox(height: AppSpacing.s5),
                Text(l10n.playerEpisodes, style: context.text.titleLg.copyWith(color: t.textPrimary)),
                const SizedBox(height: AppSpacing.s3),
                AsyncBody(
                  value: episodes,
                  onRetry: () => retryPage(ref, () => ref.invalidate(seriesEpisodesProvider(series.id))),
                  loading: const AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
                  data: (context, list) => EpisodeGrid(
                    episodes: list.items,
                    currentNumber: resume?.number,
                    onPressed: (episode) => _play(episode.number),
                  ),
                ),
              ],
              if (series.tagline ?? series.synopsis case final text?) ...[
                const SizedBox(height: AppSpacing.s5),
                Text(
                  text,
                  maxLines: _isSynopsisOpen ? null : 3,
                  overflow: _isSynopsisOpen ? null : TextOverflow.ellipsis,
                  style: context.text.bodyMd.copyWith(color: t.textPrimary),
                ),
                if (!_isSynopsisOpen && series.synopsis != null)
                  Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: AppButton(
                      label: l10n.seriesMore,
                      variant: AppButtonVariant.link,
                      onPressed: () => setState(() => _isSynopsisOpen = true),
                    ),
                  ),
                if (_isSynopsisOpen && series.tagline != null && series.synopsis != null)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.s2),
                    child: Text(
                      series.synopsis!,
                      style: context.text.bodyMd.copyWith(color: t.textSecondary),
                    ),
                  ),
                if (series.isTextMachineTranslated)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.s2),
                    child: Text(
                      l10n.seriesTranslated,
                      style: context.text.caption.copyWith(color: t.textTertiary),
                    ),
                  ),
              ],
              const SizedBox(height: AppSpacing.s2),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: AppButton(
                  label: l10n.seriesLanguages,
                  variant: AppButtonVariant.ghost,
                  iconStart: AppIcons.languages,
                  onPressed: () => unawaited(_showLanguages()),
                ),
              ),
              if (disclosure != null && (disclosure.video || disclosure.audio || disclosure.translation)) ...[
                const SizedBox(height: AppSpacing.s3),
                Text(
                  disclosure.label ??
                      [
                        if (disclosure.video) l10n.aiDisclosureVideo,
                        if (disclosure.audio) l10n.aiDisclosureAudio,
                        if (disclosure.translation) l10n.aiDisclosureTranslation,
                      ].join(' '),
                  style: context.text.caption.copyWith(color: t.textSecondary),
                ),
              ],
              if (related.value?.items case final items? when items.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.s6),
                AppRail(
                  title: l10n.seriesRelated,
                  children: [
                    for (final item in items)
                      AppSeriesPoster(
                        seriesView(context, item),
                        width: 112,
                        onPressed: () => context.push('/series/${item.slug}'),
                      ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}
