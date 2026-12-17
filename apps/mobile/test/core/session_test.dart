import 'dart:convert';

import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/core/api/api_exception.dart';
import 'package:app_mobile/core/session/session_manager.dart';
import 'package:app_mobile/core/storage/key_value_store.dart';
import 'package:app_mobile/generated/contract.g.dart';
import 'package:app_mobile/generated/models.g.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/fixtures.dart';
import '../support/memory_store.dart';
import '../support/stub_server.dart';

const _me = 'GET /api/v1/me';
const _guests = 'POST /api/v1/guest-sessions';
const _refresh = 'POST /api/v1/auth/refresh';

void main() {
  late StubServer server;
  late MemoryStore local;
  late MemoryStore secure;
  late ProviderContainer scope;

  setUp(() async {
    server = await StubServer.start();
    server.json(_guests, (_) => guestSession());
    local = MemoryStore();
    secure = MemoryStore();
    scope = container(startValues(apiBaseUrl: server.url, local: local, secure: secure));
  });
  tearDown(() async {
    scope.dispose();
    await server.close();
  });

  SessionManager manager() => scope.read(sessionManagerProvider);
  Future<void> signIn() => manager().signedIn(AuthSession.fromJson(accountSession()));

  test('the first start creates a guest session and an install id', () async {
    await manager().start();
    expect(manager().value, isA<SessionGuest>().having((s) => s.ownerKey, 'owner', 'g:guest-1'));
    final request = server.requests.single;
    expect(request.headers.value('X-Client-Platform'), 'ANDROID');
    expect(request.headers.value('X-App-Version'), '1.2.3');
    expect(request.headers.value('X-Install-Id'), matches(RegExp(r'^[0-9a-f-]{36}$')));
    expect(request.headers.value('Accept-Language'), 'en-US');
    expect(secure.values.keys, containsAll(['install.id', 'session.guest']));
    expect(
      local.values.values.join(),
      isNot(contains('guest-token')),
      reason: 'tokens only in secure storage',
    );
  });

  test('the next start reuses the stored session without a request', () async {
    await manager().start();
    scope.dispose();
    scope = container(startValues(apiBaseUrl: server.url, local: local, secure: secure));
    await manager().start();
    expect(manager().value, isA<SessionGuest>());
    expect(server.count(_guests), 1);
  });

  test('secrets that an uninstalled app left in the Keychain are dropped', () async {
    secure.values.addAll({
      'install.id': 'old',
      'session.account': jsonEncode({
        'userId': 'someone',
        'sessionId': 's',
        'accessToken': 'a',
        'refreshToken': 'r',
      }),
    });
    await manager().start();
    expect(manager().value, isA<SessionGuest>());
    expect(secure.values['install.id'], isNot('old'));
  });

  test('an unreadable stored session is replaced, not a crash', () async {
    local.values['install.marker'] = '1';
    secure.values['session.guest'] = '{broken';
    await manager().start();
    expect(manager().value, isA<SessionGuest>());
  });

  test('an unanswered key store does not sign out: the account stays stored and comes back', () async {
    await signIn();
    final flaky = _FlakyStore(secure)..failingKey = 'session.account';
    scope.dispose();
    scope = container(startValues(apiBaseUrl: server.url, local: local, secure: flaky));
    await manager().start();
    expect(manager().value, isA<SessionGuest>().having((s) => s.isSignInUnreadable, 'tells', isTrue));
    expect(secure.values, contains('session.account'), reason: 'nothing was deleted');

    expect(await manager().readAgain(), isFalse);
    flaky.failingKey = null;
    expect(await manager().readAgain(), isTrue);
    expect(manager().value, isA<SessionAccount>().having((s) => s.userId, 'user', 'user-1'));
  });

  test('without a server the app starts and says so, then recovers', () async {
    final errors = [500, 500, 500, 500];
    server.on(_guests, (_, response) {
      if (errors.isEmpty) return StubServer.sendJson(response, guestSession());
      StubServer.sendError(response, errors.removeLast(), 'INTERNAL_ERROR');
    });
    await manager().start();
    expect(manager().value, isA<SessionUnavailable>());
    expect(server.count(_guests), 4, reason: 'three retries');
    await manager().start();
    expect(manager().value, isA<SessionGuest>());
  }, timeout: const Timeout(Duration(seconds: 20)));

  test('many calls with an expired token cause one renewal and all succeed', () async {
    await signIn();
    server.on(_me, (request, response) {
      request.headers.value('Authorization') == 'Bearer access-2'
          ? StubServer.sendError(response, 403, 'FORBIDDEN')
          : StubServer.sendError(response, 401, 'TOKEN_EXPIRED');
    });
    server.json(_refresh, (request) {
      expect(request.body, {'refreshToken': 'refresh-1'});
      return accountSession(access: 'access-2', refresh: 'refresh-2');
    });
    final api = scope.read(apiProvider);
    await Future.wait([
      for (var i = 0; i < 5; i++)
        // FORBIDDEN proves that the call was repeated with the new token.
        expectLater(
          api.users.getMe(),
          throwsA(isA<ApiException>().having((e) => e.code, 'code', ApiErrorCode.forbidden)),
        ),
    ]);
    expect(server.count(_refresh), 1);
    expect(secure.values['session.account'], contains('refresh-2'));
  });

  test('a bad connection during the renewal does not sign anybody out', () async {
    await signIn();
    server.error(_me, 401, 'TOKEN_EXPIRED');
    server.error(_refresh, 503, 'SERVICE_UNAVAILABLE');
    await expectLater(
      scope.read(apiProvider).users.getMe(),
      throwsA(isA<ApiException>().having((e) => e.code, 'code', ApiErrorCode.serviceUnavailable)),
    );
    expect(manager().value, isA<SessionAccount>());
    expect(secure.values, contains('session.account'));
  });

  test('a stolen refresh token ends the account session and says why', () async {
    await signIn();
    server.error(_me, 401, 'TOKEN_EXPIRED');
    server.error(_refresh, 401, 'REFRESH_TOKEN_REUSED');
    await expectLater(scope.read(apiProvider).users.getMe(), throwsA(isA<ApiException>()));
    expect(
      manager().value,
      isA<SessionGuest>().having((s) => s.endedBecause, 'reason', ApiErrorCode.refreshTokenReused),
    );
    expect(secure.values, isNot(contains('session.account')));
  });

  test('a guest session the server forgot is replaced and the call repeated', () async {
    await manager().start();
    server.json(_guests, (_) => guestSession(id: 'guest-2', token: 'guest-token-2'));
    server.on('GET /api/v1/app-config', (request, response) {
      request.headers.value('X-Guest-Token') == 'guest-token-2'
          ? StubServer.sendError(response, 404, 'NOT_FOUND')
          : StubServer.sendError(response, 401, 'UNAUTHORIZED');
    });
    await expectLater(
      scope.read(apiProvider).catalog.getAppConfig(),
      throwsA(isA<ApiException>().having((e) => e.code, 'code', ApiErrorCode.notFound)),
    );
    expect(manager().value.ownerKey, 'g:guest-2');
  });

  test('signing out works offline too', () async {
    await manager().start();
    await signIn();
    server.error('POST /api/v1/auth/logout', 503, 'SERVICE_UNAVAILABLE');
    await manager().signOut();
    expect(manager().value, isA<SessionGuest>());
    expect(secure.values, isNot(contains('session.account')));
  });

  test('APP_UPDATE_REQUIRED on any call closes the gate', () async {
    server.error('GET /api/v1/app-config', 426, 'APP_UPDATE_REQUIRED');
    expect(scope.read(appGateProvider), AppGate.open);
    await expectLater(scope.read(apiProvider).catalog.getAppConfig(), throwsA(isA<ApiException>()));
    expect(scope.read(appGateProvider), AppGate.updateRequired);
  });
}

/// The key store of a phone that does not answer for one key.
final class _FlakyStore implements KeyValueStore {
  _FlakyStore(this._inner);

  final MemoryStore _inner;
  String? failingKey;

  @override
  Future<String?> read(String key) async => key == failingKey ? throw StoreUnreadable(key) : _inner.read(key);

  @override
  Future<void> write(String key, String value) => _inner.write(key, value);

  @override
  Future<void> delete(String key) => _inner.delete(key);
}
