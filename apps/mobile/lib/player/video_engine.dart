import 'package:flutter/widgets.dart';

/// What the feed needs from a video player, so that its rules can be tested without one.
abstract interface class VideoEngine {
  ValueNotifier<VideoState> get state;

  /// Opens a stream and stops at [startAt] without playing. Throws a [VideoException] when that is not possible.
  Future<void> open(Uri url, {Duration startAt = Duration.zero});
  Future<void> play();
  Future<void> pause();
  Future<void> seek(Duration position);
  Future<void> setMuted(bool muted);
  Future<void> setSpeed(double speed);

  /// Switches the sound without reloading. False when the stream has no such track or the platform cannot switch.
  Future<bool> selectAudio({required String languageCode, required String label});

  Widget buildView();

  /// Frees the decoder. Nothing may be called afterwards.
  Future<void> close();
}

typedef VideoEngineFactory = VideoEngine Function();

enum VideoFailure {
  /// The stream did not arrive: no network, an expired token, a missing file.
  source,

  /// It arrived, but this device cannot decode it.
  unsupported,
}

final class VideoException implements Exception {
  const VideoException(this.failure, this.message);

  final VideoFailure failure;
  final String message;

  @override
  String toString() => 'VideoException(${failure.name}): $message';
}

@immutable
final class VideoState {
  const VideoState({
    this.isReady = false,
    this.isPlaying = false,
    this.isBuffering = false,
    this.isEnded = false,
    this.failure,
    this.position = Duration.zero,
    this.buffered = Duration.zero,
    this.duration = Duration.zero,
    this.size = Size.zero,
  });

  final bool isReady;
  final bool isPlaying;
  final bool isBuffering;
  final bool isEnded;

  /// Set when the running stream broke.
  final VideoFailure? failure;
  final Duration position;
  final Duration buffered;
  final Duration duration;
  final Size size;

  @override
  bool operator ==(Object other) =>
      other is VideoState &&
      other.isReady == isReady &&
      other.isPlaying == isPlaying &&
      other.isBuffering == isBuffering &&
      other.isEnded == isEnded &&
      other.failure == failure &&
      other.position == position &&
      other.buffered == buffered &&
      other.duration == duration &&
      other.size == size;

  @override
  int get hashCode =>
      Object.hash(isReady, isPlaying, isBuffering, isEnded, failure, position, buffered, duration, size);
}
