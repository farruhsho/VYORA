import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:video_player/video_player.dart' show Caption;

import '../core/api/api_exception.dart';
import '../core/api/api_route.dart';
import '../core/errors/error_reporter.dart';
import '../generated/contract.g.dart';
import '../generated/models.g.dart';
import 'playback_service.dart';
import 'video_engine.dart';

enum PlaybackPhase {
  loading,
  ready,

  /// No connection or a server error: "Try again" can help.
  failed,

  /// The file cannot be played on this device.
  unsupported,

  /// Removed, not published any more, or not allowed here.
  gone,

  /// The server no longer allows it, for example after a subscription ended.
  locked,

  /// Too many devices play with this account (BR-1421).
  streamLimit,
}

/// Asks the owner of the players for one more decoder, and gives it back.
abstract interface class PlayerRoom {
  Future<void> reserve();
  void release();
}

/// One episode in one player, from the right to play to the last progress report. Exists for at most three videos at a time.
///
/// A token lives ten minutes and a film is longer. One minute before the end a second player opens the stream with the next
/// token a few seconds ahead of the picture, and takes over when the picture gets there (ARCHITECTURE 10.1).
final class PlaybackSession extends ChangeNotifier {
  PlaybackSession({
    required this.episodeId,
    required this.service,
    required this.errors,
    required VideoEngineFactory createEngine,
    this.room,
    Duration? startAt,
  }) : _createEngine = createEngine,
       _lastPosition = startAt;

  final String episodeId;
  final PlaybackService service;
  final ErrorReporter errors;
  final VideoEngineFactory _createEngine;

  /// Null = there is always room for the second player of a renewal.
  final PlayerRoom? room;

  static const _renewAhead = Duration(minutes: 1);
  static const _renewRetry = Duration(seconds: 10);

  /// How far ahead of the picture the second player opens: long enough to load the first segment.
  static const _swapLead = Duration(seconds: 4);

  /// Reports wait on the device and go out together.
  static const _sendEvery = Duration(seconds: 30);

  PlaybackPhase _phase = PlaybackPhase.loading;
  VideoEngine? _engine;
  PlaybackGrant? _grant;
  ApiException? _error;
  List<Caption> _captions = const [];
  String? _audioTrackId;
  String? _subtitleTrackId;
  final CancelSignal _cancel = CancelSignal();

  bool _wantsToPlay = false;
  bool _muted = false;
  double _speed = 1;
  bool _retriedSilently = false;
  bool _closed = false;
  Future<void>? _opening;
  Duration? _lastPosition;

  Timer? _ticker;
  int _ticks = 0;
  int _watchedSeconds = 0;
  bool _hasLease = false;

  Timer? _renewal;
  VideoEngine? _spare;

  /// Set when the second player is loaded: its token, and the position at which it takes over.
  ({PlaybackGrant grant, Duration at})? _next;

  PlaybackPhase get phase => _phase;
  VideoEngine? get engine => _phase == PlaybackPhase.ready ? _engine : null;
  PlaybackGrant? get grant => _grant;

  /// For the support reference on the error page.
  ApiException? get error => _error;
  List<Caption> get captions => _captions;
  String? get audioTrackId => _audioTrackId;
  String? get subtitleTrackId => _subtitleTrackId;

  /// Where the picture was last, to open the episode there again.
  Duration? get position => _lastPosition;
  bool get wantsToPlay => _wantsToPlay;
  double get speed => _speed;

  void _set(PlaybackPhase phase) {
    if (_closed) return;
    _phase = phase;
    notifyListeners();
  }

  /// Loads up to the first frame. Also "Try again".
  Future<void> load() {
    _retriedSilently = false;
    return _opening ??= _open(startAt: _lastPosition).whenComplete(() => _opening = null);
  }

