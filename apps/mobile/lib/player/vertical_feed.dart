import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart' show CustomSemanticsAction;
import 'package:flutter/services.dart';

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
import 'playback_service.dart';
import 'playback_session.dart';
import 'player_controls.dart';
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

  /// Two items before the end: load the next page.
  final VoidCallback? onNearEnd;

  @override
  State<VerticalFeed> createState() => _VerticalFeedState();
}

class _VerticalFeedState extends State<VerticalFeed> {
  late final PageController _pages = PageController(initialPage: widget.controller.index);
  late final AppLifecycleListener _lifecycle;
  bool _isForeground = true;

  FeedController get _controller => widget.controller;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(
      onHide: () => _setForeground(false),
      onShow: () => _setForeground(true),
    );
  }

  void _setForeground(bool value) {
    _isForeground = value;
    _updateVisibility();
  }

  // Flutter switches tickers off for everything behind an opaque page and in tabs that are not shown.
  void _updateVisibility() => _controller.setVisible(_isForeground && TickerMode.of(context));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _updateVisibility();
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _pages.dispose();
    super.dispose();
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
        isCurrent: isCurrent,
        isMuted: _controller.isMuted,
        isPaused: _controller.isPaused,
        isSeries: widget.isSeries,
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
    required this.isCurrent,
    required this.isMuted,
    required this.isPaused,
    required this.isSeries,
    required this.actions,
    required this.lockedBuilder,
    required this.onTogglePlay,
    required this.onToggleMute,
    required this.onRetry,
    required this.onNext,
    required this.onPrevious,
    super.key,
  });

  final PlayerItem item;
  final PlaybackSession? session;
  final bool isCurrent;
  final bool isMuted;
  final bool isPaused;
  final bool isSeries;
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
    return Stack(
      fit: StackFit.expand,
      children: [
        AppPicture(image: item.image, color: item.color ?? t.bgCanvas),
        if (isLocked) ...[
          ColoredBox(color: t.lockedEpisodeScrim),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsetsDirectional.fromSTEB(
                  AppSpacing.s4,
                  AppSpacing.s16,
                  AppSpacing.s4,
                  AppSpacing.s4,
                ),
                child: Container(
                  constraints: const BoxConstraints(maxWidth: 440),
                  padding: const EdgeInsets.all(AppComponentSizes.lockedEpisodePanelPadding),
                  decoration: BoxDecoration(
                    color: t.lockedEpisodePanelBg,
                    borderRadius: BorderRadius.circular(AppComponentSizes.lockedEpisodePanelRadius),
                  ),
                  child: lockedBuilder(context, item),
                ),
              ),
            ),
          ),
        ] else if (engine != null)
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

  FeedPage get _page => widget.page;

  @override
  void initState() {
    super.initState();
    widget.engine.state.addListener(_stateChanged);
    _startAutohide();
  }

  @override
  void didUpdateWidget(_Playing old) {
    super.didUpdateWidget(old);
    if (old.engine != widget.engine) {
      old.engine.state.removeListener(_stateChanged);
      widget.engine.state.addListener(_stateChanged);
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
    final isEnded = widget.engine.state.value.isEnded;
    if (isEnded == _wasEnded) return;
    _wasEnded = isEnded;
    if (!isEnded) return _stopCountdown();
    final mayStart = _page.isSeries && _page.isCurrent && _page.onNext != null;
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
