import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show KeepAliveLink;

import '../../app/providers.dart';
import '../../core/ads/rewarded_ads.dart';
import '../../core/api/api_exception.dart';
import '../../core/api/json.dart';
import '../../core/uuid.dart';
import '../../generated/contract.g.dart';
import '../../generated/models.g.dart';
import '../common/page_states.dart';
import '../series/series_data.dart';
import 'unlock_data.dart';

enum AdUnlockStep {
  idle,

  /// Consent and the ad session of the server.
  starting,

  /// The SDK loads the ad.
  loading,

  /// The ad of the network is on the screen.
  showing,

  /// The SDK says the ad ended; the app waits for the server, every 2 s for 30 s (BR-506).
  confirming,

  /// No word of the server after 30 s. The person may go on; the episode opens when the proof arrives.
  pending,
  unlocked,
  failed,
}

/// Why an ad opened nothing. Each one has its message; none of them costs a slot of the day.
enum AdUnlockProblem {
  /// The network had no ad.
  noFill,

  /// Closed before the end.
  closedEarly,
  offline,

  /// The SDK failed, or the ad did not load within 10 s.
  adError,

  /// The app ended while the ad ran.
  interrupted,

  /// The network sent no proof before the ad session ended.
  expired,
  limitReached,

  /// Another ad of this account runs, here or on another device.
  inProgress,

  /// The consent form could not be answered.
  consent,

  /// The server or this build offers no ad unlock now.
  notAvailable,

  /// Any other refusal of the server: [AdUnlockState.error] names it.
  refused,
}

@immutable
final class AdUnlockState {
  const AdUnlockState({this.step = AdUnlockStep.idle, this.problem, this.error, this.quota});

  final AdUnlockStep step;
  final AdUnlockProblem? problem;

  /// The refusal of the server; for [AdUnlockProblem.limitReached] its details name the period and when it ends.
  final ApiException? error;

  /// After the unlock, or a limit reached at the proof: the counts of the server.
  final AccessRewardQuota? quota;

  /// A tap starts nothing new now.
  bool get isBusy => switch (step) {
    AdUnlockStep.starting ||
    AdUnlockStep.loading ||
    AdUnlockStep.showing ||
    AdUnlockStep.confirming ||
    AdUnlockStep.pending => true,
    _ => false,
  };
}

/// One rewarded ad that opens one episode (BR-214, USER_FLOWS F09, SCREENS V15). The app waits for the word of the server,
/// never for that of the ad SDK: what the SDK says is only reported (BR-506).
final adUnlockProvider = NotifierProvider.autoDispose.family<AdUnlockController, AdUnlockState, String>(
  AdUnlockController.new,
);

enum _Outcome { earned, closedEarly, noFill, network, error, timedOut, cancelled }

final class AdUnlockController extends Notifier<AdUnlockState> {
  AdUnlockController(this.episodeId);

  final String episodeId;

  static const loadTimeout = Duration(seconds: 10);
  static const pollEvery = Duration(seconds: 2);
  static const fastPolls = 15;
  static const slowPollEvery = Duration(seconds: 15);

  /// The life of an ad session (BR-502). An unlock found again later is no news: only the resolver says what is open.
  static const recentUnlock = Duration(hours: 1);

  /// The attempt this phone started and has not seen end, so that it is found again after the app was killed.
  static const attemptKey = 'ads.attempt';

  /// While an ad runs or the first 30 s of waiting, the flow outlives a sheet that closes.
  KeepAliveLink? _alive;

  /// The key of a start whose answer was lost; the next tap sends it again (BR-354).
  String? _startKey;

  /// A new run makes every older one stop.
  int _run = 0;
  VoidCallback? _stopLoading;

  /// Reports go out in the order the SDK said them.
  Future<void> _reports = Future.value();

  @override
  AdUnlockState build() {
    // Another person on this phone starts from nothing; what ran for the one before stops.
    final person = ref.watch(personProvider);
    ref.onDispose(() {
      _run++;
      _release();
    });
    // Open by whatever way: an attempt kept for this episode has nothing left to tell.
    ref.listen(episodeAccessProvider(episodeId), fireImmediately: true, (_, next) {
      if (next.value?.decision is AccessDecisionAllow) unawaited(_forget());
    });
    if (person != null) unawaited(_recover(_run));
    return const AdUnlockState();
  }

  bool _isStale(int run) => !ref.mounted || run != _run;

