import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../core/session/session_manager.dart';
import '../../generated/contract.g.dart';
import '../../generated/models.g.dart';
import '../../l10n/error_texts.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_dialog.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_form.dart';
import '../../ui/app_format.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_layout.dart';
import '../../ui/app_navigation.dart';
import '../../ui/app_options.dart';
import '../../ui/pressable.dart';
import '../auth/oauth_buttons.dart';
import '../auth/reauth.dart';
import '../auth/sign_in_flow.dart';
import '../common/device_data.dart';
import '../common/page_states.dart';
import '../profile/profile_screen.dart';
import 'playback_preferences.dart';

/// A row that opens a settings page.
class SettingsRow extends StatelessWidget {
  const SettingsRow({required this.icon, required this.label, required this.onPressed, super.key});

  final AppIcon icon;
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Pressable(
      onPressed: onPressed,
      label: label,
      radius: AppRadii.sm,
      builder: (context, states) => Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s2, vertical: AppSpacing.s2),
        decoration: BoxDecoration(
          color: states.contains(WidgetState.pressed) ? t.overlayPressed : null,
          borderRadius: BorderRadius.circular(AppRadii.sm),
        ),
        child: ExcludeSemantics(
          child: AppListRow(
            start: AppIconView(icon, size: AppSizes.iconSm, color: t.textSecondary),
            content: Text(label, style: context.text.bodyLg.copyWith(color: t.textPrimary)),
            end: AppIconView(AppIcons.forward, size: AppSizes.iconSm, color: t.textTertiary),
          ),
        ),
      ),
    );
  }
}

class _SettingsPage extends StatelessWidget {
  const _SettingsPage({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppTopBar(title: title),
    body: SafeArea(
      top: false,
      child: Align(
        alignment: Alignment.topCenter,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: AppSizes.readingMax),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(AppSpacing.s4, AppSpacing.s2, AppSpacing.s4, AppSpacing.s16),
            children: [
              const OfflineBanner(padding: EdgeInsets.only(bottom: AppSpacing.s3)),
              ...children,
            ],
          ),
        ),
      ),
    ),
  );
}

/// V24, playback: what the server keeps for this guest session or account. A change shows only after the server took it.
class PlaybackSettingsScreen extends ConsumerStatefulWidget {
  const PlaybackSettingsScreen({super.key});

  @override
  ConsumerState<PlaybackSettingsScreen> createState() => _PlaybackSettingsScreenState();
}

class _PlaybackSettingsScreenState extends ConsumerState<PlaybackSettingsScreen> {
  bool _isSaving = false;

  Future<void> _change(UpdatePreferencesRequest change) async {
    setState(() => _isSaving = true);
    try {
      await ref.read(preferencesProvider.notifier).change(change);
    } on ApiException catch (e) {
      if (mounted) showActionError(context, e);
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final preferences = ref.watch(preferencesProvider);
    return _SettingsPage(
      title: l10n.settingsPlayback,
      children: [
        AsyncBody(
          value: preferences,
          onRetry: () => retryPage(ref, () => ref.invalidate(preferencesProvider)),
          data: (context, value) {
            ValueChanged<bool>? when(UpdatePreferencesRequest Function(bool on) change) =>
                _isSaving ? null : (on) => unawaited(_change(change(on)));
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AppToggle.switcher(
                  label: l10n.settingsAutoplay,
                  description: l10n.settingsAutoplayHint,
                  value: value.autoplayEnabled,
                  onChanged: when((on) => UpdatePreferencesRequest(autoplayEnabled: on)),
                ),
                AppToggle.switcher(
                  label: l10n.settingsDataSaver,
                  description: l10n.settingsDataSaverHint,
                  value: value.dataSaverEnabled,
                  onChanged: when((on) => UpdatePreferencesRequest(dataSaverEnabled: on)),
                ),
                AppToggle.switcher(
                  label: l10n.settingsSubtitles,
                  value: value.subtitlesEnabled,
                  onChanged: when((on) => UpdatePreferencesRequest(subtitlesEnabled: on)),
                ),
                AppToggle.switcher(
                  label: l10n.settingsReduceMotion,
                  value: value.reduceMotion,
                  onChanged: when((on) => UpdatePreferencesRequest(reduceMotion: on)),
                ),
              ],
            );
          },
        ),
      ],
    );
  }
}

/// V24, privacy: personal feed, and what is kept about this person. A guest can wipe this device's session; an account asks
/// for a copy of its data.
class PrivacySettingsScreen extends ConsumerStatefulWidget {
  const PrivacySettingsScreen({super.key});

