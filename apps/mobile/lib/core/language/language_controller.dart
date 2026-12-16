import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../generated/models.g.dart';
import '../api/api_exception.dart';
import '../session/session_manager.dart';
import 'app_language.dart';

/// Where a choice has arrived.
enum LanguageSync {
  /// Stored on the device and in the guest session or account.
  everywhere,

  /// Stored on the device; the server gets it when it can be reached.
  onThisDevice,
}

/// The interface language. It changes at once and works offline.
final class LanguageController extends Notifier<AppLanguage> {
  static const _codeKey = 'language.ui';

  /// Read before the first frame, so the app never starts in the wrong language.
  static Future<AppLanguage?> stored(Future<String?> Function(String key) read) async =>
      AppLanguage.byCode(await read(_codeKey));

  @override
  AppLanguage build() => ref.watch(startValuesProvider).language;

  Future<void> _set(AppLanguage language) {
    state = language;
    return ref.read(localStoreProvider).write(_codeKey, language.code);
  }
}

final languageProvider = NotifierProvider<LanguageController, AppLanguage>(LanguageController.new);

/// Changes the language and tells the server as soon as possible, because mails and notifications use it too.
final class LanguageSettings {
  LanguageSettings(this._ref);

  static const _pendingKey = 'language.ui.pending';

  final Ref _ref;

  Future<LanguageSync> choose(AppLanguage language) async {
    // Before the first pause: a page that asks for the language right after this call gets the new one.
    final saved = _ref.read(languageProvider.notifier)._set(language);
    await _ref.read(localStoreProvider).write(_pendingKey, language.code);
    await saved;
    return sync();
  }

  /// Sends a choice that the server does not know yet.
  Future<LanguageSync> sync() async {
    final store = _ref.read(localStoreProvider);
    final code = await store.read(_pendingKey);
    if (code == null) return LanguageSync.everywhere;
    if (!_ref.mounted) return LanguageSync.onThisDevice;
    final session = _ref.read(sessionProvider);
    if (session is! SessionGuest && session is! SessionAccount) return LanguageSync.onThisDevice;
    try {
      await _ref.read(apiProvider).users.updatePreferences(body: UpdatePreferencesRequest(uiLocale: code));
    } on ApiException catch (e, stack) {
      if (e.isTemporary) return LanguageSync.onThisDevice;
      // The server will never accept this value, so asking again is pointless. The device keeps the choice.
      _ref.read(errorReporterProvider).report(e, stack, context: 'language.sync');
      await store.delete(_pendingKey);
      return LanguageSync.onThisDevice;
    }
    // A second choice may have been made while the first was on its way.
    if (await store.read(_pendingKey) == code) await store.delete(_pendingKey);
    return LanguageSync.everywhere;
  }
}

final languageSettingsProvider = Provider<LanguageSettings>((ref) {
  final settings = LanguageSettings(ref);
  void sync() => unawaited(settings.sync());
  ref.listen(sessionProvider, (_, _) => sync());
  ref.listen(onlineProvider, (_, isOnline) => isOnline ? sync() : null);
  return settings;
});