  /// The person tapped "Watch an ad to unlock" (BR-500). Nothing else calls this.
  Future<void> watchAd() async {
    if (state.isBusy) return;
    final run = ++_run;
    _alive ??= ref.keepAlive();
    state = const AdUnlockState(step: AdUnlockStep.starting);
    if (!ref.read(onlineProvider)) return _end(AdUnlockProblem.offline);
    final api = ref.read(apiProvider);
    final ads = ref.read(rewardedAdsProvider);
    final errors = ref.read(errorReporterProvider);
    String? sessionId;
    try {
      if (await ref.read(adSdkStatusProvider.future) != AdSdkStatus.ready) {
        if (!_isStale(run)) await _end(AdUnlockProblem.notAvailable);
        return;
      }
      final config = await api.wallet.getAdConfig();
      if (_isStale(run)) return;
      // Whether the law asks for the consent form here is what the offer of the server says (BR-1404).
      final consentRequired = _consentRequired(await ref.read(episodeAccessProvider(episodeId).future));
      if (_isStale(run)) return;
      // Consent comes first. Refusing personal ads only makes the request non-personalised.
      final consent = await ads.consent(consentRequired: consentRequired);
      if (_isStale(run)) return;
      // Only the answer of a form is sent, and the server records it as a consent; where no form applies, nothing is.
      final adConsent = switch (consent) {
        AdConsent.unavailable => null,
        AdConsent.personalized => AdSessionConsent.personalized,
        AdConsent.nonPersonalized => AdSessionConsent.nonPersonalized,
        // Never said where a form is required; if it were, no consent is stored: non-personalised.
        AdConsent.notNeeded => consentRequired ? AdSessionConsent.nonPersonalized : null,
      };
      if (consent == AdConsent.unavailable) return _end(AdUnlockProblem.consent);
      final key = _startKey ??= newUuid();
      final AdSessionCreated session;
      try {
        session = await api.wallet.createAdSession(
          // The answer of the form just shown; the server records it and refuses a start without one where the law asks
          // for a form (BR-1404).
          body: AdSessionRequestContentUnlock(episodeId: episodeId, adConsent: adConsent),
          idempotencyKey: key,
        );
      } on ApiException catch (e) {
        if (!e.isConnectionProblem) _dropKey(key);
        rethrow;
      }
      _dropKey(key);
      if (_isStale(run)) {
        // Cancelled while the server created it: it ends unused and counts for nothing. A newer tap never has this one:
        // the cancel took its key away.
        unawaited(_report(session.id, AdSessionReportRequestEvent.cancelled));
        return;
      }
      sessionId = session.id;
      await _remember(session.id);
      final unit = adUnitFor(
        placementUnit: session.placement.adUnitId,
        isTestUnit: session.placement.isTestUnit,
        useTestUnits: ref.read(adTestUnitsProvider),
        platform: defaultTargetPlatform,
      );
      if (unit == null) {
        await _report(session.id, AdSessionReportRequestEvent.error, code: 'TEST_UNIT_REFUSED');
        return _end(AdUnlockProblem.notAvailable);
      }
      state = const AdUnlockState(step: AdUnlockStep.loading);
      final (outcome, code) = await _play(
        ads,
        RewardedAdRequest(
          adUnitId: unit,
          userId: session.ssv.userId,
          customData: session.ssv.customData,
          nonPersonalized: config.nonPersonalizedOnly || adConsent == AdSessionConsent.nonPersonalized,
        ),
        session.id,
        run,
      );
      await _after(outcome, code, session.id, run);
    } on ApiException catch (e) {
      if (!_isStale(run)) await _refused(e, run);
    } on Object catch (error, stack) {
      // The plugin of the network or the store of the phone failed: the attempt ends, and nothing stays busy.
      errors.report(error, stack, context: 'rewarded ad');
      if (_isStale(run)) return;
      if (sessionId != null) {
        await _report(sessionId, AdSessionReportRequestEvent.error, code: 'CLIENT_EXCEPTION');
      }
      await _end(AdUnlockProblem.adError);
    }
  }

  /// Whether the rewarded-ad offer of the server asks for the consent form first. An offer this app cannot read counts as
  /// asking for it: a non-personalised ad, never a consent the person did not give.
  static bool _consentRequired(AccessResult access) {
    final offers = switch (access.decision) {
      AccessDecisionLocked(:final offers) || AccessDecisionLockedPremium(:final offers) => offers,
      _ => const <AccessOffer>[],
    };
    return offers.whereType<AccessOfferRewardedAd>().firstOrNull?.consentRequired ?? true;
  }

