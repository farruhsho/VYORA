import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/language/app_language.dart';
import '../../core/language/language_controller.dart';
import '../../l10n/generated/app_localizations.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_navigation.dart';
import '../../ui/app_options.dart';

/// V23, language of the app. The choice applies at once and is kept on the device; the guest session or the account gets it
/// when the server can be reached.
class LanguageScreen extends ConsumerWidget {
  const LanguageScreen({super.key});

  Future<void> _choose(BuildContext context, WidgetRef ref, AppLanguage language) async {
    final sync = await ref.read(languageSettingsProvider).choose(language);
    if (!context.mounted) return;
    // The page already speaks the new language, the context of this call may not yet.
    final l10n = await AppLocalizations.delegate.load(language.locale);
    if (!context.mounted) return;
    AppToasts.show(
      context,
      sync == LanguageSync.everywhere
          ? AppToast(l10n.languageSaved, variant: AppToastVariant.success)
          : AppToast(l10n.languageSavedOnDevice),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final current = ref.watch(languageProvider);
    final isOnline = ref.watch(onlineProvider);
    final t = context.tokens;
    final l10n = context.l10n;
    // The owner can switch a language off; the one in use stays in the list.
    final offered = ref.watch(appConfigProvider).value?.uiLanguages.map((language) => language.code).toSet();
    final languages = [
      for (final language in AppLanguage.values)
        if (offered == null || offered.contains(language.code) || language == current) language,
    ];
    return Scaffold(
      appBar: AppTopBar(title: l10n.languageTitle),
      body: SafeArea(
        top: false,
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: AppSizes.readingMax),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(AppSpacing.s4, AppSpacing.s2, AppSpacing.s4, AppSpacing.s16),
              children: [
                if (!isOnline)
                  Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.s4),
                    child: AppBanner(
                      body: l10n.offlineBanner,
                      variant: AppBannerVariant.warning,
                      icon: AppIcons.offline,
                    ),
                  ),
                Semantics(
                  header: true,
                  child: Text(
                    l10n.languageAppSection,
                    style: context.text.titleMd.copyWith(color: t.textPrimary),
                  ),
                ),
                const SizedBox(height: AppSpacing.s1),
                Text(l10n.languageAppHint, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
                const SizedBox(height: AppSpacing.s3),
                AppLanguagePicker(
                  options: [
                    for (final language in languages)
                      AppLanguageOption(
                        code: language.code,
                        endonym: language.nativeName,
                        locale: language.locale,
                      ),
                  ],
                  value: current.code,
                  onChanged: (code) => _choose(context, ref, AppLanguage.byCode(code)!),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
