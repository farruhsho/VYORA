import 'dart:async';

import 'package:app_mobile/app/bootstrap.dart';
import 'package:app_mobile/app/environment.dart';
import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/app/start_values.dart';
import 'package:app_mobile/core/errors/error_reporter.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/core/language/language_controller.dart';
import 'package:app_mobile/router/app_pages.dart';
import 'package:app_mobile/ui/app_button.dart';
import 'package:app_mobile/ui/app_navigation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../support/app_harness.dart';
import '../support/fixtures.dart';

/// Two areas with plain pages, so that the shell is tested without the screens and their calls.
AppPages _twoAreas() {
  GoRoute page(String path, {List<RouteBase> routes = const []}) => GoRoute(
    path: path,
    routes: routes,
    builder: (context, _) => Center(
      child: Column(
        children: [
          Text('page $path'),
          TextButton(onPressed: () => context.go('/discover/inner'), child: const Text('inner')),
        ],
      ),
    ),
  );
  return AppPages(
    areas: {
      AppArea.feed: [page('/feed')],
      AppArea.discover: [
        page('/discover', routes: [page('inner')]),
      ],
    },
    standalone: [
      for (final route in AppPages.current.standalone)
        if (route is! GoRoute || route.path != '/series/:slug') route,
      page('/series/:slug'),
    ],
  );
}

void main() {
  group('tabs', () {
    testWidgets('each area keeps its place; pressing it again goes to its start', (tester) async {
      final app = AppHarness(tester);
      await app.start(pages: _twoAreas());
      expect(app.location, '/feed');
      expect(find.byType(AppBottomTabBar), findsOneWidget);
      await app.go('/discover/inner');
      await tester.tap(find.text('For You'));
      await app.settle();
      expect(app.location, '/feed');
      await tester.tap(find.text('Discover'));
      await app.settle();
      expect(app.location, '/discover/inner');
      await tester.tap(find.text('Discover'));
      await app.settle();
      expect(app.location, '/discover');
      await app.stop();
    });

    testWidgets('Android back: inner page, start of the area, first area', (tester) async {
      final app = AppHarness(tester);
      await app.start(pages: _twoAreas());
      await app.go('/discover/inner');
      await tester.binding.handlePopRoute();
      await app.settle();
      expect(app.location, '/discover');
      await tester.binding.handlePopRoute();
      await app.settle();
      expect(app.location, '/feed');
      await app.stop();
    });

    testWidgets('a rail on wide screens', (tester) async {
      final app = AppHarness(tester);
      await app.start(pages: _twoAreas(), size: const Size(1280, 800));
      expect(find.byType(AppNavRail), findsOneWidget);
      expect(find.byType(AppBottomTabBar), findsNothing);
      await app.stop();
    });
  });

  group('addresses', () {
    testWidgets('web links, unknown pages and the start', (tester) async {
      final app = AppHarness(tester);
      await app.start(pages: _twoAreas());
      await app.go('https://x.test/ru/series/rank-ashes?ep=3');
      expect(app.location, '/series/rank-ashes?ep=3');
      expect(app.scope.read(languageProvider), AppLanguage.englishUs, reason: 'a link changes no setting');
      await app.go('/no/such/page');
      expect(app.location, '/not-found');
      await tester.tap(find.byType(AppButton));
      await app.settle();
      expect(app.location, '/feed');
      await app.stop();
    });

    testWidgets('the kit page does not exist in production', (tester) async {
      final app = AppHarness(tester);
      await app.start(flavor: AppFlavor.prod);
      await app.go(AppPaths.gallery);
      expect(app.location, '/not-found');
      await app.stop();
    });

    testWidgets('a page for accounts that has no screen yet is not there, also not behind a sign-in', (
      tester,
    ) async {
      final app = AppHarness(tester);
      await app.start();
      await app.go('/notifications');
      expect(app.location, '/not-found');
      await app.stop();
    });
  });

  testWidgets('the server closes an old version', (tester) async {
    final app = AppHarness(tester);
    for (final call in ['GET /app-config', 'GET /feed']) {
      app.answers[call] = (426, 'APP_UPDATE_REQUIRED');
    }
    await app.start();
    expect(app.location, AppPaths.updateRequired);
    expect(app.scope.read(appGateProvider), AppGate.updateRequired);
    await app.stop();
  });

  testWidgets('a failed start offers another try', (tester) async {
    useScreen(tester, const Size(390, 844));
    mockConnectivity(tester);
    final errors = ErrorReporter();
    var attempts = 0;
    await tester.pumpWidget(
      AppStart(
        errors: errors,
        load: () async {
          if (attempts++ == 0) throw const ConfigurationException('API_BASE_URL is missing');
          return startValues(errors: errors);
        },
      ),
    );
    await tester.pump();
    await tester.pump();
    expect(find.textContaining('API_BASE_URL'), findsOneWidget);
    expect(errors.recent.single.context, 'start');
    await tester.tap(find.text('Try again'));
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('For You'), findsWidgets, reason: 'the app started');
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 30));
  });

  testWidgets('a start that hangs ends with the same page', (tester) async {
    useScreen(tester, const Size(390, 844));
    await tester.pumpWidget(AppStart(errors: ErrorReporter(), load: () => Completer<StartValues>().future));
    await tester.pump(const Duration(seconds: 11));
    await tester.pump();
    expect(find.text('Try again'), findsOneWidget);
  });

  testWidgets('a broken widget leaves a note, also without theme and texts around it', (tester) async {
    await tester.pumpWidget(const BrokenWidgetNote());
    expect(tester.takeException(), isNull);
    await pumpKit(
      tester,
      const SizedBox(height: 100, child: BrokenWidgetNote()),
      language: AppLanguage.russian,
    );
    expect(find.byType(Text), findsOneWidget);
  });

  test('keeps the last errors', () {
    final errors = ErrorReporter();
    errors.report(StateError('x'), StackTrace.current, context: 'test');
    expect(errors.recent.single.context, 'test');
  });
}
