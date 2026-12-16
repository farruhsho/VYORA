import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../../generated/contract.g.dart';
import 'api_exception.dart';
import 'api_route.dart';
import 'json.dart';

/// What authenticates a call. Both can be set: after a sign-in the guest token still names the data that can be merged.
typedef ApiTokens = ({String? access, String? guest});

abstract interface class ApiCredentials {
  Future<ApiTokens> tokens();

  /// Called when the server refused [used]. Returns true when the call can be repeated with new tokens. Throws an
  /// [ApiException] when the server could not be reached, so that the person is not signed out by a bad connection.
  Future<bool> renew(ApiTokens used);
}

/// Talks to the API: prefix, headers, JSON, error envelope, one silent renewal of the session.
final class ApiClient implements ApiCaller {
  ApiClient({
    required this.baseUrl,
    required this.credentials,
    required this.headers,
    http.Client? httpClient,
    this.timeout = const Duration(seconds: 30),
    this.onFailure,
    this.onCall,
  }) : _http = httpClient ?? http.Client();

  /// Origin without the prefix, for example `https://api.example.com`.
  final Uri baseUrl;
  final ApiCredentials credentials;

  /// Platform, app version, install id, language.
  final Future<Map<String, String>> Function() headers;
  final Duration timeout;

  /// Sees every answer with an error code, for what concerns the whole app: update required, region not served.
  final void Function(ApiException error)? onFailure;

  /// For a log line in development. Never receives tokens or bodies.
  final void Function(String routeId, int status, Duration took)? onCall;
  final http.Client _http;

  /// These start or renew a session, so they carry no access token and never wait for a renewal.
  static const _sessionRoutes = {'auth.refresh', 'auth.createGuestSession'};

  void close() => _http.close();

  @override
  Future<T> call<T>(
    ApiRoute route, {
    required Decoder<T> decode,
    Map<String, String> params = const {},
    JsonMap query = const {},
    JsonMap? body,
    Uint8List? bytes,
    String? contentType,
    String? idempotencyKey,
    CancelSignal? cancel,
  }) async {
    assert(route.idempotent == (idempotencyKey != null), '${route.id}: wrong use of idempotencyKey');
    final url = buildUrl(route, params: params, query: query);

    Future<T> attempt(ApiTokens tokens) async {
      final abort = Completer<void>();
      unawaited(cancel?.whenCancelled.then((_) => abort.isCompleted ? null : abort.complete()));
      final request = http.AbortableRequest(route.method, url, abortTrigger: abort.future);
      request.headers.addAll({
        'Accept': 'application/json',
        ...await headers(),
        if (tokens.access case final token? when !_sessionRoutes.contains(route.id))
          'Authorization': 'Bearer $token',
        ApiHeaders.guestToken: ?tokens.guest,
        ApiHeaders.idempotencyKey: ?idempotencyKey,
      });
      if (bytes != null) {
        request.headers['Content-Type'] = contentType ?? 'application/octet-stream';
        request.bodyBytes = bytes;
      } else if (body != null) {
        request.headers['Content-Type'] = 'application/json';
        request.bodyBytes = utf8.encode(jsonEncode(body));
      }
      return _send(route, request, decode, cancel, abort);
    }

    final tokens = await credentials.tokens();
    try {
      return await attempt(tokens);
    } on ApiException catch (e) {
      final refused = e.code == ApiErrorCode.unauthorized || e.code == ApiErrorCode.tokenExpired;
      if (!refused || _sessionRoutes.contains(route.id) || !await credentials.renew(tokens)) rethrow;
      return attempt(await credentials.tokens());
    }
  }

  Uri buildUrl(ApiRoute route, {Map<String, String> params = const {}, JsonMap query = const {}}) {
    final path = route.path.replaceAllMapped(RegExp(r':([A-Za-z0-9_]+)'), (match) {
      final value = params[match[1]];
      if (value == null || value.isEmpty) {
        throw ArgumentError('${route.id}: missing path parameter ${match[1]}');
      }
      return Uri.encodeComponent(value);
    });
    final search = [
      for (final MapEntry(:key, :value) in query.entries)
        if (value != null && !(value is List<Object?> && value.isEmpty))
          '${Uri.encodeQueryComponent(key)}='
              '${Uri.encodeQueryComponent(value is List<Object?> ? value.join(',') : '$value')}',
    ].join('&');
    final origin = baseUrl.toString().replaceFirst(RegExp(r'/+$'), '');
    return Uri.parse('$origin$apiPrefix$path${search.isEmpty ? '' : '?$search'}');
  }

  Future<T> _send<T>(
    ApiRoute route,
    http.BaseRequest request,
    Decoder<T> decode,
    CancelSignal? cancel,
    Completer<void> abort,
  ) async {
    final clock = Stopwatch()..start();
    final http.Response response;
    try {
      if (cancel?.isCancelled ?? false) throw const CancelledException();
      response = await _http.send(request).then(http.Response.fromStream).timeout(timeout);
    } on Exception catch (e) {
      if (cancel?.isCancelled ?? false) throw const CancelledException();
      if (!abort.isCompleted) abort.complete(); // frees the connection after a timeout
      final code = e is TimeoutException ? ApiErrorCode.timeout : ApiErrorCode.networkError;
      onCall?.call(route.id, 0, clock.elapsed);
      throw ApiException(code: code, routeId: route.id, cause: e);
    }
    onCall?.call(route.id, response.statusCode, clock.elapsed);
    final requestId = response.headers[ApiHeaders.requestId.toLowerCase()];
    if (response.statusCode >= 400) {
      final error = _toException(route, response, requestId);
      onFailure?.call(error);
      throw error;
    }

    try {
      final text = utf8.decode(response.bodyBytes);
      return decode(text.isEmpty ? null : jsonDecode(text));
    } on Exception catch (e) {
      // FormatException from the parser, JsonDecodeException from a model.
      throw ApiException(
        code: ApiErrorCode.invalidResponse,
        routeId: route.id,
        status: response.statusCode,
        requestId: requestId,
        cause: e,
      );
    }
  }

  static ApiException _toException(ApiRoute route, http.Response response, String? requestId) {
    JsonMap error = const {};
    try {
      if (jsonDecode(utf8.decode(response.bodyBytes)) case {'error': final JsonMap found}) error = found;
    } on FormatException {
      // A proxy or CDN answered with HTML or plain text: the status decides.
    }
    final details = error['details'];
    final seconds = switch (details) {
      {'retryAfterSeconds': final int value} => value,
      _ => int.tryParse(response.headers[ApiHeaders.retryAfter.toLowerCase()] ?? ''),
    };
    final wire = error['code'];
    return ApiException(
      code: wire is String ? ApiErrorCode.parse(wire) : ApiErrorCode.forStatus(response.statusCode),
      wireCode: wire is String ? wire : null,
      routeId: route.id,
      status: response.statusCode,
      message: switch (error['message']) {
        final String message => message,
        _ => 'HTTP ${response.statusCode}',
      },
      details: details,
      requestId: switch (error['requestId']) {
        final String id => id,
        _ => requestId,
      },
      retryAfter: seconds == null ? null : Duration(seconds: seconds),
    );
  }
}
