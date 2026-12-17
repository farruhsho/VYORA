import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../app/providers.dart';
import '../core/session/session_manager.dart';
import '../dev/gallery.dart';
import '../features/system/system_screens.dart';
import 'app_pages.dart';
import 'app_shell.dart';
import 'deep_links.dart';
import 'route_guard.dart';

/// Replaced in tests to try areas that have no screens yet.
final appPagesProvider = Provider<AppPages>((_) => AppPages.current);

final routerProvider = Provider<GoRouter>((ref) {
  final pages = ref.watch(appPagesProvider);
  final refresh = _Refresh();
  ref.listen(sessionProvider, (_, _) => refresh.now());
  ref.listen(appGateProvider, (_, _) => refresh.now());
  final rootNavigator = GlobalKey<NavigatorState>(debugLabel: 'root');

  late final GoRouter router;
  bool exists(String location) => !router.configuration.findMatch(Uri.parse(location)).isError;

  router = GoRouter(
    navigatorKey: rootNavigator,
    initialLocation: pages.start,
    refreshListenable: refresh,
    redirect: (context, state) {
      if (state.uri.path == '/') return pages.start;
      // An address without a screen shows "not available"; asking for a sign-in first would lead nowhere.
      if (!exists(state.uri.toString())) return null;
      final target = guardRoute(
        state.uri,
        gate: ref.read(appGateProvider),
        hasAccount: ref.read(sessionProvider) is SessionAccount,
      );
      // A guard cannot send anybody to a page that has no screen yet; the server refuses the action anyway.
      return target != null && exists(target) ? target : null;
    },
    // Addresses that no page has: also links with a language or a short code in front.
    onException: (context, state, router) {
      final link = resolveDeepLink(state.uri);
      if (link is DeepLinkWeb && state.uri.hasAuthority) {
        // Inside the app: the system would hand an own address straight back to the app.
        unawaited(launchUrl(link.uri, mode: LaunchMode.inAppBrowserView));
        return router.go(pages.start);
      }
      final target = link is DeepLinkPage ? link.location : null;
      final isNew = target != null && target != state.uri.toString();
      router.go(isNew ? target : '/not-found');
    },
    routes: [
      if (pages.areas.isNotEmpty) appShellRoute(pages),
      ...pages.standalone,
      GoRoute(path: AppPaths.updateRequired, builder: (_, _) => const UpdateRequiredScreen()),
      GoRoute(path: AppPaths.regionUnavailable, builder: (_, _) => const RegionUnavailableScreen()),
      GoRoute(
        path: '/not-found',
        builder: (_, _) => NotFoundScreen(onStart: (context) => context.go(pages.start)),
      ),
      if (ref.watch(environmentProvider).isDev)
        GoRoute(
          path: AppPaths.gallery,
          builder: (_, state) => GalleryScreen(section: state.uri.queryParameters['section']),
        ),
    ],
  );
  ref.onDispose(router.dispose);
  ref.onDispose(refresh.dispose);
  return router;
});

final class _Refresh extends ChangeNotifier {
  void now() => notifyListeners();
}
