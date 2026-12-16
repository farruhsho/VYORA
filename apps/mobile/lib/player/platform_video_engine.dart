import 'package:flutter/widgets.dart';
import 'package:video_player/video_player.dart';

import 'video_engine.dart';

/// ExoPlayer on Android, AVPlayer on iOS, the browser on the web preview.
final class PlatformVideoEngine implements VideoEngine {
  VideoPlayerController? _controller;

  @override
  final ValueNotifier<VideoState> state = ValueNotifier(const VideoState());

  @override
  Future<void> open(Uri url, {Duration startAt = Duration.zero}) async {
    final controller = VideoPlayerController.networkUrl(
      url,
      formatHint: url.path.endsWith('.m3u8') ? VideoFormat.hls : null,
    );
    _controller = controller;
    controller.addListener(_update);
    try {
      await controller.initialize();
    } on Object catch (e) {
      // PlatformException, UnimplementedError or a text: every platform has its own.
      throw VideoException(_failureOf('$e'), '$e');
    }
    if (startAt > Duration.zero) await controller.seekTo(startAt);
  }

  /// The plugin only passes on the text of ExoPlayer, AVFoundation or the browser.
  static VideoFailure _failureOf(String message) =>
      RegExp(r'MediaCodec|decod|-11821|-11828|-11833', caseSensitive: false).hasMatch(message)
      ? VideoFailure.unsupported
      : VideoFailure.source;

  void _update() {
    final value = _controller!.value;
    state.value = VideoState(
      isReady: value.isInitialized,
      isPlaying: value.isPlaying,
      isBuffering: value.isBuffering,
      isEnded: value.isCompleted,
      failure: value.hasError ? _failureOf(value.errorDescription ?? '') : null,
      position: value.position,
      buffered: value.buffered.lastOrNull?.end ?? Duration.zero,
      duration: value.duration,
      size: value.size,
    );
  }

  @override
  Future<void> play() async => _controller?.play();

  @override
  Future<void> pause() async => _controller?.pause();

  @override
  Future<void> seek(Duration position) async => _controller?.seekTo(position);

  @override
  Future<void> setMuted(bool muted) async => _controller?.setVolume(muted ? 0 : 1);

  @override
  Future<void> setSpeed(double speed) async => _controller?.setPlaybackSpeed(speed);

  @override
  Future<bool> selectAudio({required String languageCode, required String label}) async {
    final controller = _controller;
    if (controller == null || !controller.isAudioTrackSupportAvailable()) return false;
    final tracks = await controller.getAudioTracks();
    final sameLanguage = tracks.where((track) => _baseOf(track.language) == _baseOf(languageCode));
    final track = sameLanguage.where((track) => track.label == label).firstOrNull ?? sameLanguage.firstOrNull;
    if (track == null) return false;
    if (!track.isSelected) await controller.selectAudioTrack(track.id);
    return true;
  }

  /// "zh" of "zh-Hans": manifests and players disagree about the rest of the tag.
  static String? _baseOf(String? languageCode) => languageCode?.split(RegExp('[-_]')).first.toLowerCase();

  @override
  Widget buildView() {
    final controller = _controller;
    return controller == null ? const SizedBox.shrink() : VideoPlayer(controller);
  }

  @override
  Future<void> close() async {
    final controller = _controller;
    _controller = null;
    if (controller != null) {
      controller.removeListener(_update);
      await controller.dispose();
    }
    state.dispose();
  }
}
