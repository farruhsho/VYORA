import 'dart:async';

import 'package:flutter/foundation.dart';

import '../core/errors/error_reporter.dart';
import 'feed_item.dart';
import 'playback_service.dart';
import 'playback_session.dart';
import 'video_engine.dart';

/// The video decoders of the phone, shared by every list of videos in the app (NFR-PERF-10).
///
/// Only the list that came on the screen last holds players. Every other one closes its players first, so a player page
/// over the feed, or a second player over the first, never brings the count above three.
final class PlayerBudget {
  /// Also lists that were closed, until their last player has given its decoder back.
  final _members = <FeedController>{};

  /// The lists on the screen, in the order they came; the last one holds the players.
  final _shown = <FeedController>[];
  final _waiting = <({FeedController list, Completer<void> done})>[];
  bool _isChangeScheduled = false;

  FeedController? get _holder => _shown.lastOrNull;

  void _join(FeedController list, {required bool isShown}) {
    _members.add(list);
    if (isShown) _shown.add(list);
    _changed();
  }

  void _show(FeedController list) {
    _shown
      ..remove(list)
      ..add(list);
    _changed();
  }

  void _hide(FeedController list) {
    if (_shown.remove(list)) _changed();
  }

  void _leave(FeedController list) {
    _shown.remove(list);
    _changed();
  }

  bool _isFreeFor(FeedController list) => _members.every((other) => other == list || other._decoders == 0);

  /// Done when every other list has given its decoders back, or when [list] no longer holds the budget.
  Future<void> _freeFor(FeedController list) {
    if (_isFreeFor(list)) return Future.value();
    final done = Completer<void>();
    _waiting.add((list: list, done: done));
    return done.future;
  }

  /// A list closed a player, or the holder changed.
  void _counted() {
    _members.removeWhere((list) => list._disposed && list._decoders == 0);
    _waiting.removeWhere((wait) {
      final isOver = wait.list != _holder || _isFreeFor(wait.list);
      if (isOver) wait.done.complete();
      return isOver;
    });
  }

  /// Every list arranges its players again, later: a list reports from the build of its page, and the others must not
  /// rebuild during it.
  void _changed() {
    _counted();
    if (_isChangeScheduled) return;
    _isChangeScheduled = true;
    scheduleMicrotask(() {
      _isChangeScheduled = false;
      for (final list in [..._members]) {
        if (!list._disposed) unawaited(list._arrange());
      }
    });
  }
}

/// Plays one video of a list and keeps its neighbours ready.
///
/// At most three players exist, for the previous, the current and the next item, and one of them plays (NFR-PERF-10). Phones
/// have few hardware decoders; a fourth one fails on some devices. So a player that left the window is closed before a new
/// one opens, and a list that another page or tab covers gives its players to the [PlayerBudget] of the app.
final class FeedController extends ChangeNotifier implements PlayerRoom {
  FeedController({
    required this.service,
    required this.errors,
    required this.createEngine,
    List<PlayerItem> items = const [],
    int initialIndex = 0,
    bool isMuted = false,
    bool isShown = true,
    PlayerBudget? budget,
  }) : _items = [...items],
       _index = initialIndex,
       _isMuted = isMuted,
       _isShown = isShown,
       _budget = budget ?? PlayerBudget() {
    _budget._join(this, isShown: isShown);
  }

  final PlaybackService service;
  final ErrorReporter errors;
  final VideoEngineFactory createEngine;

  static const maxPlayers = 3;

  final List<PlayerItem> _items;
  final Map<String, PlaybackSession> _sessions = {};
  final PlayerBudget _budget;

  /// Where the videos were when a covering page took their players.
  final Map<String, Duration> _resumeAt = {};
  int _index;
  bool _isMuted;
  bool _isPausedByUser = false;
  bool _isVisible = true;
  bool _isShown;
  bool _disposed = false;

  /// Players that are being closed; their decoders are not free yet.
  int _closing = 0;
  Future<void>? _arranging;
  bool _arrangeAgain = false;

  /// The running video moves to its next token with a second player; a neighbour gives up its place meanwhile.
  bool _isRoomReserved = false;

  int get _capacity => _isRoomReserved ? maxPlayers - 1 : maxPlayers;

  List<PlayerItem> get items => List.unmodifiable(_items);
  int get index => _index;
  PlayerItem? get current => _index < _items.length ? _items[_index] : null;
  PlaybackSession? get currentSession => sessionOf(_index);
  bool get isMuted => _isMuted;
  bool get isPaused => _isPausedByUser;

  @visibleForTesting
  int get playerCount => _sessions.length;

  PlaybackSession? sessionOf(int index) =>
      index >= 0 && index < _items.length ? _sessions[_items[index].episodeId] : null;

  /// The next page of the feed.
  void append(List<PlayerItem> items) {
    _items.addAll(items);
    notifyListeners();
    unawaited(_arrange());
  }

  /// For example after a like, or when an episode was unlocked.
  void replace(PlayerItem item) {
    final at = _items.indexWhere((old) => old.episodeId == item.episodeId);
    if (at < 0) return;
    _items[at] = item;
    notifyListeners();
    unawaited(_arrange());
  }

