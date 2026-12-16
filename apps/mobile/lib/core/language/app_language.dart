import 'dart:ui' show Locale;

import '../../generated/contract.g.dart';

/// An interface language. Languages are always shown by their own name and never by a flag (COMPONENTS 2.6).
enum AppLanguage {
  englishUs(LaunchLocale.enUs, Locale('en'), 'English (US)'),
  englishUk(LaunchLocale.enGb, Locale('en', 'GB'), 'English (UK)'),
  russian(LaunchLocale.ru, Locale('ru'), 'Русский'),
  kyrgyz(LaunchLocale.ky, Locale('ky'), 'Кыргызча'),
  uzbek(LaunchLocale.uzLatn, Locale('uz'), 'Oʻzbekcha'),
  kazakh(LaunchLocale.kk, Locale('kk'), 'Қазақша'),
  turkish(LaunchLocale.tr, Locale('tr'), 'Türkçe'),
  german(LaunchLocale.de, Locale('de'), 'Deutsch'),
  spanish(LaunchLocale.es, Locale('es'), 'Español'),
  french(LaunchLocale.fr, Locale('fr'), 'Français'),
  italian(LaunchLocale.it, Locale('it'), 'Italiano'),
  arabic(LaunchLocale.ar, Locale('ar'), 'العربية'),
  hindi(LaunchLocale.hi, Locale('hi'), 'हिन्दी'),
  chinese(LaunchLocale.zhHans, Locale('zh'), '简体中文'),
  japanese(LaunchLocale.ja, Locale('ja'), '日本語'),
  korean(LaunchLocale.ko, Locale('ko'), '한국어');

  const AppLanguage(this.launch, this.locale, this.nativeName);

  final LaunchLocale launch;
  final Locale locale;
  final String nativeName;

  /// Code used by the API, for example `zh-Hans`.
  String get code => launch.code;

  static AppLanguage? byCode(String? code) {
    for (final language in values) {
      if (language.code == code) return language;
    }
    return null;
  }

  /// First device language we support; US English when there is none (J-01 step 2).
  static AppLanguage bestMatch(List<Locale> preferred) {
    for (final locale in preferred) {
      if (locale.languageCode == 'en') {
        return _britishSpelling.contains(locale.countryCode) ? englishUk : englishUs;
      }
      for (final language in values) {
        if (language.locale.languageCode == locale.languageCode) return language;
      }
    }
    return englishUs;
  }

  static const _britishSpelling = {'GB', 'IE', 'AU', 'NZ', 'IN', 'ZA', 'PK', 'NG', 'KE', 'SG', 'MY', 'HK'};
}
