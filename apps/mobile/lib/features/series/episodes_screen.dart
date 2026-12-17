import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../theme/app_theme.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_navigation.dart';
import '../common/catalog_view.dart';
import '../common/page_states.dart';
import 'episode_grid.dart';
import 'series_data.dart';

/// V09 as a page, for links and wide screens. Over the player the same list opens as a sheet.
class EpisodesScreen extends ConsumerWidget {
  const EpisodesScreen({required this.slug, super.key});

  final String slug;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final series = ref.watch(seriesProvider(slug));
    return Scaffold(
      appBar: AppTopBar(title: series.value?.title ?? l10n.playerEpisodes),
      body: SafeArea(
        top: false,
        child: AsyncBody(
          value: series,
          onRetry: () => retryPage(ref, () => ref.invalidate(seriesProvider(slug))),
          data: (context, series) {
            final episodes = ref.watch(seriesEpisodesProvider(series.id));
            final resume = ref.watch(seriesViewerStateProvider(series.id)).value?.resume;
            return ListView(
              padding: const EdgeInsets.fromLTRB(AppSpacing.s4, AppSpacing.s2, AppSpacing.s4, AppSpacing.s16),
              children: [
                const OfflineBanner(padding: EdgeInsets.only(bottom: AppSpacing.s3)),
                AsyncBody(
                  value: episodes,
                  onRetry: () => retryPage(ref, () => ref.invalidate(seriesEpisodesProvider(series.id))),
                  loading: const AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
                  data: (context, list) => Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: AppSpacing.s3,
                    children: [
                      Text(
                        [
                          l10n.episodeCount(list.totalCount),
                          if (list.freeEpisodeCount > 0 && list.freeEpisodeCount < list.totalCount)
                            l10n.lockedFreeEpisodes(list.freeEpisodeCount),
                        ].join(' · '),
                        style: context.text.bodySm.copyWith(color: context.tokens.textSecondary),
                      ),
                      EpisodeGrid(
                        episodes: list.items,
                        currentNumber: resume?.number,
                        onPressed: (episode) => context.push(episodePath(series.slug, episode.number)),
                      ),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