  /// The item that covers at least half of the screen (FEED-002).
  void moveTo(int index) {
    if (index == _index || index < 0 || index >= _items.length) return;
    unawaited(currentSession?.pause());
    _index = index;
    _isPausedByUser = false;
    notifyListeners();
    unawaited(_arrange());
  }

  void togglePlay() {
    _isPausedByUser = !_isPausedByUser;
    notifyListeners();
    unawaited(_playOrPause());
  }

  void toggleMute() {
    _isMuted = !_isMuted;
    notifyListeners();
    for (final session in _sessions.values) {
      unawaited(session.setMuted(_isMuted));
    }
  }

  /// False while the app is in the background, another tab is open or a page covers the video.
  void setVisible(bool visible) {
    if (_isVisible == visible) return;
    _isVisible = visible;
    unawaited(_playOrPause());
  }

  /// False while another page or another tab covers this list. Its players are closed then, so that the list on the screen
  /// can have them, and open again where they were when it comes back. Sheets and the background only pause it.
  void setShown(bool shown) {
    if (_isShown == shown || _disposed) return;
    _isShown = shown;
    shown ? _budget._show(this) : _budget._hide(this);
  }

  bool get _mayHoldPlayers => _isShown && !_disposed && _budget._holder == this;

  int get _decoders => _sessions.length + _closing;

  @override
  Future<void> reserve() {
    _isRoomReserved = true;
    return _arrange();
  }

  @override
  void release() {
    _isRoomReserved = false;
    if (!_disposed) unawaited(_arrange());
  }

  Future<void> retry() async => currentSession?.load();

  /// The network is back: a video that failed without it loads by itself.
  void connectionRestored() {
    for (final session in _sessions.values) {
      if (session.phase == PlaybackPhase.failed) unawaited(session.load());
    }
  }

  Future<void> _playOrPause() async {
    for (final session in [..._sessions.values]) {
      final shouldPlay = session == currentSession && _isVisible && !_isPausedByUser;
      if (shouldPlay == session.wantsToPlay) continue;
      await (shouldPlay ? session.play() : session.pause());
    }
  }

  /// Runs one at a time, so that fast swipes never open a player before the old ones are closed.
  Future<void> _arrange() {
    if (_arranging != null) {
      _arrangeAgain = true;
      return _arranging!;
    }
    return _arranging = _arrangeUntilStable().whenComplete(() => _arranging = null);
  }

  Future<void> _arrangeUntilStable() async {
    do {
      _arrangeAgain = false;
      await _arrangeOnce();
    } while (_arrangeAgain && !_disposed);
  }

  Future<void> _arrangeOnce() async {
    final mayHold = _mayHoldPlayers;
    final wanted = [
      if (mayHold)
        for (final index in [_index, _index + 1, _index - 1].take(_capacity))
          if (index >= 0 && index < _items.length && _items[index].isOpen) _items[index].episodeId,
    ];
    if (mayHold) _resumeAt.removeWhere((id, _) => !wanted.contains(id));
    for (final id in [..._sessions.keys]) {
      if (wanted.contains(id)) continue;
      final session = _sessions.remove(id)!..removeListener(_sessionChanged);
      if (session.position case final position? when !mayHold) _resumeAt[id] = position;
      notifyListeners();
      await _close(session);
      if (_disposed) return;
    }
    if (_arrangeAgain) return;
    if (wanted.any((id) => !_sessions.containsKey(id))) {
      // The list that held the decoders a moment ago may still be closing its players.
      await _budget._freeFor(this);
      if (_arrangeAgain || !_mayHoldPlayers) return;
    }
    final currentId = current?.episodeId;
    for (final id in wanted) {
      if (_sessions.containsKey(id)) continue;
      // The video on the screen comes first; its neighbour must not compete with it for the connection.
      if (id != currentId && (!service.mayPreload || currentSession?.phase == PlaybackPhase.loading)) {
        continue;
      }
      _open(id);
    }
    await _playOrPause();
  }

  void _open(String episodeId) {
    assert(_sessions.length < _capacity);
    final session = PlaybackSession(
      episodeId: episodeId,
      service: service,
      errors: errors,
      createEngine: createEngine,
      room: this,
      startAt: _resumeAt.remove(episodeId),
    );
    _sessions[episodeId] = session;
    session.addListener(_sessionChanged);
    unawaited(session.setMuted(_isMuted));
    unawaited(session.load());
    notifyListeners();
  }

  Future<void> _close(PlaybackSession session) async {
    _closing++;
    try {
      await session.close();
    } finally {
      _closing--;
      _budget._counted();
    }
  }

  void _sessionChanged() {
    if (_disposed) return;
    notifyListeners();
    // The current video is ready: now the neighbours may load.
    if (currentSession?.phase == PlaybackPhase.ready && _sessions.length < _capacity) unawaited(_arrange());
  }

  @override
  void dispose() {
    _disposed = true;
    final sessions = [..._sessions.values];
    _sessions.clear();
    for (final session in sessions) {
      session.removeListener(_sessionChanged);
      unawaited(_close(session));
    }
    _budget._leave(this);
    super.dispose();
  }
}
