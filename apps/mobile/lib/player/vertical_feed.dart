import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart' show CustomSemanticsAction;
import 'package:flutter/services.dart';

import '../core/language/app_language.dart';
import '../theme/app_theme.dart';
import '../ui/app_button.dart';
import '../ui/app_feedback.dart';
import '../ui/app_format.dart';
import '../ui/app_icon_button.dart';
import '../ui/app_icons.dart';
import '../ui/app_labels.dart';
import '../ui/app_media_cards.dart';
import 'feed_controller.dart';
import 'feed_item.dart';
import 'locked_stage.dart';
import 'playback_service.dart';
import 'playback_session.dart';
import 'player_controls.dart';
import 'player_watermark.dart';
import 'video_engine.dart';

/// What the buttons over the video do. A button without an action is not shown.
@immutable
final class FeedActions {
  const FeedActions({
    this.onLike,
    this.onSave,
    this.onShare,
    this.onEpisodes,
    this.onMore,
    this.onSubtitles,
    this.onAudio,
    this.onSeries,
    this.onHelp,
  });

  final ValueChanged<PlayerItem>? onLike;
  final ValueChanged<PlayerItem>? onSave;
  final ValueChanged<PlayerItem>? onShare;
  final ValueChanged<PlayerItem>? onEpisodes;
  final ValueChanged<PlayerItem>? onMore;
  final ValueChanged<PlayerItem>? onSubtitles;
  final ValueChanged<PlayerItem>? onAudio;
  final ValueChanged<PlayerItem>? onSeries;
  final ValueChanged<PlayerItem>? onHelp;
}

/// COMPONENTS 6.1: full-screen vertical videos, one per swipe.
///
/// The video pauses by itself when the app goes to the background, when another tab opens and when a page covers it. Sheets
/// leave it running.
class VerticalFeed extends StatefulWidget {
  const VerticalFeed({
    required this.controller,
    required this.lockedBuilder,
    this.actions = const FeedActions(),
    this.topBar,
    this.isSeries = false,
    this.autoplayNext = true,
    this.onNearEnd,
    super.key,
  });

  final FeedController controller;

  /// The offers for an item the person cannot watch, usually an `AppLockedEpisodePanel`.
  final Widget Function(BuildContext context, PlayerItem item) lockedBuilder;
  final FeedActions actions;
  final Widget? topBar;

  /// The items are the episodes of one series: the next one starts by itself.
  final bool isSeries;

  /// False when the person turned off the next episode by itself: the end shows only "Next episode".
  final bool autoplayNext;

  /// Two items before the end: load the next page.
  final VoidCallback? onNearEnd;

  @override
  State<VerticalFeed> createState() => _VerticalFeedState();
}

class _VerticalFeedState extends State<VerticalFeed> {
  late final PageController _pages = PageController(initialPage: widget.controller.index);
  late final AppLifecycleListener _lifecycle;
  bool _isForeground = true;
  bool _isFollowScheduled = false;
  final _toldMissingAudio = <String>{};

  /// The age mark of every episode of this feed, by episode id. It outlives a page, an engine and a playback session, so a
  /// renewed token, a retry or a swipe back to a half-watched episode does not bring it back in the middle.
  final _marks = <String, AgeMark>{};

