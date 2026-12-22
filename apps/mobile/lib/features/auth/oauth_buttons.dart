import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';

import '../../app/providers.dart';
import '../../core/auth/oauth_client.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';

/// The sign-in sheets of Google and Apple. Tests put a fake in its place.
final oauthClientProvider = Provider<OAuthClient>((_) => PlatformOAuthClient());

/// What the server allows for sign-in and registration: password rules, documents and the providers with their state.
final authConfigProvider = FutureProvider.autoDispose<AuthConfig>(
  (ref) => ref.watch(apiProvider).auth.config(),
);

bool get _isIos => !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;

/// A credential the person just got from a provider, to send to the server.
typedef OAuthChosen = void Function(OAuthProviderParam provider, OAuthCredential credential);

/// "Continue with Apple / Google", only for providers the server reports AVAILABLE (D-007) and this build supports.
/// Nothing at all while the configuration loads, fails, or when no provider is ready: the e-mail form stays the way in.
class OAuthButtons extends ConsumerStatefulWidget {
  const OAuthButtons({
    required this.onCredential,
    required this.onError,
    this.enabled = true,
    this.gapBelow = 0,
    this.only,
    this.showDivider = true,
    super.key,
  });

  final OAuthChosen onCredential;

  /// A text for the person: the provider failed or is not set up in this build.
  final ValueChanged<String> onError;
  final bool enabled;

  /// Space under the buttons, only when there are any.
  final double gapBelow;

  /// Only these providers (a new sign-in that confirms an account linked to them). They are offered on their own, without
  /// the pairing of Google with Apple that a sign-in page needs.
  final Set<OAuthProviderParam>? only;

  /// The "or" line above the e-mail form.
  final bool showDivider;

  @override
  ConsumerState<OAuthButtons> createState() => _OAuthButtonsState();
}

class _OAuthButtonsState extends ConsumerState<OAuthButtons> {
  OAuthProviderParam? _running;

  Future<void> _start(OAuthProviderParam provider, String clientId) async {
    final l10n = context.l10n;
    setState(() => _running = provider);
    try {
      final credential = await ref.read(oauthClientProvider).signIn(provider, serverClientId: clientId);
      if (mounted) widget.onCredential(provider, credential);
    } on OAuthException catch (e, stack) {
      if (!mounted) return;
      switch (e.failure) {
        case OAuthFailure.canceled:
          break;
        case OAuthFailure.notConfigured:
          ref.read(errorReporterProvider).report(e, stack, context: 'auth.oauth.${provider.wire}');
          widget.onError(l10n.oauthNotConfigured);
        case OAuthFailure.failed:
          widget.onError(l10n.oauthFailed);
      }
    } finally {
      if (mounted) setState(() => _running = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final config = ref.watch(authConfigProvider).value;
    if (config == null) return const SizedBox.shrink();
    final only = widget.only;
    final offered = offeredProviders(
      config,
      ref.watch(oauthClientProvider),
      isIos: _isIos,
      pairAppleWithGoogle: only == null,
    ).where((item) => only == null || only.contains(item.provider)).toList();
    if (offered.isEmpty) return const SizedBox.shrink();
    final enabled = widget.enabled && _running == null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      spacing: AppSpacing.s3,
      children: [
        for (final (:provider, :clientId) in offered)
          switch (provider) {
            OAuthProviderParam.apple => Opacity(
              opacity: enabled ? 1 : 0.5,
              child: IgnorePointer(
                ignoring: !enabled,
                child: SignInWithAppleButton(
                  key: const ValueKey('oauth-apple'),
                  text: l10n.oauthContinueApple,
                  height: 48,
                  style: SignInWithAppleButtonStyle.white,
                  onPressed: () => unawaited(_start(provider, clientId)),
                ),
              ),
            ),
            _ => AppButton(
              key: ValueKey('oauth-${provider.wire}'),
              label: l10n.oauthContinueGoogle,
              variant: AppButtonVariant.secondary,
              size: AppButtonSize.lg,
              fullWidth: true,
              loading: _running == provider,
              onPressed: enabled ? () => unawaited(_start(provider, clientId)) : null,
            ),
          },
        if (widget.showDivider)
          Row(
            spacing: AppSpacing.s3,
            children: [
              Expanded(child: Divider(color: t.borderSubtle)),
              Text(l10n.oauthOr, style: context.text.labelMd.copyWith(color: t.textTertiary)),
              Expanded(child: Divider(color: t.borderSubtle)),
            ],
          ),
        if (widget.gapBelow > 0) SizedBox(height: widget.gapBelow - AppSpacing.s3),
      ],
    );
  }
}
