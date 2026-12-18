import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../core/session/session_manager.dart';
import '../../generated/models.g.dart';
import '../../l10n/generated/app_localizations.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_dialog.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_format.dart';
import '../../ui/app_icon_button.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_layout.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_navigation.dart';
import '../../ui/pressable.dart';
import '../common/catalog_view.dart';
import '../common/page_states.dart';
import '../common/paged.dart';
import 'my_list_data.dart';

enum MyListTab {
  continueWatching('continue'),
  saved('saved'),
  following('following'),
  history('history'),
  unlocked('unlocked');

  const MyListTab(this.segment);

  final String segment;

  static MyListTab of(String? segment) =>
      values.where((tab) => tab.segment == segment).firstOrNull ?? MyListTab.continueWatching;
}

/// V19 to V21: what this person watches, saved, follows, watched and unlocked.
class MyListScreen extends ConsumerWidget {
  const MyListScreen({this.tab = MyListTab.continueWatching, super.key});

  final MyListTab tab;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    return Scaffold(
      appBar: AppTopBar(
        title: l10n.tabMyList,
        actions: [if (tab == MyListTab.history) const _ClearHistoryButton()],
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4),
            child: AppTabs<MyListTab>(
              tabs: [
                AppTab(MyListTab.continueWatching, l10n.myListContinue),
                AppTab(MyListTab.saved, l10n.myListSaved),
                AppTab(MyListTab.following, l10n.feedFollowing),
                AppTab(MyListTab.history, l10n.myListHistory),
                AppTab(MyListTab.unlocked, l10n.myListUnlocked),
              ],
              value: tab,
              onChanged: (tab) =>
                  context.go(tab == MyListTab.continueWatching ? '/my-list' : '/my-list/${tab.segment}'),
            ),
          ),
          const OfflineBanner(),
          Expanded(
            child: switch (tab) {
              MyListTab.continueWatching => const _ContinueList(),
              MyListTab.saved => const _SavedList(),
              MyListTab.following => const _FollowingList(),
              MyListTab.history => const _HistoryList(),
              MyListTab.unlocked => const _UnlockedList(),
            },
          ),
        ],
      ),
    );
  }
}

/// A list with pull to refresh, the next page near the end and an empty state.
class _PagedList<T> extends ConsumerWidget {
  const _PagedList({required this.provider, required this.item, required this.empty, this.groupOf});

  final AsyncNotifierProvider<PagedNotifier<T>, Paged<T>> provider;
  final Widget Function(BuildContext context, T item) item;
  final Widget empty;

  /// A heading above the first item of each group, such as "Today" in the history.
  final String Function(T item)? groupOf;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(provider);
    final notifier = ref.read(provider.notifier);
    return AsyncBody(
      value: list,
      onRetry: () => retryPage(ref, () => ref.invalidate(provider)),
      loading: const Padding(
        padding: EdgeInsets.all(AppSpacing.s4),
        child: Column(
          spacing: AppSpacing.s3,
          children: [
            AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
            AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
          ],
        ),
      ),
      data: (context, page) {
        if (page.items.isEmpty) return empty;
        return RefreshIndicator(
          onRefresh: () => ref.refresh(provider.future),
          child: NotificationListener<ScrollNotification>(
            onNotification: (scroll) {
              if (scroll.metrics.extentAfter < 400) unawaited(notifier.loadMore());
              return false;
            },
            child: ListView.separated(
              padding: const EdgeInsets.all(AppSpacing.s4),
              itemCount: page.items.length + (page.hasMore ? 1 : 0),
              separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.s3),
              itemBuilder: (context, index) {
                if (index < page.items.length) {
                  final row = item(context, page.items[index]);
                  final group = groupOf?.call(page.items[index]);
                  if (group == null || index > 0 && groupOf!(page.items[index - 1]) == group) return row;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    spacing: AppSpacing.s3,
                    children: [
                      Padding(
                        padding: EdgeInsets.only(top: index == 0 ? 0 : AppSpacing.s3),
                        child: Semantics(header: true, child: Text(group, style: context.text.titleSm)),
                      ),
                      row,
                    ],
                  );
                }
                if (page.moreError != null) {
                  return Center(
                    child: AppButton(
                      label: context.l10n.actionRetry,
                      variant: AppButtonVariant.secondary,
                      onPressed: notifier.loadMore,
                    ),
                  );
                }
                return const Center(child: AppSpinner());
              },
            ),
          ),
        );
      },
    );
  }
}