  FeedController get _controller => widget.controller;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(
      onHide: () => _setForeground(false),
      onShow: () => _setForeground(true),
    );
    _controller.addListener(_followController);
  }

  void _setForeground(bool value) {
    _isForeground = value;
    _updateVisibility();
  }

  // Flutter switches tickers off for everything behind an opaque page and in tabs that are not shown. Such a list gives its
  // players to the page on top; the background only pauses it.
  void _updateVisibility() {
    final isShown = TickerMode.of(context);
    _controller
      ..setShown(isShown)
      ..setVisible(_isForeground && isShown);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _updateVisibility();
  }

  @override
  void didUpdateWidget(VerticalFeed old) {
    super.didUpdateWidget(old);
    if (old.controller == widget.controller) return;
    old.controller.removeListener(_followController);
    widget.controller.addListener(_followController);
    _updateVisibility();
    _followController();
  }

  @override
  void dispose() {
    _controller.removeListener(_followController);
    _lifecycle.dispose();
    _pages.dispose();
    super.dispose();
  }

  /// The controller can also move by itself, for example to an episode chosen in a sheet: the page follows it after the
  /// frame, because a jump scrolls and must not happen during a build.
  void _followController() {
    if (_isFollowScheduled) return;
    _isFollowScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _isFollowScheduled = false;
      if (!mounted) return;
      if (_pages.hasClients && _pages.page?.round() != _controller.index) {
        _pages.jumpToPage(_controller.index);
      }
      _tellMissingAudio();
    });
  }

  /// SCREENS V10 (J-15 F1): the episode lacks the preferred audio and plays in the original; the toast says why, once.
  void _tellMissingAudio() {
    final session = _controller.currentSession;
    final language = session?.grant?.missingAudioLanguage;
    if (session == null || language == null || !TickerMode.getNotifier(context).value) return;
    if (!_toldMissingAudio.add(session.episodeId)) return;
    final name = AppLanguage.values
        .where((known) => known.locale.languageCode == language.split('-').first)
        .firstOrNull
        ?.nativeName;
    AppToasts.show(context, AppToast(context.l10n.playerAudioMissing(name ?? language)));
  }

  void _pageChanged(int index) {
    _controller.moveTo(index);
    if (index >= _controller.items.length - 2) widget.onNearEnd?.call();
  }

  void _turn(int by) {
    final target = _controller.index + by;
    if (target < 0 || target >= _controller.items.length) return;
    final duration = AppMotion.adaptive(context, AppDurations.moderate);
    unawaited(_pages.animateToPage(target, duration: duration, curve: AppEasings.standard));
  }

  @override
  Widget build(BuildContext context) => MediaTheme(
    child: Builder(
      builder: (context) => ColoredBox(
        color: context.tokens.bgCanvas,
        child: CallbackShortcuts(
          bindings: {
            const SingleActivator(LogicalKeyboardKey.arrowDown): () => _turn(1),
            const SingleActivator(LogicalKeyboardKey.arrowUp): () => _turn(-1),
            const SingleActivator(LogicalKeyboardKey.keyK): _controller.togglePlay,
            const SingleActivator(LogicalKeyboardKey.keyM): _controller.toggleMute,
          },
          child: Focus(
            autofocus: true,
            child: ListenableBuilder(
              listenable: _controller,
              builder: (context, _) => Stack(
                children: [
                  PageView.builder(
                    controller: _pages,
                    scrollDirection: Axis.vertical,
                    itemCount: _controller.items.length,
                    onPageChanged: _pageChanged,
                    itemBuilder: _page,
                  ),
                  if (widget.topBar case final bar?) Positioned(top: 0, left: 0, right: 0, child: bar),
                ],
              ),
            ),
          ),
        ),
      ),
    ),
  );

  Widget _page(BuildContext context, int index) {
    final item = _controller.items[index];
    final isCurrent = index == _controller.index;
    final hasNext = index + 1 < _controller.items.length;
    return Semantics(
      key: ValueKey(item.episodeId),
      container: true,
      explicitChildNodes: true,
      label: '${item.seriesTitle}, ${item.meta}',
      // A swipe is not possible with a screen reader.
      customSemanticsActions: {
        if (hasNext) CustomSemanticsAction(label: context.l10n.playerNextVideo): () => _turn(1),
        if (index > 0) CustomSemanticsAction(label: context.l10n.playerPreviousVideo): () => _turn(-1),
      },
      child: FeedPage(
        item: item,
        session: _controller.sessionOf(index),
        marks: _marks,
        isCurrent: isCurrent,
        isMuted: _controller.isMuted,
        isPaused: _controller.isPaused,
        isSeries: widget.isSeries,
        autoplayNext: widget.autoplayNext,
        actions: widget.actions,
        lockedBuilder: widget.lockedBuilder,
        onTogglePlay: _controller.togglePlay,
        onToggleMute: _controller.toggleMute,
        onRetry: () => unawaited(_controller.retry()),
        onNext: hasNext ? () => _turn(1) : null,
        onPrevious: index > 0 ? () => _turn(-1) : null,
      ),
    );
  }
}

