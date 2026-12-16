import 'dart:collection';
import 'dart:developer' as developer;

import 'package:flutter/foundation.dart';

import '../api/api_exception.dart';

/// Receives every error nobody handled. The crash service (Sentry) is awaiting configuration; until it has a DSN, reports
/// stay on the device.
abstract interface class ErrorSink {
  void add(ErrorReport report);
}

final class ErrorReport {
  ErrorReport(this.error, this.stack, {required this.context, required this.fatal}) : at = DateTime.now();

  final Object error;
  final StackTrace stack;

  /// Where it happened, for example `player.load`.
  final String context;

  /// The person lost something: a screen or the start of the app.
  final bool fatal;
  final DateTime at;
}

final class ErrorReporter {
  ErrorReporter([this._sinks = const []]);

  final List<ErrorSink> _sinks;
  final ListQueue<ErrorReport> _recent = ListQueue();

  /// The last 20 reports, newest last.
  List<ErrorReport> get recent => List.unmodifiable(_recent);

  void report(Object error, StackTrace stack, {required String context, bool fatal = false}) {
    if (error is CancelledException) return;
    final report = ErrorReport(error, stack, context: context, fatal: fatal);
    if (_recent.length == 20) _recent.removeFirst();
    _recent.add(report);
    if (kDebugMode) {
      developer.log('$error', name: 'error.$context', error: error, stackTrace: stack, level: 1000);
      debugPrint('[$context] $error');
    }
    for (final sink in _sinks) {
      try {
        sink.add(report);
      } on Object {
        // A broken sink must not cause the next error.
      }
    }
  }
}
