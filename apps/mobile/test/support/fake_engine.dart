import 'dart:async';

import 'package:app_mobile/player/video_engine.dart';
import 'package:flutter/widgets.dart';

/// Counts what the rules of the player promise: how many players live and how many play.
final class FakeEngines {
  final all = <FakeEngine>[];

  /// The next opens wait for this, or fail with it.
  Completer<void>? gate;

  /// A [VideoException], or any error a platform plugin may throw.
  Object? failure;

  int get alive => all.where((engine) => !engine.isClosed).length;
  int get playing => all.where((engine) => !engine.isClosed && engine.state.value.isPlaying).length;
  int mostAlive = 0;

  VideoEngine create() {
    final engine = FakeEngine(this);
    all.add(engine);
    if (alive > mostAlive) mostAlive = alive;
    return engine;
  }

  FakeEngine of(String episodeId) => all.lastWhere((engine) => engine.url?.path == '/$episodeId.m3u8');
}

final class FakeEngine implements VideoEngine {
  FakeEngine(this._engines);

  final FakeEngines _engines;
  bool isClosed = false;
  bool isMuted = false;
  Uri? url;
  Duration? startedAt;
  String? audio;

  @override
  final state = ValueNotifier(const VideoState());

  void change({bool? isPlaying, bool? isEnded, VideoFailure? failure, Duration? position}) =>
      state.value = VideoState(
        isReady: true,
        isPlaying: isPlaying ?? state.value.isPlaying,
        isEnded: isEnded ?? state.value.isEnded,
        failure: failure,
        position: position ?? state.value.position,
        duration: const Duration(minutes: 2),
        size: const Size(720, 1280),
      );

  @override
  Future<void> open(Uri url, {Duration startAt = Duration.zero}) async {
    this.url = url;
    startedAt = startAt;
    await _engines.gate?.future;
    if (_engines.failure case final failure?) throw failure;
    if (!isClosed) change(position: startAt);
  }

  @override
  Future<void> play() async => change(isPlaying: true, isEnded: false);
  @override
  Future<void> pause() async {
    if (!isClosed) change(isPlaying: false);
  }

  @override
  Future<void> seek(Duration position) async => change(position: position);
  @override
  Future<void> setMuted(bool muted) async => isMuted = muted;
  @override
  Future<void> setSpeed(double speed) async {}
  @override
  Future<bool> selectAudio({required String languageCode, required String label}) async {
    audio = languageCode;
    return true;
  }

  @override
  Widget buildView() => const SizedBox.expand();

  @override
  Future<void> close() async {
    await Future<void>.delayed(const Duration(milliseconds: 50)); // a decoder is not free at once
    isClosed = true;
  }
}
