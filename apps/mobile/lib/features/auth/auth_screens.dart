import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../generated/models.g.dart';
import '../../l10n/error_texts.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_account.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_form.dart';
import '../../ui/app_format.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_navigation.dart';
import '../../ui/app_options.dart';
import '../common/page_states.dart';
import 'oauth_buttons.dart';
import 'sign_in_flow.dart';

class _AuthPage extends StatelessWidget {
  const _AuthPage({required this.title, required this.children});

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
          constraints: const BoxConstraints(maxWidth: 440),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(AppSpacing.s4, AppSpacing.s4, AppSpacing.s4, AppSpacing.s16),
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

/// Why a page asked for an account (NAVIGATION 5.3), then the two ways in. "Not now" goes back.
class AuthEntryScreen extends StatelessWidget {
  const AuthEntryScreen({this.from, this.reason, super.key});

  final String? from;
  final String? reason;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final next = safeNext(from);
    return _AuthPage(
      title: l10n.accountCreate,
      children: [
        Text(switch (reason) {
          'follow' => l10n.authWhyFollow,
          'locked' => l10n.authWhyLocked,
          'list' => l10n.authWhyList,
          _ => l10n.authWhyDefault,
        }, style: context.text.headlineMd.copyWith(color: t.textPrimary)),
        const SizedBox(height: AppSpacing.s3),
        Text(l10n.profileGuestBody, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
        const SizedBox(height: AppSpacing.s6),
        AppButton.primary(
          label: l10n.accountCreate,
          size: AppButtonSize.lg,
          fullWidth: true,
          onPressed: () =>
              context.pushReplacement(Uri(path: '/register', queryParameters: {'from': next}).toString()),
        ),
        const SizedBox(height: AppSpacing.s3),
        AppButton(
          label: l10n.accountSignIn,
          size: AppButtonSize.lg,
          fullWidth: true,
          onPressed: () =>
              context.pushReplacement(Uri(path: '/login', queryParameters: {'next': next}).toString()),
        ),
        const SizedBox(height: AppSpacing.s3),
        AppButton(
          label: l10n.actionNotNow,
          variant: AppButtonVariant.ghost,
          fullWidth: true,
          onPressed: () => context.canPop() ? context.pop() : context.go('/'),
        ),
      ],
    );
  }
}

/// Handles every answer of a sign-in step the same way: a session, a second factor, or the device limit.
mixin _SignInSteps<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  String get next;

  bool isBusy = false;
  String? error;

  /// The open step after the password, when there is one.
  SignInResult? pending;

  Future<void> run(Future<SignInResult> Function() step) async {
    setState(() {
      isBusy = true;
      error = null;
    });
    try {
      final result = await step();
      if (!mounted) return;
      switch (result) {
        case SignInResultAuthenticated(:final session):
          final target = await finishSignIn(ref, session, next: next);
          if (mounted) context.go(target);
        case SignInResultMfaRequired() || SignInResultDeviceLimit() || SignInResultProfileRequired():
          setState(() => pending = result);
        case SignInResultUnknown():
          setState(() => error = context.l10n.errServer);
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => error = errorText(context.l10n, e));
    } finally {
      if (mounted) setState(() => isBusy = false);
    }
  }

  /// Signs in with the ID token of Google or Apple; the server checks it and may ask for the profile of a new account.
  void signInWith(OAuthProviderParam provider, OAuthCredential credential) {
    final auth = ref.read(apiProvider).auth;
    unawaited(run(() => auth.oauthSignIn(provider: provider, body: credential)));
  }

  /// A text from the provider buttons (failed or not set up).
  void showError(String text) => setState(() => error = text);

  /// MFA step, device limit and the profile of a new account from Google or Apple, or null while the first step is shown.
  Widget? pendingStep(BuildContext context) {
    final l10n = context.l10n;
    final auth = ref.read(apiProvider).auth;
    return switch (pending) {
          SignInResultMfaRequired(:final ticket) => _MfaStep(
            isBusy: isBusy,
            error: error,
            onCode: (code, {required isRecovery}) => unawaited(
              run(
                () => auth.mfaChallenge(
                  body: MfaChallengeRequest(
                    ticket: ticket,
                    factor: isRecovery ? SecondFactorRecoveryCode(code: code) : SecondFactorTotp(code: code),
                  ),
                ),
              ),
            ),
          ),
          SignInResultDeviceLimit(:final ticket, :final sessions, :final suggestedSessionId) =>
            _DeviceLimitStep(
              sessions: sessions,
              suggested: suggestedSessionId,
              isBusy: isBusy,
              error: error,
              onChoose: (sessionId) => unawaited(
                run(
                  () => auth.resolveDeviceLimit(
                    body: ResolveDeviceLimitRequest(ticket: ticket, sessionId: sessionId),
                  ),
                ),
              ),
            ),
          SignInResultProfileRequired(:final ticket, :final suggestedDisplayName) => _OAuthProfileStep(
            ticket: ticket,
            suggestedName: suggestedDisplayName,
            isBusy: isBusy,
            error: error,
            onSubmit: (body) => unawaited(run(() => auth.completeOAuth(body: body))),
          ),
          _ => null,
        } ??
        (pending == null ? null : Text(l10n.errServer));
  }
}

