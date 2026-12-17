import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../core/api/json.dart';
import '../../generated/models.g.dart';
import '../../player/feed_controller.dart';
import '../../player/feed_item.dart';
import '../../player/playback_session.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_labels.dart';
import '../../ui/app_options.dart';
import '../../ui/app_sheet.dart';
import '../common/page_states.dart';

/// Like, save and share over a running video. Like and save change at once and go back with a toast when the server says
/// no (SCREENS V02). The server counts; the app only shows its answer.
final class PlayerActions {
  PlayerActions(this._ref, this._player);

  final WidgetRef _ref;
  final FeedController _player;

  Future<void> like(BuildContext context, PlayerItem item) async {
    final liked = !item.isLiked;
    _player.replace(item.copyWith(isLiked: liked, likeCount: item.likeCount + (liked ? 1 : -1)));
    final engagement = _ref.read(apiProvider).engagement;
    try {
      final state = liked
          ? await engagement.likeEpisode(episodeId: item.episodeId)
          : await engagement.unlikeEpisode(episodeId: item.episodeId);
      _replace(item.episodeId, (now) => now.copyWith(isLiked: state.isLiked, likeCount: state.likeCount));
    } on ApiException catch (e) {
      _replace(item.episodeId, (now) => now.copyWith(isLiked: item.isLiked, likeCount: item.likeCount));
      if (context.mounted) showActionError(context, e);
    }
  }

  /// Saves the series of [item] to Favorites; every video of that series shows it.
  Future<void> save(BuildContext context, PlayerItem item) async {
    final seriesId = item.seriesId;
    if (seriesId == null) return;
    final saved = !item.isSaved;
    _setSaved(seriesId, saved);
    final engagement = _ref.read(apiProvider).engagement;
    try {
      final state = saved
          ? await engagement.addFavorite(seriesId: seriesId)
          : await engagement.removeFavorite(seriesId: seriesId);
      _setSaved(seriesId, state.isFavorite);
    } on ApiException catch (e) {
      _setSaved(seriesId, item.isSaved);
      if (context.mounted) showActionError(context, e);
    }
  }

  void _setSaved(String seriesId, bool saved) {
    for (final item in _player.items) {
      if (item.seriesId == seriesId && item.isSaved != saved) _player.replace(item.copyWith(isSaved: saved));
    }
  }

  void _replace(String episodeId, PlayerItem Function(PlayerItem now) change) {
    final now = _player.items.where((item) => item.episodeId == episodeId).firstOrNull;
    if (now != null) _player.replace(change(now));
  }
}

/// The public address of an episode, or null when the build knows no site to link to.
Uri? episodeLink(WidgetRef ref, PlayerItem item) {
  final site = ref.read(environmentProvider).webBaseUrl;
  final slug = item.seriesSlug;
  if (site == null || slug == null) return null;
  final path = item.episodeNumber == null ? '/series/$slug' : '/series/$slug/ep/${item.episodeNumber}';
  return site.replace(path: path);
}

/// Copies the link; the system share sheet needs a plugin that the app does not have yet.
Future<void> copyLink(BuildContext context, Uri link) async {
  await Clipboard.setData(ClipboardData(text: '$link'));
  if (context.mounted) {
    AppToasts.show(context, AppToast(context.l10n.linkCopied, variant: AppToastVariant.success));
  }
}

/// Subtitles: off or one of the tracks of the grant. The choice is kept as a preference of the person (C-PREFS).
Future<void> showSubtitleSheet(BuildContext context, WidgetRef ref, PlaybackSession session) async {
  final grant = session.grant;
  if (grant == null) return;
  final l10n = context.l10n;
  const off = '';
  final chosen = await showAppSheet<String>(
    context,
    title: l10n.playerSubtitles,
    isOverVideo: true,
    builder: (context) => AppOptionList<String>(
      options: [
        AppOption(off, l10n.playerSubtitlesOff),
        for (final track in grant.subtitleTracks)
          AppOption(
            track.id,
            track.label,
            locale: Locale(track.languageCode.split('-').first),
            description: track.isMachineTranslated ? l10n.trackAutoTranslated : null,
          ),
      ],
      value: session.subtitleTrackId ?? off,
      onChanged: (value) => Navigator.pop(context, value),
    ),
  );
  if (chosen == null) return;
  final track = grant.subtitleTracks.where((track) => track.id == chosen).firstOrNull;
  final save = _savePreference(ref);
  await session.selectSubtitles(track?.id);
  unawaited(
    save(
      UpdatePreferencesRequest(
        subtitlesEnabled: track != null,
        subtitleLanguage: track == null ? null : Settable(track.languageCode),
      ),
    ),
  );
}

/// Audio: the tracks of the grant, switched in place. When this phone cannot switch, the old sound stays and a toast says so.
Future<void> showAudioSheet(BuildContext context, WidgetRef ref, PlaybackSession session) async {
  final grant = session.grant;
  if (grant == null) return;
  final l10n = context.l10n;
  final chosen = await showAppSheet<String>(
    context,
    title: l10n.playerAudio,
    isOverVideo: true,
    builder: (context) => AppOptionList<String>(
      options: [
        for (final track in grant.audioTracks)
          AppOption(
            track.id,
            track.label,
            locale: Locale(track.languageCode.split('-').first),
            description: track.isAiVoice ? l10n.trackAiVoice : (track.isDefault ? l10n.trackOriginal : null),
          ),
      ],
      value: session.audioTrackId,
      trailing: (option) => grant.audioTracks.any((track) => track.id == option.value && track.isAiVoice)
          ? AppBadge(label: l10n.aiGenerated, variant: AppBadgeVariant.ai)
          : null,
      onChanged: (value) => Navigator.pop(context, value),
    ),
  );
  if (chosen == null || chosen == session.audioTrackId) return;
  final switched = await session.selectAudio(chosen);
  if (!context.mounted) return;
  if (!switched) {
    AppToasts.show(context, AppToast(l10n.playerAudioNotSwitched, variant: AppToastVariant.error));
    return;
  }
  final language = grant.audioTracks.firstWhere((track) => track.id == chosen).languageCode;
  final preferences = ref.read(apiProvider).users;
  final save = _savePreference(ref);
  // The chosen language goes first in the list of languages to watch in.
  try {
    final current = await preferences.getPreferences();
    final order = [language, ...current.contentLanguages.where((code) => code != language)];
    await save(UpdatePreferencesRequest(contentLanguages: order));
  } on ApiException {
    return; // the next video asks the server again
  }
}

/// Reads what it needs now, because the page may be gone when the answer arrives.
Future<void> Function(UpdatePreferencesRequest change) _savePreference(WidgetRef ref) {
  final users = ref.read(apiProvider).users;
  final errors = ref.read(errorReporterProvider);
  return (change) async {
    try {
      await users.updatePreferences(body: change);
    } on ApiException catch (e, stack) {
      // The choice holds for this video; the next one asks the server again.
      if (!e.isTemporary) errors.report(e, stack, context: 'player.preference');
    }
  };
}
