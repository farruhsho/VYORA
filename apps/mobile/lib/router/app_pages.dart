import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../features/auth/auth_screens.dart';
import '../features/auth/restore_account_screen.dart';
import '../features/discover/discover_screen.dart';
import '../features/discover/search_screen.dart';
import '../features/discover/series_list_screen.dart';
import '../features/feed/feed_screen.dart';
import '../features/language/language_screen.dart';
import '../features/legal/legal_screens.dart';
import '../features/my_list/my_list_screen.dart';
import '../features/premium/premium_screen.dart';
import '../features/profile/profile_screen.dart';
import '../features/series/episodes_screen.dart';
import '../features/series/series_screen.dart';
import '../features/settings/settings_screens.dart';
import '../features/wallet/wallet_screen.dart';
import '../features/watch/watch_screen.dart';
import '../l10n/generated/app_localizations.dart';
import '../ui/app_icons.dart';

/// Paths of the app (NAVIGATION 6). They equal the web paths without the language part.
abstract final class AppPaths {
  static const language = '/settings/language';

  static const auth = '/auth';
  static const acceptTerms = '/legal/accept';
  static const accountSuspended = '/account-suspended';
  static const accountRestore = '/account-restore';
  static const updateRequired = '/update-required';
  static const regionUnavailable = '/unavailable';
  static const gallery = '/dev/kit';
}

/// The five areas of the tab bar (NAVIGATION 3), in this order.
enum AppArea {
  feed('/feed', AppIcons.forYou),
  discover('/discover', AppIcons.discover),
  rewards('/rewards', AppIcons.rewards),
  myList('/my-list', AppIcons.bookmark),
  profile('/profile', AppIcons.profile);

  const AppArea(this.root, this.icon);

  final String root;
  final AppIcon icon;

  String label(AppLocalizations l10n) => switch (this) {
    feed => l10n.tabForYou,
    discover => l10n.tabDiscover,
    rewards => l10n.tabRewards,
    myList => l10n.tabMyList,
    profile => l10n.tabProfile,
  };
}

/// The screens that exist. A feature adds its routes here when its screen works with the API, not before: an area without a
/// start page has no tab, and a link to a missing page opens "This page isn't available".
@immutable
final class AppPages {
  const AppPages({this.areas = const {}, this.standalone = const []});

  /// Routes inside an area; they keep the tab bar. The first one is the start page at [AppArea.root].
  final Map<AppArea, List<RouteBase>> areas;

  /// Pages above the tab bar: series, player, sign-in.
  final List<RouteBase> standalone;

  static final AppPages current = AppPages(
    areas: {
      AppArea.feed: [
        GoRoute(
          path: '/feed',
          builder: (_, state) => FeedScreen(mode: state.uri.queryParameters['mode']),
        ),
      ],
      AppArea.discover: [
        GoRoute(
          path: '/discover',
          builder: (_, _) => const DiscoverScreen(),
          routes: [
            for (final path in ['trending', 'explore', 'genre/:slug', 'collection/:slug', 'language/:code'])
              GoRoute(
                path: path,
                builder: (_, state) => SeriesListScreen(source: SeriesSource.of(state)),
              ),
          ],
        ),
      ],
      // The tabs of My List are one page: switching tabs changes the address, not the stack, so there is no back arrow.
      AppArea.myList: [
        GoRoute(
          path: '/my-list',
          pageBuilder: (_, _) => const NoTransitionPage(key: ValueKey('my-list'), child: MyListScreen()),
        ),
        GoRoute(
          path: '/my-list/:tab',
          redirect: (_, state) =>
              MyListTab.values.any((tab) => tab.segment == state.pathParameters['tab']) ? null : '/my-list',
          pageBuilder: (_, state) => NoTransitionPage(
            key: const ValueKey('my-list'),
            child: MyListScreen(tab: MyListTab.of(state.pathParameters['tab'])),
          ),
        ),
      ],
      AppArea.profile: [GoRoute(path: '/profile', builder: (_, _) => const ProfileScreen())],
    },
    standalone: [
      GoRoute(
        path: '/search',
        builder: (_, state) => SearchScreen(query: state.uri.queryParameters['q']),
      ),
      GoRoute(
        path: '/series/:slug',
        builder: (_, state) => SeriesScreen(slug: state.pathParameters['slug']!),
        routes: [
          GoRoute(
            path: 'episodes',
            builder: (_, state) => EpisodesScreen(slug: state.pathParameters['slug']!),
          ),
          GoRoute(
            path: 'ep/:number',
            redirect: (_, state) =>
                int.tryParse(state.pathParameters['number']!) == null ? '/not-found' : null,
            // The player follows the episode on the screen with `replace`, which keeps the key of the page, so the player
            // stays. Every push gets its own key: a player opened from a series page over another player is a page of its own.
            builder: (_, state) => WatchScreen(
              slug: state.pathParameters['slug']!,
              number: int.parse(state.pathParameters['number']!),
            ),
          ),
        ],
      ),
      GoRoute(path: '/settings', redirect: (_, _) => '/profile'),
      GoRoute(path: AppPaths.language, builder: (_, _) => const LanguageScreen()),
      GoRoute(path: '/settings/playback', builder: (_, _) => const PlaybackSettingsScreen()),
      GoRoute(path: '/settings/privacy', builder: (_, _) => const PrivacySettingsScreen()),
      GoRoute(path: '/settings/account', builder: (_, _) => const AccountSettingsScreen()),
      GoRoute(path: '/settings/delete-account', builder: (_, _) => const DeleteAccountScreen()),
      GoRoute(
        path: '/wallet',
        builder: (_, _) => const WalletScreen(),
        routes: [GoRoute(path: 'history', builder: (_, _) => const WalletHistoryScreen())],
      ),
      GoRoute(path: '/premium', builder: (_, _) => const PremiumScreen()),
      GoRoute(
        path: AppPaths.auth,
        builder: (_, state) => AuthEntryScreen(
          from: state.uri.queryParameters['from'],
          reason: state.uri.queryParameters['reason'],
        ),
      ),
      GoRoute(
        path: '/login',
        builder: (_, state) => LoginScreen(next: state.uri.queryParameters['next']),
      ),
      GoRoute(
        path: '/register',
        builder: (_, state) => RegisterScreen(from: state.uri.queryParameters['from']),
      ),
      GoRoute(path: '/forgot-password', builder: (_, _) => const ForgotPasswordScreen()),
      GoRoute(
        path: '/reset-password',
        builder: (_, state) => ResetPasswordScreen(token: state.uri.queryParameters['token']),
      ),
      GoRoute(
        path: '/merge',
        builder: (_, state) => MergeScreen(next: state.uri.queryParameters['next']),
      ),
      GoRoute(
        path: AppPaths.acceptTerms,
        builder: (_, state) => AcceptTermsScreen(next: state.uri.queryParameters['next']),
      ),
      GoRoute(
        path: '/legal/:doc',
        redirect: (_, state) => legalParam(state.pathParameters['doc']) == null ? '/not-found' : null,
        builder: (_, state) => LegalScreen(document: legalParam(state.pathParameters['doc'])!),
      ),
      GoRoute(path: AppPaths.accountSuspended, builder: (_, _) => const AccountSuspendedScreen()),
      GoRoute(
        path: AppPaths.accountRestore,
        builder: (_, state) => RestoreAccountScreen(next: state.uri.queryParameters['next']),
      ),
    ],
  );

  /// Where the app opens.
  String get start => areas.isEmpty ? AppPaths.language : AppArea.values.firstWhere(areas.containsKey).root;
}
