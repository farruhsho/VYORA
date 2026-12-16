import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/features/playback/locked_view.dart';
import 'package:app_mobile/generated/models.g.dart';
import 'package:app_mobile/l10n/generated/app_localizations.dart';
import 'package:app_mobile/ui/app_money.dart';
import 'package:flutter_test/flutter_test.dart';

JsonMap _coins({int price = 60}) => {
  'type': 'COINS',
  'price': price,
  'approximateMoney': {'amountMinor': 59, 'currency': 'EUR'},
};

JsonMap _ad({int used = 1, String? blockedBy, DateTime? retryAt}) => {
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
  'retryAt': retryAt == null ? null : encodeDateTime(retryAt),
};

void main() {
  late AppLocalizations l10n;
  setUpAll(() async => l10n = await AppLocalizations.delegate.load(AppLanguage.englishUs.locale));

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
    expect(reason('LIMIT_DAILY'), l10n.adBlockedDay);
    expect(reason('COOLDOWN', retryAt: now.add(const Duration(seconds: 61))), l10n.adBlockedMinutes(2));
    expect(reason('COOLDOWN', retryAt: now), l10n.adBlockedNow);
    expect(reason('A_NEW_REASON'), l10n.adBlockedNow);
  });

  test('a rule this version does not know closes the episode without an offer', () {
    final unknown = view({'status': 'SOMETHING_NEW'})!;
    expect((unknown.price, unknown.ad, unknown.hasPlans), (null, null, false));
  });
}