  /// Opens the stream, at [startAt] or where the server says the person stopped.
  Future<void> _open({required Duration? startAt}) async {
    _error = null;
    if (_phase != PlaybackPhase.loading) _set(PlaybackPhase.loading);
    try {
      final grant = await service.grant(episodeId, sessionId: _grant?.playbackSessionId, cancel: _cancel);
      if (_closed) return;
      final isFirst = _grant == null;
      _grant = grant;
      if (isFirst) {
        _audioTrackId = grant.selectedAudioTrackId;
        _subtitleTrackId = grant.selectedSubtitleTrackId;
        unawaited(_loadSubtitles());
      }
      await _closeEngine();
      if (_closed) return;
      final engine = _createEngine();
      _engine = engine;
      await engine.open(
        Uri.parse(grant.manifestUrl),
        startAt: startAt ?? Duration(milliseconds: grant.startPositionMs),
      );
      if (_closed) return;
      engine.state.addListener(_watchEngine);
      await engine.setMuted(_muted);
      if (_speed != 1) await engine.setSpeed(_speed);
      await _applyAudio();
      _set(PlaybackPhase.ready);
      if (_wantsToPlay) await _play();
    } on CancelledException {
      return;
    } on ApiException catch (e) {
      _error = e;
      _set(switch (e.code) {
        ApiErrorCode.entitlementRequired || ApiErrorCode.sequenceLocked => PlaybackPhase.locked,
        ApiErrorCode.streamLimit => PlaybackPhase.streamLimit,
        ApiErrorCode.notFound ||
        ApiErrorCode.gone ||
        ApiErrorCode.notPublished ||
        ApiErrorCode.geoBlocked ||
        ApiErrorCode.ratingRestricted ||
        ApiErrorCode.accountRestricted => PlaybackPhase.gone,
        _ => PlaybackPhase.failed,
      });
    } on VideoException catch (e, stack) {
      if (_closed) return;
      errors.report(e, stack, context: 'player.open');
      await _recover(e.failure);
    } on Object catch (e, stack) {
      // A plugin can fail in a way nobody expected. The page must end in something the person can act on.
      if (_closed) return;
      errors.report(e, stack, context: 'player.open');
      _set(PlaybackPhase.failed);
    }
  }

  /// One silent attempt with a new token (J-02 F1); after that the person decides.
  Future<void> _recover(VideoFailure failure) async {
    if (_closed) return;
    if (failure == VideoFailure.unsupported) return _set(PlaybackPhase.unsupported);
    if (_retriedSilently) return _set(PlaybackPhase.failed);
    _retriedSilently = true;
    await _open(startAt: _lastPosition);
  }

  void _watchEngine() {
    final state = _engine?.state.value;
    if (state == null || _closed) return;
    if (state.failure case final failure?) {
      if (_next != null) return unawaited(_swap());
      _engine!.state.removeListener(_watchEngine);
      _stopTicker();
      unawaited(_recover(failure));
      return;
    }
    if (state.isReady) _lastPosition = state.position;
    if (_next case final next? when state.position >= next.at) unawaited(_swap());
    if (state.isEnded && _ticker != null) {
      _stopTicker();
      unawaited(_report(send: true));
    }
  }

  Future<void> play() async {
    _wantsToPlay = true;
    if (_phase == PlaybackPhase.ready) await _play();
    if (!_closed) notifyListeners();
  }

  Future<void> _play() async {
    final engine = _engine;
    final grant = _grant;
    if (engine == null || grant == null) return;
    // After a long pause the token is too old for the next part of the stream.
    if (grant.expiresAt.difference(DateTime.now()) < const Duration(seconds: 30)) {
      return _open(startAt: engine.state.value.position);
    }
    if (engine.state.value.isEnded) await engine.seek(Duration.zero);
    await engine.play();
    if (_closed || !_wantsToPlay) return; // closed or paused while the player was starting
    _startTicker();
  }

  Future<void> pause() async {
    _wantsToPlay = false;
    final wasRunning = _ticker != null;
    _stopTicker();
    await _engine?.pause();
    if (wasRunning) await _report(send: true);
    if (!_closed) notifyListeners();
  }

