import 'package:flutter/widgets.dart';

/// One video of a feed or of a series, as the player shows it.
@immutable
final class PlayerItem {
  const PlayerItem({
    required this.episodeId,
    required this.seriesTitle,
    required this.meta,
    required this.isOpen,
    this.seriesId,
    this.seriesSlug,
    this.episodeNumber,
    this.episodeTitle,
    this.caption,
    this.image,
    this.color,
    this.faceCenter,
    this.imageAspect,
    this.rating,
    this.isAiGenerated = false,
    this.likeCount = 0,
    this.isLiked = false,
    this.isSaved = false,
    this.freeEpisodeCount,
  });

  final String episodeId;
  final String seriesTitle;

  /// "Ep 3 · Free"
  final String meta;

  /// What the server said: false = show the lock and never ask for a stream.
  final bool isOpen;
  final String? seriesId;
  final String? seriesSlug;
  final int? episodeNumber;
  final String? episodeTitle;
  final String? caption;
  final ImageProvider? image;

  /// Main colour of the picture; stands there before the picture does.
  final Color? color;

  /// Middle between brows and lower lip, as a fraction of the picture's height. The locked sheet keeps it in view.
  final double? faceCenter;

  /// Width / height of [image].
  final double? imageAspect;

  /// "16+", shown in the corner while the film runs (BR-1402).
  final String? rating;
  final bool isAiGenerated;
  final int likeCount;
  final bool isLiked;
  final bool isSaved;

  /// How many episodes of the series are free, as the server counts them; the locked panel names it (K-015).
  final int? freeEpisodeCount;

  PlayerItem copyWith({bool? isOpen, int? likeCount, bool? isLiked, bool? isSaved, String? meta}) =>
      PlayerItem(
        episodeId: episodeId,
        seriesTitle: seriesTitle,
        meta: meta ?? this.meta,
        isOpen: isOpen ?? this.isOpen,
        seriesId: seriesId,
        seriesSlug: seriesSlug,
        episodeNumber: episodeNumber,
        episodeTitle: episodeTitle,
        caption: caption,
        image: image,
        color: color,
        faceCenter: faceCenter,
        imageAspect: imageAspect,
        rating: rating,
        isAiGenerated: isAiGenerated,
        likeCount: likeCount ?? this.likeCount,
        isLiked: isLiked ?? this.isLiked,
        isSaved: isSaved ?? this.isSaved,
        freeEpisodeCount: freeEpisodeCount,
      );
}