/// V25.
class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({this.next, super.key});

  final String? next;

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> with _SignInSteps<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  String? _emailError;
  String? _passwordError;

  @override
  String get next => safeNext(widget.next);

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _submit() {
    final l10n = context.l10n;
    setState(() {
      _emailError = _email.text.trim().isEmpty ? l10n.fieldRequired : null;
      _passwordError = _password.text.isEmpty ? l10n.fieldRequired : null;
    });
    if (_emailError != null || _passwordError != null) return;
    final auth = ref.read(apiProvider).auth;
    unawaited(
      run(
        () => auth.login(
          body: LoginRequest(email: _email.text.trim(), password: _password.text),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final step = pendingStep(context);
    return _AuthPage(
      title: l10n.accountSignIn,
      children: step != null
          ? [step]
          : [
              OAuthButtons(
                enabled: !isBusy,
                onCredential: signInWith,
                onError: showError,
                gapBelow: AppSpacing.s4,
              ),
              AppInput(
                label: l10n.authEmail,
                controller: _email,
                type: AppInputType.email,
                error: _emailError,
                isRequired: true,
                enabled: !isBusy,
                textInputAction: TextInputAction.next,
              ),
              const SizedBox(height: AppSpacing.s4),
              AppInput(
                label: l10n.authPassword,
                controller: _password,
                type: AppInputType.password,
                error: _passwordError,
                isRequired: true,
                enabled: !isBusy,
                onSubmitted: (_) => _submit(),
              ),
              if (error case final error?) ...[
                const SizedBox(height: AppSpacing.s4),
                AppBanner(variant: AppBannerVariant.danger, body: error),
              ],
              const SizedBox(height: AppSpacing.s5),
              AppButton.primary(
                label: l10n.accountSignIn,
                size: AppButtonSize.lg,
                fullWidth: true,
                loading: isBusy,
                onPressed: isBusy ? null : _submit,
              ),
              const SizedBox(height: AppSpacing.s3),
              AppButton(
                label: l10n.authForgot,
                variant: AppButtonVariant.link,
                onPressed: () => context.push('/forgot-password'),
              ),
              AppButton(
                label: l10n.authNoAccount,
                variant: AppButtonVariant.link,
                onPressed: () => context.pushReplacement(
                  Uri(path: '/register', queryParameters: {'from': next}).toString(),
                ),
              ),
            ],
    );
  }
}

class _MfaStep extends StatefulWidget {
  const _MfaStep({required this.isBusy, required this.error, required this.onCode});

  final bool isBusy;
  final String? error;
  final void Function(String code, {required bool isRecovery}) onCode;

  @override
  State<_MfaStep> createState() => _MfaStepState();
}

class _MfaStepState extends State<_MfaStep> {
  final _code = TextEditingController();
  bool _isRecovery = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  void _submit() {
    if (_code.text.trim().isNotEmpty) widget.onCode(_code.text.trim(), isRecovery: _isRecovery);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: AppSpacing.s4,
      children: [
        Text(
          _isRecovery ? l10n.authRecoveryTitle : l10n.authMfaTitle,
          style: context.text.headlineMd.copyWith(color: t.textPrimary),
        ),
        AppInput(
          label: _isRecovery ? l10n.authRecoveryCode : l10n.authMfaCode,
          controller: _code,
          type: _isRecovery ? AppInputType.text : AppInputType.code,
          error: widget.error,
          autofocus: true,
          enabled: !widget.isBusy,
          onSubmitted: (_) => _submit(),
        ),
        AppButton.primary(
          label: l10n.authContinue,
          size: AppButtonSize.lg,
          fullWidth: true,
          loading: widget.isBusy,
          onPressed: widget.isBusy ? null : _submit,
        ),
        AppButton(
          label: _isRecovery ? l10n.authUseApp : l10n.authUseRecovery,
          variant: AppButtonVariant.link,
          onPressed: () => setState(() {
            _isRecovery = !_isRecovery;
            _code.clear();
          }),
        ),
      ],
    );
  }
}

class _DeviceLimitStep extends StatefulWidget {
  const _DeviceLimitStep({
    required this.sessions,
    required this.suggested,
    required this.isBusy,
    required this.error,
    required this.onChoose,
  });

  final List<SessionSummary> sessions;
  final String suggested;
  final bool isBusy;
  final String? error;
  final ValueChanged<String> onChoose;

  @override
  State<_DeviceLimitStep> createState() => _DeviceLimitStepState();
}

class _DeviceLimitStepState extends State<_DeviceLimitStep> {
  late String _chosen = widget.suggested;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final format = AppFormat.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: AppSpacing.s4,
      children: [
        Text(l10n.authDeviceLimitTitle, style: context.text.headlineMd.copyWith(color: t.textPrimary)),
        Text(l10n.authDeviceLimitBody, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
        AppOptionList<String>(
          options: [
            for (final session in widget.sessions)
              AppOption(
                session.id,
                session.deviceName ?? l10n.authUnknownDevice,
                description: l10n.authLastActive(format.date(session.lastSeenAt)),
              ),
          ],
          value: _chosen,
          onChanged: widget.isBusy ? null : (id) => setState(() => _chosen = id),
        ),
        if (widget.error case final error?) AppBanner(variant: AppBannerVariant.danger, body: error),
        AppButton.primary(
          label: l10n.authSignOutThere,
          size: AppButtonSize.lg,
          fullWidth: true,
          loading: widget.isBusy,
          onPressed: widget.isBusy ? null : () => widget.onChoose(_chosen),
        ),
      ],
    );
  }
}

