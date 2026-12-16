import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/errors/error_reporter.dart';
import '../core/language/app_language.dart';
import '../features/system/system_screens.dart';
import '../l10n/generated/app_localizations.dart';
import '../theme/app_theme.dart';
import '../ui/app_icons.dart';
import 'app.dart';
import 'providers.dart';
import 'start_values.dart';

void startApp() {
  WidgetsFlutterBinding.ensureInitialized();
  final errors = ErrorReporter();
  catchUnhandledErrors(errors);
  LicenseRegistry.addLicense(_fontLicenses);
  runApp(AppStart(errors: errors, load: () => StartValues.load(errors)));
}

/// Nothing ends the app and nothing is lost silently: errors of widgets, of callbacks and of futures nobody waits for.
void catchUnhandledErrors(ErrorReporter errors) {
  FlutterError.onError = (details) {
    if (kDebugMode) FlutterError.presentError(details);
    if (!details.silent) {
      errors.report(
        details.exception,
        details.stack ?? StackTrace.current,
        context: details.context?.toDescription() ?? 'flutter',
        fatal: true,
      );
    }
  };
  PlatformDispatcher.instance.onError = (error, stack) {
    errors.report(error, stack, context: 'unhandled', fatal: true);
    return true;
  };
  // A widget that fails leaves a note in its place; the rest of the page goes on. Debug builds keep the red box.
  if (!kDebugMode) ErrorWidget.builder = (_) => const BrokenWidgetNote();
}

Stream<LicenseEntry> _fontLicenses() async* {
  for (final (font, file) in const [('Inter', 'Inter-OFL'), ('JetBrains Mono', 'JetBrainsMono-OFL')]) {
    yield LicenseEntryWithLineBreaks([font], await rootBundle.loadString('assets/fonts/$file.txt'));
  }
}

/// Reads what the app needs before its first page. A failure here shows a page with "Try again", not a white screen.
class AppStart extends StatefulWidget {
  const AppStart({required this.errors, required this.load, super.key});

  final ErrorReporter errors;
  final Future<StartValues> Function() load;

  @override
  State<AppStart> createState() => _AppStartState();
}

class _AppStartState extends State<AppStart> {
  StartValues? _values;
  Object? _error;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final values = await widget.load().timeout(const Duration(seconds: 10));
      if (mounted) setState(() => _values = values);
    } on Object catch (e, stack) {
      widget.errors.report(e, stack, context: 'start', fatal: true);
      if (mounted) setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_values case final values?) {
      return ProviderScope(
        overrides: [startValuesProvider.overrideWithValue(values)],
        // Screens offer "Try again"; nothing repeats requests behind the back of the person.
        retry: (_, _) => null,
        child: const App(),
      );
    }
    if (_error case final error?) {
      final language = AppLanguage.bestMatch(PlatformDispatcher.instance.locales);
      return MaterialApp(
        debugShowCheckedModeBanner: false,
        locale: language.locale,
        supportedLocales: AppLocalizations.supportedLocales,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        theme: buildAppTheme(language: language.locale.languageCode, desktop: false),
        home: StartFailedView(onRetry: () => unawaited(_load()), details: kReleaseMode ? null : '$error'),
      );
    }
    // Same colour as the launch screen of the system.
    return ColoredBox(color: AppTokens.dark.bgBase);
  }
}

/// Stands where a widget failed. It may appear anywhere, so it needs nothing from the widgets above it.
class BrokenWidgetNote extends StatelessWidget {
  const BrokenWidgetNote({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = Localizations.of<AppLocalizations>(context, AppLocalizations);
    const tokens = AppTokens.dark;
    return Directionality(
      textDirection: Directionality.maybeOf(context) ?? TextDirection.ltr,
      child: ColoredBox(
        color: tokens.surface1,
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.s2),
            child: l10n == null
                ? AppIconView(AppIcons.alert, color: tokens.textTertiary)
                : Text(
                    l10n.errorWidget,
                    textAlign: TextAlign.center,
                    style: AppTypeMobile.bodySm.copyWith(color: tokens.textTertiary),
                  ),
          ),
        ),
      ),
    );
  }
}
