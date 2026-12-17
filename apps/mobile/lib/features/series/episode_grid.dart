import 'package:flutter/material.dart';

import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_format.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_navigation.dart';
import '../common/catalog_view.dart';

/// The episodes of a series with their state for this person (V08, V09). Up to 30 episodes as stills, above that as number
/// tiles in ranges of 30 (QUALITY_BAR). The states come from the server; this widget decides nothing.
class EpisodeGrid extends StatefulWidget {
  const EpisodeGrid({required this.episodes, required this.onPressed, this.currentNumber, super.key});

  final List<EpisodeListItem> episodes;
  final ValueChanged<EpisodeListItem> onPressed;

  /// The episode this person is at.
  final int? currentNumber;

  static const rangeSize = 30;

  @override
  State<EpisodeGrid> createState() => _EpisodeGridState();
}

class _EpisodeGridState extends State<EpisodeGrid> {
  late int _range = _rangeOf(widget.currentNumber);

  int _rangeOf(int? number) {
    if (number == null) return 0;
    final at = widget.episodes.indexWhere((episode) => episode.number == number);
    return at < 0 ? 0 : at ~/ EpisodeGrid.rangeSize;
  }

  /// The price of locked episodes when they all cost the same: then it is said once, above the list.
  int? get _sharedPrice {
    final prices = {
      for (final episode in widget.episodes)
        if (!episode.access.canWatch && episode.access.price != null) episode.access.price!,
    };
    return prices.length == 1 ? prices.single : null;
  }

  AppEpisodeView _view(BuildContext context, EpisodeListItem episode, {required int? sharedPrice}) {
    final progress = episode.progress;
    return AppEpisodeView(
      number: episode.number,
      access: episodeAccess(episode.access),
      title: episode.title,
      duration: episode.durationMs == null ? null : Duration(milliseconds: episode.durationMs!),
      image: catalogImage(context, episode.thumbnail, width: 56),
      price: episode.access.canWatch ? null : episode.access.price,
      isPriceShown: sharedPrice == null,
      opensAt: episode.access.opensAt,
      progress: progress == null || progress.completed || progress.durationMs <= 0
          ? null
          : (progress.positionMs / progress.durationMs).clamp(0.0, 1.0),
      isWatched: progress?.completed ?? false,
      isCurrent: episode.number == widget.currentNumber,
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final episodes = widget.episodes;
    final sharedPrice = _sharedPrice;
    final note = sharedPrice == null
        ? null
        : Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.s3),
            child: Text(
              l10n.episodesLockedPrice(AppFormat.of(context).coins(sharedPrice)),
              style: context.text.bodySm.copyWith(color: t.textSecondary),
            ),
          );
    if (episodes.length <= EpisodeGrid.rangeSize) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: AppSpacing.s2,
        children: [
          ?note,
          for (final episode in episodes)
            AppEpisodeTile.row(
              _view(context, episode, sharedPrice: sharedPrice),
              onPressed: () => widget.onPressed(episode),
            ),
        ],
      );
    }
    final ranges = (episodes.length / EpisodeGrid.rangeSize).ceil();
    final shown = episodes.skip(_range * EpisodeGrid.rangeSize).take(EpisodeGrid.rangeSize);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppTabs<int>(
          tabs: [
            for (var range = 0; range < ranges; range++)
              AppTab(
                range,
                l10n.episodeRange(
                  '${episodes[range * EpisodeGrid.rangeSize].number}',
                  '${episodes[((range + 1) * EpisodeGrid.rangeSize).clamp(0, episodes.length) - 1].number}',
                ),
              ),
          ],
          value: _range,
          onChanged: (range) => setState(() => _range = range),
        ),
        const SizedBox(height: AppSpacing.s3),
        ?note,
        Wrap(
          spacing: AppSpacing.s2,
          runSpacing: AppSpacing.s2,
          children: [
            for (final episode in shown)
              AppEpisodeTile.number(
                _view(context, episode, sharedPrice: sharedPrice),
                onPressed: () => widget.onPressed(episode),
              ),
          ],
        ),
      ],
    );
  }
}
