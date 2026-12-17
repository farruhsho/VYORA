import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/language/app_language.dart';
import '../core/language/language_controller.dart';
import '../features/settings/playback_preferences.dart';
import '../generated/brand.g.dart';
import '../l10n/generated/app_localizations.dart';
import '../router/app_router.dart';
import '../theme/app_theme.dart';
import '../ui/app_feedback.dart';
import 'app_services.dart';

class App extends ConsumerWidget {
  const App({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final language = ref.watch(languageProvider);
    final reduceMotion = ref.watch(reduceMotionProvider);
    return AppServices(
      child: MaterialApp.router(
        title: Brand.name,
        debugShowCheckedModeBanner: false,
        routerConfig: ref.watch(routerProvider),
        locale: language.locale,
        supportedLocales: [for (final language in AppLanguage.values) language.locale],
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        theme: buildAppTheme(language: language.locale.languageCode, desktop: false),
        builder: (context, child) {
          final frame = AppFrame(
            language: language,
            child: AppToasts(child: child!),
          );
          // The setting of the app adds to that of the system; every animation of the kit asks MediaQuery.
          if (!reduceMotion) return frame;
          return MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: frame);
        },
      ),
    );
  }
}

/// Larger type on wide screens, as on the web.
class AppFrame extends StatelessWidget {
  const AppFrame({required this.language, required this.child, super.key});

  final AppLanguage language;
  final Widget child;

  @override
  Widget build(BuildContext context) => context.isWide
      ? Theme(
          data: buildAppTheme(language: language.locale.languageCode, desktop: true),
          child: child,
        )
      : child;
}