class _ContinueList extends StatelessWidget {
  const _ContinueList();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return _PagedList(
      provider: continueWatchingProvider,
      item: (context, item) => Align(
        alignment: AlignmentDirectional.centerStart,
        child: ContinueCard(item: item),
      ),
      empty: AppEmptyState(
        icon: AppIcons.play,
        title: l10n.myListContinueEmptyTitle,
        body: l10n.myListContinueEmpty,
        action: AppButton.primary(label: l10n.tabDiscover, onPressed: () => context.go('/discover')),
      ),
    );
  }
}

class _SavedList extends ConsumerWidget {
  const _SavedList();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    return _PagedList(
      provider: favoritesProvider,
      item: (context, item) => _SeriesRow(
        view: seriesView(context, item.series, width: 56),
        meta: item.resume == null ? seriesMeta(l10n, item.series) : resumeText(l10n, item.resume!),
        onPressed: () => context.push('/series/${item.series.slug}'),
        removeLabel: l10n.myListUnsave,
        onRemove: () => unawaited(
          removeOptimistically(
            context,
            ref.read(favoritesProvider.notifier),
            (other) => other.series.id == item.series.id,
            () => ref.read(apiProvider).engagement.removeFavorite(seriesId: item.series.id),
          ),
        ),
      ),
      empty: AppEmptyState(
        icon: AppIcons.bookmark,
        title: l10n.myListSavedEmptyTitle,
        body: l10n.myListSavedEmpty,
        action: AppButton.primary(label: l10n.tabDiscover, onPressed: () => context.go('/discover')),
      ),
    );
  }
}

class _FollowingList extends ConsumerWidget {
  const _FollowingList();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    if (ref.watch(sessionProvider) is! SessionAccount) {
      return AppEmptyState(
        icon: AppIcons.bookmark,
        title: l10n.feedFollowingEmptyTitle,
        body: l10n.feedFollowingGuest,
        action: AppButton.primary(
          label: l10n.accountCreate,
          onPressed: () => context.push(
            Uri(path: '/auth', queryParameters: {'from': '/my-list/following', 'reason': 'list'}).toString(),
          ),
        ),
      );
    }
    return _PagedList(
      provider: followsProvider,
      item: (context, item) => _SeriesRow(
        view: seriesView(context, item.series, width: 56),
        meta: seriesMeta(l10n, item.series),
        onPressed: () => context.push('/series/${item.series.slug}'),
        removeLabel: l10n.myListUnfollow,
        onRemove: () => unawaited(
          removeOptimistically(
            context,
            ref.read(followsProvider.notifier),
            (other) => other.series.id == item.series.id,
            () => ref.read(apiProvider).engagement.unfollowSeries(seriesId: item.series.id),
          ),
        ),
      ),
      empty: AppEmptyState(
        icon: AppIcons.bookmark,
        title: l10n.feedFollowingEmptyTitle,
        body: l10n.feedFollowingEmpty,
        action: AppButton.primary(label: l10n.tabDiscover, onPressed: () => context.go('/discover')),
      ),
    );
  }
}

