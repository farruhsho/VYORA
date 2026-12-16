import '../../generated/contract.g.dart';
import 'json.dart';

/// Every failed call ends in this exception. Branch on [code]; texts for people come from `l10n/error_texts.dart`.
final class ApiException implements Exception {
  ApiException({
    required this.code,
    required this.routeId,
    String? wireCode,
    this.status = 0,
    this.message = '',
    this.details,
    this.requestId,
    this.retryAfter,
    this.cause,
  }) : wireCode = wireCode ?? code.wire;

  final ApiErrorCode code;

  /// The code as the server sent it; differs from [code] when this build does not know it.
  final String wireCode;
  final String routeId;

  /// HTTP status, 0 when there was no response.
  final int status;

  /// English, for logs only.
  final String message;
  final Object? details;

  /// Shown to people as the support reference.
  final String? requestId;
  final Duration? retryAfter;
  final Object? cause;

  /// The server was not reached: keep what is on screen and offer a retry.
  bool get isConnectionProblem => code == ApiErrorCode.networkError || code == ApiErrorCode.timeout;

  /// Trying the same call again later can help.
  bool get isTemporary => isConnectionProblem || status >= 500 || status == 429;

  /// One value of [details], or null when it is missing or has another type: `detail<int>('currentPrice')`.
  T? detail<T extends Object>(String key) {
    final map = details;
    final value = map is JsonMap ? map[key] : null;
    return value is T ? value : null;
  }

  /// Field errors of VALIDATION_FAILED and UNKNOWN_FIELD, by dotted path.
  Map<String, String> get fieldCodes {
    final list = details;
    if (list is! List<Object?>) return const {};
    return {
      for (final item in list)
        if (item case {'path': final String path, 'code': final String code}) path: code,
    };
  }

  @override
  String toString() =>
      'ApiException($wireCode, $routeId, status $status${requestId == null ? '' : ', request $requestId'})'
      '${cause == null ? '' : ': $cause'}';
}

/// The caller used its `CancelSignal`. Not an error: ignore it.
final class CancelledException implements Exception {
  const CancelledException();
}
