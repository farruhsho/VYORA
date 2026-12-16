import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../theme/app_theme.dart';
import '../ui/app_navigation.dart';
import 'app_pages.dart';

/// Told when the person presses the tab that is already open: scroll to the top, reload the feed.
final class AreaReselect extends ChangeNotifier {
  void _happened() => notifyListeners();

  static final Map<AppArea, AreaReselect> _all = {for (final area in AppArea.values) area: AreaReselect()};

  static AreaReselect of(AppArea area) => _all[area]!;
}

/// Tab bar or rail with one page stack per area (NAVIGATION 3 and 6).
StatefulShellRoute appShellRoute(AppPages pages) {
  final areas = AppArea.values.where(pages.areas.containsKey).toList();
  return StatefulShellRoute.indexedStack(
    builder: (context, state, shell) => AppShell(areas: areas, shell: shell),
    branches: [for (final area in areas) StatefulShellBranch(routes: pages.areas[area]!)],
  );
}

class AppShell extends StatelessWidget {
  const AppShell({required this.areas, required this.shell, super.key});

  final List<AppArea> areas;
  final StatefulNavigationShell shell;

  void _select(BuildContext context, int index) {
    if (index != shell.currentIndex) return shell.goBranch(index);
    final area = areas[index];
    if (GoRouterState.of(context).uri.path == area.root) return AreaReselect.of(area)._happened();
    shell.goBranch(index, initialLocation: true);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final destinations = [for (final area in areas) AppDestination(icon: area.icon, label: area.label(l10n))];
    final isWide = context.isWide;
    final showsBar = areas.length > 1;
    final isAtRoot = GoRouterState.of(context).uri.path == areas[shell.currentIndex].root;
    return PopScope(
      // Android back: pages of an area close first, then the first area opens, then the app closes.
      canPop: shell.currentIndex == 0 || !isAtRoot,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) shell.goBranch(0);
      },
      child: Scaffold(
        backgroundColor: context.tokens.bgBase,
        body: isWide && showsBar
            ? Row(
                children: [
                  AppNavRail(
                    destinations: destinations,
                    currentIndex: shell.currentIndex,
                    onSelected: (index) => _select(context, index),
                  ),
                  Expanded(child: shell),
                ],
              )
            : shell,
        bottomNavigationBar: isWide || !showsBar
            ? null
            : AppBottomTabBar(
                destinations: destinations,
                currentIndex: shell.currentIndex,
                onSelected: (index) => _select(context, index),
              ),
      ),
    );
  }
}