  /// "Cancel" while the ad loads: nothing is shown and nothing is counted.
  Future<void> cancel() async {
    if (state.step != AdUnlockStep.starting && state.step != AdUnlockStep.loading) return;
    // A start still on its way may yet create an attempt: the next tap asks for a new one, never for that one.
    _startKey = null;
    final stop = _stopLoading;
    if (stop != null) {
      stop();
      return;
    }
    _run++;
    _idle();
  }

  /// Plays one ad and says how it ended. [AdFailed] after [AdEarned] still counts as earned: the network may prove it.
  Future<(_Outcome, String?)> _play(RewardedAds ads, RewardedAdRequest request, String sessionId, int run) {
    final done = Completer<(_Outcome, String?)>();
    var isEarned = false;
    void finish(_Outcome outcome, [String? code]) {
      if (!done.isCompleted) done.complete((isEarned ? _Outcome.earned : outcome, code));
    }

    final timeout = Timer(loadTimeout, () {
      finish(_Outcome.timedOut, 'LOAD_TIMEOUT');
      unawaited(ads.cancel());
    });
    _stopLoading = () {
      finish(_Outcome.cancelled);
      unawaited(ads.cancel());
    };
    final errors = ref.read(errorReporterProvider);
    void failed(Object error, StackTrace stack) {
      errors.report(error, stack, context: 'rewarded ad');
      finish(_Outcome.error, 'SDK_EXCEPTION');
    }

    StreamSubscription<AdEvent>? events;
    try {
      events = ads
          .show(request)
          .listen(
            (event) {
              switch (event) {
                case AdShown():
                  timeout.cancel();
                  _stopLoading = null;
                  if (!_isStale(run)) state = const AdUnlockState(step: AdUnlockStep.showing);
                  unawaited(_report(sessionId, AdSessionReportRequestEvent.shown));
                case AdEarned():
                  isEarned = true;
                  unawaited(_report(sessionId, AdSessionReportRequestEvent.earned));
                case AdClosed():
                  finish(_Outcome.closedEarly);
                case AdFailed(:final reason, :final code):
                  finish(switch (reason) {
                    AdFailure.noFill => _Outcome.noFill,
                    AdFailure.network => _Outcome.network,
                    AdFailure.error => _Outcome.error,
                  }, code);
              }
            },
            onError: failed,
            onDone: () => finish(_Outcome.cancelled),
          );
    } on Object catch (error, stack) {
      failed(error, stack);
    }
    return done.future.whenComplete(() {
      timeout.cancel();
      _stopLoading = null;
      unawaited(events?.cancel());
    });
  }

  Future<void> _after(_Outcome outcome, String? code, String sessionId, int run) async {
    if (_isStale(run)) return;
    switch (outcome) {
      case _Outcome.earned:
        state = const AdUnlockState(step: AdUnlockStep.confirming);
        await _reports;
        await _confirm(sessionId, run);
      case _Outcome.cancelled:
        await _report(sessionId, AdSessionReportRequestEvent.cancelled);
        await _forget();
        if (!_isStale(run)) _idle();
      case _Outcome.closedEarly:
        await _report(sessionId, AdSessionReportRequestEvent.dismissed);
        await _end(AdUnlockProblem.closedEarly);
      case _Outcome.noFill:
        await _report(sessionId, AdSessionReportRequestEvent.noFill, code: code);
        await _end(AdUnlockProblem.noFill);
      case _Outcome.network:
        await _report(sessionId, AdSessionReportRequestEvent.error, code: code ?? 'NETWORK');
        await _end(AdUnlockProblem.offline);
      case _Outcome.error || _Outcome.timedOut:
        await _report(sessionId, AdSessionReportRequestEvent.error, code: code);
        await _end(AdUnlockProblem.adError);
    }
  }

