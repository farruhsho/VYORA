import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:app_mobile/core/api/json.dart';

typedef StubRequest = ({String method, Uri uri, HttpHeaders headers, Object? body});

/// A real HTTP server on this machine that answers like the API, so that the tests cover the real client.
final class StubServer {
  StubServer._(this._server) {
    _server.listen(_handle);
  }

  static Future<StubServer> start() async =>
      StubServer._(await HttpServer.bind(InternetAddress.loopbackIPv4, 0));

  final HttpServer _server;
  final requests = <StubRequest>[];
  final _routes = <String, FutureOr<void> Function(StubRequest request, HttpResponse response)>{};

  Uri get url => Uri.parse('http://127.0.0.1:${_server.port}');

  void on(String route, FutureOr<void> Function(StubRequest request, HttpResponse response) answer) =>
      _routes[route] = answer;

  void json(String route, Object? Function(StubRequest request) body, {int status = 200}) =>
      on(route, (request, response) => sendJson(response, body(request), status: status));

  void error(String route, int status, String code, {Object? details}) =>
      on(route, (_, response) => sendError(response, status, code, details: details));

  static void sendJson(HttpResponse response, Object? body, {int status = 200}) {
    response
      ..statusCode = status
      ..headers.contentType = ContentType.json
      ..write(jsonEncode(body));
  }

  static void sendError(HttpResponse response, int status, String code, {Object? details}) =>
      sendJson(response, {
        'error': {'code': code, 'message': 'stub', 'details': ?details, 'requestId': 'req-1'},
      }, status: status);

  int count(String route) =>
      requests.where((request) => '${request.method} ${request.uri.path}' == route).length;

  Future<void> _handle(HttpRequest raw) async {
    final text = await utf8.decodeStream(raw);
    final StubRequest request = (
      method: raw.method,
      uri: raw.uri,
      headers: raw.headers,
      body: text.isEmpty ? null : jsonDecode(text),
    );
    requests.add(request);
    final answer = _routes['${raw.method} ${raw.uri.path}'];
    try {
      if (answer == null) {
        sendError(raw.response, 404, 'NOT_FOUND');
      } else {
        await answer(request, raw.response);
      }
      await raw.response.close();
    } on Exception {
      // The client went away, as some tests want it to.
    }
  }

  Future<void> close() => _server.close(force: true);
}

JsonMap guestSession({String id = 'guest-1', String? token = 'guest-token-1'}) => {
  'id': id,
  'token': token,
  'uiLocale': 'en-US',
  'contentLanguages': ['en-US'],
  'countryCode': 'KG',
  'maxRating': 'AGE_12',
  'cmpRequired': false,
  'expiresAt': DateTime.now().toUtc().add(const Duration(days: 30)).toIso8601String(),
};

JsonMap accountSession({String access = 'access-1', String refresh = 'refresh-1'}) => {
  'userId': 'user-1',
  'sessionId': 'session-1',
  'accessTokenExpiresAt': DateTime.now().toUtc().add(const Duration(minutes: 15)).toIso8601String(),
  'tokens': {
    'accessToken': access,
    'refreshToken': refresh,
    'refreshTokenExpiresAt': DateTime.now().toUtc().add(const Duration(days: 30)).toIso8601String(),
  },
};

JsonMap preferences(String uiLocale) => {
  'uiLocale': uiLocale,
  'contentLanguages': [uiLocale],
  'subtitlesEnabled': true,
  'subtitleLanguage': null,
  'autoplayEnabled': true,
  'dataSaverEnabled': false,
  'autoUnlockEnabled': false,
  'personalizedFeed': true,
  'reduceMotion': false,
  'timeZone': null,
};
