import 'package:flutter/material.dart';

import '../generated/app_tokens.g.dart';
import '../l10n/generated/app_localizations.dart';

export '../generated/app_tokens.g.dart' hide AppColors;

/// The type scale for one language and screen size. Use it through `context.text`.
@immutable
final class AppTextStyles extends ThemeExtension<AppTextStyles> {
  factory AppTextStyles({required String language, required bool desktop}) {
    TextStyle of(TextStyle mobile, TextStyle wide) =>
        AppTypography.forLanguage(desktop ? wide : mobile, language);
    // The display font is not bundled yet. The bundled one comes last, so that a title always has letters.
    TextStyle display(TextStyle mobile, TextStyle wide) {
      final style = of(mobile, wide);
      return style.copyWith(fontFamilyFallback: [...?style.fontFamilyFallback, AppFonts.sans]);
    }

    return AppTextStyles._(
      displayLg: display(AppTypeMobile.displayLg, AppTypeDesktop.displayLg),
      displayMd: display(AppTypeMobile.displayMd, AppTypeDesktop.displayMd),
      headlineLg: of(AppTypeMobile.headlineLg, AppTypeDesktop.headlineLg),
      headlineMd: of(AppTypeMobile.headlineMd, AppTypeDesktop.headlineMd),
      titleLg: of(AppTypeMobile.titleLg, AppTypeDesktop.titleLg),
      titleMd: of(AppTypeMobile.titleMd, AppTypeDesktop.titleMd),
      titleSm: of(AppTypeMobile.titleSm, AppTypeDesktop.titleSm),
      bodyLg: of(AppTypeMobile.bodyLg, AppTypeDesktop.bodyLg),
      bodyMd: of(AppTypeMobile.bodyMd, AppTypeDesktop.bodyMd),
      bodySm: of(AppTypeMobile.bodySm, AppTypeDesktop.bodySm),
      labelLg: of(AppTypeMobile.labelLg, AppTypeDesktop.labelLg),
      labelMd: of(AppTypeMobile.labelMd, AppTypeDesktop.labelMd),
      labelSm: of(AppTypeMobile.labelSm, AppTypeDesktop.labelSm),
      caption: of(AppTypeMobile.caption, AppTypeDesktop.caption),
      numericLg: of(AppTypeMobile.numericLg, AppTypeDesktop.numericLg),
      numericMd: of(AppTypeMobile.numericMd, AppTypeDesktop.numericMd),
      monoMd: desktop ? AppTypeDesktop.monoMd : AppTypeMobile.monoMd,
      subtitle: of(AppTypeMobile.subtitle, AppTypeDesktop.subtitle),
    );
  }

  const AppTextStyles._({
    required this.displayLg,
    required this.displayMd,
    required this.headlineLg,
    required this.headlineMd,
    required this.titleLg,
    required this.titleMd,
    required this.titleSm,
    required this.bodyLg,
    required this.bodyMd,
    required this.bodySm,
    required this.labelLg,
    required this.labelMd,
    required this.labelSm,
    required this.caption,
    required this.numericLg,
    required this.numericMd,
    required this.monoMd,
    required this.subtitle,
  });

  final TextStyle displayLg;
  final TextStyle displayMd;
  final TextStyle headlineLg;
  final TextStyle headlineMd;
  final TextStyle titleLg;
  final TextStyle titleMd;
  final TextStyle titleSm;
  final TextStyle bodyLg;
  final TextStyle bodyMd;
  final TextStyle bodySm;
  final TextStyle labelLg;
  final TextStyle labelMd;
  final TextStyle labelSm;
  final TextStyle caption;
  final TextStyle numericLg;
  final TextStyle numericMd;
  final TextStyle monoMd;
  final TextStyle subtitle;

  @override
  AppTextStyles copyWith() => this;

  @override
  AppTextStyles lerp(AppTextStyles? other, double t) => t < 0.5 ? this : other ?? this;
}

extension AppTextWeight on TextStyle {
  /// The bundled fonts are variable: without the axis the letters would be thickened artificially.
  TextStyle get semibold => copyWith(
    fontWeight: FontWeight.w600,
    fontVariations: [
      for (final variation in fontVariations ?? const <FontVariation>[])
        if (variation.axis != 'wght') variation,
      const FontVariation('wght', 600),
    ],
  );
}

extension AppThemeContext on BuildContext {
  AppTokens get tokens => AppTokens.of(this);
  AppTextStyles get text => Theme.of(this).extension<AppTextStyles>()!;
  AppLocalizations get l10n => AppLocalizations.of(this);

  /// From 840 px on: rail instead of tab bar, dialogs instead of sheets.
  bool get isWide => MediaQuery.sizeOf(this).width >= AppBreakpoints.md;
}

/// Viewer pages are dark in every case (BRAND 5); [AppTokens.light] exists for previews of the tokens.
ThemeData buildAppTheme({
  required String language,
  required bool desktop,
  AppTokens tokens = AppTokens.dark,
}) {
  final styles = AppTextStyles(language: language, desktop: desktop);
  TextStyle colored(TextStyle style) => style.copyWith(color: tokens.textPrimary);
  final isDark = identical(tokens, AppTokens.dark);
  return ThemeData(
    brightness: isDark ? Brightness.dark : Brightness.light,
    colorScheme: ColorScheme.fromSeed(
      seedColor: tokens.accentDefault,
      brightness: isDark ? Brightness.dark : Brightness.light,
      primary: tokens.accentDefault,
      onPrimary: tokens.textOnAccent,
      surface: tokens.bgBase,
      onSurface: tokens.textPrimary,
      error: tokens.statusDangerSolid,
      onError: tokens.statusDangerOnSolid,
    ),
    visualDensity: VisualDensity.standard,
    scaffoldBackgroundColor: tokens.bgBase,
    canvasColor: tokens.bgBase,
    // Our own pressed and hover colours are used everywhere instead of the ink splash.
    splashFactory: NoSplash.splashFactory,
    highlightColor: Colors.transparent,
    hoverColor: Colors.transparent,
    focusColor: Colors.transparent,
    textTheme: TextTheme(
      bodyLarge: colored(styles.bodyLg),
      bodyMedium: colored(styles.bodyMd),
      bodySmall: colored(styles.bodySm),
      titleLarge: colored(styles.titleLg),
      titleMedium: colored(styles.titleMd),
      titleSmall: colored(styles.titleSm),
      labelLarge: colored(styles.labelLg),
      labelMedium: colored(styles.labelMd),
      labelSmall: colored(styles.labelSm),
    ),
    textSelectionTheme: TextSelectionThemeData(
      cursorColor: tokens.accentDefault,
      selectionColor: tokens.accentDefault.withValues(alpha: 0.35),
      selectionHandleColor: tokens.accentDefault,
    ),
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.android: PredictiveBackPageTransitionsBuilder(),
        TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
      },
    ),
    extensions: [tokens, styles],
  );
}

/// Dark tokens inside, whatever surrounds it: everything that lies over video.
class MediaTheme extends StatelessWidget {
  const MediaTheme({required this.child, super.key});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    if (identical(theme.extension<AppTokens>(), AppTokens.dark)) return child;
    return Theme(
      data: theme.copyWith(
        brightness: Brightness.dark,
        extensions: [AppTokens.dark, theme.extension<AppTextStyles>()!],
      ),
      child: child,
    );
  }
}