  Future<void> seek(Duration position) async {
    final engine = _engine;
    if (engine == null) return;
    final end = engine.state.value.duration;
    final target = position < Duration.zero
        ? Duration.zero
        : position > end
        ? end
        : position;
    _lastPosition = target;
    if (_next != null) {
      // The second player is ready anyway, so it goes there instead.
      await _spare?.seek(target);
      await _swap();
    } else {
      await engine.seek(target);
    }
    if (_hasLease) await _report(send: false);
  }

  Future<void> setMuted(bool muted) async {
    _muted = muted;
    if (_phase == PlaybackPhase.ready) await _engine?.setMuted(muted);
    if (_next != null) await _spare?.setMuted(muted);
  }

  Future<void> setSpeed(double speed) async {
    _speed = speed;
    if (_phase == PlaybackPhase.ready) await _engine?.setSpeed(speed);
    if (_next != null) await _spare?.setSpeed(speed);
    if (!_closed) notifyListeners();
  }

  /// False when this player cannot switch: the old sound goes on.
  Future<bool> selectAudio(String trackId) async {
    final before = _audioTrackId;
    _audioTrackId = trackId;
    final done = await _applyAudio();
    if (!done) _audioTrackId = before;
    if (done && _next != null) await _applyAudio(to: _spare);
    if (!_closed) notifyListeners();
    return done;
  }

  Future<bool> _applyAudio({VideoEngine? to}) async {
    final track = _grant?.audioTracks.where((track) => track.id == _audioTrackId).firstOrNull;
    if (track == null || (_grant!.audioTracks.length < 2)) return true;
    try {
      final engine = to ?? _engine;
      return await engine?.selectAudio(languageCode: track.languageCode, label: track.label) ?? false;
    } on Exception catch (e, stack) {
      errors.report(e, stack, context: 'player.audio');
      return false;
    }
  }

  /// Null = off.
  Future<void> selectSubtitles(String? trackId) async {
    _subtitleTrackId = trackId;
    _captions = const [];
    if (!_closed) notifyListeners();
    await _loadSubtitles();
  }

  Future<void> _loadSubtitles() async {
    final id = _subtitleTrackId;
    final track = _grant?.subtitleTracks.where((track) => track.id == id).firstOrNull;
    if (track == null) return;
    try {
      final captions = await service.subtitles(track);
      if (_closed || _subtitleTrackId != id) return;
      _captions = captions;
      notifyListeners();
    } on Exception catch (e, stack) {
      errors.report(e, stack, context: 'player.subtitles');
    }
  }

  // ---- next token while the video runs ----

  void _planRenewal([Duration? wait]) {
    _renewal?.cancel();
    final left = wait ?? _grant!.expiresAt.difference(DateTime.now()) - _renewAhead;
    _renewal = Timer(left.isNegative ? Duration.zero : left, () => unawaited(_renew()));
  }

  Future<void> _renew() async {
    final engine = _engine;
    if (engine == null || _spare != null) return;
    final running = engine.state.value;
    // The old token lasts until the end.
    if (running.duration - running.position < _renewAhead) return;
    final PlaybackGrant grant;
    try {
      grant = await service.grant(episodeId, sessionId: _grant?.playbackSessionId, cancel: _cancel);
    } on CancelledException {
      return;
    } on ApiException catch (e, stack) {
      errors.report(e, stack, context: 'player.renew');
      // A refusal shows when the old token ends and the stream is opened anew.
      if (e.isTemporary && _ticker != null) _planRenewal(_renewRetry);
      return;
    }
    if (_closed || _engine != engine || _ticker == null) return; // play() asks again after a pause
    await room?.reserve();
    if (_closed || _engine != engine) return room?.release();
    final spare = _createEngine();
    _spare = spare;
    try {
      var at = engine.state.value.position + _swapLead;
      await spare.open(Uri.parse(grant.manifestUrl), startAt: at);
      await spare.setMuted(_muted);
      if (_speed != 1) await spare.setSpeed(_speed);
      await _applyAudio(to: spare);
      if (_spare != spare) return;
      if (engine.state.value.position >= at) {
        at = engine.state.value.position + const Duration(seconds: 1);
        await spare.seek(at);
      }
      if (_spare == spare) _next = (grant: grant, at: at);
    } on Object catch (e, stack) {
      if (_spare != spare) return; // closed while it was loading
      // The stream goes on with the old token; when that ends, it is opened once more at the same place.
      errors.report(e, stack, context: 'player.renew');
      await _dropSpare();
    }
  }

