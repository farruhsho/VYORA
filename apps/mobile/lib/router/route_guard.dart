import '../app/providers.dart';
import 'app_pages.dart';

/// Pages that need an account (NAVIGATION 5.3). The text is the reason that the sign-in page explains.
const _accountPages = {
  '/rewards/ad': 'reward',
  '/my-list/following': 'list',
  '/my-list/unlocked': 'list',
  '/wallet': 'wallet',
  '/notifications': 'notifications',
  '/settings/security': 'settings',
  '/settings/account': 'settings',
  '/settings/notifications': 'settings',
  '/settings/delete-account': 'settings',
  '/support/tickets': 'support',
  '/merge': 'settings',
};

/// Pages where coins or money move: the current terms must be accepted first.
const _moneyPages = ['/wallet', '/premium', '/rewards/ad'];

/// Still open to a suspended account.
const _openWhenSuspended = ['/support', '/legal', '/settings/language', AppPaths.accountSuspended];

/// Still open to an account that waits for its deletion: the server allows only these (`allowRestricted`).
const _openWhenPendingDeletion = ['/support', '/legal', '/settings/language', AppPaths.accountRestore];

/// Where [uri] leads instead, or null when it may open. Navigation only: the server decides what a person can do.
String? guardRoute(Uri uri, {required AppGate gate, required bool hasAccount}) {
  final path = uri.path;
  bool isIn(String page) => path == page || path.startsWith('$page/');

  switch (gate) {
    case AppGate.updateRequired:
      return path == AppPaths.updateRequired ? null : AppPaths.updateRequired;
    case AppGate.regionNotServed:
      // The law may ask for these pages everywhere.
      final stays = path == AppPaths.regionUnavailable || isIn('/legal') || isIn('/support');
      return stays ? null : AppPaths.regionUnavailable;
    case AppGate.accountSuspended:
      return _openWhenSuspended.any(isIn) ? null : AppPaths.accountSuspended;
    case AppGate.pendingDeletion:
      if (_openWhenPendingDeletion.any(isIn)) return null;
      return Uri(path: AppPaths.accountRestore, queryParameters: {'next': '$uri'}).toString();
    case AppGate.termsChanged:
      if (_moneyPages.any(isIn)) {
        return Uri(path: AppPaths.acceptTerms, queryParameters: {'next': '$uri'}).toString();
      }
    case AppGate.open:
      const closed = [
        AppPaths.updateRequired,
        AppPaths.regionUnavailable,
        AppPaths.accountSuspended,
        AppPaths.accountRestore,
      ];
      if (closed.contains(path)) return '/';
  }
  if (!hasAccount) {
    for (final MapEntry(key: page, value: reason) in _accountPages.entries) {
      if (isIn(page)) {
        return Uri(path: AppPaths.auth, queryParameters: {'from': '$uri', 'reason': reason}).toString();
      }
    }
  }
  return null;
}
