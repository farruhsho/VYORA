import 'dart:ui';

import 'package:app_mobile/app/environment.dart';
import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/core/language/language_controller.dart';
import 'package:app_mobile/generated/contract.g.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/fixtures.dart';
import '../support/memory_store.dart';
import '../support/stub_server.dart';

void main() {
  test('every launch language of the contract can be chosen', () {
    expect({for (final language in AppLanguage.values) language.launch}, LaunchLocale.values.toSet());
  });

  test('the device language decides the first start', () {
    AppLanguage first(List<Locale> locales) => AppLanguage.bestMatch(locales);
    expect(first(const [Locale('ky', 'KG')]), AppLanguage.kyrgyz);
    expect(first(const [Locale('xx'), Locale('ru', 'KG')]), AppLanguage.russian);
    expect(first(const [Locale('en', 'GB')]), AppLanguage.englishUk);
    expect(first(const [Locale('en', 'US')]), AppLanguage.englishUs);
    expect(first(const [Locale('pt', 'BR')]), AppLanguage.englishUs);
    expect(first(const []), AppLanguage.englishUs);
  });

  group('environment', () {
    Environment resolve(AppFlavor flavor, String url, {bool isAndroid = true}) =>
        Environment.resolve(flavor: flavor, apiBaseUrl: url, isAndroid: isAndroid);

    test('development finds the server on this computer', () {
      expect('${resolve(AppFlavor.dev, '').apiBaseUrl}', 'http://10.0.2.2:4000');
      expect('${resolve(AppFlavor.dev, '', isAndroid: false).apiBaseUrl}', 'http://localhost:4000');
    });

    test('production needs an https address', () {
      expect(() => resolve(AppFlavor.prod, ''), throwsA(isA<ConfigurationException>()));
      expect(() => resolve(AppFlavor.prod, 'http://api.test'), throwsA(isA<ConfigurationException>()));
      expect(resolve(AppFlavor.prod, 'https://api.test').isDev, isFalse);
    });
  });

  test('a choice reaches the server through a real HTTP connection', () async {
    final server = await StubServer.start();
    server.json('POST /api/v1/guest-sessions', (_) => guestSession());
    server.json('PATCH /api/v1/me/preferences', (_) => preferences('ky'));
    final scope = container(startValues(apiBaseUrl: server.url, local: MemoryStore()));
    await scope.read(sessionManagerProvider).start();
    expect(await scope.read(languageSettingsProvider).choose(AppLanguage.kyrgyz), LanguageSync.everywhere);
    expect(server.requests.last.body, {'uiLocale': 'ky'});
    expect(server.requests.last.headers.value('Accept-Language'), 'ky');

    server.error('PATCH /api/v1/me/preferences', 503, 'SERVICE_UNAVAILABLE');
    expect(await scope.read(languageSettingsProvider).choose(AppLanguage.russian), LanguageSync.onThisDevice);
    scope.dispose();
    await server.close();
  });
}