enum _RegisterStep { account, birth, consent }

String _legalName(BuildContext context, LegalDocType type) {
  final l10n = context.l10n;
  return switch (type) {
    LegalDocType.terms => l10n.legalTerms,
    LegalDocType.privacy => l10n.legalPrivacy,
    LegalDocType.communityGuidelines => l10n.legalGuidelines,
    _ => l10n.legalOther,
  };
}

String? _legalPath(LegalDocType type) => switch (type) {
  LegalDocType.terms => '/legal/terms',
  LegalDocType.privacy => '/legal/privacy',
  LegalDocType.communityGuidelines => '/legal/guidelines',
  _ => null,
};

/// The first sign-in with Google or Apple makes a new account: the same age gate and documents as the e-mail registration
/// (BR-1406), then `POST /auth/oauth-registration` with the ticket of the server.
class _OAuthProfileStep extends ConsumerStatefulWidget {
  const _OAuthProfileStep({
    required this.ticket,
    required this.suggestedName,
    required this.isBusy,
    required this.error,
    required this.onSubmit,
  });

  final String ticket;
  final String? suggestedName;
  final bool isBusy;
  final String? error;
  final ValueChanged<CompleteOAuthRequest> onSubmit;

  @override
  ConsumerState<_OAuthProfileStep> createState() => _OAuthProfileStepState();
}

