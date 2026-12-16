import 'dart:async';

import 'package:app_mobile/core/api/api_client.dart';
import 'package:app_mobile/core/api/api_exception.dart';
import 'package:app_mobile/core/api/api_route.dart';
import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/generated/api.g.dart';
import 'package:app_mobile/generated/contract.g.dart';
import 'package:app_mobile/generated/models.g.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/stub_server.dart';

final class _NoCredentials implements ApiCredentials {
  @override
  Future<bool> renew(ApiTokens used) async => false;
  @override
  Future<ApiTokens> tokens() async => (access: null, guest: 'guest-token');
}

Matcher _fails(ApiErrorCode code) => throwsA(isA<ApiException>().having((e) => e.code, 'code', code));

void main() {
  late StubServer server;
  late ApiClient client;
  late Api api;

  ApiClient connect({Duration timeout = const Duration(seconds: 5)}) => ApiClient(
    baseUrl: server.url,
    credentials: _NoCredentials(),
    headers: () async => {ApiHeaders.clientPlatform: 'ANDROID', ApiHeaders.installId: 'install-1'},
    timeout: timeout,
  );

  setUp(() async {
    server = await StubServer.start();
    client = connect();
    api = Api(client);
  });
  tearDown(() async {
    client.close();
    await server.close();
  });

  test('builds addresses from path, query and lists', () {
    const route = ApiRoute('x', 'GET', '/series/:slug/ep/:n', RouteAuth.guest);
    final url = client.buildUrl(
      route,
      params: {'slug': 'a b/c', 'n': '3'},
      query: {
        'q': 'ö & ü',
        'none': null,
        'empty': <String>[],
        'ids': ['1', '2'],
        'limit': 20,
      },
    );
    expect(url.path, '/api/v1/series/a%20b%2Fc/ep/3');
    expect(url.queryParameters, {'q': 'ö & ü', 'ids': '1,2', 'limit': '20'});
    expect(() => client.buildUrl(route, params: {'slug': 'x'}), throwsArgumentError);
  });

  test('sends the headers of the contract and the idempotency key', () async {
    server.error('POST /api/v1/episodes/e1/unlock', 409, 'PRICE_CHANGED', details: {'currentPrice': 70});
    await expectLater(
      api.wallet.unlockEpisode(
        episodeId: 'e1',
        body: const UnlockRequest(expectedPrice: 60),
        idempotencyKey: 'key-1',
      ),
      throwsA(
        isA<ApiException>()
            .having((e) => e.code, 'code', ApiErrorCode.priceChanged)
            .having((e) => e.detail<int>('currentPrice'), 'price', 70)
            .having((e) => e.requestId, 'request id', 'req-1'),
      ),
    );
    final request = server.requests.single;
    expect(request.headers.value('Idempotency-Key'), 'key-1');
    expect(request.headers.value('X-Guest-Token'), 'guest-token');
    expect(request.headers.value('X-Install-Id'), 'install-1');
    expect(request.headers.value('Authorization'), isNull);
    expect(request.body, {'expectedPrice': 60});
  });

  test('a code this version does not know keeps its text', () async {
    server.error('GET /api/v1/app-config', 409, 'BRAND_NEW_CODE');
    await expectLater(
      api.catalog.getAppConfig(),
      throwsA(
        isA<ApiException>()
            .having((e) => e.code, 'code', ApiErrorCode.unknown)
            .having((e) => e.wireCode, 'wire code', 'BRAND_NEW_CODE'),
      ),
    );
  });

  test('an error page of a proxy is understood by its status', () async {
    server.on('GET /api/v1/app-config', (_, response) {
      response
        ..statusCode = 503
        ..headers.set('Retry-After', '30')
        ..write('<html>Bad gateway</html>');
    });
    await expectLater(
      api.catalog.getAppConfig(),
      throwsA(
        isA<ApiException>()
            .having((e) => e.code, 'code', ApiErrorCode.serviceUnavailable)
            .having((e) => e.retryAfter, 'retry after', const Duration(seconds: 30))
            .having((e) => e.isTemporary, 'temporary', isTrue),
      ),
    );
  });

  test('an answer that breaks the contract names the field', () async {
    server.json('GET /api/v1/app-config', (_) => {'freeEpisodeCount': 'five'});
    await expectLater(
      api.catalog.getAppConfig(),
      throwsA(
        isA<ApiException>()
            .having((e) => e.code, 'code', ApiErrorCode.invalidResponse)
            .having((e) => '${e.cause}', 'cause', contains('freeEpisodeCount')),
      ),
    );
  });

  test('field errors are available by path', () async {
    server.error(
      'PATCH /api/v1/me/preferences',
      422,
      'VALIDATION_FAILED',
      details: [
        {'path': 'uiLocale', 'code': 'invalid_value', 'message': 'x'},
      ],
    );
    try {
      await api.users.updatePreferences(body: const UpdatePreferencesRequest(uiLocale: 'xx'));
      fail('must throw');
    } on ApiException catch (e) {
      expect(e.fieldCodes, {'uiLocale': 'invalid_value'});
    }
  });

  test('no server: a connection problem', () async {
    await server.close();
    await expectLater(api.catalog.getAppConfig(), _fails(ApiErrorCode.networkError));
  });

  test('a server that does not answer: a timeout, and the connection is freed', () async {
    client.close();
    client = connect(timeout: const Duration(milliseconds: 200));
    final release = Completer<void>();
    server.on('GET /api/v1/app-config', (_, _) => release.future);
    await expectLater(Api(client).catalog.getAppConfig(), _fails(ApiErrorCode.timeout));
    release.complete();
  });

  test('a cancelled call ends at once and is not an error', () async {
    final release = Completer<void>();
    server.on('GET /api/v1/app-config', (_, _) => release.future);
    final cancel = CancelSignal();
    final call = api.catalog.getAppConfig(cancel: cancel);
    Timer(const Duration(milliseconds: 50), cancel.cancel);
    await expectLater(call, throwsA(isA<CancelledException>()));
    release.complete();
  });

  test('an answer without a body is fine where none is expected', () async {
    server.on('POST /api/v1/auth/logout', (_, response) => response.statusCode = 204);
    await api.auth.logout();
  });

  test('decoding a body that is not an object fails with the contract error', () async {
    server.json('GET /api/v1/app-config', (_) => [1]);
    await expectLater(api.catalog.getAppConfig(), _fails(ApiErrorCode.invalidResponse));
    expect(() => asMap([1]), throwsA(isA<JsonDecodeException>()));
  });
}
