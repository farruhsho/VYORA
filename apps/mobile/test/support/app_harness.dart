import 'dart:convert';

import 'package:app_mobile/app/app.dart';
import 'package:app_mobile/app/environment.dart';
import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/app/start_values.dart';
import 'package:app_mobile/core/ads/rewarded_ads.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/l10n/generated/app_localizations.dart';
import 'package:app_mobile/player/player_providers.dart';
import 'package:app_mobile/router/app_pages.dart';
import 'package:app_mobile/router/app_router.dart';
import 'package:app_mobile/theme/app_theme.dart';
import 'package:app_mobile/ui/app_feedback.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'fake_engine.dart';
import 'fixtures.dart';
import 'memory_store.dart';
import 'stub_server.dart' show guestSession, preferences;

/// The whole app in a widget test: real session, client, router and screens, with the network replaced by [answers].
final class AppHarness {
  AppHarness(this.tester);

  final WidgetTester tester;
  final local = MemoryStore();
  final secure = MemoryStore();
  final requests = <http.Request>[];
  bool isOffline = false;

  /// "GET /app-config" → body, a status, (status, code), (status, code, details), or a function of the request that
  /// returns one of them or a future of one (a slow network).
  final answers = <String, Object?>{
    'POST /guest-sessions': guestSession(),
    'GET /app-config': 503,
    'PATCH /me/preferences': preferences('ru'),
  };

  /// Starts signed in, as after an earlier sign-in on this phone.
  void storeAccount() {
    local.values['install.marker'] = '1';
    secure.values
      ..['install.id'] = 'install-1'
      ..['session.account'] = jsonEncode({
        'userId': 'user-1',
        'sessionId': 'session-1',
        'accessToken': 'access-1',
        'refreshToken': 'refresh-1',
      });
  }

  Iterable<http.Request> sent(String route) =>
      requests.where((request) => '${request.method} ${request.url.path.substring(7)}' == route);

  Future<http.Response> _answer(http.Request request) async {
    requests.add(request);
    if (isOffline) throw http.ClientException('offline');
    final stored = answers['${request.method} ${request.url.path.substring(7)}'] ?? 404;
    var answer = stored is Object? Function(http.Request) ? stored(request) : stored;
    if (answer is Future<Object?>) answer = await answer;
    const headers = {'content-type': 'application/json; charset=utf-8'};
    if (answer is int) return http.Response('{}', answer, headers: headers);
    if (answer case (final int status, final String code)) {
      final body = {
        'error': {'code': code, 'message': 'stub', 'requestId': 'req-1'},
      };
      return http.Response(jsonEncode(body), status, headers: headers);
    }
    if (answer case (final int status, final String code, final Object details)) {
      final body = {
        'error': {'code': code, 'message': 'stub', 'requestId': 'req-1', 'details': details},
      };
      return http.Response(jsonEncode(body), status, headers: headers);
    }
    return http.Response.bytes(utf8.encode(jsonEncode(answer)), 200, headers: headers);
  }

  Future<void> start({
    AppLanguage language = AppLanguage.englishUs,
    AppFlavor flavor = AppFlavor.dev,
    AppPages? pages,
    FakeEngines? engines,
    RewardedAds? ads,
    Size size = const Size(390, 844),
    double textScale = 1,
    List<String> Function()? connectivity,
    List<Override> overrides = const [],
  }) async {
    final isDataSaverOn = await local.read(StartValues.dataSaverKey) == 'true';
    mockConnectivity(tester, now: connectivity);
    useScreen(tester, size, textScale: textScale);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          startValuesProvider.overrideWithValue(
            startValues(
              httpClient: MockClient(_answer),
              local: local,
              secure: secure,
              language: language,
              flavor: flavor,
              apiBaseUrl: flavor == AppFlavor.prod ? Uri.parse('https://api.test') : null,
              isDataSaverOn: isDataSaverOn,
            ),
          ),
          if (pages != null) appPagesProvider.overrideWithValue(pages),
          if (engines != null) videoEngineProvider.overrideWithValue(engines.create),
          if (ads != null) rewardedAdsProvider.overrideWithValue(ads),
          ...overrides,
        ],
        retry: (_, _) => null,
        child: const App(),
      ),
    );
    await settle();
  }

  Future<void> settle() async {
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  ProviderContainer get scope => ProviderScope.containerOf(tester.element(find.byType(App)));

  Future<void> go(String location) async {
    scope.read(routerProvider).go(location);
    await settle();
  }

  /// The address of the page on top, also of a pushed one.
  String get location => scope.read(routerProvider).state.uri.toString();

  /// Ends timers of toasts and retries.
  Future<void> stop() async {
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 30));
  }
}

void useScreen(WidgetTester tester, Size size, {double textScale = 1}) {
  tester.view
    ..physicalSize = size
    ..devicePixelRatio = 1;
  tester.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
}

void mockConnectivity(WidgetTester tester, {List<String> Function()? now}) {
  final messenger = tester.binding.defaultBinaryMessenger;
  messenger.setMockMethodCallHandler(
    const MethodChannel('dev.fluttercommunity.plus/connectivity'),
    (_) async => now?.call() ?? ['wifi'],
  );
  messenger.setMockStreamHandler(
    const EventChannel('dev.fluttercommunity.plus/connectivity_status'),
    MockStreamHandler.inline(onListen: (_, _) {}),
  );
}

/// One widget of the kit with theme, texts and toasts, but without the app.
Future<void> pumpKit(
  WidgetTester tester,
  Widget child, {
  AppLanguage language = AppLanguage.englishUs,
  Size size = const Size(390, 844),
  double textScale = 1,
}) async {
  useScreen(tester, size, textScale: textScale);
  await tester.pumpWidget(
    MaterialApp(
      locale: language.locale,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      theme: buildAppTheme(language: language.locale.languageCode, desktop: false),
      builder: (context, child) => AppToasts(child: child!),
      home: Scaffold(
        body: SafeArea(child: SingleChildScrollView(child: child)),
      ),
    ),
  );
  await tester.pump();
}