class _OAuthProfileStepState extends ConsumerState<_OAuthProfileStep> {
  late final _name = TextEditingController(text: widget.suggestedName ?? '');
  int? _month;
  int? _year;
  final Set<LegalDocType> _accepted = {};
  bool _marketing = false;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    return AsyncBody(
      value: ref.watch(authConfigProvider),
      onRetry: () => retryPage(ref, () => ref.invalidate(authConfigProvider)),
      data: (context, config) {
        final month = _month;
        final year = _year;
        final ready =
            month != null &&
            year != null &&
            config.requiredDocuments.every((document) => _accepted.contains(document.docType));
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: AppSpacing.s4,
          children: [
            Text(l10n.authBirthTitle, style: context.text.headlineMd.copyWith(color: t.textPrimary)),
            Text(l10n.authBirthBody, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
            AppInput(label: l10n.oauthDisplayName, controller: _name, enabled: !widget.isBusy),
            AppBirthDateFields(
              month: _month,
              year: _year,
              onChanged: (month, year) => setState(() {
                _month = month;
                _year = year;
              }),
            ),
            for (final document in config.requiredDocuments)
              AppConsentCheckbox(
                label: l10n.authAccept(_legalName(context, document.docType)),
                value: _accepted.contains(document.docType),
                onChanged: widget.isBusy
                    ? null
                    : (on) => setState(
                        () => on ? _accepted.add(document.docType) : _accepted.remove(document.docType),
                      ),
                links: [
                  if (_legalPath(document.docType) case final path?)
                    (_legalName(context, document.docType), () => context.push(path)),
                ],
              ),
            AppToggle.checkbox(
              label: l10n.authMarketing,
              value: _marketing,
              onChanged: widget.isBusy ? null : (on) => setState(() => _marketing = on),
            ),
            if (widget.error case final error?) AppBanner(variant: AppBannerVariant.danger, body: error),
            AppButton.primary(
              label: l10n.accountCreate,
              size: AppButtonSize.lg,
              fullWidth: true,
              loading: widget.isBusy,
              onPressed: widget.isBusy || !ready
                  ? null
                  : () {
                      final name = _name.text.trim();
                      widget.onSubmit(
                        CompleteOAuthRequest(
                          ticket: widget.ticket,
                          displayName: name.isEmpty
                              ? null
                              : (name.length > 50 ? name.substring(0, 50) : name),
                          birthMonth: '$year-${'$month'.padLeft(2, '0')}',
                          acceptedDocuments: [
                            for (final document in config.requiredDocuments)
                              if (_accepted.contains(document.docType)) document,
                          ],
                          marketingEmailOptIn: _marketing,
                          uiLocale: l10n.localeName,
                        ),
                      );
                    },
            ),
          ],
        );
      },
    );
  }
}

