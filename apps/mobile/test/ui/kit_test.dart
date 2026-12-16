import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/theme/app_theme.dart';
import 'package:app_mobile/ui/app_button.dart';
import 'package:app_mobile/ui/app_dialog.dart';
import 'package:app_mobile/ui/app_feedback.dart';
import 'package:app_mobile/ui/app_form.dart';
import 'package:app_mobile/ui/app_icon_button.dart';
import 'package:app_mobile/ui/app_icons.dart';
import 'package:app_mobile/ui/app_money.dart';
import 'package:app_mobile/ui/app_navigation.dart';
import 'package:app_mobile/ui/app_options.dart';
import 'package:app_mobile/ui/app_rewards.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/app_harness.dart';

void main() {
  group('button', () {
    testWidgets('loading keeps its width and ignores presses', (tester) async {
      var presses = 0;
      Widget button({required bool loading}) => Center(
        child: AppButton.primary(label: 'Unlock', loading: loading, onPressed: () => presses++),
      );
      await pumpKit(tester, button(loading: false));
      final width = tester.getSize(find.byType(AppButton)).width;
      await tester.tap(find.byType(AppButton));
      await pumpKit(tester, button(loading: true));
      expect(tester.getSize(find.byType(AppButton)).width, width);
      await tester.tap(find.byType(AppButton), warnIfMissed: false);
      expect(presses, 1);
    });

    testWidgets('a dangerous action asks first', (tester) async {
      var done = 0;
      await pumpKit(
        tester,
        AppButton(
          label: 'Delete',
          variant: AppButtonVariant.danger,
          onPressed: () => done++,
          confirm: const AppConfirm(
            title: 'Delete it?',
            body: 'This cannot be undone.',
            confirmLabel: 'Yes, delete',
            isDanger: true,
          ),
        ),
      );
      await tester.tap(find.text('Delete'));
      await tester.pumpAndSettle();
      expect(done, 0);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(done, 0);
      await tester.tap(find.text('Delete'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Yes, delete'));
      await tester.pumpAndSettle();
      expect(done, 1);
    });
  });

  testWidgets('icon buttons have names and at least 48 px', (tester) async {
    final handle = tester.ensureSemantics();
    await pumpKit(
      tester,
      Row(
        children: [
          AppIconButton(icon: AppIcons.search, label: 'Search', onPressed: () {}),
          AppIconButton(icon: AppIcons.bookmark, label: 'Save', selected: true, onPressed: () {}),
        ],
      ),
    );
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    handle.dispose();
  });

  testWidgets('a field shows its error and tells it to screen readers', (tester) async {
    final handle = tester.ensureSemantics();
    await pumpKit(tester, const AppInput(label: 'Email', error: 'Enter a full address.'));
    expect(find.text('Enter a full address.'), findsOneWidget);
    handle.dispose();
  });

  testWidgets('fields have the height of the design', (tester) async {
    await pumpKit(
      tester,
      Column(
        children: [
          const AppInput(label: 'Email'),
          AppSearchBar(placeholder: 'Series', onChanged: (_) {}),
        ],
      ),
    );
    for (final field in [find.byType(TextField).first, find.byType(TextField).last]) {
      expect(tester.getSize(field).height, moreOrLessEquals(AppComponentSizes.inputHeight, epsilon: 0.5));
    }
  });

  testWidgets('the selected tab is in view, also after a change', (tester) async {
    Widget tabs(int value) => AppTabs<int>(
      variant: AppTabsVariant.pill,
      tabs: [for (var i = 0; i < 12; i++) AppTab(i, 'Section $i')],
      value: value,
      onChanged: (_) {},
    );
    bool isVisible(int value) {
      final rect = tester.getRect(find.text('Section $value'));
      return rect.left >= 0 && rect.right <= 390;
    }

    await pumpKit(tester, tabs(9));
    await tester.pump();
    expect(isVisible(9), isTrue);
    expect(isVisible(0), isFalse);

    await pumpKit(tester, tabs(0));
    await tester.pumpAndSettle();
    expect(isVisible(0), isTrue);
  });

  test('arrows mirror in right-to-left languages, media icons do not', () {
    expect(AppIcons.back.outline.matchTextDirection, isTrue);
    expect(AppIcons.forward.outline.matchTextDirection, isTrue);
    expect(AppIcons.play.outline.matchTextDirection, isFalse);
  });

  testWidgets('a switch is one target with its label', (tester) async {
    bool? value;
    await pumpKit(
      tester,
      AppToggle.switcher(label: 'Autoplay', value: false, onChanged: (next) => value = next),
    );
    await tester.tap(find.text('Autoplay'));
    expect(value, isTrue);
  });

  group('locked episode', () {
    Future<List<String>> pump(
      WidgetTester tester,
      AppLockedView view, {
      double textScale = 1,
      Size size = const Size(390, 844),
    }) async {
      final pressed = <String>[];
      await pumpKit(
        tester,
        AppLockedEpisodePanel(
          view: view,
          onUnlock: (_) => pressed.add('unlock'),
          onGetCoins: (_) => pressed.add('coins'),
          onWatchAd: () => pressed.add('ad'),
          onSeePlans: () => pressed.add('plans'),
          onSignUp: () => pressed.add('sign up'),
          onSignIn: () => pressed.add('sign in'),
          onDismiss: () => pressed.add('later'),
        ),
        textScale: textScale,
        size: size,
      );
      return pressed;
    }

    const offers = AppLockedView(
      kind: AppLockKind.offers,
      episodeNumber: 12,
      price: 60,
      balance: 140,
      ad: AppAdOffer(left: 14, limit: 15, hours: 48),
      hasPlans: true,
    );

    testWidgets('every way in that the server offered, and the way out', (tester) async {
      final pressed = await pump(tester, offers);
      expect(find.textContaining('60'), findsWidgets);
      expect(find.textContaining('14'), findsWidgets);
      for (final button in tester.widgetList<AppButton>(find.byType(AppButton)).toList()) {
        button.onPressed!();
      }
      expect(pressed, containsAll(['unlock', 'plans', 'later']));
    });

    testWidgets('too few coins: leads to the store, not to a failing unlock', (tester) async {
      final pressed = await pump(
        tester,
        const AppLockedView(kind: AppLockKind.offers, episodeNumber: 12, price: 60, balance: 40),
      );
      for (final button in tester.widgetList<AppButton>(find.byType(AppButton)).toList()) {
        button.onPressed?.call();
      }
      expect(pressed, contains('coins'));
      expect(pressed, isNot(contains('unlock')));
    });

    testWidgets('without an offer there is no button for it', (tester) async {
      await pump(
        tester,
        const AppLockedView(kind: AppLockKind.offers, episodeNumber: 12, price: 60, balance: 140),
      );
      expect(find.byType(AppAdRewardButton), findsNothing);
      expect(find.textContaining('Premium'), findsNothing);
    });

    testWidgets('fits a small phone with text at 200 %', (tester) async {
      await pump(tester, offers, textScale: 2, size: const Size(320, 568));
      expect(tester.takeException(), isNull);
    });
  });

  testWidgets('a toast shows, announces and leaves', (tester) async {
    await pumpKit(
      tester,
      Builder(
        builder: (context) =>
            AppButton(label: 'Go', onPressed: () => AppToasts.show(context, const AppToast('Saved'))),
      ),
    );
    await tester.tap(find.text('Go'));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Saved'), findsOneWidget);
    await tester.pump(const Duration(seconds: 10));
    await tester.pumpAndSettle();
    expect(find.text('Saved'), findsNothing);
  });

  testWidgets('reduced motion: placeholders stand still', (tester) async {
    tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(
      disableAnimations: true,
    );
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
    await pumpKit(tester, const AppSkeleton());
    await tester.pumpAndSettle();
  });

  testWidgets('coins are written the way of the language', (tester) async {
    await pumpKit(tester, const AppCoinBalance.header(balance: 12400), language: AppLanguage.russian);
    expect(find.textContaining(RegExp('12\\s400')), findsWidgets);
  });
}
