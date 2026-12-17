import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/json.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_labels.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_navigation.dart';
import '../common/catalog_view.dart';
import '../common/page_states.dart';
import '../common/paged.dart';

/// The order of a list (V05, V07), as the server names it.
enum ListOrder {
  popular('-popularity'),
  newest('-publishedAt'),
  title('title');

  const ListOrder(this.wire);

  final String wire;
}

/// What a person narrowed a list to. Kept in the address, so that Back and a shared link show the same list.
@immutable
final class ListFilters {
  const ListFilters({this.order, this.status, this.genre, this.allLanguages = false});

  factory ListFilters.of(Map<String, String> query) => ListFilters(
    order: ListOrder.values.where((order) => order.wire == query['sort']).firstOrNull,
    status: SeriesCompletion.values.where((status) => status.wire == query['status']).firstOrNull,
    genre: query['genre'],
    allLanguages: query['allLanguages'] == 'true',
  );

  final ListOrder? order;
  final SeriesCompletion? status;
  final String? genre;

  /// Also series without the person's languages (the empty state offers it).
  final bool allLanguages;

  /// The value the API takes: null when the person did not widen the list.
  bool? get languagesParam => allLanguages ? true : null;

  T? sortOf<T extends WireEnum>(List<T> values) =>
      values.where((sort) => sort.wire == order?.wire).firstOrNull;

  @override
  bool operator ==(Object other) =>
      other is ListFilters &&
      other.order == order &&
      other.status == status &&
      other.genre == genre &&
      other.allLanguages == allLanguages;

  @override
  int get hashCode => Object.hash(order, status, genre, allLanguages);
}

/// Which list a page shows; the addresses are those of the rails' "See all" (NAVIGATION 6).
sealed class SeriesSource {
  const SeriesSource(this.filters);

  factory SeriesSource.of(GoRouterState state) {
    final query = state.uri.queryParameters;
    final slug = state.pathParameters['slug'];
    final code = state.pathParameters['code'];
    final filters = ListFilters.of(query);
    return switch (state.uri.pathSegments.elementAtOrNull(1)) {
      'trending' => TrendingSource(audio: query['audio'], filters: filters),
      'genre' => GenreSource(slug!, filters: filters),
      'collection' => CollectionSource(slug!, filters: filters),
      'language' => ExploreSource(audio: code, filters: filters),
      _ => ExploreSource(
        audio: query['audio'],
        subtitles: query['subtitles'],
        contentType: ContentType.values.where((type) => type.wire == query['contentType']).firstOrNull,
        filters: filters,
      ),
    };
  }

  final ListFilters filters;

  /// Rows hold the place of the series in trending.
  bool get isRanked => false;

  /// Trending is ranked by viewers and can only be narrowed to a genre (V04); the other lists can be sorted and narrowed
  /// to a status (V05, V07).
  bool get canSort => !isRanked;
  bool get canPickGenre => isRanked;
}

final class TrendingSource extends SeriesSource {
  const TrendingSource({this.audio, ListFilters filters = const ListFilters()}) : super(filters);

  final String? audio;

  @override
  bool get isRanked => true;

  @override
  bool operator ==(Object other) =>
      other is TrendingSource && other.audio == audio && other.filters == filters;

  @override
  int get hashCode => Object.hash('trending', audio, filters);
}

final class GenreSource extends SeriesSource {
  const GenreSource(this.slug, {ListFilters filters = const ListFilters()}) : super(filters);

  final String slug;

  @override
  bool operator ==(Object other) => other is GenreSource && other.slug == slug && other.filters == filters;

  @override
  int get hashCode => Object.hash('genre', slug, filters);
}

final class CollectionSource extends SeriesSource {
  const CollectionSource(this.slug, {ListFilters filters = const ListFilters()}) : super(filters);

  final String slug;

  @override
  bool operator ==(Object other) =>
      other is CollectionSource && other.slug == slug && other.filters == filters;

  @override
  int get hashCode => Object.hash('collection', slug, filters);
}

final class ExploreSource extends SeriesSource {
  const ExploreSource({
    this.audio,
    this.subtitles,
    this.contentType,
    ListFilters filters = const ListFilters(),
  }) : super(filters);

  final String? audio;
  final String? subtitles;
  final ContentType? contentType;

  @override
  bool operator ==(Object other) =>
      other is ExploreSource &&
      other.audio == audio &&
      other.subtitles == subtitles &&
      other.contentType == contentType &&
      other.filters == filters;

