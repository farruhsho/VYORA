import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../generated/contract.g.dart';
import '../../generated/models.g.dart';
import '../../l10n/error_texts.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_form.dart';
import '../../ui/app_sheet.dart';
import '../profile/profile_screen.dart';

/// G-REAUTH (C-REAUTH): the password again, and a code when the account has two-step sign-in. The server then allows
/// sensitive actions for a few minutes, with the same tokens.
Future<void> confirmIdentity(
  WidgetRef ref, {
  required String password,
  String? code,
  bool isRecoveryCode = false,
}) => ref
    .read(apiProvider)
    .auth
    .reauth(
      body: ReauthRequestPassword(
        password: password,
        factor: code == null
            ? null
            : isRecoveryCode
            ? SecondFactorRecoveryCode(code: code)
            : SecondFactorTotp(code: code),
      ),
    );

/// The server answers a missing code like a wrong one; without a code it means: ask for one.
bool asksForCode(ApiException error) => error.code == ApiErrorCode.mfaCodeInvalid;

/// True when the account is known to use two-step sign-in, so the code field shows from the start.
bool usesSecondFactor(WidgetRef ref) => ref.read(meProvider).value?.mfa.enabled ?? false;

/// A sheet that confirms the person, for an action the server answered with REAUTH_REQUIRED. True when it was confirmed.
Future<bool> showReauthSheet(BuildContext context) async =>
    await showAppSheet<bool>(context, title: context.l10n.reauthTitle, builder: (_) => const _ReauthForm()) ??
    false;

class _ReauthForm extends ConsumerStatefulWidget {
  const _ReauthForm();

  @override
  ConsumerState<_ReauthForm> createState() => _ReauthFormState();
}

class _ReauthFormState extends ConsumerState<_ReauthForm> {
  final _password = TextEditingController();
  final _code = SecondFactorController();
  bool _isBusy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _code.isNeeded = usesSecondFactor(ref);
  }

  @override
  void dispose() {
    _password.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final l10n = context.l10n;
    if (_password.text.isEmpty || _code.code == '') {
      return setState(() => _error = l10n.fieldRequired);
    }
    setState(() {
      _isBusy = true;
      _error = null;
    });
    try {
      await confirmIdentity(
        ref,
        password: _password.text,
        code: _code.code,
        isRecoveryCode: _code.isRecovery,
      );
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (!mounted) return;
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
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      spacing: AppSpacing.s4,
      children: [
        Text(l10n.reauthBody, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
        AppInput(
          label: l10n.authPassword,
          controller: _password,
          type: AppInputType.password,
          error: _code.isNeeded ? null : _error,
          autofocus: true,
          enabled: !_isBusy,
          onSubmitted: (_) => unawaited(_submit()),
        ),
        if (_code.isNeeded)
          SecondFactorInput(
            controller: _code,
            error: _error,
            enabled: !_isBusy,
            onChanged: () => setState(() {}),
            onSubmitted: () => unawaited(_submit()),
          ),
        AppButton.primary(
          label: l10n.reauthConfirm,
          size: AppButtonSize.lg,
          fullWidth: true,
          loading: _isBusy,
          onPressed: _isBusy ? null : () => unawaited(_submit()),
        ),
      ],
    );
  }
}

/// The code of the authenticator app or a recovery code, and whether it is needed at all.
final class SecondFactorController extends TextEditingController {
  bool isNeeded = false;
  bool isRecovery = false;

  /// What to send: null while no code is needed.
  String? get code => isNeeded ? text.trim() : null;
}

/// The code field of a confirmation, with the switch to a recovery code.
class SecondFactorInput extends StatelessWidget {
  const SecondFactorInput({
    required this.controller,
    required this.onChanged,
    required this.onSubmitted,
    this.error,
    this.enabled = true,
    super.key,
  });

  final SecondFactorController controller;
  final String? error;
  final bool enabled;

  /// After the switch between the two kinds of code.
  final VoidCallback onChanged;
  final VoidCallback onSubmitted;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final isRecovery = controller.isRecovery;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      spacing: AppSpacing.s2,
      children: [
        AppInput(
          label: isRecovery ? l10n.authRecoveryCode : l10n.authMfaCode,
          helper: isRecovery ? null : l10n.authMfaTitle,
          controller: controller,
          type: isRecovery ? AppInputType.text : AppInputType.code,
          error: error,
          enabled: enabled,
          onSubmitted: (_) => onSubmitted(),
        ),
        AppButton(
          label: isRecovery ? l10n.authUseApp : l10n.authUseRecovery,
          variant: AppButtonVariant.link,
          onPressed: enabled
              ? () {
                  controller
                    ..isRecovery = !isRecovery
                    ..clear();
                  onChanged();
                }
              : null,
        ),
      ],
    );
  }
}
