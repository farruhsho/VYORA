import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api/api_client.dart';
import '../core/api/api_exception.dart';
import '../core/connectivity/connectivity_monitor.dart';
import '../core/errors/error_reporter.dart';
import '../core/language/language_controller.dart';
import '../core/progress/progress_queue.dart';
import '../core/session/install_id.dart';
import '../core/session/session_manager.dart';
import '../core/storage/key_value_store.dart';
import '../generated/api.g.dart';
import '../generated/contract.g.dart';
import '../generated/models.g.dart';
import 'environment.dart';
import 'start_values.dart';

/// Set by `startApp` and by tests.
final startValuesProvider = Provider<StartValues>(
  (_) => throw StateError('startValuesProvider must be overridden'),
);

final environmentProvider = Provider<Environment>((ref) => ref.watch(startValuesProvider).environment);
final errorReporterProvider = Provider<ErrorReporter>((ref) => ref.watch(startValuesProvider).errors);
final localStoreProvider = Provider<KeyValueStore>((ref) => ref.watch(startValuesProvider).localStore);

/// The session and the API client need each other, so they are made together. Providers only depend on this one, never the
/// other way round: language -> connection -> session -> everything else.
final _connectionProvider = Provider<({SessionManager session, Api api, Stream<ApiException> failures})>((
  ref,
) {
  final start = ref.watch(startValuesProvider);
  final install = InstallIdentity(secure: start.secureStore, local: start.localStore);
  final failures = StreamController<ApiException>.broadcast(sync: true);
  late final Api api;
  final session = SessionManager(
    secure: start.secureStore,
    install: install,
    errors: start.errors,
    auth: () => api.auth,
    uiLocale: () => ref.read(languageProvider).code,
  );
  final client = ApiClient(
    baseUrl: start.environment.apiBaseUrl,
    httpClient: start.httpClient,
    credentials: session,
    headers: () async => {
      ApiHeaders.clientPlatform: _clientPlatform,
      ApiHeaders.appVersion: start.appVersion,
      ApiHeaders.installId: await install.id,
      'Accept-Language': ref.read(languageProvider).code,
    },
    onFailure: failures.add,
    onCall: start.environment.isDev
        ? (route, status, took) => debugPrint('[api] $route $status ${took.inMilliseconds} ms')
        : null,
  );
  api = Api(client);
  ref.onDispose(() {
    client.close();
    session.dispose();
    unawaited(failures.close());
  });
  return (session: session, api: api, failures: failures.stream);
});

final sessionManagerProvider = Provider<SessionManager>((ref) => ref.watch(_connectionProvider).session);

/// `ref.read(apiProvider).catalog.getFeed()`
final apiProvider = Provider<Api>((ref) => ref.watch(_connectionProvider).api);

final sessionProvider = NotifierProvider<ValueMirror<SessionState>, SessionState>(
  () => ValueMirror((ref) => ref.watch(sessionManagerProvider)),
);

final connectivityProvider = Provider<ConnectivityMonitor>((ref) {
  final monitor = ConnectivityMonitor();
  ref.onDispose(monitor.dispose);
  return monitor;
});

final onlineProvider = NotifierProvider<ValueMirror<bool>, bool>(
  () => ValueMirror((ref) => ref.watch(connectivityProvider)),
);

final progressQueueProvider = Provider<ProgressQueue>((ref) {
  final queue = ProgressQueue(
    store: ref.watch(localStoreProvider),
    api: () => ref.read(apiProvider).playback,
    errors: ref.watch(errorReporterProvider),
    owner: () => ref.read(sessionProvider).ownerKey,
  );
  ref.onDispose(queue.dispose);
  return queue;
});

/// Languages, store links and switches set by the owner.
final appConfigProvider = FutureProvider<CatalogAppConfig>(
  (ref) => ref.watch(apiProvider).catalog.getAppConfig(),
  retry: (_, _) => null,
);

/// What the server said that concerns more than one screen.
enum AppGate {
  open,

  /// Nothing works with this version any more.
  updateRequired,
  regionNotServed,

  /// Until the account changes.
  accountSuspended,

  /// Before coins or money move.
  termsChanged,
}

final appGateProvider = NotifierProvider<AppGateController, AppGate>(AppGateController.new);

final class AppGateController extends Notifier<AppGate> {
  @override
  AppGate build() {
    final failures = ref.watch(_connectionProvider).failures.listen(_check);
    ref.onDispose(failures.cancel);
    ref.listen(sessionProvider, (old, next) {
      final isOtherPerson = old?.ownerKey != next.ownerKey;
      if (isOtherPerson && (state == AppGate.accountSuspended || state == AppGate.termsChanged)) {
        state = AppGate.open;
      }
    });
    return AppGate.open;
  }

  void _check(ApiException error) {
    final gate = switch (error.code) {
      ApiErrorCode.appUpdateRequired => AppGate.updateRequired,
      ApiErrorCode.regionNotServed => AppGate.regionNotServed,
      ApiErrorCode.accountSuspended => AppGate.accountSuspended,
      ApiErrorCode.legalAcceptanceRequired => AppGate.termsChanged,
      _ => null,
    };
    if (gate != null) state = gate;
  }

  /// After the new terms were accepted.
  void open() => state = AppGate.open;
}

/// Makes the value of a [ValueListenable] a provider.
final class ValueMirror<T> extends Notifier<T> {
  ValueMirror(this._source);

  final ValueListenable<T> Function(Ref ref) _source;

  @override
  T build() {
    final source = _source(ref);
    void update() => state = source.value;
    source.addListener(update);
    ref.onDispose(() => source.removeListener(update));
    return source.value;
  }
}

/// Value of the header X-Client-Platform. The API hands tokens to apps only, never to a browser.
String get _clientPlatform => switch (defaultTargetPlatform) {
  _ when kIsWeb => 'WEB',
  TargetPlatform.iOS => 'IOS',
  _ => 'ANDROID',
};