/// V26 in three steps: email and password, month and year of birth (the server decides on the age, BR-1401), then the
/// documents to accept and an unticked marketing choice.
class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({this.from, super.key});

  final String? from;

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> with _SignInSteps<RegisterScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  _RegisterStep _step = _RegisterStep.account;
  int? _month;
  int? _year;
  final Set<LegalDocType> _accepted = {};
  bool _marketing = false;
  bool _isBusy = false;
  bool _isSent = false;
  String? _error;
  String? _emailError;
  String? _passwordError;

  String get _next => safeNext(widget.from);

  @override
  String get next => _next;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _toBirth(AuthConfig config) {
    final l10n = context.l10n;
    final password = _password.text;
    setState(() {
      _emailError = _email.text.trim().contains('@') ? null : l10n.authEmailInvalid;
      _passwordError = password.length < config.password.minLength
          ? l10n.authPasswordShort(config.password.minLength)
          : password.length > config.password.maxLength
          ? l10n.authPasswordLong(config.password.maxLength)
          : null;
      if (_emailError == null && _passwordError == null) _step = _RegisterStep.birth;
    });
  }

  Future<void> _submit(AuthConfig config) async {
    final l10n = context.l10n;
    final month = _month;
    final year = _year;
    if (month == null || year == null) return;
    setState(() {
      _isBusy = true;
      _error = null;
    });
    final api = ref.read(apiProvider);
    try {
      final result = await api.auth.register(
        body: RegisterRequest(
          email: _email.text.trim(),
          password: _password.text,
          birthMonth: '$year-${'$month'.padLeft(2, '0')}',
          acceptedDocuments: [
            for (final document in config.requiredDocuments)
              if (_accepted.contains(document.docType)) document,
          ],
          marketingEmailOptIn: _marketing,
          uiLocale: l10n.localeName,
        ),
      );
      if (!mounted) return;
      switch (result) {
        case RegisterResultAuthenticated(:final session):
          final target = await finishSignIn(ref, session, next: _next);
          if (mounted) context.go(target);
        case RegisterResultCheckEmail():
          setState(() => _isSent = true);
        case RegisterResultUnknown():
          setState(() => _error = l10n.errServer);
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = errorText(l10n, e));
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  String _documentName(LegalDocType type) => _legalName(context, type);

  String? _documentPath(LegalDocType type) => _legalPath(type);

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final config = ref.watch(authConfigProvider);
    final steps = _RegisterStep.values.length;
    // Google or Apple answered: its next step (profile of the new account, second factor, device limit).
    if (pendingStep(context) case final step?) {
      return _AuthPage(title: l10n.accountCreate, children: [step]);
    }
    return PopScope(
      canPop: _step == _RegisterStep.account || _isSent,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) setState(() => _step = _RegisterStep.values[_step.index - 1]);
      },
      child: _AuthPage(
        title: l10n.accountCreate,
        children: [
          AsyncBody(
            value: config,
            onRetry: () => retryPage(ref, () => ref.invalidate(authConfigProvider)),
            data: (context, config) {
              if (!config.registrationOpen) {
                return AppEmptyState(
                  icon: AppIcons.info,
                  title: l10n.accountCreate,
                  body: l10n.errRegistration,
                );
              }
              if (_isSent) {
                return AppEmptyState(
                  icon: AppIcons.checkCircle,
                  title: l10n.authCheckEmailTitle,
                  body: l10n.authCheckEmailBody(_email.text.trim()),
                );
              }
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: AppSpacing.s4,
                children: [
                  Text(
                    l10n.stepOf('${_step.index + 1}', '$steps'),
                    style: context.text.labelMd.copyWith(color: t.textSecondary),
                  ),
                  ...switch (_step) {
                    _RegisterStep.account => [
                      OAuthButtons(enabled: !isBusy, onCredential: signInWith, onError: showError),
                      if (error case final error?) AppBanner(variant: AppBannerVariant.danger, body: error),
                      AppInput(
                        label: l10n.authEmail,
                        controller: _email,
                        type: AppInputType.email,
                        error: _emailError,
                        isRequired: true,
                        textInputAction: TextInputAction.next,
                      ),
                      AppInput(
                        label: l10n.authPassword,
                        controller: _password,
                        type: AppInputType.newPassword,
                        error: _passwordError,
                        helper: l10n.authPasswordShort(config.password.minLength),
                        isRequired: true,
                        onSubmitted: (_) => _toBirth(config),
                      ),
                      AppButton.primary(
                        label: l10n.authContinue,
                        size: AppButtonSize.lg,
                        fullWidth: true,
                        onPressed: () => _toBirth(config),
                      ),
                      AppButton(
                        label: l10n.authHaveAccount,
                        variant: AppButtonVariant.link,
                        onPressed: () => context.pushReplacement(
                          Uri(path: '/login', queryParameters: {'next': _next}).toString(),
                        ),
                      ),
                    ],
                    _RegisterStep.birth => [
                      Text(
                        l10n.authBirthTitle,
                        style: context.text.headlineMd.copyWith(color: t.textPrimary),
                      ),
                      Text(l10n.authBirthBody, style: context.text.bodyMd.copyWith(color: t.textSecondary)),
                      AppBirthDateFields(
                        month: _month,
                        year: _year,
                        onChanged: (month, year) => setState(() {
                          _month = month;
                          _year = year;
                        }),
                      ),
                      AppButton.primary(
                        label: l10n.authContinue,
                        size: AppButtonSize.lg,
                        fullWidth: true,
                        onPressed: _month == null || _year == null
                            ? null
                            : () => setState(() => _step = _RegisterStep.consent),
                      ),
                    ],
                    _RegisterStep.consent => [
                      for (final document in config.requiredDocuments)
                        AppConsentCheckbox(
                          label: l10n.authAccept(_documentName(document.docType)),
                          value: _accepted.contains(document.docType),
                          onChanged: _isBusy
                              ? null
                              : (on) => setState(
                                  () => on
                                      ? _accepted.add(document.docType)
                                      : _accepted.remove(document.docType),
                                ),
                          links: [
                            if (_documentPath(document.docType) case final path?)
                              (_documentName(document.docType), () => context.push(path)),
                          ],
                        ),
                      AppToggle.checkbox(
                        label: l10n.authMarketing,
                        value: _marketing,
                        onChanged: _isBusy ? null : (on) => setState(() => _marketing = on),
                      ),
                      if (_error case final error?) AppBanner(variant: AppBannerVariant.danger, body: error),
                      AppButton.primary(
                        label: l10n.accountCreate,
                        size: AppButtonSize.lg,
                        fullWidth: true,
                        loading: _isBusy,
                        onPressed:
                            _isBusy ||
                                config.requiredDocuments.any(
                                  (document) => !_accepted.contains(document.docType),
                                )
                            ? null
                            : () => unawaited(_submit(config)),
                      ),
                    ],
                  },
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

/// Asks for a link to set a new password. The answer is the same whether an account exists or not.
class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _email = TextEditingController();
  bool _isBusy = false;
  bool _isSent = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final l10n = context.l10n;
    if (!_email.text.contains('@')) return setState(() => _error = l10n.authEmailInvalid);
    setState(() {
      _isBusy = true;
      _error = null;
    });
    try {
      await ref.read(apiProvider).auth.forgotPassword(body: ForgotPasswordRequest(email: _email.text.trim()));
      if (mounted) setState(() => _isSent = true);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = errorText(l10n, e));
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return _AuthPage(
      title: l10n.authForgot,
      children: _isSent
          ? [
              AppEmptyState(
                icon: AppIcons.checkCircle,
                title: l10n.authCheckEmailTitle,
                body: l10n.authResetSent(_email.text.trim()),
              ),
            ]
          : [
              AppInput(
                label: l10n.authEmail,
                controller: _email,
                type: AppInputType.email,
                error: _error,
                enabled: !_isBusy,
                onSubmitted: (_) => unawaited(_submit()),
              ),
              const SizedBox(height: AppSpacing.s5),
              AppButton.primary(
                label: l10n.authSendLink,
                size: AppButtonSize.lg,
                fullWidth: true,
                loading: _isBusy,
                onPressed: _isBusy ? null : () => unawaited(_submit()),
              ),
            ],
    );
  }
}

/// V27: the link from the email opens here with its token.
class ResetPasswordScreen extends ConsumerStatefulWidget {
  const ResetPasswordScreen({required this.token, super.key});

  final String? token;

  @override
  ConsumerState<ResetPasswordScreen> createState() => _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends ConsumerState<ResetPasswordScreen>
    with _SignInSteps<ResetPasswordScreen> {
  final _password = TextEditingController();

  @override
  String get next => '/profile';

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final token = widget.token;
    final step = pendingStep(context);
    return _AuthPage(
      title: l10n.authNewPassword,
      children: token == null || token.isEmpty
          ? [
              AppEmptyState(
                icon: AppIcons.alert,
                title: l10n.authNewPassword,
                body: l10n.errLinkExpired,
                action: AppButton.primary(
                  label: l10n.authForgot,
                  onPressed: () => context.go('/forgot-password'),
                ),
              ),
            ]
          : step != null
          ? [step]
          : [
              AppInput(
                label: l10n.authNewPassword,
                controller: _password,
                type: AppInputType.newPassword,
                error: error,
                enabled: !isBusy,
              ),
              const SizedBox(height: AppSpacing.s5),
              AppButton.primary(
                label: l10n.actionSave,
                size: AppButtonSize.lg,
                fullWidth: true,
                loading: isBusy,
                onPressed: isBusy
                    ? null
                    : () {
                        final auth = ref.read(apiProvider).auth;
                        unawaited(
                          run(
                            () => auth.resetPassword(
                              body: ResetPasswordRequest(token: token, newPassword: _password.text),
                            ),
                          ),
                        );
                      },
              ),
            ],
    );
  }
}

/// After a sign-in: keep what the guest watched, saved and liked in the account, or leave it (C-AUTH guest merge).
class MergeScreen extends ConsumerStatefulWidget {
  const MergeScreen({this.next, super.key});

  final String? next;

  @override
  ConsumerState<MergeScreen> createState() => _MergeScreenState();
}

final _mergePreviewProvider = FutureProvider.autoDispose<GuestMergePreview>(
  (ref) => ref.watch(apiProvider).users.previewGuestMerge(),
);

class _MergeScreenState extends ConsumerState<MergeScreen> {
  bool _isBusy = false;

  Future<void> _answer(GuestMergePreviewOffer offer, {required bool accept}) async {
    setState(() => _isBusy = true);
    final api = ref.read(apiProvider);
    final session = ref.read(sessionManagerProvider);
    try {
      await api.users.mergeGuest(
        body: GuestMergeRequest(guestSessionId: offer.guestSessionId, accept: accept),
      );
      await session.forgetGuest();
      if (mounted) context.go(safeNext(widget.next));
    } on ApiException catch (e) {
      if (mounted) showActionError(context, e);
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final preview = ref.watch(_mergePreviewProvider);
    return _AuthPage(
      title: l10n.mergeTitle,
      children: [
        AsyncBody(
          value: preview,
          onRetry: () => retryPage(ref, () => ref.invalidate(_mergePreviewProvider)),
          data: (context, preview) {
            final offer = preview.offer;
            if (offer == null) {
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (context.mounted) context.go(safeNext(widget.next));
              });
              return const SizedBox.shrink();
            }
            return AppMergePrompt(
              episodes: offer.counts.episodesInProgress,
              favorites: offer.counts.favorites,
              likes: offer.counts.likes,
              loading: _isBusy,
              onKeep: _isBusy ? null : () => unawaited(_answer(offer, accept: true)),
              onStartFresh: _isBusy ? null : () => unawaited(_answer(offer, accept: false)),
            );
          },
        ),
      ],
    );
  }
}
