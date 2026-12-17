import 'package:flutter/widgets.dart';

import '../../generated/models.g.dart';
import '../../l10n/generated/app_localizations.dart';
import '../../ui/app_format.dart';
import '../../ui/app_labels.dart';
import '../../ui/app_media_cards.dart';

/// A picture of the catalogue, decoded at the width it is shown, not at the size of the file (REVIEW_CHECKLISTS 4).
ImageProvider? catalogImage(BuildContext context, CatalogImage? image, {required double width}) {
  if (image == null) return null;
  final pixels = (width * MediaQuery.devicePixelRatioOf(context)).ceil();
  return ResizeImage(NetworkImage(image.url), width: pixels, policy: ResizeImagePolicy.fit);
}

Color? catalogColor(CatalogImage? image) => AppPicture.parseColor(image?.dominantColor);

/// "16+". Always left to right, also in Arabic text: isolated, or right-to-left text would show "+16".
String ratingSign(ContentRating rating) => switch (rating) {
  ContentRating.all => _leftToRight('0+'),
  ContentRating.age13 => _leftToRight('13+'),
  ContentRating.age16 => _leftToRight('16+'),
  ContentRating.age18 => _leftToRight('18+'),
  ContentRating.unknown => '',
};

String _leftToRight(String text) => '\u2066$text\u2069';

List<AppBadge> seriesBadges(AppLocalizations l10n, List<SeriesBadge> badges, {required bool isAiGenerated}) =>
    [
      for (final badge in badges)
        switch (badge) {
          SeriesBadge.new_ => AppBadge(label: l10n.badgeNew, variant: AppBadgeVariant.fresh),
          SeriesBadge.hot => AppBadge(label: l10n.badgeHot, variant: AppBadgeVariant.hot),
          SeriesBadge.free => AppBadge(label: l10n.badgeFree, variant: AppBadgeVariant.free),
          SeriesBadge.premium => AppBadge(label: l10n.badgePremium, variant: AppBadgeVariant.premium),
          SeriesBadge.unknown => null,
        },
      if (isAiGenerated) AppBadge(label: l10n.aiGenerated, variant: AppBadgeVariant.ai),
    ].nonNulls.toList();

/// "62 episodes · Romance". A film has no count.
String seriesMeta(AppLocalizations l10n, SeriesCard series) {
  final parts = [
    if (series.contentType == ContentType.film) l10n.seriesFilm else l10n.episodeCount(series.episodeCount),
    if (series.genres.firstOrNull case final genre?) genre.name_,
  ];
  return parts.join(' · ');
}

AppSeriesView seriesView(BuildContext context, SeriesCard series, {double width = 112, double? progress}) {
  final l10n = AppLocalizations.of(context);
  return AppSeriesView(
    title: series.title,
    meta: seriesMeta(l10n, series),
    image: catalogImage(context, series.poster ?? series.cover, width: width),
    color: catalogColor(series.poster ?? series.cover),
    badges: seriesBadges(l10n, series.badges, isAiGenerated: series.isAiGenerated),
    progress: progress,
  );
}

AppSeriesView seriesRefView(
  BuildContext context,
  SeriesRef series, {
  required String meta,
  double width = 112,
}) => AppSeriesView(
  title: series.title,
  meta: meta,
  image: catalogImage(context, series.poster, width: width),
  color: catalogColor(series.poster),
  badges: [
    if (series.isAiGenerated)
      AppBadge(label: AppLocalizations.of(context).aiGenerated, variant: AppBadgeVariant.ai),
  ],
);

/// The state of a tile as the server gave it. Nothing here decides about access.
AppEpisodeAccess episodeAccess(EpisodeAccessState state) => switch (state.label) {
  EpisodeAccessStateLabel.free => AppEpisodeAccess.free,
  EpisodeAccessStateLabel.unlocked => AppEpisodeAccess.unlocked,
  EpisodeAccessStateLabel.premium => state.canWatch ? AppEpisodeAccess.premium : AppEpisodeAccess.locked,
  EpisodeAccessStateLabel.early => AppEpisodeAccess.early,
  EpisodeAccessStateLabel.locked || EpisodeAccessStateLabel.unknown => AppEpisodeAccess.locked,
};

/// "Ep 3 · Free" under a video.
String episodeMeta(AppLocalizations l10n, {required int? number, required EpisodeAccessState access}) {
  final state = switch (access.label) {
    EpisodeAccessStateLabel.free => l10n.badgeFree,
    EpisodeAccessStateLabel.unlocked => l10n.accessUnlocked,
    EpisodeAccessStateLabel.premium => l10n.badgePremium,
    _ when access.canWatch => null,
    _ => l10n.accessLocked,
  };
  return [if (number != null) l10n.episodeShort(number), ?state].join(' · ');
}

/// "Ep 4 · 1:12 left", or the next episode.
String resumeText(AppLocalizations l10n, SeriesResume resume) {
  final left = (resume.durationMs ?? 0) - resume.positionMs;
  if (resume.reason == SeriesResumeReason.continue_ && left > 0) {
    return l10n.continueLeft(resume.number, AppFormat.clock(Duration(milliseconds: left)));
  }
  return l10n.continueNext(resume.number);
}

double? resumeProgress(SeriesResume resume) {
  final duration = resume.durationMs;
  if (duration == null || duration <= 0 || resume.reason != SeriesResumeReason.continue_) return null;
  return (resume.positionMs / duration).clamp(0, 1);
}

/// Where a series is watched in the app.
String episodePath(String slug, int number, {String? sheet}) => Uri(
  path: '/series/$slug/ep/$number',
  queryParameters: sheet == null ? null : {'sheet': sheet},
).toString();