  @override
  ConsumerState<PrivacySettingsScreen> createState() => _PrivacySettingsScreenState();
}

final _exportsProvider = FutureProvider.autoDispose<DataExportList?>((ref) async {
  await sessionReady(ref);
  if (ref.watch(sessionProvider) is! SessionAccount) return null;
  return ref.watch(apiProvider).users.listExports();
});

class _PrivacySettingsScreenState extends ConsumerState<PrivacySettingsScreen> {
  bool _isBusy = false;

  Future<void> _run(Future<void> Function() action) async {
    setState(() => _isBusy = true);
    try {
      await action();
    } on ApiException catch (e) {
      if (mounted) showActionError(context, e);
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _clearGuest() async {
    final l10n = context.l10n;
    final isSure = await showAppConfirm(
      context,
      AppConfirm(
        title: l10n.privacyClearTitle,
        body: l10n.privacyClearBody,
        confirmLabel: l10n.privacyClearConfirm,
        isDanger: true,
      ),
    );
    if (!isSure || !mounted) return;
    final session = ref.read(sessionManagerProvider);
    final auth = ref.read(apiProvider).auth;
    final owner = ref.read(sessionProvider).ownerKey;
    await _run(() async {
      await auth.deleteGuestSession();
      // What this device keeps goes too: searches, the data saver and progress that waited for the connection.
      await DeviceData.forgetAll(ref, owner: owner);
      await session.forgetGuest();
      if (mounted) AppToasts.show(context, AppToast(l10n.privacyCleared, variant: AppToastVariant.success));
    });
  }

  /// The link is personal data: the server asks for the password again when the sign-in is not recent (G-REAUTH).
  Future<void> _download(DataExport export) async {
    final users = ref.read(apiProvider).users;
    Future<void> open() async {
      final link = await users.getExportDownload(exportId: export.id);
      await launchUrl(Uri.parse(link.url), mode: LaunchMode.externalApplication);
    }

    await _run(() async {
      try {
        await open();
      } on ApiException catch (e) {
        if (e.code != ApiErrorCode.reauthRequired || !mounted) rethrow;
        if (await showReauthSheet(context)) await open();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final format = AppFormat.of(context);
    final preferences = ref.watch(preferencesProvider);
    final isAccount = ref.watch(sessionProvider) is SessionAccount;
    final exports = ref.watch(_exportsProvider);
    return _SettingsPage(
      title: l10n.settingsPrivacy,
      children: [
        if (preferences.value case final value?)
          AppToggle.switcher(
            label: l10n.privacyPersonalFeed,
            description: l10n.privacyPersonalFeedHint,
            value: value.personalizedFeed,
            onChanged: _isBusy
                ? null
                : (on) => unawaited(
                    _run(
                      () => ref
                          .read(preferencesProvider.notifier)
                          .change(UpdatePreferencesRequest(personalizedFeed: on)),
                    ),
                  ),
          ),
        const SizedBox(height: AppSpacing.s6),
        if (!isAccount) ...[
          Text(l10n.privacyClearTitle, style: context.text.titleMd.copyWith(color: t.textPrimary)),
          const SizedBox(height: AppSpacing.s2),
          Text(l10n.privacyClearBody, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
          const SizedBox(height: AppSpacing.s3),
          AppButton(
            label: l10n.privacyClearConfirm,
            variant: AppButtonVariant.danger,
            loading: _isBusy,
            onPressed: _isBusy ? null : () => unawaited(_clearGuest()),
          ),
        ] else ...[
          Text(l10n.privacyExportTitle, style: context.text.titleMd.copyWith(color: t.textPrimary)),
          const SizedBox(height: AppSpacing.s2),
          Text(l10n.privacyExportBody, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
          const SizedBox(height: AppSpacing.s3),
          for (final export in exports.value?.items ?? const <DataExport>[])
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.s2),
              child: AppListRow(
                content: Text(
                  [
                    format.date(export.requestedAt),
                    switch (export.status) {
                      DataRequestStatus.completed => l10n.privacyExportReady,
                      DataRequestStatus.rejected || DataRequestStatus.cancelled => l10n.privacyExportFailed,
                      _ => l10n.privacyExportPreparing,
                    },
                  ].join(' · '),
                  style: context.text.bodyMd.copyWith(color: t.textPrimary),
                ),
                end: export.status == DataRequestStatus.completed
                    ? AppButton(
                        label: l10n.privacyExportDownload,
                        variant: AppButtonVariant.secondary,
                        size: AppButtonSize.sm,
                        onPressed: _isBusy ? null : () => unawaited(_download(export)),
                      )
                    : null,
              ),
            ),
          AppButton(
            label: l10n.privacyExportRequest,
            variant: AppButtonVariant.secondary,
            loading: _isBusy,
            onPressed: _isBusy
                ? null
                : () => unawaited(
                    _run(() async {
                      await ref.read(apiProvider).users.requestExport();
                      ref.invalidate(_exportsProvider);
                    }),
                  ),
          ),
        ],
      ],
    );
  }
}

/// V24, account: who is signed in, sign-out and the way to delete the account.
class AccountSettingsScreen extends ConsumerWidget {
  const AccountSettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final t = context.tokens;
    final me = ref.watch(meProvider);
    return _SettingsPage(
      title: l10n.settingsAccount,
      children: [
        AsyncBody(
          value: me,
          onRetry: () => retryPage(ref, () => ref.invalidate(meProvider)),
          data: (context, me) => Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: AppSpacing.s1,
            children: [
              Text(me?.displayName ?? '', style: context.text.titleLg.copyWith(color: t.textPrimary)),
              if (me?.email case final email?)
                Text(email, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
              if (me?.deletionScheduledFor case final date?)
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.s3),
                  child: AppBanner(
                    variant: AppBannerVariant.warning,
                    body: l10n.deleteScheduled(AppFormat.of(context).date(date)),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.s6),
        AppButton(
          label: l10n.accountSignOut,
          variant: AppButtonVariant.secondary,
          fullWidth: true,
          onPressed: () async {
            await signOut(ref);
            if (context.mounted) context.go('/profile');
          },
        ),
        const SizedBox(height: AppSpacing.s3),
        AppButton(
          label: l10n.deleteTitle,
          variant: AppButtonVariant.ghost,
          fullWidth: true,
          onPressed: () => context.push('/settings/delete-account'),
        ),
      ],
    );
  }
}

/// How the person proves it is them before a deletion: the password, or a new sign-in with Google or Apple for an account
/// that has no password (App Review 5.1.1(v): an account made with Sign in with Apple must be deletable in the app too).
final _deletionSecurityProvider = FutureProvider.autoDispose<SecurityOverview>(
  (ref) => ref.watch(apiProvider).users.getSecurity(),
);

/// The id of the app in Google Play (android/app/build.gradle.kts applicationId). It can never change after the first upload.
const storeApplicationId = 'com.dastovia.app';

/// Where the stores let a person cancel a subscription. Apple and Google ask apps to point there before a deletion, because
/// deleting the account does not stop a store subscription.
Uri? storeSubscriptionsUrl(TargetPlatform platform, {required String packageName}) => switch (platform) {
  TargetPlatform.iOS => Uri.parse('https://apps.apple.com/account/subscriptions'),
  TargetPlatform.android => Uri.https('play.google.com', '/store/account/subscriptions', {
    'package': packageName,
  }),
  _ => null,
};

/// V24, delete account: says what happens, asks for the password (or Google or Apple) again and plans the deletion on the
/// server, which keeps the account for a grace period in which signing in restores it.
class DeleteAccountScreen extends ConsumerStatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  ConsumerState<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends ConsumerState<DeleteAccountScreen> {
  final _password = TextEditingController();
  final _code = SecondFactorController();
  bool _isUnderstood = false;
  bool _isBusy = false;
  String? _error;

  @override
  void dispose() {
    _password.dispose();
    _code.dispose();
    super.dispose();
  }

  /// With the password: the confirmation and the deletion in one tap.
  Future<void> _delete() async {
    final l10n = context.l10n;
    if (_password.text.isEmpty || _code.code == '') return setState(() => _error = l10n.fieldRequired);
    await _confirmThenDelete(
      () =>
          confirmIdentity(ref, password: _password.text, code: _code.code, isRecoveryCode: _code.isRecovery),
    );
  }

  /// Without a password: a new sign-in with the provider the account is linked to.
  void _deleteWith(OAuthProviderParam provider, OAuthCredential credential) {
    final l10n = context.l10n;
    if (_code.code == '') return setState(() => _error = l10n.fieldRequired);
    final factor = switch (_code.code) {
      null => null,
      final code when _code.isRecovery => SecondFactorRecoveryCode(code: code),
      final code => SecondFactorTotp(code: code),
    };
    unawaited(
      _confirmThenDelete(
        () => ref
            .read(apiProvider)
            .auth
            .reauth(
              body: ReauthRequestOauth(provider: provider, credential: credential, factor: factor),
            ),
      ),
    );
  }

  Future<void> _confirmThenDelete(Future<Object?> Function() confirm) async {
    final l10n = context.l10n;
    setState(() {
      _isBusy = true;
      _error = null;
    });
    final api = ref.read(apiProvider);
    try {
      await confirm();
      final scheduled = await api.users.requestDeletion(body: const RequestDeletionRequest());
      if (!mounted) return;
      final date = AppFormat.of(context).date(scheduled.deletionScheduledFor);
      await signOut(ref);
      if (!mounted) return;
      AppToasts.show(context, AppToast(l10n.deleteScheduled(date)));
      context.go('/profile');
    } on ApiException catch (e) {
      if (!mounted) return;
      // Two-step sign-in is on: the code field appears, and nothing was deleted.
      if (asksForCode(e) && !_code.isNeeded) return setState(() => _code.isNeeded = true);
      setState(() => _error = errorText(l10n, e));
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    if (ref.watch(meProvider).value?.mfa.enabled ?? false) _code.isNeeded = true;
    final security = ref.watch(_deletionSecurityProvider);
    final store = storeSubscriptionsUrl(defaultTargetPlatform, packageName: storeApplicationId);
    final site = ref.watch(environmentProvider).webBaseUrl;
    return _SettingsPage(
      title: l10n.deleteTitle,
      children: [
        Text(l10n.deleteBody, style: context.text.bodyMd.copyWith(color: t.textPrimary)),
        if (store != null) ...[
          const SizedBox(height: AppSpacing.s4),
          AppBanner(
            variant: AppBannerVariant.info,
            body: l10n.deleteStoreSubscription(
              defaultTargetPlatform == TargetPlatform.iOS ? 'App Store' : 'Google Play',
            ),
            actionLabel: l10n.deleteManageSubscriptions,
            onAction: () => unawaited(launchUrl(store, mode: LaunchMode.externalApplication)),
          ),
        ],
        const SizedBox(height: AppSpacing.s5),
        // How the person confirms depends on the account: no guess while the answer loads or after it failed, because a
        // password form for an account without a password would leave no way to delete it.
        AsyncBody(
          value: security,
          onRetry: () => retryPage(ref, () => ref.invalidate(_deletionSecurityProvider)),
          loading: const AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
          data: (context, security) => _confirmation(security),
        ),
        // Always there: the deletion page of the site does the same, also when no provider of the account can be shown
        // in this build or the security answer does not come.
        if (site != null)
          AppButton(
            label: l10n.deleteOnWeb,
            variant: AppButtonVariant.link,
            onPressed: () => unawaited(
              launchUrl(
                site.replace(path: '/${l10n.localeName == 'ru' ? 'ru' : 'en'}/account-deletion'),
                mode: LaunchMode.externalApplication,
              ),
            ),
          ),
      ],
    );
  }

  Widget _confirmation(SecurityOverview security) {
    final l10n = context.l10n;
    final t = context.tokens;
    final hasPassword = security.hasPassword;
    final linked = {for (final account in security.linkedAccounts) account.provider};
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (hasPassword)
          AppInput(
            label: l10n.authPassword,
            controller: _password,
            type: AppInputType.password,
            error: _code.isNeeded ? null : _error,
            enabled: !_isBusy,
          ),
        if (_code.isNeeded) ...[
          const SizedBox(height: AppSpacing.s3),
          SecondFactorInput(
            controller: _code,
            error: _error,
            enabled: !_isBusy,
            onChanged: () => setState(() {}),
            onSubmitted: () {},
          ),
        ],
        const SizedBox(height: AppSpacing.s3),
        AppToggle.checkbox(
          label: l10n.deleteUnderstand,
          value: _isUnderstood,
          onChanged: _isBusy ? null : (value) => setState(() => _isUnderstood = value),
        ),
        const SizedBox(height: AppSpacing.s5),
        if (hasPassword)
          AppButton(
            label: l10n.deleteConfirm,
            variant: AppButtonVariant.danger,
            fullWidth: true,
            loading: _isBusy,
            onPressed: _isUnderstood && !_isBusy ? () => unawaited(_delete()) : null,
          )
        else ...[
          Text(l10n.deleteReauthProvider, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
          const SizedBox(height: AppSpacing.s3),
          if (!_code.isNeeded && _error != null) ...[
            AppBanner(variant: AppBannerVariant.danger, body: _error!),
            const SizedBox(height: AppSpacing.s3),
          ],
          OAuthButtons(
            enabled: _isUnderstood && !_isBusy,
            only: linked,
            showDivider: false,
            onCredential: _deleteWith,
            onError: (text) => setState(() => _error = text),
          ),
        ],
      ],
    );
  }
}
