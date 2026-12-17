import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/session/session_manager.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_labels.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_navigation.dart';
import '../common/page_states.dart';
import '../settings/settings_screens.dart';

/// The account of the person signed in; reloads for another person.
final meProvider = FutureProvider.autoDispose<Me?>((ref) async {
  await sessionReady(ref);
  if (ref.watch(sessionProvider) is! SessionAccount) return null;
  return ref.watch(apiProvider).users.getMe();
});

/// V18. A guest sees what an account adds and how to get one; an account sees who is signed in. Coins, rewards and plans
/// join this page with wave 2.
class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final t = context.tokens;
    final session = ref.watch(sessionProvider);
    final isAccount = session is SessionAccount;
    final me = ref.watch(meProvider);
    return Scaffold(
      appBar: AppTopBar(title: l10n.tabProfile),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(AppSpacing.s4, AppSpacing.s2, AppSpacing.s4, AppSpacing.s16),
        children: [
          const OfflineBanner(padding: EdgeInsets.only(bottom: AppSpacing.s3)),
          // The key store of the phone did not answer: the account is still stored, the app watches as a guest meanwhile.
          if (session case SessionGuest(isSignInUnreadable: true))
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.s3),
              child: AppBanner(
                variant: AppBannerVariant.warning,
                body: l10n.profileSignInUnreadable,
                actionLabel: l10n.actionRetry,
                onAction: () => unawaited(ref.read(sessionManagerProvider).readAgain()),
              ),
            ),
          if (!isAccount)
            AppCard(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.s4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: AppSpacing.s3,
                  children: [
                    Text(l10n.profileGuestTitle, style: context.text.titleLg.copyWith(color: t.textPrimary)),
                    Text(l10n.profileGuestBody, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
                    AppButton.primary(
                      label: l10n.accountCreate,
                      fullWidth: true,
                      onPressed: () => context.push('/register?from=/profile'),
                    ),
                    AppButton(
                      label: l10n.accountSignIn,
                      variant: AppButtonVariant.secondary,
                      fullWidth: true,
                      onPressed: () => context.push('/login?next=/profile'),
                    ),
                  ],
                ),
              ),
            )
          else
            AsyncBody(
              value: me,
              onRetry: () => retryPage(ref, () => ref.invalidate(meProvider)),
              loading: const AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
              data: (context, me) => me == null
                  ? const SizedBox.shrink()
                  : Row(
                      spacing: AppSpacing.s3,
                      children: [
                        AppAvatar(name: me.displayName, size: AppAvatarSize.lg),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                me.displayName,
                                style: context.text.titleLg.copyWith(color: t.textPrimary),
                              ),
                              if (me.email case final email?)
                                Text(email, style: context.text.bodySm.copyWith(color: t.textSecondary)),
                            ],
                          ),
                        ),
                      ],
                    ),
            ),
          const SizedBox(height: AppSpacing.s6),
          SettingsRow(
            icon: AppIcons.play,
            label: l10n.settingsPlayback,
            onPressed: () => context.push('/settings/playback'),
          ),
          SettingsRow(
            icon: AppIcons.languages,
            label: l10n.languageTitle,
            onPressed: () => context.push('/settings/language'),
          ),
          SettingsRow(
            icon: AppIcons.show,
            label: l10n.settingsPrivacy,
            onPressed: () => context.push('/settings/privacy'),
          ),
          if (isAccount)
            SettingsRow(
              icon: AppIcons.profile,
              label: l10n.settingsAccount,
              onPressed: () => context.push('/settings/account'),
            ),
          SettingsRow(
            icon: AppIcons.info,
            label: l10n.legalTerms,
            onPressed: () => context.push('/legal/terms'),
          ),
          SettingsRow(
            icon: AppIcons.info,
            label: l10n.legalPrivacy,
            onPressed: () => context.push('/legal/privacy'),
          ),
        ],
      ),
    );
  }
}
