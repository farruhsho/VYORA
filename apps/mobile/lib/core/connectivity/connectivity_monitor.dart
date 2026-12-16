import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';

import '../../generated/models.g.dart';

/// True while the device has a network. A network is no proof that the API answers, so nothing is refused because of this
/// value: it starts waiting work and shows the offline banner.
final class ConnectivityMonitor extends ValueNotifier<bool> {
  ConnectivityMonitor() : super(true);

  StreamSubscription<List<ConnectivityResult>>? _subscription;
  NetworkMode _networkMode = NetworkMode.unknown;

  /// Lets the server limit the bitrate on mobile networks.
  NetworkMode get networkMode => _networkMode;

  Future<void> start() async {
    final connectivity = Connectivity();
    _subscription = connectivity.onConnectivityChanged.listen(_update);
    _update(await connectivity.checkConnectivity());
  }

  void _update(List<ConnectivityResult> results) {
    _networkMode = results.contains(ConnectivityResult.wifi) || results.contains(ConnectivityResult.ethernet)
        ? NetworkMode.wifi
        : results.contains(ConnectivityResult.mobile)
        ? NetworkMode.cellular
        : NetworkMode.unknown;
    value = results.any((result) => result != ConnectivityResult.none);
  }

  @override
  void dispose() {
    unawaited(_subscription?.cancel());
    super.dispose();
  }
}