  /// Asks the server until it says how the attempt ended: every 2 s for 30 s, then every 15 s while somebody looks.
  Future<void> _confirm(String sessionId, int run) async {
    final api = ref.read(apiProvider);
    for (var poll = 1; ; poll++) {
      await Future<void>.delayed(poll <= fastPolls ? pollEvery : slowPollEvery);
      if (_isStale(run)) return;
      AdSession? session;
      try {
        session = await api.wallet.getAdSession(adSessionId: sessionId);
      } on ApiException catch (e) {
        if (!e.isTemporary) {
          if (!_isStale(run)) await _end(AdUnlockProblem.refused, error: e);
          return;
        }
      }
      if (_isStale(run)) return;
      if (session != null && await _settle(session)) return;
      if (poll == fastPolls && state.step == AdUnlockStep.confirming) {
        state = const AdUnlockState(step: AdUnlockStep.pending);
        _release();
      }
    }
  }

  /// Ends the flow when the server has decided; false while it still waits for the proof of the network.
  Future<bool> _settle(AdSession session) async {
    final unlock = session.unlock;
    switch (unlock?.status) {
      case RewardedUnlockStatus.unlocked:
        await _forget();
        if (!ref.mounted) return true;
        _release();
        state = AdUnlockState(step: AdUnlockStep.unlocked, quota: unlock!.quota);
        _refreshAccess();
        return true;
      case RewardedUnlockStatus.failed ||
          RewardedUnlockStatus.rejected ||
          RewardedUnlockStatus.expired ||
          RewardedUnlockStatus.reversed:
        if (unlock!.failureCode == AdUnlockFailureCode.alreadyEntitled) {
          await _forget();
          if (!ref.mounted) return true;
          _idle();
          _refreshAccess();
          return true;
        }
        await _end(switch (unlock.failureCode) {
          AdUnlockFailureCode.adNotAvailable => AdUnlockProblem.noFill,
          AdUnlockFailureCode.adDismissed => AdUnlockProblem.closedEarly,
          AdUnlockFailureCode.adError => AdUnlockProblem.adError,
          AdUnlockFailureCode.verificationTimeout => AdUnlockProblem.expired,
          AdUnlockFailureCode.limitReached => AdUnlockProblem.limitReached,
          AdUnlockFailureCode.contentUnavailable => AdUnlockProblem.notAvailable,
          _ when unlock.status == RewardedUnlockStatus.expired => AdUnlockProblem.expired,
          _ => AdUnlockProblem.adError,
        }, quota: unlock.quota);
        return true;
      case null:
        if (session.status case AdSessionStatus.open || AdSessionStatus.held) return false;
        await _end(
          session.status == AdSessionStatus.expired ? AdUnlockProblem.expired : AdUnlockProblem.adError,
        );
        return true;
      case _:
        return false;
    }
  }

  Future<void> _refused(ApiException e, int run) async {
    switch (e.code) {
      case ApiErrorCode.alreadyEntitled:
        _idle();
        _refreshAccess();
      case ApiErrorCode.rewardLimitReached:
        await _end(AdUnlockProblem.limitReached, error: e);
      case ApiErrorCode.sessionInProgress:
        final running = e.detail<String>('adSessionId');
        final mine = await _stored();
        if (running != null && running == mine?.session) return _resume(running, run);
        await _end(AdUnlockProblem.inProgress);
      case ApiErrorCode.adNotEligible ||
          ApiErrorCode.unlockMethodUnavailable ||
          ApiErrorCode.featureDisabled ||
          ApiErrorCode.integrationAwaitingConfiguration:
        await _end(AdUnlockProblem.notAvailable);
      case _ when e.isConnectionProblem:
        await _end(AdUnlockProblem.offline);
      case _:
        await _end(AdUnlockProblem.refused, error: e);
    }
  }

  /// An attempt of this phone that the app lost sight of: it was killed during the ad, or the sheet was closed.
  Future<void> _recover(int run) async {
    final stored = await _stored();
    if (stored == null || stored.episode != episodeId || _isStale(run)) return;
    // Someone else's attempt is found again when they are back.
    if (stored.owner != ref.read(sessionProvider).ownerKey) return;
    await _resume(stored.session, run);
  }

