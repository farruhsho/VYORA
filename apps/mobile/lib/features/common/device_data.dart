import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../settings/playback_preferences.dart';

/// Lists that this device keeps for the person who uses it.
abstract final class DeviceData {
  static const recentSearches = 'search.recent';

  /// After a sign-out the next person on a shared phone must not see them.
  static Future<void> forgetPersonal(WidgetRef ref) async {
    await ref.read(localStoreProvider).delete(recentSearches);
    await ref.read(dataSaverProvider.notifier).forget();
  }

  /// "Clear data on this device" (GUEST-005): also what [owner] watched and did not send yet.
  static Future<void> forgetAll(WidgetRef ref, {required String? owner}) async {
    final queue = ref.read(progressQueueProvider);
    await forgetPersonal(ref);
    if (owner != null) await queue.forget(owner);
  }
}
