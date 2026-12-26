import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../core/session/session_manager.dart';
import '../../generated/models.g.dart';
import '../../player/feed_controller.dart';
import '../../player/feed_item.dart';
import '../../player/player_providers.dart';
import '../../player/vertical_feed.dart';
import '../../router/app_pages.dart';
import '../../router/app_shell.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icon_button.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_navigation.dart';
import '../../ui/app_options.dart';
import '../../ui/app_sheet.dart';
import '../common/catalog_view.dart';
import '../common/page_states.dart';
import '../series/episodes_sheet.dart';
import '../watch/locked_offers.dart';
import '../watch/player_actions.dart';
import '../watch/player_items.dart';

/// V02, the vertical feed: For You, Following and Trending. At most three players live (NFR-PERF-10), the next page loads two
/// videos before the end, and a locked card never asks for a stream.
class FeedScreen extends ConsumerStatefulWidget {
  const FeedScreen({this.mode, super.key});

  /// `?mode=` of the address.
  final String? mode;

  static FeedMode modeOf(String? value) => switch (value) {
    'following' => FeedMode.following,
    'trending' => FeedMode.trending,
    _ => FeedMode.forYou,
  };

  @override
  ConsumerState<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends ConsumerState<FeedScreen> {
  late FeedMode _mode = FeedScreen.modeOf(widget.mode);
  FeedController? _player;
  String? _cursor;
  bool _isLoadingMore = false;
  bool _allLanguages = false;
  Object? _error;
  bool _isEmpty = false;

  /// Answers of an older request are dropped: another mode or another person was asked for meanwhile.
  int _request = 0;

  @override
  void initState() {
    super.initState();
    ref.listenManual(personProvider, (old, person) {
      if (person != null && person != old) unawaited(_load());
    }, fireImmediately: true);
    ref.listenManual(onlineProvider, (_, isOnline) => isOnline ? _player?.connectionRestored() : null);
    AreaReselect.of(AppArea.feed).addListener(_reload);
  }

  @override
  void didUpdateWidget(FeedScreen old) {
    super.didUpdateWidget(old);
    final mode = FeedScreen.modeOf(widget.mode);
    if (mode != _mode) _choose(mode);
  }

  @override
  void dispose() {
    AreaReselect.of(AppArea.feed).removeListener(_reload);
    _player?.dispose();
    super.dispose();
  }

  void _reload() => unawaited(_load());

  void _choose(FeedMode mode) {
    if (mode == _mode) return;
    setState(() => _mode = mode);
    unawaited(_load());
  }

  bool get _isGuest => ref.read(sessionProvider) is! SessionAccount;

  Future<void> _load() async {
    final request = ++_request;
    final old = _player;
    setState(() {
      _player = null;
      _error = null;
      _isEmpty = false;
      _cursor = null;
    });
    old?.dispose();
    // Guests follow nothing; the page says how to start instead of asking the server.
    if (_mode == FeedMode.following && _isGuest) return;
    if (ref.read(personProvider) == null) return;
    try {
      final page = await ref
          .read(apiProvider)
          .catalog
          .getFeed(mode: _mode, allLanguages: _allLanguages ? true : null);
      if (!mounted || request != _request) return;
      final items = [for (final item in page.items) feedPlayerItem(context, item)];
      setState(() {
        _cursor = page.nextCursor;
        _isEmpty = items.isEmpty;
        if (items.isNotEmpty) {
          _player = FeedController(
            service: ref.read(playbackServiceProvider),
            errors: ref.read(errorReporterProvider),
            createEngine: ref.read(videoEngineProvider),
            budget: ref.read(playerBudgetProvider),
            isShown: TickerMode.getNotifier(context).value,
            items: items,
          );
        }
      });
    } on ApiException catch (e) {
      if (mounted && request == _request) setState(() => _error = e);
    }
  }

  Future<void> _loadMore() async {
    final cursor = _cursor;
    final player = _player;
    if (cursor == null || player == null || _isLoadingMore) return;
    final request = _request;
    _isLoadingMore = true;
    try {
      final page = await ref
          .read(apiProvider)
          .catalog
          .getFeed(mode: _mode, cursor: cursor, allLanguages: _allLanguages ? true : null);
      if (!mounted || request != _request) return;
      final known = {for (final item in player.items) item.episodeId};
      player.append([
        for (final item in page.items)
          if (!known.contains(item.episode.id)) feedPlayerItem(context, item),
      ]);
      _cursor = page.nextCursor;
    } on ApiException catch (e, stack) {
      // The person can still watch what is there; the next swipe near the end tries again.
      ref.read(errorReporterProvider).report(e, stack, context: 'feed.more');
    } finally {
      _isLoadingMore = false;
    }
  }

  Future<void> _feedback(PlayerItem item, FeedFeedbackKind kind) async {
    final seriesId = item.seriesId;
    if (seriesId == null) return;
    try {
      await ref
          .read(apiProvider)
          .catalog
          .sendFeedFeedback(
            body: FeedFeedbackRequest(seriesId: seriesId, kind: kind),
          );
      if (!mounted || kind == FeedFeedbackKind.dismissLocked) return;
      AppToasts.show(context, AppToast(context.l10n.feedFeedbackSaved));
    } on ApiException catch (e) {
      if (mounted && kind != FeedFeedbackKind.dismissLocked) showActionError(context, e);
    }
  }

  /// The sheet closes and the picture stays; the feed shows fewer locked cards of this series (BR-912).
  void _notNow(PlayerItem item) => unawaited(_feedback(item, FeedFeedbackKind.dismissLocked));

  Future<void> _more(PlayerItem item) async {
    final l10n = context.l10n;
    final kind = await showAppSheet<FeedFeedbackKind>(
      context,
      title: item.seriesTitle,
      isOverVideo: true,
      builder: (context) => AppOptionList<FeedFeedbackKind>(
        options: [
          AppOption(FeedFeedbackKind.notInterested, l10n.feedNotInterested),
          AppOption(FeedFeedbackKind.hideSeries, l10n.feedHideSeries),
        ],
        value: null,
        onChanged: (kind) => Navigator.pop(context, kind),
      ),
    );
    if (kind != null) await _feedback(item, kind);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final player = _player;
    final bar = AppTopBar.media(
      onBack: null,
      center: AppTabs<FeedMode>(
        variant: AppTabsVariant.media,
        tabs: [
          AppTab(FeedMode.following, l10n.feedFollowing),
          AppTab(FeedMode.forYou, l10n.tabForYou),
          AppTab(FeedMode.trending, l10n.feedTrending),
        ],
        value: _mode,
        onChanged: _choose,
      ),
      actions: [
        AppIconButton(
          icon: AppIcons.search,
          label: l10n.searchTitle,
          variant: AppIconButtonVariant.media,
          onPressed: () => context.push('/search'),
        ),
      ],
    );
    // SCREENS V02 Off: what is loaded stays, the banner says why nothing new comes.
    final topBar = Column(mainAxisSize: MainAxisSize.min, children: [bar, const OfflineBanner()]);
    final Widget body;
    if (player != null) {
      final actions = PlayerActions(ref, player);
      body = VerticalFeed(
        controller: player,
        topBar: topBar,
        onNearEnd: () => unawaited(_loadMore()),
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
              onEpisode: (episode) => context.push(episodePath(item.seriesSlug!, episode.number)),
            ),
          ),
          onMore: (item) => unawaited(_more(item)),
          onSeries: (item) => context.push('/series/${item.seriesSlug}'),
          onSubtitles: (_) => unawaited(showSubtitleSheet(context, ref, player.currentSession!)),
          onAudio: (_) => unawaited(showAudioSheet(context, ref, player.currentSession!)),
        ),
        lockedBuilder: (context, item) => LockedOffers(
          item: item,
          freeEpisodeCount: item.freeEpisodeCount,
          returnTo: item.seriesSlug == null ? null : episodePath(item.seriesSlug!, item.episodeNumber ?? 1),
          onDismiss: () => _notNow(item),
          onOpened: () => player.replace(item.copyWith(isOpen: true)),
        ),
      );
    } else {
      body = Stack(
        fit: StackFit.expand,
        children: [
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.only(top: AppSizes.topbarHeight),
              child: _emptyOrState(context, ref.watch(sessionProvider)),
            ),
          ),
          Positioned(top: 0, left: 0, right: 0, child: topBar),
        ],
      );
    }
    return Scaffold(
      backgroundColor: context.tokens.bgCanvas,
      body: MediaTheme(child: body),
    );
  }

  Widget _emptyOrState(BuildContext context, SessionState session) {
    final l10n = context.l10n;
    if (_mode == FeedMode.following && _isGuest) {
      return AppEmptyState(
        icon: AppIcons.bookmark,
        title: l10n.feedFollowingEmptyTitle,
        body: l10n.feedFollowingGuest,
        action: AppButton.primary(
          label: l10n.accountCreate,
          onPressed: () => context.push(
            Uri(
              path: '/auth',
              queryParameters: {'from': '/feed?mode=following', 'reason': 'follow'},
            ).toString(),
          ),
        ),
      );
    }
    if (_error case final error?) return ErrorView(error: error, onRetry: () => retryPage(ref, _reload));
    // No guest session could be made, so there is nobody to ask the feed for. "Try again" starts the session again, and the
    // feed loads when it arrives.
    if (session case SessionUnavailable(:final error)) {
      return ErrorView(error: error, onRetry: () => retryPage(ref, _reload));
    }
    if (_isEmpty) {
      return AppEmptyState(
        icon: AppIcons.languages,
        title: _mode == FeedMode.following ? l10n.feedFollowingEmptyTitle : l10n.feedEmptyTitle,
        body: _mode == FeedMode.following ? l10n.feedFollowingEmpty : l10n.feedEmptyBody,
        action: _mode == FeedMode.following || _allLanguages
            ? null
            : AppButton.primary(
                label: l10n.feedAllLanguages,
                onPressed: () {
                  _allLanguages = true;
                  _reload();
                },
              ),
      );
    }
    return const DelayedReveal(
      delay: Duration(milliseconds: 500),
      child: Center(child: AppSpinner(size: 40)),
    );
  }
}