  /// Follows an attempt that this phone started earlier. Never fails: nothing stays busy after an error.
  Future<void> _resume(String sessionId, int run) async {
    final errors = ref.read(errorReporterProvider);
    try {
      final AdSession session;
      try {
        session = await ref.read(apiProvider).wallet.getAdSession(adSessionId: sessionId);
      } on ApiException catch (e) {
        // Offline: asked again next time. Gone: nothing is left to wait for.
        if (!e.isTemporary && !_isStale(run)) await _forget();
        return;
      }
      if (_isStale(run)) return;
      final unlock = session.unlock;
      switch (unlock?.status) {
        case RewardedUnlockStatus.unlocked when !_isRecent(unlock!, DateTime.now()):
          // It opened while the app looked away, maybe days ago, and may have ended since: no toast, no old counts.
          await _forget();
          if (!_isStale(run)) _refreshAccess();
        case RewardedUnlockStatus.verificationPending || RewardedUnlockStatus.verified:
          _alive ??= ref.keepAlive();
          state = const AdUnlockState(step: AdUnlockStep.confirming);
          await _confirm(sessionId, run);
        case RewardedUnlockStatus.pending || RewardedUnlockStatus.adRequested || RewardedUnlockStatus.adShown:
          // The ad of that run is gone with the app. A proof of the network still opens the episode (BR-507).
          await _report(sessionId, AdSessionReportRequestEvent.dismissed);
          await _end(AdUnlockProblem.interrupted);
        case _:
          if (!await _settle(session)) await _forget();
      }
    } on Object catch (error, stack) {
      errors.report(error, stack, context: 'rewarded ad');
      if (!_isStale(run) && state.isBusy) await _end(AdUnlockProblem.adError);
    }
  }

  /// Never fails: a report only moves the attempt; the server decides with the proof of the network either way.
  Future<void> _report(String sessionId, AdSessionReportRequestEvent event, {String? code}) {
    if (!ref.mounted) return _reports;
    final api = ref.read(apiProvider);
    final errors = ref.read(errorReporterProvider);
    return _reports = _reports.then((_) async {
      try {
        await api.wallet.reportAdSession(
          adSessionId: sessionId,
          body: AdSessionReportRequest(event: event, errorCode: code),
        );
      } on Object catch (e, stack) {
        if (e is! ApiException || !e.isConnectionProblem) {
          errors.report(e, stack, context: 'ad report ${event.wire}');
        }
      }
    });
  }

  static bool _isRecent(AdUnlock unlock, DateTime now) {
    final (at, until) = (unlock.unlockedAt, unlock.accessUntil);
    return at != null && now.difference(at) < recentUnlock && (until == null || until.isAfter(now));
  }

  /// Only the run that made [key] lets it go; a cancel already did.
  void _dropKey(String key) {
    if (_startKey == key) _startKey = null;
  }

  Future<void> _end(AdUnlockProblem problem, {ApiException? error, AccessRewardQuota? quota}) async {
    if (!ref.mounted) return;
    await _forget();
    if (!ref.mounted) return;
    _release();
    state = AdUnlockState(step: AdUnlockStep.failed, problem: problem, error: error, quota: quota);
    // The offer may have changed: the limit, the next day, or no ad unlock at all.
    if (problem case AdUnlockProblem.limitReached || AdUnlockProblem.notAvailable) _refreshAccess();
  }

  void _idle() {
    _release();
    state = const AdUnlockState();
  }

  void _release() {
    _alive?.close();
    _alive = null;
  }

  void _refreshAccess() {
    ref.invalidate(episodeAccessProvider(episodeId));
    ref.invalidate(seriesEpisodesProvider);
  }

  Future<void> _remember(String sessionId) => ref
      .read(localStoreProvider)
      .write(
        attemptKey,
        jsonEncode({'session': sessionId, 'episode': episodeId, 'owner': ref.read(sessionProvider).ownerKey}),
      );

  /// Null also when the store cannot be read.
  Future<({String session, String episode, String? owner})?> _stored() async {
    if (!ref.mounted) return null;
    try {
      final text = await ref.read(localStoreProvider).read(attemptKey);
      if (text == null) return null;
      final json = asMap(jsonDecode(text));
      return (
        session: readField(json, 'session', asString),
        episode: readField(json, 'episode', asString),
        owner: readField(json, 'owner', nullable(asString)),
      );
    } on Object {
      return null;
    }
  }

  /// Forgets the attempt of this episode. The one place holds one attempt; another episode's stays. Never fails: a record
  /// that stays only makes the next look ask the server once more.
  Future<void> _forget() async {
    if (!ref.mounted) return;
    final store = ref.read(localStoreProvider);
    final errors = ref.read(errorReporterProvider);
    final stored = await _stored();
    try {
      if (stored == null || stored.episode == episodeId) await store.delete(attemptKey);
    } on Object catch (error, stack) {
      errors.report(error, stack, context: 'rewarded ad');
    }
  }
}
