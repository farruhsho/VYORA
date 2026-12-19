import 'package:app_mobile/core/api/json.dart';

/// Answers of the catalogue and the player in the shape of the contract, for screen tests.

String _at(Duration fromNow) => encodeDateTime(DateTime.now().add(fromNow));

JsonMap seriesCardJson({
  String id = 's1',
  String slug = 'night-shift',
  String title = 'Night Shift',
  int episodes = 3,
}) => {
  'id': id,
  'contentType': 'SERIES',
  'slug': slug,
  'title': title,
  'poster': null,
  'isAiGenerated': true,
  'cover': null,
  'genres': [
    {'slug': 'drama', 'name': 'Drama'},
  ],
  'rating': 'AGE_16',
  'completion': 'ONGOING',
  'episodeCount': episodes,
  'accessTier': 'STANDARD',
  'badges': <Object?>[],
  'audioLanguages': ['en'],
  'subtitleLanguages': ['en'],
};

JsonMap seriesDetailsJson({String id = 's1', String slug = 'night-shift', int episodes = 3}) => {
  ...seriesCardJson(id: id, slug: slug, episodes: episodes),
  'languages': {
    'audio': [
      {
        'code': 'en',
        'nativeName': 'English',
        'englishName': 'English',
        'direction': 'LTR',
        'isOriginal': true,
        'isAiVoice': false,
      },
    ],
    'subtitles': <Object?>[],
  },
  'tagline': 'One night, one hospital, one secret.',
  'synopsis': null,
  'textLanguage': 'en',
  'isTextMachineTranslated': false,
  'originalLanguage': 'en',
  'freeEpisodeCount': 2,
  'aiDisclosure': {'video': true, 'audio': false, 'translation': false, 'label': null},
  'trailer': null,
  'characters': <Object?>[],
  'likeCount': 10,
  'favoriteCount': 2,
  'followCount': 1,
  'publishedAt': _at(const Duration(days: -30)),
  'latestEpisodePublishedAt': null,
  'nextEpisodeAt': null,
};

JsonMap accessJson({bool open = true, int? price}) => {
  'label': open ? 'FREE' : 'LOCKED',
  'canWatch': open,
  'price': price,
  'opensAt': null,
  'until': null,
};

/// Episodes 1..[count]; from [lockedFrom] on they are locked.
JsonMap episodeListJson({String seriesId = 's1', int count = 3, int? lockedFrom}) => {
  'items': [
    for (var number = 1; number <= count; number++)
      {
        'id': '$seriesId-e$number',
        'number': number,
        'title': 'Episode $number',
        'durationMs': 120000,
        'thumbnail': null,
        'seasonNumber': 1,
        'publishedAt': _at(const Duration(days: -10)),
        'access': accessJson(open: lockedFrom == null || number < lockedFrom, price: 60),
        'progress': null,
        'likeCount': number * 10,
        'isLiked': number == 1,
      },
  ],
  'nextCursor': null,
  'totalCount': count,
  'freeEpisodeCount': lockedFrom == null ? count : lockedFrom - 1,
};

JsonMap viewerStateJson({bool isFavorite = false, JsonMap? resume}) => {
  'isFavorite': isFavorite,
  'isFollowing': false,
  'notifyNewEpisodes': false,
  'isHidden': false,
  'resume': resume,
};

JsonMap resumeJson({String episodeId = 's1-e2', int number = 2, int positionMs = 30000}) => {
  'episodeId': episodeId,
  'number': number,
  'positionMs': positionMs,
  'durationMs': 120000,
  'reason': 'CONTINUE',
};

JsonMap feedItemJson(int index, {bool locked = false}) => {
  'kind': locked ? 'LOCKED' : 'VIDEO',
  'series': seriesCardJson(id: 's$index', slug: 'series-$index', title: 'Series $index'),
  'episode': {
    'id': 'f$index',
    'number': 1,
    'title': null,
    'durationMs': 120000,
    'thumbnail': null,
    'isTrailer': false,
  },
  'caption': null,
  'access': accessJson(open: !locked, price: 60),
  'resumePositionMs': null,
  'nextEpisodeNumber': null,
  'likeCount': 0,
  'isLiked': false,
  'isFavorite': false,
  'isFollowing': false,
  'freeEpisodeCount': 3,
};

