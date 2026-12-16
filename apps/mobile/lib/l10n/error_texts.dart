import '../core/api/api_exception.dart';
import '../generated/contract.g.dart';
import 'generated/app_localizations.dart';

/// What a person reads about a failed call: the cause and the next step, never a code or a status (BRAND 3).
///
/// Screens with a better answer handle the code themselves first, for example "Get coins" for too few coins.
String errorText(AppLocalizations l10n, ApiException error) {
  if (_texts[error.code] case final text?) return text(l10n);
  if (error.isConnectionProblem) return l10n.errNetwork;
  return switch (error.status) {
    401 => l10n.errSignInAgain,
    403 => l10n.errForbidden,
    404 || 410 => l10n.errNotFound,
    409 => l10n.errChanged,
    429 => _tooMany(l10n, error.retryAfter),
    _ => l10n.errServer,
  };
}

String _tooMany(AppLocalizations l10n, Duration? wait) => wait == null || wait.inSeconds < 60
    ? l10n.errTooMany
    : l10n.errTooManyMinutes((wait.inSeconds / 60).ceil());

final Map<ApiErrorCode, String Function(AppLocalizations)> _texts = {
  for (final code in const [ApiErrorCode.networkError, ApiErrorCode.timeout]) code: (l) => l.errNetwork,
  for (final code in const [ApiErrorCode.validationFailed, ApiErrorCode.unknownField])
    code: (l) => l.errFields,
  for (final code in const [ApiErrorCode.integrationAwaitingConfiguration, ApiErrorCode.featureDisabled])
    code: (l) => l.errNotReady,
  for (final code in const [
    ApiErrorCode.unauthorized,
    ApiErrorCode.tokenExpired,
    ApiErrorCode.refreshTokenInvalid,
  ])
    code: (l) => l.errSignInAgain,
  for (final code in const [ApiErrorCode.geoBlocked, ApiErrorCode.regionNotServed])
    code: (l) => l.lockedRegion,
  for (final code in const [ApiErrorCode.uploadRejected, ApiErrorCode.unsupportedMediaType])
    code: (l) => l.errFileType,
  for (final code in const [ApiErrorCode.withdrawalAckRequired, ApiErrorCode.renewalConsentRequired])
    code: (l) => l.errConsentNeeded,
  for (final code in const [ApiErrorCode.referralCodeInvalid, ApiErrorCode.referralNotEligible])
    code: (l) => l.errReferral,
  ApiErrorCode.appUpdateRequired: (l) => l.updateTitle,
  ApiErrorCode.refreshTokenReused: (l) => l.errSignedOutSecurity,
  ApiErrorCode.payloadTooLarge: (l) => l.errTooLarge,
  ApiErrorCode.invalidCredentials: (l) => l.errCredentials,
  ApiErrorCode.reauthRequired: (l) => l.errConfirmIdentity,
  ApiErrorCode.mfaCodeInvalid: (l) => l.errCode,
  ApiErrorCode.linkInvalid: (l) => l.errLinkExpired,
  ApiErrorCode.signInTicketInvalid: (l) => l.errStepExpired,
  ApiErrorCode.oauthTokenInvalid: (l) => l.errProviderRefused,
  ApiErrorCode.oauthLinkRequired: (l) => l.errProviderPasswordFirst,
  ApiErrorCode.oauthAlreadyLinked: (l) => l.errProviderTaken,
  ApiErrorCode.lastSignInMethod: (l) => l.errLastSignIn,
  ApiErrorCode.registrationRefused: (l) => l.errRegistration,
  ApiErrorCode.passwordRejected: (l) => l.errPassword,
  ApiErrorCode.emailNotVerified: (l) => l.errEmailFirst,
  ApiErrorCode.accountSuspended: (l) => l.errSuspended,
  ApiErrorCode.accountPendingDeletion: (l) => l.errDeletionPlanned,
  ApiErrorCode.legalAcceptanceRequired: (l) => l.errTerms,
  ApiErrorCode.adultRequired: (l) => l.errAdult,
  ApiErrorCode.dataExportTooSoon: (l) => l.errExportSoon,
  ApiErrorCode.languageNotSupported: (l) => l.errLanguage,
  ApiErrorCode.entitlementRequired: (l) => l.errLocked,
  ApiErrorCode.notPublished: (l) => l.playerErrorGone,
  ApiErrorCode.ratingRestricted: (l) => l.lockedRating,
  ApiErrorCode.accountRestricted: (l) => l.lockedAccount,
  ApiErrorCode.streamLimit: (l) => l.playerStreamLimitTitle,
  ApiErrorCode.priceChanged: (l) => l.errPriceChanged,
  ApiErrorCode.insufficientCoins: (l) => l.errCoins,
  ApiErrorCode.unlockMethodUnavailable: (l) => l.errUnlockWay,
  ApiErrorCode.walletFrozen: (l) => l.lockedWalletReview,
  ApiErrorCode.claimNotOpen: (l) => l.errClaimEarly,
  ApiErrorCode.deviceAlreadyClaimed: (l) => l.errClaimedDevice,
  ApiErrorCode.earnCapReached: (l) => l.errEarnCap,
  ApiErrorCode.tzChangeLimit: (l) => l.errTimeZone,
  ApiErrorCode.taskNotCompleted: (l) => l.errTaskOpen,
  ApiErrorCode.taskClaimClosed: (l) => l.errTaskClosed,
  ApiErrorCode.rewardsUnavailable: (l) => l.errRewards,
  ApiErrorCode.rewardLimitReached: (l) => l.adBlockedLimit,
  ApiErrorCode.alreadyEntitled: (l) => l.errAlreadyOpen,
  ApiErrorCode.adNotEligible: (l) => l.adBlockedNow,
  ApiErrorCode.adCapDaily: (l) => l.adBlockedDay,
  ApiErrorCode.sessionInProgress: (l) => l.adBlockedRunning,
  ApiErrorCode.promoCodeInvalid: (l) => l.errPromoInvalid,
  ApiErrorCode.promoAlreadyRedeemed: (l) => l.errPromoUsed,
  ApiErrorCode.promoNotEligible: (l) => l.errPromoEligible,
  ApiErrorCode.promoExhausted: (l) => l.errPromoEnded,
  ApiErrorCode.productNotAvailable: (l) => l.errProduct,
  ApiErrorCode.purchaseNotVerified: (l) => l.errPurchase,
  ApiErrorCode.purchaseLimitReached: (l) => l.errPurchaseLimit,
  ApiErrorCode.purchasesBlocked: (l) => l.errPurchasesBlocked,
  ApiErrorCode.subscriptionBoundToOtherAccount: (l) => l.errSubscriptionTaken,
  ApiErrorCode.refundNotEligible: (l) => l.errRefund,
  ApiErrorCode.reportLimit: (l) => l.errReportLimit,
};
