import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

import '../features/language/language_screen.dart';
import '../l10n/generated/app_localizations.dart';
import '../ui/app_icons.dart';

/// Paths of the app (NAVIGATION 6). They equal the web paths without the language part.
abstract final class AppPaths {
  static const language = '/settings/language';

  static const auth = '/auth';
  static const acceptTerms = '/legal/accept';
  static const accountSuspended = '/account-suspended';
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
    standalone: [GoRoute(path: AppPaths.language, builder: (_, _) => const LanguageScreen())],
  );

  /// Where the app opens.
  String get start => areas.isEmpty ? AppPaths.language : AppArea.values.firstWhere(areas.containsKey).root;
}
