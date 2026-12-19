import 'package:app_mobile/core/api/json.dart';

String _at(Duration fromNow) => encodeDateTime(DateTime.now().add(fromNow));

/// The rewarded unlocks of today: [used] of [limit].
JsonMap quotaJson({int used = 0, int limit = 15, DateTime? resetsAt}) => {
  'dailyLimit': limit,
  'usedToday': used,
  'remainingToday': limit - used,
  'resetsAt': encodeDateTime(resetsAt ?? DateTime.now().add(const Duration(hours: 6))),
  'remainingThisWeek': null,
};

/// A locked episode with both ways in: [price] coins and one rewarded ad for 72 hours.
JsonMap adAccessJson(
  String episodeId, {
  int price = 60,
  int coins = 0,
  int used = 0,
  String? blockedBy,
  bool consentRequired = false,
  DateTime? resetsAt,
}) => {
  'episodeId': episodeId,
  'seriesId': 's0',
  'number': 1,
  'decision': {
    'status': 'LOCKED',
    'requiresAccount': false,
    'offers': [
      {'type': 'COINS', 'price': price, 'approximateMoney': null},
      {
        'type': 'REWARDED_AD',
        'scope': 'EPISODE',
        'duration': {'mode': 'PERIOD', 'hours': 72},
        'quota': quotaJson(used: used, resetsAt: resetsAt),
        'blockedBy': blockedBy,
        'consentRequired': consentRequired,
        'retryAt': null,
      },
    ],
  },
  'spendableCoins': coins,
  'isWalletFrozen': false,
};

JsonMap openAccessJson(String episodeId, {String source = 'AD_UNLOCK'}) => {
  'episodeId': episodeId,
  'seriesId': 's0',
  'number': 1,
  'decision': {'status': 'ALLOW', 'source': source, 'until': null},
  'spendableCoins': null,
  'isWalletFrozen': false,
};

JsonMap adConfigJson({bool nonPersonalizedOnly = false}) => {
  'status': 'ACTIVE',
  'nonPersonalizedOnly': nonPersonalizedOnly,
  'placements': [_placement],
  'interstitial': null,
};

const _placement = {
  'key': 'unlock',
  'format': 'REWARDED',
  'network': 'ADMOB',
  'adUnitId': 'ca-app-pub-0000000000000000/0000000000',
  'isTestUnit': false,
};

/// One ad attempt as the server shows it. [created]: the answer of the start, with the unit and the SSV values.
/// [unlockedAgo]: when an UNLOCKED attempt opened the episode, for 72 hours. [testUnit]: the placement is a test unit.
JsonMap adSessionJson({
  String id = 'ad-1',
  String status = 'OPEN',
  String unlock = 'PENDING',
  String? failure,
  int used = 0,
  bool created = false,
  Duration unlockedAgo = Duration.zero,
  bool testUnit = false,
}) => {
  'id': id,
  'purpose': 'CONTENT_UNLOCK',
  'status': status,
  'rewardCoins': 0,
  'unlock': {
    'id': 'unlock-$id',
    'status': unlock,
    'scope': 'EPISODE',
    'series': null,
    'episodeId': 'f0',
    'failureCode': failure,
    'quota': quotaJson(used: used),
    'unlockedAt': unlock == 'UNLOCKED' ? _at(-unlockedAgo) : null,
    'accessUntil': unlock == 'UNLOCKED' ? _at(const Duration(hours: 72) - unlockedAgo) : null,
  },
  'expiresAt': _at(const Duration(minutes: 30)),
  'creditedAt': null,
  'wallet': null,
  if (created) ...{
    'placement': {..._placement, 'isTestUnit': testUnit},
    'ssv': {'userId': 'ssv-user-1', 'customData': id},
  },
};

JsonMap walletJson({int balance = 100, int purchased = 80, int bonus = 20, int test = 0, int debt = 0}) => {
  'status': 'ACTIVE',
  'balance': balance,
  'purchased': purchased,
  'bonus': bonus,
  'test': test,
  'debt': debt,
  'nextExpiry': null,
};

const seriesRefJson = {
  'id': 's1',
  'contentType': 'SERIES',
  'slug': 'night-shift',
  'title': 'Night Shift',
  'poster': null,
  'isAiGenerated': true,
};

JsonMap ledgerEntryJson({
  String id = 'l1',
  String type = 'SPEND_UNLOCK',
  String source = 'EPISODE_UNLOCK',
  int amount = -60,
  int balanceAfter = 40,
  int? episode = 3,
  List<JsonMap> parts = const [],
}) => {
  'id': id,
  'operationId': 'op-$id',
  'operationType': amount < 0 ? 'EPISODE_UNLOCK' : 'PURCHASE_CREDIT',
  'type': type,
  'source': source,
  'amount': amount,
  'balanceAfter': balanceAfter,
  'currency': 'VYC',
  'parts': parts,
  'debtChange': 0,
  'expiresAt': null,
  'episode': episode == null
      ? null
      : {'series': seriesRefJson, 'episodeId': 's1-e$episode', 'number': episode},
  'paymentId': null,
  'createdAt': _at(const Duration(hours: -1)),
};
