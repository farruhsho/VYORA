import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/language/language_controller.dart';
import '../core/session/session_manager.dart';
import 'providers.dart';

/// Work without a screen: opens the session, watches the connection, sends what waited offline.
class AppServices extends ConsumerStatefulWidget {
  const AppServices({required this.child, super.key});

  final Widget child;

  @override
  ConsumerState<AppServices> createState() => _AppServicesState();
}

class _AppServicesState extends ConsumerState<AppServices> {
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onResume: _catchUp, onHide: _flush);
    ref.listenManual(languageSettingsProvider, (_, _) {}); // keeps it listening
    ref.listenManual(onlineProvider, (_, isOnline) => isOnline ? _catchUp() : null);
    ref.listenManual(sessionProvider, (_, session) => session.ownerKey == null ? null : _flush());
    unawaited(ref.read(sessionManagerProvider).start());
    unawaited(_watchConnection());
  }

  Future<void> _watchConnection() async {
    try {
      await ref.read(connectivityProvider).start();
    } on Exception catch (e, stack) {
      // Without this information the app behaves as if it were online.
      ref.read(errorReporterProvider).report(e, stack, context: 'connectivity');
    }
  }

  void _catchUp() {
    switch (ref.read(sessionProvider)) {
      case SessionUnavailable():
        unawaited(ref.read(sessionManagerProvider).start());
      case SessionGuest(isSignInUnreadable: true):
        unawaited(ref.read(sessionManagerProvider).readAgain());
      case _:
    }
    _flush();
  }

  void _flush() => unawaited(ref.read(progressQueueProvider).flush());

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
