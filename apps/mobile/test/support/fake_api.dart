import 'dart:async';

import 'package:app_mobile/core/api/api_exception.dart';
import 'package:app_mobile/core/api/api_route.dart';
import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/generated/contract.g.dart';

typedef FakeCall = ({String route, Map<String, String> params, JsonMap? body});

/// Answers by route id, without a network, for tests with a fake clock.
final class FakeApi implements ApiCaller {
  final calls = <FakeCall>[];
  final _answers = <String, FutureOr<Object?> Function(FakeCall call)>{};
  final _failures = <String, ApiErrorCode>{};

  void on(String route, FutureOr<Object?> Function(FakeCall call) answer) => _answers[route] = answer;
  void fail(String route, ApiErrorCode code) => _failures[route] = code;
  void heal(String route) => _failures.remove(route);

  List<FakeCall> callsTo(String route) => [...calls.where((call) => call.route == route)];

  @override
  Future<T> call<T>(
    ApiRoute route, {
    required Decoder<T> decode,
    Map<String, String> params = const {},
    JsonMap query = const {},
    JsonMap? body,
    Object? bytes,
    String? contentType,
    String? idempotencyKey,
    CancelSignal? cancel,
  }) async {
    final FakeCall call = (route: route.id, params: params, body: body);
    calls.add(call);
    final failure = _failures[route.id];
    if (failure != null) {
      final status = switch (failure) {
        ApiErrorCode.networkError => 0,
        ApiErrorCode.streamLimit => 409,
        _ => 422,
      };
      throw ApiException(code: failure, routeId: route.id, status: status, details: const {'limit': 2});
    }
    return decode(await _answers[route.id]?.call(call));
  }
}

const offline = ApiErrorCode.networkError;
const refused = ApiErrorCode.validationFailed;
