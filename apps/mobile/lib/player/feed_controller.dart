import 'dart:async';

import 'package:flutter/foundation.dart';

import '../core/errors/error_reporter.dart';
import 'feed_item.dart';
import 'playback_service.dart';
import 'playback_session.dart';
import 'video_engine.dart';

/// Plays one video of a list and keeps its neighbours ready.
///
/// At most three players exist, for the previous, the current and the next item, and one of them plays (NFR-PERF-10). Phones
/// have few hardware decoders; a fourth one fails on some devices. So a player that left the window is closed before a new
/// one opens.
final class FeedController extends ChangeNotifier implements PlayerRoom {
  FeedController({
    required this.service,
    required this.errors,
    required this.createEngine,
    List<PlayerItem> items = const [],
    int initialIndex = 0,
    bool isMuted = false,
  }) : _items = [...items],
       _index = initialIndex,
       _isMuted = isMuted {
    unawaited(_arrange());
  }

  final PlaybackService service;
  final ErrorReporter errors;
  final VideoEngineFactory createEngine;

  static const maxPlayers = 3;

  final List<PlayerItem> _items;
  final Map<String, PlaybackSession> _sessions = {};
  int _index;
  bool _isMuted;
  bool _isPausedByUser = false;
  bool _isVisible = true;
  bool _disposed = false;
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
    final wanted = [
      for (final index in [_index, _index + 1, _index - 1].take(_capacity))
        if (index >= 0 && index < _items.length && _items[index].isOpen) _items[index].episodeId,
    ];
    for (final id in [..._sessions.keys]) {
      if (wanted.contains(id)) continue;
      final session = _sessions.remove(id)!..removeListener(_sessionChanged);
      notifyListeners();
      await session.close();
      if (_disposed) return;
    }
    if (_arrangeAgain) return;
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
    );
    _sessions[episodeId] = session;
    session.addListener(_sessionChanged);
    unawaited(session.setMuted(_isMuted));
    unawaited(session.load());
    notifyListeners();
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
    for (final session in _sessions.values) {
      session.removeListener(_sessionChanged);
      unawaited(session.close());
    }
    _sessions.clear();
    super.dispose();
  }
}
