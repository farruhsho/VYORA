import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../generated/models.g.dart';
import '../../player/feed_controller.dart';
import '../../player/player_providers.dart';
import '../../player/vertical_feed.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_navigation.dart';
import '../common/catalog_view.dart';
import '../common/page_states.dart';
import '../series/episodes_sheet.dart';
import '../series/series_data.dart';
import '../settings/playback_preferences.dart';
import 'locked_offers.dart';
import 'player_actions.dart';
import 'player_items.dart';

/// V10 and V11: the episodes of one series, one per swipe, starting at [number]. The next one starts by itself after a
/// countdown. The address follows the episode on the screen, so Back and a shared link lead to it.
class WatchScreen extends ConsumerStatefulWidget {
  const WatchScreen({required this.slug, required this.number, super.key});

  final String slug;
  final int number;

  @override
  ConsumerState<WatchScreen> createState() => _WatchScreenState();
}

class _WatchScreenState extends ConsumerState<WatchScreen> {
  FeedController? _player;
  List<EpisodeListItem> _episodes = const [];
  SeriesDetails? _series;
  int _shownNumber = 0;

  @override
  void initState() {
    super.initState();
    _shownNumber = widget.number;
  }

  @override
  void didUpdateWidget(WatchScreen old) {
    super.didUpdateWidget(old);
    // A link to another episode of the same series while this page is open.
    if (widget.number != _shownNumber) _moveToNumber(widget.number);
  }

  @override
  void dispose() {
    _player?.removeListener(_followAddress);
    _player?.dispose();
    super.dispose();
  }

  void _moveToNumber(int number) {
    final at = _episodes.indexWhere((episode) => episode.number == number);
    if (at >= 0) _player?.moveTo(at);
  }

  void _followAddress() {
    final player = _player;
    if (player == null || !mounted || player.index >= _episodes.length) return;
    final number = _episodes[player.index].number;
    if (number == _shownNumber) return;
    _shownNumber = number;
    GoRouter.of(context).replace<void>(episodePath(widget.slug, number));
  }

  void _start(SeriesDetails series, EpisodeList list, {required bool isSaved}) {
    final at = list.items.indexWhere((episode) => episode.number == widget.number);
    _series = series;
    _episodes = list.items;
    _player = FeedController(
      service: ref.read(playbackServiceProvider),
      errors: ref.read(errorReporterProvider),
      createEngine: ref.read(videoEngineProvider),
      budget: ref.read(playerBudgetProvider),
      isShown: TickerMode.getNotifier(context).value,
      items: [
        for (final episode in list.items) episodePlayerItem(context, series, episode, isSaved: isSaved),
      ],
      initialIndex: at < 0 ? 0 : at,
    )..addListener(_followAddress);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final series = ref.watch(seriesProvider(widget.slug));
    final seriesId = series.value?.id;
    final episodes = seriesId == null ? null : ref.watch(seriesEpisodesProvider(seriesId));
    final viewer = seriesId == null ? null : ref.watch(seriesViewerStateProvider(seriesId));
    ref.listen(onlineProvider, (_, isOnline) => isOnline ? _player?.connectionRestored() : null);

    final details = series.value;
    final list = episodes?.value;
    if (_player == null && details != null && list != null && viewer != null && !viewer.isLoading) {
      if (list.items.any((episode) => episode.number == widget.number)) {
        _start(details, list, isSaved: viewer.value?.isFavorite ?? false);
      }
    }
    final player = _player;
    final topBar = AppTopBar.media(title: _series?.title ?? details?.title);
    if (player == null) {
      final error = series.error ?? episodes?.error;
      final isMissing = list != null && !list.items.any((episode) => episode.number == widget.number);
      return Scaffold(
        backgroundColor: context.tokens.bgCanvas,
        body: MediaTheme(
          child: Stack(
            fit: StackFit.expand,
            children: [
              SafeArea(
                child: Padding(
                  padding: const EdgeInsets.only(top: AppSizes.topbarHeight),
                  child: switch ((error, isMissing)) {
                    (final Object error, _) => ErrorView(
                      error: error,
                      onRetry: () => retryPage(ref, () {
                        // Each of them keeps its error until it is asked again.
                        ref.invalidate(seriesProvider(widget.slug));
                        if (seriesId != null) {
                          ref
                            ..invalidate(seriesEpisodesProvider(seriesId))
                            ..invalidate(seriesViewerStateProvider(seriesId));
                        }
                      }),
                    ),
                    (_, true) => AppEmptyState(
                      icon: AppIcons.episodes,
                      title: l10n.notFoundTitle,
                      body: l10n.watchEpisodeMissing,
                      action: AppButton.primary(
                        label: l10n.watchOpenSeries,
                        onPressed: () => context.replace('/series/${widget.slug}'),
                      ),
                    ),
                    _ => const DelayedReveal(
                      delay: Duration(milliseconds: 500),
                      child: Center(child: AppSpinner(size: 40)),
                    ),
                  },
                ),
              ),
              Positioned(top: 0, left: 0, right: 0, child: topBar),
            ],
          ),
        ),
      );
    }
    final actions = PlayerActions(ref, player);
    final free = list?.freeEpisodeCount;
    return Scaffold(
      backgroundColor: context.tokens.bgCanvas,
      body: MediaTheme(
        child: VerticalFeed(
          controller: player,
          isSeries: true,
          autoplayNext: ref.watch(autoplayProvider),
          topBar: topBar,
          actions: FeedActions(
            onLike: (item) => unawaited(actions.like(context, item)),
            onSave: (item) => unawaited(actions.save(context, item)),
            onShare: ref.watch(environmentProvider).webBaseUrl == null
                ? null
                : (item) => unawaited(copyLink(context, episodeLink(ref, item)!)),
            onEpisodes: (item) => unawaited(
              showEpisodesSheet(
                context,
                seriesId: item.seriesId!,
                currentNumber: item.episodeNumber,
                onEpisode: (episode) => _moveToNumber(episode.number),
              ),
            ),
            onSeries: (_) => context.push('/series/${widget.slug}'),
            onSubtitles: (_) => unawaited(showSubtitleSheet(context, ref, player.currentSession!)),
            onAudio: (_) => unawaited(showAudioSheet(context, ref, player.currentSession!)),
          ),
          lockedBuilder: (context, item) => LockedOffers(
            item: item,
            freeEpisodeCount: free,
            returnTo: episodePath(widget.slug, item.episodeNumber ?? 1),
            onDismiss: () {},
            onOpened: () => player.replace(item.copyWith(isOpen: true)),
          ),
        ),
      ),
    );
  }
}
