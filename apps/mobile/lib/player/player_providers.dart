import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/providers.dart';
import '../features/settings/playback_preferences.dart';
import '../generated/models.g.dart';
import 'feed_controller.dart';
import 'platform_video_engine.dart';
import 'playback_service.dart';
import 'video_engine.dart';

final playbackServiceProvider = Provider<PlaybackService>((ref) {
  final session = ref.watch(sessionManagerProvider);
  final connectivity = ref.watch(connectivityProvider);
  var isDataSaverOn = ref.read(dataSaverProvider);
  ref.listen(dataSaverProvider, (_, on) => isDataSaverOn = on);
  return PlaybackService(
    api: ref.watch(apiProvider).playback,
    queue: ref.watch(progressQueueProvider),
    owner: () => session.value.ownerKey,
    networkMode: () => isDataSaverOn ? NetworkMode.dataSaver : connectivity.networkMode,
  );
});

/// The decoders of the phone, shared by the feed and every player page above it.
final playerBudgetProvider = Provider<PlayerBudget>((_) => PlayerBudget());

/// Replaced in tests, where no platform player exists.
final videoEngineProvider = Provider<VideoEngineFactory>((_) => PlatformVideoEngine.new);
