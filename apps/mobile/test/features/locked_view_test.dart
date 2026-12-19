import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/features/playback/locked_view.dart';
import 'package:app_mobile/features/unlock/ad_unlock.dart';
import 'package:app_mobile/features/watch/locked_offers.dart';
import 'package:app_mobile/generated/models.g.dart';
import 'package:app_mobile/l10n/generated/app_localizations.dart';
import 'package:app_mobile/ui/app_format.dart';
import 'package:app_mobile/ui/app_money.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';

JsonMap _coins({int price = 60}) => {
  'type': 'COINS',
  'price': price,
  'approximateMoney': {'amountMinor': 59, 'currency': 'EUR'},
};

JsonMap _ad({int used = 1, String? blockedBy, bool consentRequired = false, DateTime? retryAt}) => {
  'type': 'REWARDED_AD',
  'scope': 'EPISODE',
  'duration': {'mode': 'PERIOD', 'hours': 48},
  'quota': {
    'dailyLimit': 15,
    'usedToday': used,
    'remainingToday': 15 - used,
    'resetsAt': '2026-12-18T18:00:00Z',
    'remainingThisWeek': null,
  },
  'blockedBy': blockedBy,
  'consentRequired': consentRequired,
  'retryAt': retryAt == null ? null : encodeDateTime(retryAt),
};

void main() {
  late AppLocalizations l10n;
  setUpAll(() async {
    // Dates and times as the app formats them; in the app, the localizations of Flutter load these.
    await initializeDateFormatting();
    l10n = await AppLocalizations.delegate.load(AppLanguage.englishUs.locale);
  });

  AppLockedView? view(JsonMap decision, {DateTime? now}) => lockedView(
    AccessResult.fromJson({
      'episodeId': 'e12',
      'seriesId': 's1',
      'number': 12,
      'decision': decision,
      'spendableCoins': 140,
      'isWalletFrozen': false,
    }),
    l10n,
    now: now,
  );

  test('an open episode has no lock', () {
    expect(view({'status': 'ALLOW', 'source': 'FREE', 'expiresAt': null}), isNull);
  });

  test('shows exactly what the server offers', () {
    final both = view({
      'status': 'LOCKED',
      'requiresAccount': false,
      'offers': [
        _coins(),
        _ad(),
        {'type': 'PREMIUM', 'fromTier': 'BASIC'},
      ],
    })!;
    expect((both.price, both.balance, both.hasPlans), (60, 140, true));
    expect(both.approximatePrice, contains('0.59'));
    expect((both.ad!.left, both.ad!.limit, both.ad!.hours), (14, 15, 48));

    final onlyCoins = view({
      'status': 'LOCKED',
      'requiresAccount': true,
      'offers': [_coins()],
    })!;
    expect(onlyCoins.ad, isNull);
    expect(onlyCoins.hasPlans, isFalse);
    expect(onlyCoins.requiresAccount, isTrue);
  });

  test('says why an ad is not possible now', () {
    final now = DateTime.utc(2026, 12, 17, 12);
    String? reason(String block, {DateTime? retryAt}) => view({
      'status': 'LOCKED',
      'requiresAccount': false,
      'offers': [_ad(used: 15, blockedBy: block, retryAt: retryAt)],
    }, now: now)!.ad!.blockedReason;
    // The button names when the day's unlocks come back: its time, or its date when that is more than a day away.
    final format = AppFormat(l10n);
    final soon = now.add(const Duration(hours: 5));
    expect(reason('LIMIT_DAILY', retryAt: soon), l10n.adBlockedUntil('15', format.time(soon)));
    expect(reason('LIMIT_DAILY'), l10n.adBlockedUntil('15', format.dateTime(DateTime.utc(2026, 12, 18, 18))));
    expect(reason('LIMIT_DAILY', retryAt: soon), contains('More from'));
    expect(reason('COOLDOWN', retryAt: now.add(const Duration(seconds: 61))), l10n.adBlockedMinutes(2));
    expect(reason('COOLDOWN', retryAt: now), l10n.adBlockedNow);
    expect(reason('A_NEW_REASON'), l10n.adBlockedNow);
  });

  test('the consent form first is no block: the button stays on and says so', () {
    final ad = view({
      'status': 'LOCKED',
      'requiresAccount': false,
      'offers': [_ad(consentRequired: true)],
    })!.ad!;
    expect((ad.blockedReason, ad.needsConsent), (null, true));
    // An older server's way of saying it: no block, and no longer what decides the form.
    final old = view({
      'status': 'LOCKED',
      'requiresAccount': false,
      'offers': [_ad(blockedBy: 'CONSENT_REQUIRED')],
    })!.ad!;
    expect((old.blockedReason, old.needsConsent), (null, false));
    expect(
      view({
        'status': 'LOCKED',
        'requiresAccount': false,
        'offers': [_ad()],
      })!.ad!.needsConsent,
      isFalse,
    );
  });

  test('a limit met at the proof names the day and its time, or the other limit', () {
    final now = DateTime.utc(2026, 12, 17, 12);
    final resetsAt = now.add(const Duration(hours: 8));
    String? text({required int left, int? week}) => adProblemText(
      l10n,
      AdUnlockState(
        step: AdUnlockStep.failed,
        problem: AdUnlockProblem.limitReached,
        quota: AccessRewardQuota(
          dailyLimit: 15,
          usedToday: 15 - left,
          remainingToday: left,
          resetsAt: resetsAt,
          remainingThisWeek: week,
        ),
      ),
      now: now,
    );
    expect(text(left: 0), l10n.adBlockedUntil('15', AppFormat(l10n).time(resetsAt)));
    expect(text(left: 3, week: 0), l10n.adBlockedLimit);
    expect(
      adProblemText(
        l10n,
        const AdUnlockState(step: AdUnlockStep.failed, problem: AdUnlockProblem.limitReached),
      ),
      l10n.adBlockedDay,
      reason: 'without any count',
    );
  });

  test('a rule this version does not know closes the episode without an offer', () {
    final unknown = view({'status': 'SOMETHING_NEW'})!;
    expect((unknown.price, unknown.ad, unknown.hasPlans), (null, null, false));
  });
}