JsonMap feedPageJson(List<JsonMap> items, {String? nextCursor}) => {
  'items': items,
  'nextCursor': nextCursor,
  'mode': 'FOR_YOU',
  'feedSessionId': 'fs-1',
  'weightsVersion': 1,
  'isPersonalized': false,
};

JsonMap homeJson() => {
  'heroes': <Object?>[],
  'rails': [
    {
      'id': 'r1',
      'kind': 'TRENDING',
      'title': 'Trending now',
      'subtitle': null,
      'path': '/discover/trending',
      'items': [seriesCardJson()],
    },
  ],
};

JsonMap lockedAccessJson(String episodeId, {bool requiresAccount = false, int number = 3}) => {
  'episodeId': episodeId,
  'seriesId': 's1',
  'number': number,
  'decision': {
    'status': 'LOCKED',
    'requiresAccount': requiresAccount,
    'offers': [
      {'type': 'COINS', 'price': 60, 'approximateMoney': null},
    ],
  },
  'spendableCoins': 0,
  'isWalletFrozen': false,
};

JsonMap grantFor(String episodeId, {int startMs = 0}) => {
  'playbackSessionId': 'ps-$episodeId',
  'episodeId': episodeId,
  'seriesId': 's1',
  'accessSource': 'FREE',
  'manifestUrl': 'http://media.test/$episodeId.m3u8',
  'token': 't',
  'expiresAt': _at(const Duration(minutes: 10)),
  'maxHeight': 720,
  'qualities': <Object?>[],
  'audioTracks': <Object?>[],
  'subtitleTracks': <Object?>[],
  'selectedAudioTrackId': null,
  'selectedSubtitleTrackId': null,
  'missingAudioLanguage': null,
  'startPositionMs': startMs,
  'durationMs': 120000,
  'creditsStartMs': null,
  'poster': null,
  'thumbnailsUrl': null,
};

JsonMap progressResultJson(int accepted) => {
  'accepted': accepted,
  'rejected': <Object?>[],
  'completedEpisodeIds': <Object?>[],
  'autoUnlocks': <Object?>[],
};

JsonMap continueJson() => {
  'items': [
    {
      'series': {
        'id': 's1',
        'contentType': 'SERIES',
        'slug': 'night-shift',
        'title': 'Night Shift',
        'poster': null,
        'isAiGenerated': true,
      },
      'episode': {'id': 's1-e2', 'number': 2, 'title': null, 'durationMs': 120000, 'thumbnail': null},
      'resume': resumeJson(),
      'access': accessJson(),
      'lastWatchedAt': _at(const Duration(minutes: -5)),
    },
  ],
  'nextCursor': null,
};

JsonMap authConfigJson() => {
  'registrationOpen': true,
  'password': {'minLength': 8, 'maxLength': 128},
  'providers': <Object?>[],
  'requiredDocuments': [
    {'docType': 'TERMS', 'version': '1.0'},
    {'docType': 'PRIVACY', 'version': '1.0'},
  ],
};

JsonMap meJson({String status = 'ACTIVE', bool mfa = false, Duration? deletedIn}) => {
  'id': 'user-1',
  'email': 'mira@example.com',
  'emailVerified': true,
  'status': status,
  'displayName': 'Mira',
  'avatarPresetKey': null,
  'countryCode': 'KG',
  'ageBand': 'ADULT',
  'uiLocale': 'en-US',
  'createdAt': _at(const Duration(days: -100)),
  'roles': <Object?>[],
  'permissions': <Object?>[],
  'mfa': {'enabled': mfa, 'required': false, 'verifiedThisSession': false},
  'staffSession': null,
  'premium': {'isActive': false, 'state': null, 'accessUntil': null},
  'flags': <String, Object?>{},
  'pendingDocuments': <Object?>[],
  'suspension': null,
  'deletionScheduledFor': deletedIn == null ? null : _at(deletedIn),
};
