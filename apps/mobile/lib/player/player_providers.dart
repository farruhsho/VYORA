import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/providers.dart';
import 'platform_video_engine.dart';
import 'playback_service.dart';
import 'video_engine.dart';

final playbackServiceProvider = Provider<PlaybackService>(
  (ref) => PlaybackService(
    api: ref.watch(apiProvider).playback,
    queue: ref.watch(progressQueueProvider),
    owner: () => ref.read(sessionProvider).ownerKey,
    networkMode: () => ref.read(connectivityProvider).networkMode,
  ),
);

/// Replaced in tests, where no platform player exists.
final videoEngineProvider = Provider<VideoEngineFactory>((_) => PlatformVideoEngine.new);
