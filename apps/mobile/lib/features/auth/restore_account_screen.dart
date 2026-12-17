import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_format.dart';
import '../../ui/app_icons.dart';
import '../common/page_states.dart';
import '../profile/profile_screen.dart';
import 'sign_in_flow.dart';

/// V25, pending deletion (BR-1430): the account waits for its deletion and the server refuses everything else. Restoring it
/// opens the app again and leads on to [next]; signing out leaves the deletion to its date.
class RestoreAccountScreen extends ConsumerStatefulWidget {
  const RestoreAccountScreen({this.next, super.key});

  final String? next;

  @override
  ConsumerState<RestoreAccountScreen> createState() => _RestoreAccountScreenState();
}

class _RestoreAccountScreenState extends ConsumerState<RestoreAccountScreen> {
  bool _isBusy = false;

  Future<void> _restore() async {
    setState(() => _isBusy = true);
    try {
      await ref.read(apiProvider).users.restoreAccount();
      final target = await afterSignIn(ref, next: safeNext(widget.next, fallback: '/'));
      if (!mounted) return;
      AppToasts.show(context, AppToast(context.l10n.restoreDone, variant: AppToastVariant.success));
      // In this order: the gate opens, the pages that were refused load again, and the router leaves this page for [target].
      ref.read(appGateProvider.notifier).open();
      ref.read(accountRestoredProvider.notifier).happened();
      context.go(target);
    } on ApiException catch (e) {
      if (mounted) showActionError(context, e);
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _signOut() async {
    setState(() => _isBusy = true);
    await signOut(ref);
    if (mounted) context.go('/profile');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final date = ref.watch(meProvider).value?.deletionScheduledFor;
    return Scaffold(
      body: SafeArea(
        child: AppEmptyState(
          icon: AppIcons.alert,
          title: l10n.restoreTitle,
          body: date == null ? l10n.restoreBodyOpen : l10n.restoreBody(AppFormat.of(context).date(date)),
          action: AppButton.primary(
            label: l10n.restoreAction,
            loading: _isBusy,
            onPressed: _isBusy ? null : () => unawaited(_restore()),
          ),
          secondaryAction: AppButton(
            label: l10n.accountSignOut,
            variant: AppButtonVariant.ghost,
            onPressed: _isBusy ? null : () => unawaited(_signOut()),
          ),
        ),
      ),
    );
  }
}