class FeedPage extends StatelessWidget {
  const FeedPage({
    required this.item,
    required this.session,
    this.marks,
    required this.isCurrent,
    required this.isMuted,
    required this.isPaused,
    required this.isSeries,
    required this.actions,
    required this.lockedBuilder,
    this.autoplayNext = true,
    required this.onTogglePlay,
    required this.onToggleMute,
    required this.onRetry,
    required this.onNext,
    required this.onPrevious,
    super.key,
  });

  final PlayerItem item;
  final PlaybackSession? session;

  /// Where the age mark of each episode is kept, by episode id ([AgeMark]). Null: only while the video is on the page.
  final Map<String, AgeMark>? marks;
  final bool isCurrent;
  final bool isMuted;
  final bool isPaused;
  final bool isSeries;
  final bool autoplayNext;
  final FeedActions actions;
  final Widget Function(BuildContext context, PlayerItem item) lockedBuilder;
  final VoidCallback onTogglePlay;
  final VoidCallback onToggleMute;
  final VoidCallback onRetry;
  final VoidCallback? onNext;
  final VoidCallback? onPrevious;

  @override
  Widget build(BuildContext context) {
    if (!context.isWide) return _frame(context, withRail: true);
    // Tablets: the video keeps its form, the buttons stand beside it.
    return LayoutBuilder(
      builder: (context, constraints) {
        final height = constraints.maxHeight - AppSpacing.s8;
        return Row(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: AppSpacing.s4),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(AppRadii.lg),
                child: SizedBox(
                  width: height * AppAspect.cover,
                  height: height,
                  child: _frame(context, withRail: false),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(AppSpacing.s6),
              child: FeedRail(item: item, actions: actions, onNext: onNext, onPrevious: onPrevious),
            ),
          ],
        );
      },
    );
  }

  Widget _frame(BuildContext context, {required bool withRail}) {
    final t = context.tokens;
    final session = this.session;
    final phase = session?.phase;
    final isLocked = !item.isOpen || phase == PlaybackPhase.locked;
    final engine = session?.engine;
    if (isLocked) {
      return LockedStage(
        key: ValueKey('locked-${item.episodeId}'),
        item: item,
        sheet: lockedBuilder(context, item),
      );
    }
    return Stack(
      fit: StackFit.expand,
      children: [
        AppPicture(image: item.image, color: item.color ?? t.bgCanvas),
        if (engine != null)
          _Playing(page: this, engine: engine, session: session!, withRail: withRail)
        else if (phase == PlaybackPhase.streamLimit)
          _Problem(page: this, session: session!)
        else if (phase == PlaybackPhase.failed ||
            phase == PlaybackPhase.unsupported ||
            phase == PlaybackPhase.gone)
          _Problem(page: this, session: session!)
        else ...[
          _Scrims(tokens: t),
          if (isCurrent) const Center(child: PlayerSpinner()),
          PositionedDirectional(
            start: AppSpacing.s4,
            end: 88,
            bottom: AppSpacing.s16,
            child: FeedCaption(item: item),
          ),
        ],
      ],
    );
  }
}

class _Scrims extends StatelessWidget {
  const _Scrims({required this.tokens});

  final AppTokens tokens;

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: Column(
      children: [
        Container(
          height: AppComponentSizes.playerScrimTopHeight,
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [tokens.playerScrimTop, tokens.playerScrimTop.withValues(alpha: 0)],
            ),
          ),
        ),
        const Spacer(),
        Container(
          height: AppComponentSizes.playerScrimBottomHeight,
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.bottomCenter,
              end: Alignment.topCenter,
              colors: [tokens.playerScrimBottom, tokens.playerScrimBottom.withValues(alpha: 0)],
            ),
          ),
        ),
      ],
    ),
  );
}

