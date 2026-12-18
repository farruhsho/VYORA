import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_options.dart';
import '../../ui/app_sheet.dart';
import '../common/catalog_view.dart';
import '../common/page_states.dart';
import '../common/paged.dart';

final class ContinueWatchingNotifier extends PagedNotifier<PlaybackContinueItem> {
  @override
  Future<(List<PlaybackContinueItem>, String?)> fetch(String? cursor) async {
    final page = await ref.read(apiProvider).playback.listContinueWatching(cursor: cursor);
    return (page.items, page.nextCursor);
  }
}

final continueWatchingProvider =
    AsyncNotifierProvider.autoDispose<ContinueWatchingNotifier, Paged<PlaybackContinueItem>>(
      ContinueWatchingNotifier.new,
    );

final class FavoritesNotifier extends PagedNotifier<FavoriteItem> {
  @override
  Future<(List<FavoriteItem>, String?)> fetch(String? cursor) async {
    final page = await ref.read(apiProvider).engagement.listFavorites(cursor: cursor);
    return (page.items, page.nextCursor);
  }
}

final favoritesProvider = AsyncNotifierProvider.autoDispose<FavoritesNotifier, Paged<FavoriteItem>>(
  FavoritesNotifier.new,
);

final class FollowsNotifier extends PagedNotifier<FollowItem> {
  @override
  Future<(List<FollowItem>, String?)> fetch(String? cursor) async {
    final page = await ref.read(apiProvider).engagement.listFollows(cursor: cursor);
    return (page.items, page.nextCursor);
  }
}

final followsProvider = AsyncNotifierProvider.autoDispose<FollowsNotifier, Paged<FollowItem>>(
  FollowsNotifier.new,
);

final class HistoryNotifier extends PagedNotifier<HistoryItem> {
  @override
  Future<(List<HistoryItem>, String?)> fetch(String? cursor) async {
    final page = await ref.read(apiProvider).playback.listHistory(cursor: cursor);
    return (page.items, page.nextCursor);
  }
}

final historyProvider = AsyncNotifierProvider.autoDispose<HistoryNotifier, Paged<HistoryItem>>(
  HistoryNotifier.new,
);

/// Series with episodes this person opened with coins, an ad, a code or a gift (V19 Unlocked).
final class UnlockedSeriesNotifier extends PagedNotifier<UnlockSeriesPageItemsItem> {
  @override
  Future<(List<UnlockSeriesPageItemsItem>, String?)> fetch(String? cursor) async {
    final page = await ref.read(apiProvider).wallet.listUnlockedSeries(cursor: cursor);
    return (page.items, page.nextCursor);
  }
}

final unlockedSeriesProvider =
    AsyncNotifierProvider.autoDispose<UnlockedSeriesNotifier, Paged<UnlockSeriesPageItemsItem>>(
      UnlockedSeriesNotifier.new,
    );

/// The unlocked episodes of one series and how each was opened.
final unlockedEpisodesProvider = FutureProvider.autoDispose.family<List<UnlockedEpisode>, String>((
  ref,
  seriesId,
) async {
  await sessionReady(ref);
  final api = ref.watch(apiProvider).wallet;
  final items = <UnlockedEpisode>[];
  String? cursor;
  do {
    final page = await api.listUnlockedEpisodes(seriesId: seriesId, cursor: cursor);
    items.addAll(page.items);
    cursor = page.nextCursor;
  } while (cursor != null);
  return items;
});

/// Removes at once and puts back when the server says no (V19).
Future<void> removeOptimistically<T>(
  BuildContext context,
  PagedNotifier<T> list,
  bool Function(T item) test,
  Future<void> Function() remove,
) async {
  final removal = list.removeWhere(test);
  try {
    await remove();
    list.confirm(removal);
  } on ApiException catch (e) {
    list.putBack(removal);
    if (context.mounted) showActionError(context, e);
  }
}

/// One series in Continue watching: the episode to go on with and how much is left.
class ContinueCard extends ConsumerWidget {
  const ContinueCard({required this.item, super.key});

  final PlaybackContinueItem item;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final resume = item.resume;
    final slug = item.series.slug;
    return AppContinueCard(
      series: seriesRefView(
        context,
        item.series,
        meta: l10n.episodeShort(resume.number),
        width: AppContinueCard.width,
      ),
      position: resumeText(l10n, resume),
      progress: resumeProgress(resume),
      nextIsLocked: !item.access.canWatch,
      nextPrice: item.access.canWatch ? null : item.access.price,
      onResume: () => context.push(episodePath(slug, resume.number)),
      onMore: () => unawaited(_more(context, ref)),
    );
  }

  Future<void> _more(BuildContext context, WidgetRef ref) async {
    final l10n = context.l10n;
    final choice = await showAppSheet<String>(
      context,
      title: item.series.title,
      builder: (context) => AppOptionList<String>(
        options: [AppOption('remove', l10n.continueRemove), AppOption('series', l10n.continueOpenSeries)],
        value: null,
        onChanged: (value) => Navigator.pop(context, value),
      ),
    );
    if (!context.mounted) return;
    switch (choice) {
      case 'remove':
        final list = ref.read(continueWatchingProvider.notifier);
        final playback = ref.read(apiProvider).playback;
        await removeOptimistically(
          context,
          list,
          (other) => other.series.id == item.series.id,
          () => playback.deleteContinueWatching(seriesId: item.series.id),
        );
        if (context.mounted) AppToasts.show(context, AppToast(l10n.continueRemoved));
      case 'series':
        await context.push('/series/${item.series.slug}');
    }
  }
}