  Future<void> _swap() async {
    final old = _engine;
    final spare = _spare;
    final next = _next;
    if (old == null || spare == null || next == null) return;
    _spare = null;
    _next = null;
    old.state.removeListener(_watchEngine);
    _engine = spare;
    _grant = next.grant;
    spare.state.addListener(_watchEngine);
    if (_wantsToPlay) await spare.play();
    await old.pause();
    if (!_closed) notifyListeners();
    if (_ticker != null) _planRenewal();
    // The screen shows the new picture before the old one goes.
    await Future<void>.delayed(const Duration(milliseconds: 200));
    await old.close();
    room?.release();
  }

  Future<void> _dropSpare() async {
    final spare = _spare;
    _spare = null;
    _next = null;
    if (spare == null) return;
    await spare.close();
    room?.release();
  }

  // ---- progress and stream lease ----

  void _startTicker() {
    if (_ticker != null) return;
    unawaited(_heartbeat());
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) => _tick());
    _planRenewal();
  }

  void _stopTicker() {
    _ticker?.cancel();
    _ticker = null;
    _renewal?.cancel();
    _renewal = null;
  }

  void _tick() {
    final state = _engine?.state.value;
    if (state == null || !state.isPlaying || state.isBuffering) return;
    _ticks++;
    _watchedSeconds++;
    if (_ticks % PlaybackIntervals.progress.inSeconds == 0) {
      _retriedSilently = false; // it runs well, so the next break deserves its own attempt
      unawaited(_report(send: _ticks % _sendEvery.inSeconds == 0));
    }
    if (_ticks % PlaybackIntervals.heartbeat.inSeconds == 0) unawaited(_heartbeat());
  }

  Future<void> _report({required bool send}) async {
    final grant = _grant;
    final position = _lastPosition;
    if (grant == null || position == null) return;
    final watched = Duration(seconds: _watchedSeconds);
    _watchedSeconds = 0;
    await service.report(
      grant: grant,
      position: position,
      watched: watched,
      audioLanguage: grant.audioTracks.where((track) => track.id == _audioTrackId).firstOrNull?.languageCode,
    );
    if (send) await service.sendReports();
  }

  Future<void> _heartbeat() async {
    final sessionId = _grant?.playbackSessionId;
    if (sessionId == null) return;
    _hasLease = true;
    try {
      await service.heartbeat(sessionId);
    } on ApiException catch (e) {
      if (_closed || e.code != ApiErrorCode.streamLimit) return; // anything else: the next one may arrive
      _error = e;
      await pause();
      _set(PlaybackPhase.streamLimit);
    }
  }

  /// "Stop other streams" on the page of the stream limit.
  Future<void> stopOthersAndPlay() async {
    _wantsToPlay = true;
    _set(PlaybackPhase.loading);
    try {
      await service.stopOtherStreams();
    } on ApiException catch (e) {
      _error = e;
      _set(PlaybackPhase.failed);
      return;
    }
    await _open(startAt: _lastPosition);
  }

  Future<void> _closeEngine() async {
    await _dropSpare();
    final engine = _engine;
    _engine = null;
    if (engine == null) return;
    engine.state.removeListener(_watchEngine);
    await engine.close();
  }

  /// Sends the last report, gives back the lease and frees the decoder. Returns when the decoder is free.
  Future<void> close() async {
    if (_closed) return;
    final wasRunning = _ticker != null;
    _stopTicker();
    _closed = true;
    _cancel.cancel();
    final sessionId = _grant?.playbackSessionId;
    if (wasRunning) unawaited(_report(send: true));
    if (_hasLease && sessionId != null) unawaited(service.end(sessionId));
    await _closeEngine();
    dispose();
  }
}
