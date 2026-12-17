import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../generated/models.g.dart';
import '../../router/app_pages.dart';

/// Where a page that asked for an account leads back to. Only own paths: an address from a link must not lead outside.
String safeNext(String? next, {String fallback = '/profile'}) {
  if (next == null || !next.startsWith('/') || next.startsWith('//')) return fallback;
  return next;
}

/// The end of every successful sign-in or sign-up. Progress watched as a guest is sent first, while it still belongs to the
/// guest session, so that a merge can take it along. Returns where to go: the question whether to restore an account that
/// waits for its deletion (V25), the merge question when the guest session has something to keep (C-AUTH guest merge),
/// otherwise [next].
Future<String> finishSignIn(WidgetRef ref, AuthSession session, {required String next}) async {
  await ref.read(progressQueueProvider).flush();
  await ref.read(sessionManagerProvider).signedIn(session);
  try {
    final me = await ref.read(apiProvider).users.getMe();
    if (me.status == UserStatus.pendingDeletion) {
      // Every other call would be refused until the person decides.
      ref.read(appGateProvider.notifier).close(AppGate.pendingDeletion);
      return Uri(path: AppPaths.accountRestore, queryParameters: {'next': next}).toString();
    }
  } on ApiException catch (e, stack) {
    // A refusal of a later call still leads to the right page through the gate.
    if (!e.isTemporary) ref.read(errorReporterProvider).report(e, stack, context: 'auth.me');
  }
  return afterSignIn(ref, next: next);
}

/// The merge question when the guest session of this device has something to keep, otherwise [next].
Future<String> afterSignIn(WidgetRef ref, {required String next}) async {
  try {
    final preview = await ref.read(apiProvider).users.previewGuestMerge();
    if (preview.offer != null) return Uri(path: '/merge', queryParameters: {'next': next}).toString();
  } on ApiException catch (e, stack) {
    // The account works without the merge; the guest's watching stays on this device's guest session.
    ref.read(errorReporterProvider).report(e, stack, context: 'auth.mergePreview');
  }
  return next;
}

/// Sends what was watched while it still belongs to the account, then signs out. What did not reach the server stays on
/// the device for this account only, and goes out at its next sign-in.
Future<void> signOut(WidgetRef ref) async {
  await ref.read(progressQueueProvider).flush();
  await ref.read(sessionManagerProvider).signOut();
}
