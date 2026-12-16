import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/providers.dart';
import '../core/api/api_route.dart';
import '../core/api/json.dart';
import '../generated/api.g.dart';
import '../player/feed_controller.dart';
import '../player/feed_item.dart';
import '../player/playback_service.dart';
import '../player/player_providers.dart';
import '../player/vertical_feed.dart';
import '../theme/app_theme.dart';
import '../ui/app_feedback.dart';
import '../ui/app_icons.dart';
import '../ui/app_money.dart';
import '../ui/app_navigation.dart';

/// Addresses of videos for this page, separated by commas: `--dart-define=GALLERY_VIDEOS=http://localhost:8090/a.mp4,...`.
const _videos = String.fromEnvironment('GALLERY_VIDEOS');

/// The real feed with the real player. Only the server is replaced, by the files given at build time; nothing is reported.
class GalleryPlayer extends ConsumerStatefulWidget {
  const GalleryPlayer({super.key});

  @override
  ConsumerState<GalleryPlayer> createState() => _GalleryPlayerState();
}

class _GalleryPlayerState extends ConsumerState<GalleryPlayer> {
  late final List<String> _urls = _videos.split(',').where((url) => url.isNotEmpty).toList();
  late final FeedController _controller = FeedController(
    service: PlaybackService(
      api: PlaybackApi(_FileGrants(_urls)),
      queue: ref.read(progressQueueProvider),
      owner: () => null,
    ),
    errors: ref.read(errorReporterProvider),
    createEngine: ref.read(videoEngineProvider),
    isMuted: true, // browsers refuse to start with sound
    items: [
      for (var index = 0; index <= _urls.length; index++)
        PlayerItem(
          episodeId: '$index',
          seriesTitle: 'Rank: Ashes',
          meta: context.l10n.episodeShort(index + 1),
          caption: 'He broke the gauge that was built to measure gods.',
          color: const Color(0xFF2B2320),
          episodeNumber: index + 1,
          isAiGenerated: true,
          likeCount: 12400,
          isOpen: index < _urls.length,
        ),
    ],
  );

  @override
  void dispose() {
    if (_urls.isNotEmpty) _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_urls.isEmpty) {
      return const Scaffold(
        appBar: AppTopBar(title: 'Kit: player'),
        body: AppEmptyState(
          icon: AppIcons.play,
          title: 'No videos',
          body: 'Build with --dart-define=GALLERY_VIDEOS=<addresses of video files>.',
        ),
      );
    }
    return Scaffold(
      body: VerticalFeed(
        controller: _controller,
        isSeries: true,
        topBar: const AppTopBar.media(title: 'Rank: Ashes', onBack: _nothing),
        actions: FeedActions(
          onLike: (item) => _controller.replace(
            item.copyWith(isLiked: !item.isLiked, likeCount: item.likeCount + (item.isLiked ? -1 : 1)),
          ),
          onSave: (item) => _controller.replace(item.copyWith(isSaved: !item.isSaved)),
          onShare: (_) {},
          onEpisodes: (_) {},
          onMore: (_) {},
        ),
        lockedBuilder: (context, item) => AppLockedEpisodePanel(
          view: AppLockedView(
            kind: AppLockKind.offers,
            episodeNumber: item.episodeNumber,
            price: 60,
            balance: 140,
            ad: const AppAdOffer(left: 14, limit: 15, hours: 48),
            hasPlans: true,
          ),
          onUnlock: (_) {},
          onWatchAd: _nothing,
          onSeePlans: _nothing,
          onDismiss: _nothing,
        ),
      ),
    );
  }
}

void _nothing() {}

/// Answers the playback routes with the files of this page.
final class _FileGrants implements ApiCaller {
  const _FileGrants(this.urls);

  final List<String> urls;

  @override
  Future<T> call<T>(
    ApiRoute route, {
    required Decoder<T> decode,
    Map<String, String> params = const {},
    JsonMap query = const {},
    JsonMap? body,
    Object? bytes,
    String? contentType,
    String? idempotencyKey,
    CancelSignal? cancel,
  }) async {
    final now = DateTime.now();
    if (route.id == 'playback.sendHeartbeat') {
      return decode({'leaseExpiresAt': encodeDateTime(now.add(const Duration(minutes: 1)))});
    }
    if (route.id != 'playback.createPlaybackToken') return decode(null);
    final episodeId = params['episodeId']!;
    return decode({
      'playbackSessionId': 'sample-$episodeId',
      'episodeId': episodeId,
      'seriesId': 'sample',
      'accessSource': 'FREE',
      'manifestUrl': urls[int.parse(episodeId)],
      'token': 'sample',
      'expiresAt': encodeDateTime(now.add(const Duration(minutes: 10))),
      'maxHeight': 720,
      'qualities': <Object?>[],
      'audioTracks': <Object?>[],
      'subtitleTracks': <Object?>[],
      'selectedAudioTrackId': null,
      'selectedSubtitleTrackId': null,
      'missingAudioLanguage': null,
      'startPositionMs': 0,
      'durationMs': 0,
      'creditsStartMs': null,
      'poster': null,
      'thumbnailsUrl': null,
    });
  }
}
