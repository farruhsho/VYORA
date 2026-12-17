import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../generated/models.g.dart';
import '../common/page_states.dart';

/// The public facts of a series by its address (C-SERIES).
final seriesProvider = FutureProvider.autoDispose.family<SeriesDetails, String>((ref, slug) async {
  await sessionReady(ref);
  return ref.watch(apiProvider).catalog.getSeries(slug: slug);
});

/// Every published episode in order, with its state for this person. Long series come in pages of 200.
final seriesEpisodesProvider = FutureProvider.autoDispose.family<EpisodeList, String>((ref, seriesId) async {
  await sessionReady(ref);
  final catalog = ref.watch(apiProvider).catalog;
  var page = await catalog.listEpisodes(seriesId: seriesId, limit: 200);
  final items = [...page.items];
  for (var cursor = page.nextCursor; cursor != null && ref.mounted; cursor = page.nextCursor) {
    page = await catalog.listEpisodes(seriesId: seriesId, cursor: cursor, limit: 200);
    items.addAll(page.items);
  }
  return EpisodeList(items: items, totalCount: page.totalCount, freeEpisodeCount: page.freeEpisodeCount);
});

/// Favorite, follow and where this person stands in the series.
final seriesViewerStateProvider = FutureProvider.autoDispose.family<SeriesViewerState, String>((
  ref,
  seriesId,
) async {
  await sessionReady(ref);
  return ref.watch(apiProvider).catalog.getSeriesViewerState(seriesId: seriesId);
});

final relatedSeriesProvider = FutureProvider.autoDispose.family<SeriesList, String>((ref, seriesId) async {
  await sessionReady(ref);
  return ref.watch(apiProvider).catalog.listRelatedSeries(seriesId: seriesId, limit: 12);
});