class _HistoryList extends ConsumerWidget {
  const _HistoryList();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    return _PagedList(
      provider: historyProvider,
      groupOf: (item) {
        final watched = item.watchedAt.toLocal();
        final days = today.difference(DateTime(watched.year, watched.month, watched.day)).inDays;
        return switch (days) {
          <= 0 => l10n.historyToday,
          1 => l10n.historyYesterday,
          < 7 => l10n.historyThisWeek,
          _ => l10n.historyEarlier,
        };
      },
      item: (context, item) => _SeriesRow(
        view: seriesRefView(context, item.series, meta: l10n.episodeShort(item.episode.number), width: 56),
        meta: [
          l10n.episodeShort(item.episode.number),
          if (item.completed) l10n.stateWatched,
          format.date(item.watchedAt),
        ].join(' · '),
        onPressed: () => context.push(episodePath(item.series.slug, item.episode.number)),
        removeLabel: l10n.myListRemoveFromHistory,
        onRemove: () => unawaited(
          removeOptimistically(
            context,
            ref.read(historyProvider.notifier),
            (other) => other.episode.id == item.episode.id,
            () => ref.read(apiProvider).playback.deleteHistoryItem(episodeId: item.episode.id),
          ),
        ),
      ),
      empty: AppEmptyState(
        icon: AppIcons.clock,
        title: l10n.myListHistoryEmptyTitle,
        body: l10n.myListHistoryEmpty,
      ),
    );
  }
}

class _UnlockedList extends ConsumerWidget {
  const _UnlockedList();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    if (ref.watch(sessionProvider) is! SessionAccount) {
      return AppEmptyState(
        icon: AppIcons.unlocked,
        title: l10n.unlockedGuestTitle,
        body: l10n.unlockedGuestBody,
        action: AppButton.primary(
          label: l10n.accountSignIn,
          onPressed: () => context.push('/login?next=/my-list/unlocked'),
        ),
      );
    }
    return _PagedList(
      provider: unlockedSeriesProvider,
      item: (context, item) => _UnlockedSeries(item: item),
      empty: AppEmptyState(
        icon: AppIcons.unlocked,
        title: l10n.unlockedEmptyTitle,
        body: l10n.unlockedEmptyBody,
        action: AppButton.primary(label: l10n.tabDiscover, onPressed: () => context.go('/discover')),
      ),
    );
  }
}

/// A series with its count; opened, it lists the episodes with how each was unlocked and, for an ad, until when.
class _UnlockedSeries extends ConsumerStatefulWidget {
  const _UnlockedSeries({required this.item});

  final UnlockSeriesPageItemsItem item;

  @override
  ConsumerState<_UnlockedSeries> createState() => _UnlockedSeriesState();
}

class _UnlockedSeriesState extends ConsumerState<_UnlockedSeries> {
  bool _isOpen = false;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final series = widget.item.series;
    final isFilm = series.contentType == ContentType.film;
    final count = isFilm ? l10n.unlockedFilm : l10n.unlockedEpisodes(widget.item.episodeCount);
    final view = seriesRefView(context, series, meta: count, width: 56);
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Pressable(
            onPressed: () => context.push('/series/${series.slug}'),
            label: '${series.title}, $count',
            radius: AppRadii.sm,
            builder: (_, _) => ExcludeSemantics(
              child: AppListRow(
                start: SizedBox(
                  width: 56,
                  height: 84,
                  child: AppPicture(image: view.image, color: view.color, radius: AppRadii.xs),
                ),
                content: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: AppSpacing.sHalf,
                  children: [
                    Text(
                      series.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: context.text.titleSm.copyWith(color: t.textPrimary),
                    ),
                    Text(count, style: context.text.bodySm.copyWith(color: t.textSecondary)),
                  ],
                ),
              ),
            ),
          ),
          if (!isFilm)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: AppButton(
                label: _isOpen ? l10n.unlockedHide : l10n.unlockedShow,
                variant: AppButtonVariant.ghost,
                iconEnd: _isOpen ? AppIcons.up : AppIcons.down,
                onPressed: () => setState(() => _isOpen = !_isOpen),
              ),
            ),
          if (_isOpen) _UnlockedEpisodes(series: series),
        ],
      ),
    );
  }
}

