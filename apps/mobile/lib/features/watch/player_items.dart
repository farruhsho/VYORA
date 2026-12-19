import 'package:flutter/widgets.dart';

import '../../generated/models.g.dart';
import '../../l10n/generated/app_localizations.dart';
import '../../player/feed_item.dart';
import '../common/catalog_view.dart';

/// Middle of the face of a picture with focal data (QUALITY_BAR 4), or null.
double? faceCenterOf(CatalogImage? image) {
  final focus = image?.focus;
  final (brows, lips) = (focus?.brows, focus?.lips);
  if (brows == null || lips == null) return null;
  return (brows + lips) / 2;
}

double? aspectOf(CatalogImage? image) {
  final (width, height) = (image?.width, image?.height);
  return width == null || height == null || height == 0 ? null : width / height;
}

/// A video of the feed. Open means: the server listed it as watchable; a locked card never asks for a stream.
PlayerItem feedPlayerItem(BuildContext context, FeedItem item) {
  final picture = item.episode.thumbnail ?? item.series.cover ?? item.series.poster;
  return PlayerItem(
    episodeId: item.episode.id,
    seriesId: item.series.id,
    seriesSlug: item.series.slug,
    seriesTitle: item.series.title,
    episodeNumber: item.episode.number,
    episodeTitle: item.episode.title,
    meta: episodeMeta(AppLocalizations.of(context), number: item.episode.number, access: item.access),
    isOpen: item.kind != FeedItemKind.locked && item.access.canWatch,
    caption: item.caption,
    image: catalogImage(context, picture, width: MediaQuery.sizeOf(context).width),
    color: catalogColor(picture),
    faceCenter: faceCenterOf(picture),
    imageAspect: aspectOf(picture),
    rating: ratingSign(item.series.rating),
    isAiGenerated: item.series.isAiGenerated,
    likeCount: item.likeCount,
    isLiked: item.isLiked,
    isSaved: item.isFavorite,
    freeEpisodeCount: item.freeEpisodeCount,
  );
}

/// An episode of the series player.
PlayerItem episodePlayerItem(
  BuildContext context,
  SeriesDetails series,
  EpisodeListItem episode, {
  required bool isSaved,
}) {
  final picture = episode.thumbnail ?? series.cover ?? series.poster;
  return PlayerItem(
    episodeId: episode.id,
    seriesId: series.id,
    seriesSlug: series.slug,
    seriesTitle: series.title,
    episodeNumber: series.contentType == ContentType.film ? null : episode.number,
    episodeTitle: episode.title,
    meta: episodeMeta(
      AppLocalizations.of(context),
      number: series.contentType == ContentType.film ? null : episode.number,
      access: episode.access,
    ),
    isOpen: episode.access.canWatch,
    image: catalogImage(context, picture, width: MediaQuery.sizeOf(context).width),
    color: catalogColor(picture),
    faceCenter: faceCenterOf(picture),
    imageAspect: aspectOf(picture),
    rating: ratingSign(series.rating),
    isAiGenerated: series.isAiGenerated,
    likeCount: episode.likeCount,
    isLiked: episode.isLiked,
    isSaved: isSaved,
  );
}
