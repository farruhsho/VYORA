import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/router/deep_links.dart';
import 'package:app_mobile/router/route_guard.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('guards', () {
    String? go(String uri, {AppGate gate = AppGate.open, bool hasAccount = false}) =>
        guardRoute(Uri.parse(uri), gate: gate, hasAccount: hasAccount);

    test('guests watch, look around and choose a language', () {
      for (final path in [
        '/feed',
        '/discover',
        '/series/abc/ep/3',
        '/rewards',
        '/my-list/history',
        '/premium',
        '/settings/language',
        '/settings/privacy',
      ]) {
        expect(go(path), isNull, reason: path);
      }
    });

    test('pages of an account lead to sign-in and back', () {
      final target = Uri.parse(go('/wallet/store?pack=small')!);
      expect(target.path, '/auth');
      expect(target.queryParameters, {'from': '/wallet/store?pack=small', 'reason': 'wallet'});
      expect(go('/wallet/store?pack=small', hasAccount: true), isNull);
      expect(go('/walleting'), isNull, reason: 'only whole path parts count');
    });

    test('an old version sees only the update page', () {
      expect(go('/feed', gate: AppGate.updateRequired), '/update-required');
      expect(go('/update-required', gate: AppGate.updateRequired), isNull);
      expect(go('/update-required'), '/', reason: 'nobody stays there without a reason');
    });

    test('where the product is not offered, legal pages stay', () {
      expect(go('/feed', gate: AppGate.regionNotServed), '/unavailable');
      expect(go('/support', gate: AppGate.regionNotServed), isNull);
    });

    test('a suspended account can still write to support', () {
      expect(go('/feed', gate: AppGate.accountSuspended, hasAccount: true), '/account-suspended');
      expect(go('/support/tickets/1', gate: AppGate.accountSuspended, hasAccount: true), isNull);
    });

    test('changed terms stand before money, not before watching', () {
      expect(go('/wallet', gate: AppGate.termsChanged, hasAccount: true), '/legal/accept?next=%2Fwallet');
      expect(go('/feed', gate: AppGate.termsChanged, hasAccount: true), isNull);
    });
  });

  group('links', () {
    String? page(String uri) => switch (resolveDeepLink(Uri.parse(uri))) {
      DeepLinkPage(:final location) => location,
      DeepLinkWeb() => null,
    };

    test('the app path is the web path without the language', () {
      expect(page('https://x.test/ru/series/rank-ashes'), '/series/rank-ashes');
      expect(page('https://x.test/series/rank-ashes?ep=3'), '/series/rank-ashes?ep=3');
      expect(page('https://x.test/ky'), '/');
      expect(page('/settings/language'), '/settings/language');
    });

    test('the language of a link is known but is not a setting', () {
      final link = resolveDeepLink(Uri.parse('https://x.test/ky/discover')) as DeepLinkPage;
      expect(link.language?.urlSegment, 'ky');
    });

    test('an invitation opens the registration', () {
      expect(page('https://x.test/r/ABC123?utm_source=tg'), '/register?utm_source=tg&ref=ABC123');
    });

    test('staff areas, short links and legal pages stay on the web', () {
      for (final path in [
        '/studio',
        '/admin/users',
        '/api/v1/me',
        '/go/promo',
        '/en/legal/terms',
        '/delete-account',
      ]) {
        expect(page('https://x.test$path'), isNull, reason: path);
      }
    });

    test('a link cannot smuggle in another address', () {
      expect(page('https://x.test//evil.test/series'), '/evil.test/series');
      expect(page('https://x.test/series/a%2Fb'), '/series/a%2Fb');
    });
  });
}
