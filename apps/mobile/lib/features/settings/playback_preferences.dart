import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../app/start_values.dart';
import '../../generated/models.g.dart';
import '../common/page_states.dart';

/// Playback, subtitles and feed settings of the guest session or account (C-PREFS). The server keeps them; the data saver is
/// also kept on the device, so that the player obeys it from the first video on, also offline.
///
/// The app watches it from the start, so it is read again for every person: after a sign-in, a sign-out and a merge.
final class PreferencesNotifier extends AsyncNotifier<Preferences> {
  @override
  Future<Preferences> build() async {
    await sessionReady(ref);
    final preferences = await ref.watch(apiProvider).users.getPreferences();
    await _remember(preferences);
    return preferences;
  }

  Future<void> _remember(Preferences preferences) async {
    if (!ref.mounted) return;
    await ref.read(dataSaverProvider.notifier).set(preferences.dataSaverEnabled);
  }

  /// Changes one setting. The screen shows the server's answer; a refusal leaves the old value.
  Future<void> change(UpdatePreferencesRequest change) async {
    final saved = await ref.read(apiProvider).users.updatePreferences(body: change);
    if (!ref.mounted) return;
    state = AsyncData(saved);
    await _remember(saved);
  }
}

final preferencesProvider = AsyncNotifierProvider<PreferencesNotifier, Preferences>(PreferencesNotifier.new);

/// False when the person turned off "Play the next episode by itself": the player then waits for "Next episode".
final autoplayProvider = Provider<bool>(
  (ref) => ref.watch(preferencesProvider).value?.autoplayEnabled ?? true,
);

/// "Reduce motion" in the app, on top of the setting of the system.
final reduceMotionProvider = Provider<bool>(
  (ref) => ref.watch(preferencesProvider).value?.reduceMotion ?? false,
);

/// True when the person asked to save data: the next video is not loaded ahead (NFR-PERF-07). Kept on the device for the
/// next start, for the person who set it.
final class DataSaver extends Notifier<bool> {
  @override
  bool build() => ref.read(startValuesProvider).isDataSaverOn;

  Future<void> set(bool value) async {
    state = value;
    await ref.read(localStoreProvider).write(StartValues.dataSaverKey, '$value');
  }

  /// Another person uses the app now: nothing of the last one stays until the server answers for the new one.
  Future<void> forget() async {
    state = false;
    await ref.read(localStoreProvider).delete(StartValues.dataSaverKey);
  }
}

final dataSaverProvider = NotifierProvider<DataSaver, bool>(DataSaver.new);
