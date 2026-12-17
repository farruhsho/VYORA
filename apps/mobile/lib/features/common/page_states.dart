import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../core/session/session_manager.dart';
import '../../l10n/error_texts.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icons.dart';

/// Whose data a screen shows. Lists watch it, so they load again after a sign-in, a sign-out, a merge, and after the account
/// was restored, when what the server refused before is allowed again.
final personProvider = Provider<String?>((ref) {
  final owner = ref.watch(sessionProvider.select((session) => session.ownerKey));
  final restored = ref.watch(accountRestoredProvider);
  return owner == null || restored == 0 ? owner : '$owner#$restored';
});

/// How often an account was restored in this run of the app.
final accountRestoredProvider = NotifierProvider<AccountRestored, int>(AccountRestored.new);

final class AccountRestored extends Notifier<int> {
  @override
  int build() => 0;

  void happened() => state++;
}

/// Waits until there is a guest session or an account, because every call of the catalogue needs one of them. When none
/// could be created, the page shows that error and its "Try again" starts the session again.
Future<void> sessionReady(Ref ref) {
  if (ref.watch(personProvider) != null) return Future.value();
  final session = ref.read(sessionProvider);
  if (session is SessionUnavailable) return Future.error(session.error);
  // The provider is built again when the session arrives; this future is then forgotten.
  return Completer<void>().future;
}

/// Calls [load] again, and the session first when that is what failed.
void retryPage(WidgetRef ref, VoidCallback load) {
  if (ref.read(sessionProvider) is SessionUnavailable) unawaited(ref.read(sessionManagerProvider).start());
  load();
}

/// The standard states of SCREENS 0.2 for one [AsyncValue]: data stays on screen while it loads again, a placeholder
/// appears only after 300 ms, and an error says what happened and what helps.
class AsyncBody<T> extends StatelessWidget {
  const AsyncBody({required this.value, required this.data, required this.onRetry, this.loading, super.key});

  final AsyncValue<T> value;
  final Widget Function(BuildContext context, T value) data;
  final VoidCallback onRetry;

  /// The skeleton in the final layout. Null = an empty page.
  final Widget? loading;

  @override
  Widget build(BuildContext context) {
    if (value.hasValue) return data(context, value.requireValue);
    if (value.error case final Object error) return ErrorView(error: error, onRetry: onRetry);
    return DelayedReveal(child: loading ?? const SizedBox.shrink());
  }
}

/// What failed and what helps: the connection, or a reference for support. Never a code or a status.
class ErrorView extends StatelessWidget {
  const ErrorView({required this.error, required this.onRetry, super.key});

  final Object error;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final error = this.error;
    final api = error is ApiException ? error : null;
    final isOffline = api?.isConnectionProblem ?? false;
    return AppEmptyState(
      icon: isOffline ? AppIcons.offline : AppIcons.alert,
      title: isOffline ? l10n.offlineTitle : l10n.errorPageTitle,
      body: isOffline ? l10n.offlineBody : (api == null ? l10n.errorPageBody : errorText(l10n, api)),
      reference: api?.requestId == null ? null : l10n.errorReference(api!.requestId!),
      action: onRetry == null ? null : AppButton.primary(label: l10n.actionRetry, onPressed: onRetry),
    );
  }
}

/// Shows [child] only when loading takes longer than [delay], so fast answers do not flicker (SCREENS 0.2 L).
class DelayedReveal extends StatefulWidget {
  const DelayedReveal({required this.child, this.delay = AppDurations.skeletonDelay, super.key});

  final Widget child;
  final Duration delay;

  @override
  State<DelayedReveal> createState() => _DelayedRevealState();
}

class _DelayedRevealState extends State<DelayedReveal> {
  late final Timer _timer;
  bool _isShown = false;

  @override
  void initState() {
    super.initState();
    _timer = Timer(widget.delay, () => setState(() => _isShown = true));
  }

  @override
  void dispose() {
    _timer.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _isShown
      ? Semantics(label: context.l10n.loading, liveRegion: true, child: widget.child)
      : const SizedBox.shrink();
}

/// "You're offline" above a page that shows what it has (SCREENS 0.2 Off).
class OfflineBanner extends ConsumerWidget {
  const OfflineBanner({this.padding = const EdgeInsets.fromLTRB(16, 8, 16, 0), super.key});

  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (ref.watch(onlineProvider)) return const SizedBox.shrink();
    return Padding(
      padding: padding,
      child: AppBanner(
        body: context.l10n.offlineBanner,
        variant: AppBannerVariant.warning,
        icon: AppIcons.offline,
      ),
    );
  }
}

/// Toast for a failed action. The screen keeps what it showed before.
void showActionError(BuildContext context, Object error) {
  final l10n = context.l10n;
  AppToasts.show(
    context,
    AppToast(error is ApiException ? errorText(l10n, error) : l10n.errServer, variant: AppToastVariant.error),
  );
}
