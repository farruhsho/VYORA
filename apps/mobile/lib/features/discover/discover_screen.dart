import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../generated/models.g.dart';
import '../../router/app_pages.dart';
import '../../router/app_shell.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icon_button.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_navigation.dart';
import '../common/catalog_view.dart';
import '../common/page_states.dart';
import '../my_list/my_list_data.dart';

final homeProvider = FutureProvider.autoDispose<HomePage>((ref) async {
  await sessionReady(ref);
  return ref.watch(apiProvider).catalog.getHome();
});

/// V03: what to watch, by the rails that the server put together. Continue watching comes first when there is something.
class DiscoverScreen extends ConsumerStatefulWidget {
  const DiscoverScreen({super.key});

  @override
  ConsumerState<DiscoverScreen> createState() => _DiscoverScreenState();
}

class _DiscoverScreenState extends ConsumerState<DiscoverScreen> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    AreaReselect.of(AppArea.discover).addListener(_toTop);
  }

  @override
  void dispose() {
    AreaReselect.of(AppArea.discover).removeListener(_toTop);
    _scroll.dispose();
    super.dispose();
  }

  void _toTop() {
    if (!_scroll.hasClients) return;
    if (_scroll.offset > 0) {
      unawaited(
        _scroll.animateTo(
          0,
          duration: AppMotion.adaptive(context, AppDurations.moderate),
          curve: AppEasings.standard,
        ),
      );
    } else {
      ref.invalidate(homeProvider);
    }
  }

  Future<void> _refresh() async {
    ref
      ..invalidate(continueWatchingProvider)
      ..invalidate(homeProvider);
    await ref.read(homeProvider.future);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final home = ref.watch(homeProvider);
    final resume = ref.watch(continueWatchingProvider).value?.items ?? const [];
    return Scaffold(
      appBar: AppTopBar(
        title: l10n.tabDiscover,
        actions: [
          AppIconButton(
            icon: AppIcons.search,
            label: l10n.searchTitle,
            onPressed: () => context.push('/search'),
          ),
        ],
      ),
      body: Column(
        children: [
          const OfflineBanner(),
          Expanded(
            child: AsyncBody(
              value: home,
              onRetry: () => retryPage(ref, () => ref.invalidate(homeProvider)),
              loading: const _HomeLoading(),
              data: (context, page) => RefreshIndicator(
                onRefresh: _refresh,
                child: ListView(
                  controller: _scroll,
                  padding: const EdgeInsets.only(bottom: AppSpacing.s8),
                  children: [
                    if (page.heroes.firstOrNull case final hero?)
                      Padding(
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.s4,
                          AppSpacing.s2,
                          AppSpacing.s4,
                          AppSpacing.s4,
                        ),
                        child: AppSeriesPoster.hero(
                          seriesView(context, hero.series, width: MediaQuery.sizeOf(context).width),
                          onPressed: () => context.push('/series/${hero.series.slug}'),
                        ),
                      ),
                    if (resume.isNotEmpty)
                      AppRail(
                        title: l10n.myListContinue,
                        onSeeAll: () => context.go('/my-list'),
                        children: [for (final item in resume) ContinueCard(item: item)],
                      ),
                    for (final rail in page.rails)
                      if (rail.items.isNotEmpty)
                        AppRail(
                          title: rail.title,
                          onSeeAll: rail.path == null ? null : () => context.push(rail.path!),
                          children: [
                            for (final (index, series) in rail.items.indexed)
                              rail.kind == HomeRailKind.trending
                                  ? AppSeriesPoster.ranked(
                                      seriesView(context, series),
                                      rank: index + 1,
                                      onPressed: () => context.push('/series/${series.slug}'),
                                    )
                                  : AppSeriesPoster(
                                      seriesView(context, series),
                                      width: 112,
                                      onPressed: () => context.push('/series/${series.slug}'),
                                    ),
                          ],
                        ),
                    if (page.rails.every((rail) => rail.items.isEmpty) && page.heroes.isEmpty)
                      AppEmptyState(
                        icon: AppIcons.discover,
                        title: l10n.feedEmptyTitle,
                        body: l10n.discoverEmpty,
                      ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _HomeLoading extends StatelessWidget {
  const _HomeLoading();

  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.all(AppSpacing.s4),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: AppSpacing.s4,
      children: [
        AppSkeleton(shape: AppSkeletonShape.cover),
        AppSkeleton(width: 160),
        Row(
          spacing: AppSpacing.s3,
          children: [
            SizedBox(width: 112, child: AppSkeleton(shape: AppSkeletonShape.poster)),
            SizedBox(width: 112, child: AppSkeleton(shape: AppSkeletonShape.poster)),
            SizedBox(width: 112, child: AppSkeleton(shape: AppSkeletonShape.poster)),
          ],
        ),
      ],
    ),
  );
}