class _UnlockedEpisodes extends ConsumerWidget {
  const _UnlockedEpisodes({required this.series});

  final SeriesRef series;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final t = context.tokens;
    final format = AppFormat.of(context);
    final episodes = ref.watch(unlockedEpisodesProvider(series.id));
    return AsyncBody(
      value: episodes,
      onRetry: () => ref.invalidate(unlockedEpisodesProvider(series.id)),
      loading: const AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
      data: (context, items) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final item in items)
            Pressable(
              onPressed: () => context.push(episodePath(series.slug, item.episode.number)),
              radius: AppRadii.sm,
              builder: (_, _) => Padding(
                padding: const EdgeInsets.symmetric(vertical: AppSpacing.s2, horizontal: AppSpacing.s1),
                child: Row(
                  spacing: AppSpacing.s3,
                  children: [
                    Text(
                      l10n.episodeShort(item.episode.number),
                      style: context.text.bodyMd.copyWith(color: t.textPrimary),
                    ),
                    Expanded(
                      child: Text(
                        [
                          unlockSource(l10n, item.source),
                          if (item.accessUntil case final until?)
                            until.isAfter(DateTime.now())
                                ? l10n.unlockedUntil(format.dateTime(until))
                                : l10n.unlockedEnded,
                        ].join(' · '),
                        textAlign: TextAlign.end,
                        style: context.text.bodySm.copyWith(color: t.textSecondary),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// How an episode was unlocked (V19): coins, an ad, a code or a gift of support.
String unlockSource(AppLocalizations l10n, UnlockedEpisodeSource source) => switch (source) {
  UnlockedEpisodeSource.coins => l10n.unlockedByCoins,
  UnlockedEpisodeSource.rewardedAd => l10n.unlockedByAd,
  UnlockedEpisodeSource.promo => l10n.unlockedByCode,
  UnlockedEpisodeSource.admin => l10n.unlockedByGift,
  UnlockedEpisodeSource.merge => l10n.unlockedByMerge,
  UnlockedEpisodeSource.policyGrandfather || UnlockedEpisodeSource.unknown => l10n.unlockedKept,
};

class _ClearHistoryButton extends ConsumerWidget {
  const _ClearHistoryButton();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    return AppIconButton(
      icon: AppIcons.close,
      label: l10n.myListClearHistory,
      onPressed: () async {
        final isSure = await showAppConfirm(
          context,
          AppConfirm(
            title: l10n.myListClearHistory,
            body: l10n.myListClearHistoryBody,
            confirmLabel: l10n.myListClearHistoryConfirm,
            isDanger: true,
          ),
        );
        if (!isSure || !context.mounted) return;
        try {
          await ref.read(apiProvider).playback.clearHistory();
          ref.invalidate(historyProvider);
          ref.invalidate(continueWatchingProvider);
        } on ApiException catch (e) {
          if (context.mounted) showActionError(context, e);
        }
      },
    );
  }
}

class _SeriesRow extends StatelessWidget {
  const _SeriesRow({
    required this.view,
    required this.meta,
    required this.onPressed,
    required this.removeLabel,
    required this.onRemove,
  });

  final AppSeriesView view;
  final String meta;
  final VoidCallback onPressed;
  final String removeLabel;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return AppCard(
      onPressed: onPressed,
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.s2),
        child: AppListRow(
          start: SizedBox(
            width: 56,
            height: 84,
            child: AppPicture(image: view.image, color: view.color, radius: AppRadii.xs),
          ),
          content: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: AppSpacing.sHalf,
            children: [
              Text(
                view.title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: context.text.titleSm.copyWith(color: t.textPrimary),
              ),
              Text(meta, style: context.text.bodySm.copyWith(color: t.textSecondary)),
            ],
          ),
          end: AppIconButton(icon: AppIcons.close, label: '$removeLabel: ${view.title}', onPressed: onRemove),
        ),
      ),
    );
  }
}
