import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_sheet.dart';
import '../common/page_states.dart';
import 'episode_grid.dart';
import 'series_data.dart';

/// V09 as a sheet over the player. Calls [onEpisode] after it closed.
Future<void> showEpisodesSheet(
  BuildContext context, {
  required String seriesId,
  required ValueChanged<EpisodeListItem> onEpisode,
  int? currentNumber,
}) async {
  final chosen = await showAppSheet<EpisodeListItem>(
    context,
    title: context.l10n.playerEpisodes,
    isOverVideo: true,
    builder: (context) => _EpisodesSheetBody(seriesId: seriesId, currentNumber: currentNumber),
  );
  if (chosen != null) onEpisode(chosen);
}

class _EpisodesSheetBody extends ConsumerWidget {
  const _EpisodesSheetBody({required this.seriesId, required this.currentNumber});

  final String seriesId;
  final int? currentNumber;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final episodes = ref.watch(seriesEpisodesProvider(seriesId));
    return AsyncBody(
      value: episodes,
      onRetry: () => retryPage(ref, () => ref.invalidate(seriesEpisodesProvider(seriesId))),
      loading: const Column(
        spacing: AppSpacing.s2,
        children: [
          AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
          AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
          AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
        ],
      ),
      data: (context, list) => EpisodeGrid(
        episodes: list.items,
        currentNumber: currentNumber,
        onPressed: (episode) => Navigator.pop(context, episode),
      ),
    );
  }
}
