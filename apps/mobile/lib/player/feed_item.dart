import 'package:flutter/widgets.dart';

/// One video of a feed or of a series, as the player shows it.
@immutable
final class PlayerItem {
  const PlayerItem({
    required this.episodeId,
    required this.seriesTitle,
    required this.meta,
    required this.isOpen,
    this.episodeNumber,
    this.caption,
    this.image,
    this.color,
    this.isAiGenerated = false,
    this.likeCount = 0,
    this.isLiked = false,
    this.isSaved = false,
  });

  final String episodeId;
  final String seriesTitle;

  /// "Ep 3 · Free"
  final String meta;

  /// What the server said: false = show the lock and never ask for a stream.
  final bool isOpen;
  final int? episodeNumber;
  final String? caption;
  final ImageProvider? image;

  /// Main colour of the picture; stands there before the picture does.
  final Color? color;
  final bool isAiGenerated;
  final int likeCount;
  final bool isLiked;
  final bool isSaved;

  PlayerItem copyWith({bool? isOpen, int? likeCount, bool? isLiked, bool? isSaved}) => PlayerItem(
    episodeId: episodeId,
    seriesTitle: seriesTitle,
    meta: meta,
    isOpen: isOpen ?? this.isOpen,
    episodeNumber: episodeNumber,
    caption: caption,
    image: image,
    color: color,
    isAiGenerated: isAiGenerated,
    likeCount: likeCount ?? this.likeCount,
    isLiked: isLiked ?? this.isLiked,
    isSaved: isSaved ?? this.isSaved,
  );
}