/// The running video with everything that lies over it.
class _Playing extends StatefulWidget {
  const _Playing({required this.page, required this.engine, required this.session, required this.withRail});

  final FeedPage page;
  final VideoEngine engine;
  final PlaybackSession session;
  final bool withRail;

  @override
  State<_Playing> createState() => _PlayingState();
}

class _PlayingState extends State<_Playing> {
  bool _controlsVisible = true;
  bool _hasFocusInside = false;
  Timer? _autohide;
  int? _countdown;
  Timer? _countdownTimer;

  /// The showing of the age mark of this episode (B-08, [AgeMarkTiming]). Null: the episode has not played yet, and the
  /// mark stands from its first frame. It is kept by the feed, so another engine of the same episode does not reset it.
  AgeMark? _ownMark;

  AgeMark? get _mark => _page.marks == null ? _ownMark : _page.marks![_page.item.episodeId];

  set _mark(AgeMark? value) {
    final marks = _page.marks;
    if (marks == null) {
      _ownMark = value;
    } else if (value == null) {
      marks.remove(_page.item.episodeId);
    } else {
      marks[_page.item.episodeId] = value;
    }
  }

  FeedPage get _page => widget.page;

  @override
  void initState() {
    super.initState();
    widget.engine.state.addListener(_stateChanged);
    _mark = _nextMark();
    _startAutohide();
  }

  /// The age mark stands for the first seconds of the episode and again when the same episode starts over (a replay, a
  /// return after its end), then leaves and does not come back on a pause, a tap or with the controls.
  AgeMark? _nextMark() {
    final state = widget.engine.state.value;
    final mark = _mark;
    final now = state.position;
    // A new engine may stand at 0 until it reaches its place: only a playing picture says the episode starts over.
    final isSettled = state.isPlaying && !state.isBuffering;
    AgeMark? next = mark;
    if (mark == null) {
      if (state.isPlaying) next = (from: now, until: now + AgeMarkTiming.first, isOver: false);
    } else if (isSettled &&
        now < AgeMarkTiming.restartBelow &&
        (mark.isOver || mark.from >= AgeMarkTiming.restartBelow)) {
      next = (from: now, until: now + AgeMarkTiming.again, isOver: false);
    } else if (!mark.isOver && (now >= mark.until || now < mark.from)) {
      next = (from: mark.from, until: mark.until, isOver: true);
    }
    return next;
  }

  @override
  void didUpdateWidget(_Playing old) {
    super.didUpdateWidget(old);
    if (old.engine != widget.engine) {
      old.engine.state.removeListener(_stateChanged);
      widget.engine.state.addListener(_stateChanged);
      // The same episode on another engine (a renewed token, a retry): its mark goes on where it was. Another episode
      // has a mark of its own, kept by its id.
      _mark = _nextMark();
    }
    if (!_page.isCurrent) _stopCountdown();
    if (old.page.isCurrent != _page.isCurrent || old.page.isPaused != _page.isPaused) {
      _controlsVisible = true;
      _startAutohide();
    }
  }

  @override
  void dispose() {
    widget.engine.state.removeListener(_stateChanged);
    _autohide?.cancel();
    _countdownTimer?.cancel();
    super.dispose();
  }

  bool _wasEnded = false;

