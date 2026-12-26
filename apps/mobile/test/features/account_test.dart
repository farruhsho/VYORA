import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/core/session/session_manager.dart';
import 'package:app_mobile/ui/app_button.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/app_harness.dart';
import '../support/catalog_json.dart';
import '../support/stub_server.dart' show accountSession;

void main() {
  late AppHarness app;

  String at(Duration fromNow) => encodeDateTime(DateTime.now().add(fromNow));

  testWidgets(
    'an account that waits for its deletion is offered to restore it after the sign-in, then goes on',
    (tester) async {
      app = AppHarness(tester);
      app.answers.addAll({
        'GET /feed': feedPageJson([]),
        'POST /auth/login': {'status': 'AUTHENTICATED', 'session': accountSession()},
        'GET /me': meJson(status: 'PENDING_DELETION', deletedIn: const Duration(days: 20)),
        'POST /me/deletion/restore': 204,
        'GET /me/guest-merge/preview': {'offer': null},
        'GET /home': homeJson(),
      });
      await app.start();
      await app.go('/login?next=%2Fmy-list');
      await tester.enterText(find.byType(EditableText).at(0), 'mira@example.com');
      await tester.enterText(find.byType(EditableText).at(1), 'long enough password');
      // The guest could watch; the account is refused everywhere, also by the feed that loads again for it.
      app.answers['GET /feed'] = (403, 'ACCOUNT_PENDING_DELETION');
      await tester.tap(find.widgetWithText(AppButton, 'Sign in'));
      await app.settle();

      expect(app.location, '/account-restore?next=%2Fmy-list');
      expect(find.text('Your account is waiting to be deleted'), findsOneWidget);
      // Every other page leads back here until the person decides.
      await app.go('/discover');
      expect(app.location, '/account-restore?next=%2Fdiscover');

      app.answers['GET /me'] = meJson();
      app.answers['GET /feed'] = feedPageJson([]);
      final feedCalls = app.sent('GET /feed').length;
      await tester.tap(find.text('Restore my account'));
      await app.settle();
      expect(app.sent('POST /me/deletion/restore'), hasLength(1));
      expect(app.location, '/discover', reason: 'where the person wanted to go last');
      expect(find.text('Your account is restored'), findsOneWidget);
      await app.go('/feed');
      expect(app.location, '/feed', reason: 'the app is open again');
      expect(app.sent('GET /feed').length, greaterThan(feedCalls), reason: 'what was refused loads again');
      await app.stop();
    },
  );

  testWidgets('a refusal because the account waits for deletion leads to the question, wherever it comes', (
    tester,
  ) async {
    app = AppHarness(tester)..storeAccount();
    app.answers.addAll({
      'GET /feed': (403, 'ACCOUNT_PENDING_DELETION'),
      'GET /me': meJson(status: 'PENDING_DELETION', deletedIn: const Duration(days: 3)),
    });
    await app.start();
    expect(app.location, '/account-restore?next=%2Ffeed');
    expect(find.text('Restore my account'), findsOneWidget);
    await app.stop();
  });

  testWidgets(
    'the download of a data copy asks for the password again, and for the code when the server wants it',
    (tester) async {
      final launched = <Object?>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('plugins.flutter.io/url_launcher'),
        (call) async {
          launched.add((call.arguments as Map)['url']);
          return true;
        },
      );
      app = AppHarness(tester)..storeAccount();
      var confirmed = false;
      app.answers.addAll({
        'GET /feed': feedPageJson([]),
        'GET /me': meJson(),
        'GET /me/preferences': 404,
        'GET /me/exports': {
          'items': [
            {
              'id': 'x1',
              'status': 'COMPLETED',
              'requestedAt': at(const Duration(hours: -5)),
              'completedAt': at(const Duration(hours: -1)),
              'downloadExpiresAt': at(const Duration(days: 6)),
            },
          ],
        },
        'GET /me/exports/x1/download': (http.Request _) => confirmed
            ? {'url': 'https://files.test/x1.zip', 'expiresAt': at(const Duration(minutes: 10))}
            : (403, 'REAUTH_REQUIRED'),
        'POST /auth/reauth': (http.Request request) {
          if (!request.body.contains('"factor"')) return (422, 'MFA_CODE_INVALID');
          confirmed = true;
          return {'validUntil': at(const Duration(minutes: 5))};
        },
      });
      await app.start();
      await app.go('/settings/privacy');
      await tester.tap(find.text('Download'));
      await app.settle();
      expect(find.text("Confirm it's you"), findsOneWidget);
      expect(launched, isEmpty);

      await tester.enterText(find.byType(EditableText).last, 'long enough password');
      await tester.tap(find.text('Confirm'));
      await app.settle();
      expect(find.text('6-digit code'), findsOneWidget, reason: 'two-step sign-in is on');
      await tester.enterText(find.byType(EditableText).last, '123456');
      await tester.tap(find.text('Confirm'));
      await app.settle();

      final reauth = app.sent('POST /auth/reauth').last.body;
      expect(reauth, contains('"password":"long enough password"'));
      expect(reauth, contains('"factor":{"type":"TOTP","code":"123456"}'));
      expect(launched, ['https://files.test/x1.zip']);
      await app.stop();
    },
  );

  testWidgets('deleting an account with two-step sign-in sends the code with the password, then signs out', (
    tester,
  ) async {
    app = AppHarness(tester)..storeAccount();
    app.local.values
      ..['search.recent'] = '["night shift"]'
      ..['playback.dataSaver'] = 'true';
    app.answers.addAll({
      'GET /feed': feedPageJson([]),
      'GET /me': meJson(mfa: true),
      'GET /me/security': {
        'hasPassword': true,
        'passwordChangedAt': null,
        'linkedAccounts': <Object?>[],
        'mfa': {'enabled': true, 'enrolledAt': null, 'recoveryCodesLeft': 8, 'canDisable': true},
      },
      'POST /auth/reauth': {'validUntil': at(const Duration(minutes: 5))},
      'POST /me/deletion': {'deletionScheduledFor': at(const Duration(days: 30))},
      'POST /auth/logout': 204,
    });
    // Taller: the page also points to the store's subscriptions before the form.
    await app.start(size: const Size(390, 1200));
    await app.go('/settings/delete-account');
    expect(find.text('6-digit code'), findsOneWidget, reason: 'the account says it uses a code');
    await tester.enterText(find.byType(EditableText).at(0), 'long enough password');
    await tester.enterText(find.byType(EditableText).at(1), '654321');
    await tester.tap(find.text('I understand that this deletes my account'));
    await app.settle();
    await tester.tap(find.text('Delete my account'));
    await app.settle();

    expect(app.sent('POST /auth/reauth').single.body, contains('"factor":{"type":"TOTP","code":"654321"}'));
    expect(app.sent('POST /me/deletion'), hasLength(1));
    expect(app.location, '/profile');
    expect(app.scope.read(sessionProvider), isNot(isA<SessionAccount>()));
    expect(
      app.local.values,
      isNot(contains('search.recent')),
      reason: 'nothing personal stays for the next person',
    );
    expect(app.local.values, isNot(contains('playback.dataSaver')));
    await app.stop();
  });

  testWidgets('"Clear data on this device" also clears the recent searches and the waiting progress', (
    tester,
  ) async {
    app = AppHarness(tester);
    app.local.values
      ..['search.recent'] = '["night shift"]'
      ..['playback.dataSaver'] = 'true'
      ..['progress.queue'] =
          '[{"o":"g:guest-1","e":"s1-e1","p":30000,"w":30000,"t":"${at(const Duration(minutes: -3))}"}]';
    app.answers.addAll({
      'GET /feed': feedPageJson([]),
      'DELETE /guest-sessions/current': 204,
      'POST /progress': 503, // still waiting for the connection
    });
    await app.start();
    await app.go('/settings/privacy');
    await tester.tap(find.text('Clear data').first);
    await app.settle();
    await tester.tap(find.text('Clear data').last);
    await app.settle();

    expect(find.text('Data on this device is cleared'), findsOneWidget);
    expect(app.local.values, isNot(contains('search.recent')));
    expect(app.local.values, isNot(contains('playback.dataSaver')));
    expect(app.local.values, isNot(contains('progress.queue')));
    await app.go('/search');
    expect(find.text('night shift'), findsNothing);
    await app.stop();
  });
}