  @override
  int get hashCode => Object.hash('explore', audio, subtitles, contentType, filters);
}

final class SeriesListNotifier extends PagedNotifier<SeriesCard> {
  SeriesListNotifier(this.source);

  final SeriesSource source;

  /// The name of the genre or collection, from the first page.
  String? title;

  @override
  Future<(List<SeriesCard>, String?)> fetch(String? cursor) async {
    final catalog = ref.read(apiProvider).catalog;
    final filters = source.filters;
    switch (source) {
      case TrendingSource(:final audio):
        final page = await catalog.listTrending(
          audio: audio,
          genre: filters.genre,
          allLanguages: filters.languagesParam,
          cursor: cursor,
        );
        return ([for (final item in page.items) item.series], page.nextCursor);
      case GenreSource(:final slug):
        final page = await catalog.getGenre(
          slug: slug,
          sort: filters.sortOf(CatalogGenreQuerySort.values),
          status: filters.status,
          allLanguages: filters.languagesParam,
          cursor: cursor,
        );
        title = page.genre.name_;
        return (page.items, page.nextCursor);
      case CollectionSource(:final slug):
        final page = await catalog.getCollection(
          slug: slug,
          sort: filters.sortOf(CatalogCollectionQuerySort.values),
          status: filters.status,
          allLanguages: filters.languagesParam,
          cursor: cursor,
        );
        title = page.collection.title;
        return ([for (final item in page.items) item.series], page.nextCursor);
      case ExploreSource(:final audio, :final subtitles, :final contentType):
        final page = await catalog.listSeries(
          audio: audio,
          subtitles: subtitles,
          genre: filters.genre,
          contentType: contentType,
          sort: filters.sortOf(SeriesListQuerySort.values),
          status: filters.status,
          allLanguages: filters.languagesParam,
          cursor: cursor,
        );
        return (page.items, page.nextCursor);
    }
  }
}

final seriesListProvider = AsyncNotifierProvider.autoDispose
    .family<SeriesListNotifier, Paged<SeriesCard>, SeriesSource>(SeriesListNotifier.new);

/// V04 trending, V05 explore, V07 genre and collection: one grid of posters, loaded page by page.
class SeriesListScreen extends ConsumerWidget {
  const SeriesListScreen({required this.source, super.key});