  void _stateChanged() {
    final mark = _nextMark();
    if (mark != _mark) setState(() => _mark = mark);
    final isEnded = widget.engine.state.value.isEnded;
    if (isEnded == _wasEnded) return;
    _wasEnded = isEnded;
    if (!isEnded) return _stopCountdown();
    final mayStart = _page.isSeries && _page.autoplayNext && _page.isCurrent && _page.onNext != null;
    if (!mayStart || MediaQuery.disableAnimationsOf(context) || MediaQuery.accessibleNavigationOf(context)) {
      return;
    }
    setState(() => _countdown = 3);
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_countdown! > 1) return setState(() => _countdown = _countdown! - 1);
      _stopCountdown();
      _page.onNext?.call();
    });
  }

  void _stopCountdown() {
    _countdownTimer?.cancel();
    _countdownTimer = null;
    if (_countdown != null && mounted) setState(() => _countdown = null);
  }

  void _startAutohide() {
    _autohide?.cancel();
    _autohide = Timer(AppDurations.controlsAutohideDelay, () {
      final mustStay = _page.isPaused || _hasFocusInside || MediaQuery.accessibleNavigationOf(context);
      if (!mustStay) setState(() => _controlsVisible = false);
    });
  }

  void _toggleControls() {
    setState(() => _controlsVisible = !_controlsVisible);
    if (_controlsVisible) _startAutohide();
  }

  void _like() {
    if (!_page.item.isLiked) _page.actions.onLike?.call(_page.item);
    unawaited(HapticFeedback.lightImpact());
  }

  @override
  Widget build(BuildContext context) {
    final session = widget.session;
    return ValueListenableBuilder(
      valueListenable: widget.engine.state,
      builder: (context, state, _) {
        final controlsVisible = _controlsVisible || _page.isPaused || state.isEnded;
        final subtitle = subtitleAt(session.captions, state.position);
        return Stack(
          fit: StackFit.expand,
          children: [
            _Picture(engine: widget.engine, size: state.size),
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              excludeFromSemantics: true,
              onTap: _toggleControls,
              onDoubleTap: _page.actions.onLike == null ? null : _like,
            ),
            AnimatedOpacity(
              opacity: controlsVisible ? 1 : 0,
              duration: AppMotion.adaptive(context, AppDurations.base),
              child: IgnorePointer(
                ignoring: !controlsVisible,
                child: Focus(
                  canRequestFocus: false,
                  onFocusChange: (value) {
                    _hasFocusInside = value;
                    if (value) setState(() => _controlsVisible = true);
                  },
                  child: _controls(context, state),
                ),
              ),
            ),
            if (subtitle != null && subtitle.isNotEmpty)
              PositionedDirectional(
                start: AppSpacing.s4,
                end: widget.withRail && controlsVisible ? 88 : AppSpacing.s4,
                bottom: controlsVisible
                    ? AppComponentSizes.playerSubtitleBottomOffset + 104
                    : AppComponentSizes.playerSubtitleBottomOffset,
                child: Center(
                  child: PlayerSubtitle(
                    subtitle,
                    languageCode:
                        session.grant?.subtitleTracks
                            .where((track) => track.id == session.subtitleTrackId)
                            .firstOrNull
                            ?.languageCode ??
                        'en',
                  ),
                ),
              ),
            // Our faint mark, always there while the film shows: in the free middle of the row of buttons, below the
            // subtitles and away from the caption and the action column.
            Positioned(
              left: 0,
              right: 0,
              bottom: AppSpacing.s1 + AppSizes.touchTarget + AppSpacing.s3,
              child: LayoutBuilder(
                builder: (context, constraints) =>
                    Center(child: PlayerWatermark(frameWidth: constraints.maxWidth)),
              ),
            ),
            if (_page.item.rating case final rating? when rating.isNotEmpty)
              RatingMark(rating: rating, isShown: !(_mark?.isOver ?? false)),
            if (state.isBuffering && !_page.isPaused) const Center(child: PlayerSpinner()),
            if (state.isEnded && _page.onNext != null)
              Center(child: _nextCard(context))
            else if (_page.isPaused)
              Center(child: PlayerCenterButton(isPlaying: false, onPressed: _page.onTogglePlay)),
          ],
        );
      },
    );
  }

  Widget _nextCard(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final seconds = _countdown;
    return Container(
      margin: const EdgeInsets.all(AppSpacing.s6),
      padding: const EdgeInsets.all(AppSpacing.s5),
      decoration: BoxDecoration(color: t.surface2, borderRadius: BorderRadius.circular(AppRadii.dialog)),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        spacing: AppSpacing.s3,
        children: [
          if (seconds != null)
            Text(
              l10n.playerNextIn(seconds),
              textAlign: TextAlign.center,
              style: context.text.titleSm.copyWith(color: t.textPrimary),
            ),
          AppButton.primary(
            label: _page.isSeries ? l10n.playerNextEpisode : l10n.playerNextVideo,
            onPressed: () {
              _stopCountdown();
              _page.onNext?.call();
            },
          ),
          if (seconds != null) AppButton(label: l10n.actionCancel, onPressed: _stopCountdown),
        ],
      ),
    );
  }

  Widget _controls(BuildContext context, VideoState state) {
    final t = context.tokens;
    final l10n = context.l10n;
    final actions = _page.actions;
    final item = _page.item;
    final grant = widget.session.grant;
    return Stack(
      fit: StackFit.expand,
      children: [
        _Scrims(tokens: t),
        if (_page.isMuted)
          SafeArea(
            child: Align(
              alignment: const Alignment(0, -0.78),
              child: PlayerSoundPill(onPressed: _page.onToggleMute),
            ),
          ),
        if (widget.withRail)
          PositionedDirectional(
            end: AppComponentSizes.playerRailInset,
            bottom: AppSpacing.s24 + AppSpacing.s4,
            child: FeedRail(item: item, actions: actions),
          ),
        PositionedDirectional(
          start: AppSpacing.s4,
          end: AppSpacing.s4,
          bottom: AppSpacing.s1,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: EdgeInsetsDirectional.only(end: widget.withRail ? 72 : 0),
                child: FeedCaption(item: item, onSeries: actions.onSeries),
              ),
              Row(
                children: [
                  AppIconButton(
                    icon: _page.isPaused ? AppIcons.play : AppIcons.pause,
                    label: _page.isPaused ? l10n.playerPlay : l10n.playerPause,
                    onPressed: _page.onTogglePlay,
                  ),
                  AppIconButton(
                    icon: _page.isMuted ? AppIcons.soundOff : AppIcons.soundOn,
                    label: _page.isMuted ? l10n.playerSoundOn : l10n.playerSoundOff,
                    onPressed: _page.onToggleMute,
                  ),
                  const Spacer(),
                  if (actions.onSubtitles != null && (grant?.subtitleTracks.isNotEmpty ?? false))
                    AppIconButton(
                      icon: AppIcons.captions,
                      label: l10n.playerSubtitles,
                      onPressed: () => actions.onSubtitles!(item),
                    ),
                  if (actions.onAudio != null && (grant?.audioTracks.length ?? 0) > 1)
                    AppIconButton(
                      icon: AppIcons.languages,
                      label: l10n.playerAudio,
                      onPressed: () => actions.onAudio!(item),
                    ),
                ],
              ),
              Row(
                spacing: AppSpacing.s3,
                children: [
                  Expanded(
                    child: PlayerScrubber(
                      state: state,
                      onSeek: (position) {
                        _startAutohide();
                        unawaited(widget.session.seek(position));
                      },
                    ),
                  ),
                  ExcludeSemantics(
                    child: Text(
                      '${AppFormat.clock(state.position)} / ${AppFormat.clock(state.duration)}',
                      textDirection: TextDirection.ltr,
                      style: context.text.caption.copyWith(
                        color: t.playerTextSecondary,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Vertical videos fill the screen, others are shown whole.
class _Picture extends StatelessWidget {
  const _Picture({required this.engine, required this.size});

  final VideoEngine engine;
  final Size size;

  @override
  Widget build(BuildContext context) => size.isEmpty
      ? const SizedBox.shrink()
      : ColoredBox(
          color: context.tokens.bgCanvas,
          child: FittedBox(
            fit: size.width <= size.height ? BoxFit.cover : BoxFit.contain,
            clipBehavior: Clip.hardEdge,
            child: SizedBox.fromSize(size: size, child: engine.buildView()),
          ),
        );
}

class _Problem extends StatelessWidget {
  const _Problem({required this.page, required this.session});

  final FeedPage page;
  final PlaybackSession session;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final item = page.item;
    final requestId = session.error?.requestId;
    final help = page.actions.onHelp;
    return ColoredBox(
      color: context.tokens.overlayScrimStrong,
      child: SafeArea(
        child: switch (session.phase) {
          PlaybackPhase.streamLimit => AppEmptyState(
            icon: AppIcons.error,
            title: l10n.playerStreamLimitTitle,
            body: switch (session.error?.detail<int>('limit')) {
              final int limit => l10n.playerStreamLimitBody(limit),
              _ => l10n.playerStreamLimitBody(1),
            },
            action: AppButton.primary(
              label: l10n.playerStopOthers,
              onPressed: () => unawaited(session.stopOthersAndPlay()),
            ),
          ),
          PlaybackPhase.gone => AppEmptyState(
            icon: AppIcons.notFound,
            title: item.seriesTitle,
            body: l10n.playerErrorGone,
            action: page.onNext == null
                ? null
                : AppButton.primary(label: l10n.playerNextVideo, onPressed: page.onNext),
          ),
          PlaybackPhase.unsupported => AppEmptyState(
            icon: AppIcons.alert,
            title: item.seriesTitle,
            body: l10n.playerErrorDevice,
            action: page.onNext == null
                ? null
                : AppButton.primary(label: l10n.playerNextVideo, onPressed: page.onNext),
            secondaryAction: help == null
                ? null
                : AppButton(label: l10n.playerReport, onPressed: () => help(item)),
          ),
          _ => AppEmptyState(
            icon: (session.error?.isConnectionProblem ?? false) ? AppIcons.offline : AppIcons.alert,
            title: item.seriesTitle,
            body: l10n.playerErrorNetwork,
            reference: requestId == null ? null : l10n.errorReference(requestId),
            action: AppButton.primary(label: l10n.actionRetry, onPressed: page.onRetry),
          ),
        },
      ),
    );
  }
}

/// Like, save, share, episodes, more (COMPONENTS 6.2).
class FeedRail extends StatelessWidget {
  const FeedRail({required this.item, required this.actions, this.onNext, this.onPrevious, super.key});

  final PlayerItem item;
  final FeedActions actions;

  /// Wide screens show arrows, because there is no thumb to swipe with.
  final VoidCallback? onNext;
  final VoidCallback? onPrevious;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    return Column(
      mainAxisSize: MainAxisSize.min,
      spacing: AppComponentSizes.playerRailGap,
      children: [
        if (onPrevious != null)
          AppRailButton(icon: AppIcons.up, label: l10n.playerPreviousVideo, onPressed: onPrevious),
        if (actions.onLike case final act?)
          AppRailButton(
            icon: AppIcons.like,
            label: l10n.playerLike,
            selected: item.isLiked,
            selectedColor: t.playerLikeActive,
            caption: format.compact(item.likeCount),
            semanticValue: l10n.countLikes(item.likeCount, format.number(item.likeCount)),
            onPressed: () => act(item),
          ),
        if (actions.onSave case final act?)
          AppRailButton(
            icon: AppIcons.bookmark,
            label: l10n.playerSave,
            caption: l10n.playerSave,
            selected: item.isSaved,
            selectedColor: t.accentDefault,
            onPressed: () => act(item),
          ),
        if (actions.onShare case final act?)
          AppRailButton(
            icon: AppIcons.share,
            label: l10n.playerShare,
            caption: l10n.playerShare,
            onPressed: () => act(item),
          ),
        if (actions.onEpisodes case final act?)
          AppRailButton(
            icon: AppIcons.episodes,
            label: l10n.playerEpisodes,
            caption: l10n.playerEpisodes,
            onPressed: () => act(item),
          ),
        if (actions.onMore case final act?)
          AppRailButton(icon: AppIcons.more, label: l10n.actionMore, onPressed: () => act(item)),
        if (onNext != null)
          AppRailButton(icon: AppIcons.down, label: l10n.playerNextVideo, onPressed: onNext),
      ],
    );
  }
}

/// Title, episode and premise at the bottom of the video.
class FeedCaption extends StatelessWidget {
  const FeedCaption({required this.item, this.onSeries, super.key});

  final PlayerItem item;
  final ValueChanged<PlayerItem>? onSeries;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final title = Text(
      item.seriesTitle,
      maxLines: 2,
      overflow: TextOverflow.ellipsis,
      style: context.text.titleMd.copyWith(color: t.playerText),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      spacing: AppSpacing.s1,
      children: [
        if (item.isAiGenerated) AppBadge(label: context.l10n.aiGenerated, variant: AppBadgeVariant.ai),
        onSeries == null
            ? title
            : Semantics(
                button: true,
                child: GestureDetector(onTap: () => onSeries!(item), child: title),
              ),
        Text(item.meta, style: context.text.bodySm.copyWith(color: t.playerTextSecondary)),
        if (item.caption case final caption?)
          Text(
            caption,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: context.text.bodyMd.copyWith(color: t.playerText),
          ),
      ],
    );
  }
}

/// How long the age mark stands in the frame. B-08 (docs/legal/KG_LEGAL_READINESS.md; Law No. 185, Art. 3(1-1)): the
/// mark in the corner of the frame, at least 5 % of the screen, at the start of every episode (BR-1402). It stands for
/// [first] of an episode, again for [again] when the same episode starts over from below [restartBelow], then leaves the
/// picture; the small "16+" in the caption line stays. The web keeps the same numbers (`AGE_MARK_TIMING`).
/// The showing of an age mark: positions between which it stands, and whether it has left.
typedef AgeMark = ({Duration from, Duration until, bool isOver});

abstract final class AgeMarkTiming {
  static const first = Duration(seconds: 5);
  static const again = Duration(seconds: 3);
  static const restartBelow = Duration(seconds: 1);
}

/// The age rating in the corner of the frame at the start of an episode (BR-1402, B-08): its box is 30.5 % of the width
/// and 16.5 % of the height, which is 5 % of any frame. Hidden, it keeps its place and is not read out; with reduced
/// motion it goes without a fade.
class RatingMark extends StatelessWidget {
  const RatingMark({required this.rating, required this.isShown, super.key});

  final String rating;
  final bool isShown;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final top = MediaQuery.paddingOf(context).top + AppSizes.topbarHeight + AppSpacing.s1;
    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth * 0.305;
        final height = constraints.maxHeight * 0.165;
        final fontSize = [
          constraints.maxWidth * 0.13,
          constraints.maxHeight * 0.075,
        ].reduce((a, b) => a < b ? a : b);
        return Stack(
          children: [
            PositionedDirectional(
              end: AppSpacing.s3,
              top: top,
              child: IgnorePointer(
                child: Semantics(
                  label: isShown ? context.l10n.ratingMark(rating) : null,
                  excludeSemantics: !isShown,
                  child: AnimatedOpacity(
                    opacity: isShown ? 0.65 : 0,
                    duration: AppMotion.adaptive(context, AppDurations.slow),
                    child: Container(
                      width: width,
                      height: height,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        border: Border.all(color: t.playerText, width: 1.5),
                        borderRadius: BorderRadius.circular(AppRadii.md),
                      ),
                      child: ExcludeSemantics(
                        child: Text(
                          rating,
                          textDirection: TextDirection.ltr,
                          style: context.text.numericLg.copyWith(
                            color: t.playerText,
                            fontSize: fontSize,
                            height: 1,
                            shadows: const [Shadow(color: Color(0x73000000), blurRadius: 2)],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}
