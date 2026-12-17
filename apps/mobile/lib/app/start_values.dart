import 'dart:ui' show PlatformDispatcher;

import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../core/errors/error_reporter.dart';
import '../core/language/app_language.dart';
import '../core/language/language_controller.dart';
import '../core/storage/key_value_store.dart';
import 'environment.dart';

/// Everything the app needs before its first frame. Tests build it with stores in memory and the address of a test server.
final class StartValues {
  const StartValues({
    required this.environment,
    required this.errors,
    required this.localStore,
    required this.secureStore,
    required this.language,
    required this.appVersion,
    this.httpClient,
    this.isDataSaverOn = false,
  });

  /// Kept on the device too, so that the first video already obeys it, also offline.
  static const dataSaverKey = 'playback.dataSaver';

  final Environment environment;
  final ErrorReporter errors;
  final KeyValueStore localStore;
  final KeyValueStore secureStore;
  final AppLanguage language;
  final String appVersion;

  /// Null = the one of the platform.
  final http.Client? httpClient;
  final bool isDataSaverOn;

  static Future<StartValues> load(ErrorReporter errors) async {
    final environment = Environment.fromBuild();
    final localStore = LocalStore(SharedPreferencesAsync());
    final package = await PackageInfo.fromPlatform();
    return StartValues(
      environment: environment,
      errors: errors,
      localStore: localStore,
      secureStore: SecureStore(errors),
      language:
          await LanguageController.stored(localStore.read) ??
          AppLanguage.bestMatch(PlatformDispatcher.instance.locales),
      // "0.1.0-dev": only the numbers are a version for the server.
      appVersion: package.version.split('-').first,
      isDataSaverOn: await localStore.read(dataSaverKey) == 'true',
    );
  }
}