  final SeriesSource source;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final list = ref.watch(seriesListProvider(source));
    final notifier = ref.read(seriesListProvider(source).notifier);
    final title = switch (source) {
      TrendingSource() => l10n.feedTrending,
      ExploreSource(contentType: ContentType.film) => l10n.discoverFilms,
      ExploreSource(filters: ListFilters(order: ListOrder.newest)) => l10n.discoverNew,
      _ => notifier.title ?? l10n.tabDiscover,
    };
    return Scaffold(
      appBar: AppTopBar(title: title),
      body: Column(
        children: [
          _FilterBar(source: source),
          Expanded(child: _list(context, ref, list, notifier)),
        ],
      ),
    );
  }

  Widget _list(
    BuildContext context,
    WidgetRef ref,
    AsyncValue<Paged<SeriesCard>> list,
    SeriesListNotifier notifier,
  ) {
    final l10n = context.l10n;
    return AsyncBody(
      value: list,
      onRetry: () => retryPage(ref, () => ref.invalidate(seriesListProvider(source))),
      loading: const Padding(
        padding: EdgeInsets.all(AppSpacing.s4),
        child: Row(
          spacing: AppSpacing.s3,
          children: [
            Expanded(child: AppSkeleton(shape: AppSkeletonShape.poster)),
            Expanded(child: AppSkeleton(shape: AppSkeletonShape.poster)),
            Expanded(child: AppSkeleton(shape: AppSkeletonShape.poster)),
          ],
        ),
      ),
      data: (context, page) {
        if (page.items.isEmpty) {
          return AppEmptyState(
            icon: AppIcons.discover,
            title: l10n.listEmptyTitle,
            body: l10n.discoverEmpty,
            action: source.filters.allLanguages
                ? null
                : AppButton(
                    label: l10n.feedAllLanguages,
                    variant: AppButtonVariant.secondary,
                    onPressed: () => _FilterBar.apply(context, {'allLanguages': 'true'}),
                  ),
          );
        }
        return NotificationListener<ScrollNotification>(
          onNotification: (scroll) {
            if (scroll.metrics.extentAfter < 600) notifier.loadMore();
            return false;
          },
          child: CustomScrollView(
            slivers: [
              SliverPadding(
                padding: const EdgeInsets.all(AppSpacing.s4),
                sliver: source.isRanked ? _ranked(page.items) : _grid(page.items),
              ),
              if (page.isLoadingMore)
                const SliverToBoxAdapter(
                  child: Padding(
                    padding: EdgeInsets.all(AppSpacing.s4),
                    child: Center(child: AppSpinner()),
                  ),
                ),
              if (page.moreError != null)
                SliverToBoxAdapter(
                  child: Center(
                    child: AppButton(
                      label: l10n.actionRetry,
                      variant: AppButtonVariant.secondary,
                      onPressed: notifier.loadMore,
                    ),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}

/// V04 on a phone: one ranked row per series.
Widget _ranked(List<SeriesCard> items) => SliverList.separated(
  itemCount: items.length,
  separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.s4),
  itemBuilder: (context, index) => Align(
    alignment: AlignmentDirectional.centerStart,
    child: AppSeriesPoster.ranked(
      seriesView(context, items[index], width: AppComponentSizes.posterWidthMobile),
      rank: index + 1,
      onPressed: () => context.push('/series/${items[index].slug}'),
    ),
  ),
);

/// Posters in rows as high as their longest title, so that two-line titles and large text never overflow a fixed cell.
Widget _grid(List<SeriesCard> items) => SliverLayoutBuilder(
  builder: (context, constraints) {
    const tile = 160.0;
    final columns = (constraints.crossAxisExtent / (tile + AppSpacing.s3)).ceil().clamp(1, 7);
    return SliverList.separated(
      itemCount: (items.length / columns).ceil(),
      separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.s4),
      itemBuilder: (context, row) => Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: AppSpacing.s3,
        children: [
          for (var index = row * columns; index < (row + 1) * columns; index++)
            Expanded(
              child: index < items.length
                  ? AppSeriesPoster(
                      seriesView(context, items[index], width: tile),
                      onPressed: () => context.push('/series/${items[index].slug}'),
                    )
                  : const SizedBox.shrink(),
            ),
        ],
      ),
    );
  },
);

/// V04: the genres of trending. V05, V07: the order and the status. Each choice replaces the address, so Back leaves the
/// list instead of stepping through the choices.
class _FilterBar extends ConsumerWidget {
  const _FilterBar({required this.source});

  final SeriesSource source;

  static void apply(BuildContext context, Map<String, String?> changes) {
    final uri = GoRouterState.of(context).uri;
    final query = {...uri.queryParameters, ...changes}..removeWhere((_, value) => value == null);
    context.replace(Uri(path: uri.path, queryParameters: query.isEmpty ? null : query).toString());
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final filters = source.filters;
    final chips = <Widget>[
      if (source.canPickGenre) ...[
        AppChip(
          label: l10n.listGenreAll,
          selected: filters.genre == null,
          onPressed: () => apply(context, {'genre': null}),
        ),
        for (final genre in ref.watch(genresProvider).value?.items ?? const <CatalogGenre>[])
          AppChip(
            label: genre.name_,
            selected: filters.genre == genre.slug,
            onPressed: () => apply(context, {'genre': filters.genre == genre.slug ? null : genre.slug}),
          ),
      ],
      if (source.canSort) ...[
        for (final (order, label) in [
          (ListOrder.popular, l10n.listSortPopular),
          (ListOrder.newest, l10n.listSortNew),
          (ListOrder.title, l10n.listSortTitle),
        ])
          AppChip(
            label: label,
            selected: (filters.order ?? ListOrder.popular) == order,
            onPressed: () => apply(context, {'sort': order == ListOrder.popular ? null : order.wire}),
          ),
        for (final (status, label) in [
          (SeriesCompletion.ongoing, l10n.listStatusOngoing),
          (SeriesCompletion.completed, l10n.listStatusCompleted),
        ])
          AppChip(
            label: label,
            selected: filters.status == status,
            onPressed: () => apply(context, {'status': filters.status == status ? null : status.wire}),
          ),
      ],
    ];
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4, vertical: AppSpacing.s2),
      child: Row(spacing: AppSpacing.s2, children: chips),
    );
  }
}

/// The genres for the chips of trending. Without them trending still works, unfiltered.
final genresProvider = FutureProvider.autoDispose<CatalogGenreList>((ref) async {
  await sessionReady(ref);
  return ref.read(apiProvider).catalog.listGenres();
});
