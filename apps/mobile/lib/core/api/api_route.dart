import 'dart:async';
import 'dart:typed_data';

import 'json.dart';

enum RouteAuth { public, guest, user }

/// One route of the contract, as data.
final class ApiRoute {
  const ApiRoute(this.id, this.method, this.path, this.auth, {this.idempotent = false});

  final String id;
  final String method;

  /// Relative to the API prefix, with `:name` parameters.
  final String path;
  final RouteAuth auth;
  final bool idempotent;
}

/// What the generated API classes need. Implemented by `ApiClient`; tests may replace it.
abstract interface class ApiCaller {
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
  });
}

/// Stops a call whose result is no longer wanted, for example when its screen closes.
final class CancelSignal {
  final Completer<void> _completer = Completer<void>();

  bool get isCancelled => _completer.isCompleted;
  Future<void> get whenCancelled => _completer.future;

  void cancel() {
    if (!_completer.isCompleted) _completer.complete();
  }
}
