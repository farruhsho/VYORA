import 'dart:convert';

import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/core/language/language_controller.dart';
import 'package:app_mobile/router/app_pages.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/app_harness.dart';

/// The one screen of the foundation, from the tap to the server.
void main() {
  testWidgets('a choice applies at once, is stored and reaches the server', (tester) async {
    final app = AppHarness(tester);
    await app.start();
    await app.go(AppPaths.language);
    expect(app.location, AppPaths.language);
    expect(find.text('Language'), findsWidgets);

    await tester.tap(find.text('Русский'));
    await app.settle();
    expect(find.text('Язык'), findsWidgets);
    expect(app.local.values['language.ui'], 'ru');
    expect(app.local.values, isNot(contains('language.ui.pending')));
    final request = app.sent('PATCH /me/preferences').single;
    expect(jsonDecode(request.body), {'uiLocale': 'ru'});
    expect(request.headers['X-Guest-Token'], 'guest-token-1');
    expect(find.text('Сохранено'), findsOneWidget);
    await app.stop();
  });

  testWidgets('offline the choice stays on the device and goes out later', (tester) async {
    final app = AppHarness(tester);
    await app.start();
    await app.go(AppPaths.language);
    app.isOffline = true;
    await tester.tap(find.text('Кыргызча'));
    await app.settle();
    expect(app.local.values['language.ui'], 'ky');
    expect(app.local.values['language.ui.pending'], 'ky');

    app.isOffline = false;
    await app.scope.read(languageSettingsProvider).sync();
    expect(app.sent('PATCH /me/preferences').last.body, '{"uiLocale":"ky"}');
    expect(app.local.values, isNot(contains('language.ui.pending')));
    await app.stop();
  });

  testWidgets('Arabic turns the page around', (tester) async {
    final app = AppHarness(tester);
    await app.start();
    await app.go(AppPaths.language);
    expect(Directionality.of(tester.element(find.text('English (US)'))), TextDirection.ltr);
    final arabic = find.text('العربية');
    await tester.scrollUntilVisible(arabic, 200, scrollable: find.byType(Scrollable).first);
    await tester.tap(arabic);
    await app.settle();
    expect(app.scope.read(languageProvider), AppLanguage.arabic);
    expect(Directionality.of(tester.element(arabic)), TextDirection.rtl);
    await app.stop();
  });

  testWidgets('shows what the owner switched on, and always the language in use', (tester) async {
    final app = AppHarness(tester)
      ..answers['GET /app-config'] = {
        'uiLanguages': [
          for (final (code, name) in [('ru', 'Русский'), ('ky', 'Кыргызча')])
            {'code': code, 'nativeName': name, 'englishName': name, 'direction': 'LTR'},
        ],
        'contentLanguages': <Object?>[],
        'storeLinks': {'appStore': null, 'googlePlay': null},
        'minimumAppVersions': {'ios': '0.1.0', 'android': '0.1.0'},
        'flags': <String, Object?>{},
        'freeEpisodeCount': 5,
      };
    await app.start(language: AppLanguage.german);
    await app.go(AppPaths.language);
    final error = app.scope.read(appConfigProvider).error;
    expect(error, isNull);
    expect(find.text('Deutsch'), findsOneWidget);
    expect(find.text('Русский'), findsOneWidget);
    expect(find.text('Français'), findsNothing);
    await app.stop();
  });

  testWidgets('works with text at 200 % on a small phone and in a wide window', (tester) async {
    final app = AppHarness(tester);
    await app.start(size: const Size(320, 568), textScale: 2);
    await app.go(AppPaths.language);
    expect(tester.takeException(), isNull);
    await app.stop();
    final wide = AppHarness(tester);
    await wide.start(size: const Size(1280, 800));
    expect(tester.takeException(), isNull);
    await wide.stop();
  });

  testWidgets('screen readers hear which language is chosen', (tester) async {
    final handle = tester.ensureSemantics();
    final app = AppHarness(tester);
    await app.start();
    await app.go(AppPaths.language);
    expect(
      tester.getSemantics(find.text('English (US)')),
      containsSemantics(
        label: 'English (US)',
        isInMutuallyExclusiveGroup: true,
        hasCheckedState: true,
        isChecked: true,
      ),
    );
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    await expectLater(tester, meetsGuideline(textContrastGuideline));
    handle.dispose();
    await app.stop();
  });
}
