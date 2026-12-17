import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show appFlavor;

enum AppFlavor { dev, prod }

/// Wrong build settings. Shown as a start-up failure, because nothing would work without them.
final class ConfigurationException implements Exception {
  const ConfigurationException(this.message);

  final String message;

  @override
  String toString() => 'ConfigurationException: $message';
}

final class Environment {
  const Environment({required this.flavor, required this.apiBaseUrl, this.webBaseUrl});

  final AppFlavor flavor;

  /// Origin of the API without `/api/v1`.
  final Uri apiBaseUrl;

  /// Origin of the public site, for links that people share. Null = nothing can be shared.
  final Uri? webBaseUrl;

  bool get isDev => flavor == AppFlavor.dev;

  /// `--flavor` picks the flavour, `--dart-define=API_BASE_URL=` the server. The app holds no keys of any service.
  factory Environment.fromBuild() => Environment.resolve(
    // Web knows no flavours: it only exists to look at screens during development.
    flavor: appFlavor == 'prod' ? AppFlavor.prod : AppFlavor.dev,
    apiBaseUrl: const String.fromEnvironment('API_BASE_URL'),
    webBaseUrl: const String.fromEnvironment('WEB_BASE_URL'),
    isAndroid: !kIsWeb && defaultTargetPlatform == TargetPlatform.android,
  );

  factory Environment.resolve({
    required AppFlavor flavor,
    required String apiBaseUrl,
    required bool isAndroid,
    String webBaseUrl = '',
  }) {
    var address = apiBaseUrl.trim();
    if (address.isEmpty && flavor == AppFlavor.dev) {
      // 10.0.2.2 is this computer, seen from the Android emulator.
      address = isAndroid ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
    }
    final url = Uri.tryParse(address);
    if (url == null || !url.hasAuthority) {
      throw const ConfigurationException(
        'API_BASE_URL is missing: build with --dart-define=API_BASE_URL=https://...',
      );
    }
    if (flavor == AppFlavor.prod && url.scheme != 'https') {
      throw const ConfigurationException('API_BASE_URL must use https in production');
    }
    final web = Uri.tryParse(webBaseUrl.trim());
    return Environment(
      flavor: flavor,
      apiBaseUrl: url,
      webBaseUrl: web != null && web.hasAuthority && web.scheme == 'https' ? web : null,
    );
  }
}
