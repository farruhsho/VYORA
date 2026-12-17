import 'package:app_mobile/generated/app_tokens.g.dart';
import 'package:app_mobile/ui/app_sheet.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/app_harness.dart';

void main() {
  Future<void> openSheet(WidgetTester tester, {Size size = const Size(390, 844)}) async {
    await pumpKit(
      tester,
      Builder(
        builder: (context) => TextButton(
          onPressed: () =>
              showAppSheet<void>(context, title: 'Episodes', builder: (_) => const Text('Sheet body')),
          child: const Text('open'),
        ),
      ),
      size: size,
    );
    await tester.tap(find.text('open'));
    await tester.pump();
  }

  TransitionRoute<Object?> routeOf(WidgetTester tester) =>
      ModalRoute.of(tester.element(find.text('Sheet body')))! as TransitionRoute<Object?>;

  for (final (name, size) in [('bottom', const Size(390, 844)), ('side', const Size(1280, 800))]) {
    testWidgets('$name sheet: in 280 ms, out 200 ms, closed after that', (tester) async {
      await openSheet(tester, size: size);
      final route = routeOf(tester);
      expect(route.transitionDuration, AppDurations.moderate);
      expect(route.reverseTransitionDuration, AppDurations.base);
      await tester.pump(AppDurations.moderate);
      expect(route.animation!.value, 1);

      route.navigator!.pop();
      await tester.pump();
      await tester.pump(AppDurations.base - const Duration(milliseconds: 10));
      expect(route.animation!.value, greaterThan(0));
      await tester.pump(const Duration(milliseconds: 20));
      expect(route.animation!.status, AnimationStatus.dismissed);
      await tester.pumpAndSettle();
      expect(find.text('Sheet body'), findsNothing);
    });
  }

  testWidgets('reduced motion: the sheet fades in 100 ms', (tester) async {
    tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(
      disableAnimations: true,
    );
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
    await openSheet(tester);
    final route = routeOf(tester);
    expect(route.transitionDuration, AppDurations.fadeReduced);
    expect(route.reverseTransitionDuration, AppDurations.fadeReduced);
    await tester.pump(AppDurations.fadeReduced);
    expect(route.animation!.value, 1);
  });

  testWidgets('the sheet stays above the keyboard', (tester) async {
    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    addTearDown(tester.view.resetViewInsets);
    await openSheet(tester);
    await tester.pump(AppDurations.moderate);
    expect(tester.getBottomLeft(find.text('Sheet body')).dy, lessThanOrEqualTo(844 - 300));
  });
}
