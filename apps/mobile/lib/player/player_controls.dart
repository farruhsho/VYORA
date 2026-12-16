import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/app_theme.dart';
import '../ui/app_button.dart';
import '../ui/app_format.dart';
import '../ui/app_icon_button.dart';
import '../ui/app_icons.dart';
import '../ui/pressable.dart';
import 'video_engine.dart';

/// Where the video is, and dragging to another place. Runs left to right in every language (BRAND 7).
class PlayerScrubber extends StatefulWidget {
  const PlayerScrubber({required this.state, required this.onSeek, super.key});

  final VideoState state;
  final ValueChanged<Duration> onSeek;

  @override
  State<PlayerScrubber> createState() => _PlayerScrubberState();
}

class _PlayerScrubberState extends State<PlayerScrubber> {
  /// 0 to 1 while a finger is on the track.
  double? _dragged;
  bool _focused = false;

  static const _step = Duration(seconds: 5);

  Duration _at(double part) => widget.state.duration * part;

  void _drag(double x, double width) => setState(() => _dragged = (x / width).clamp(0, 1));

  void _release() {
    final part = _dragged;
    setState(() => _dragged = null);
    if (part != null) widget.onSeek(_at(part));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final state = widget.state;
    final total = state.duration.inMilliseconds;
    double partOf(Duration value) => total == 0 ? 0 : (value.inMilliseconds / total).clamp(0, 1);
    final played = _dragged ?? partOf(state.position);
    final position = _at(played);
    final isActive = _dragged != null || _focused;
    final value = context.l10n.playerPositionValue(
      AppFormat.clock(position),
      AppFormat.clock(state.duration),
    );
    void move(Duration by) => widget.onSeek(state.position + by);

    return Directionality(
      textDirection: TextDirection.ltr,
      child: Semantics(
        slider: true,
        label: context.l10n.playerPosition,
        value: value,
        increasedValue: AppFormat.clock(state.position + _step),
        decreasedValue: AppFormat.clock(state.position - _step),
        onIncrease: () => move(_step),
        onDecrease: () => move(-_step),
        child: FocusableActionDetector(
          onShowFocusHighlight: (value) => setState(() => _focused = value),
          shortcuts: const {
            SingleActivator(LogicalKeyboardKey.arrowRight): _SeekIntent(_step),
            SingleActivator(LogicalKeyboardKey.arrowLeft): _SeekIntent(Duration(seconds: -5)),
          },
          actions: {
            _SeekIntent: CallbackAction<_SeekIntent>(
              onInvoke: (intent) {
                move(intent.by);
                return null;
              },
            ),
          },
          child: LayoutBuilder(
            builder: (context, constraints) {
              final width = constraints.maxWidth;
              return GestureDetector(
                behavior: HitTestBehavior.opaque,
                excludeFromSemantics: true,
                onTapDown: (details) => _drag(details.localPosition.dx, width),
                onTapUp: (_) => _release(),
                onHorizontalDragStart: (details) => _drag(details.localPosition.dx, width),
                onHorizontalDragUpdate: (details) => _drag(details.localPosition.dx, width),
                onHorizontalDragEnd: (_) => _release(),
                onHorizontalDragCancel: () => setState(() => _dragged = null),
                child: SizedBox(
                  height: AppSizes.touchTarget,
                  child: CustomPaint(
                    size: Size.infinite,
                    painter: _TrackPainter(
                      played: played,
                      buffered: partOf(state.buffered),
                      isActive: isActive,
                      hasFocus: _focused,
                      tokens: t,
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}

class _SeekIntent extends Intent {
  const _SeekIntent(this.by);

  final Duration by;
}

class _TrackPainter extends CustomPainter {
  const _TrackPainter({
    required this.played,
    required this.buffered,
    required this.isActive,
    required this.hasFocus,
    required this.tokens,
  });

  final double played;
  final double buffered;
  final bool isActive;
  final bool hasFocus;
  final AppTokens tokens;

  @override
  void paint(Canvas canvas, Size size) {
    final height = isActive ? AppComponentSizes.playerTrackHeightActive : AppComponentSizes.playerTrackHeight;
    void bar(double part, Color color) => canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(0, (size.height - height) / 2, size.width * part, height),
        Radius.circular(height / 2),
      ),
      Paint()..color = color,
    );
    bar(1, tokens.playerTrack);
    bar(buffered, tokens.playerBuffered);
    bar(played, tokens.playerPlayed);
    if (!isActive) return;
    final center = Offset(size.width * played, size.height / 2);
    const radius = AppComponentSizes.playerThumbSize / 2;
    canvas.drawCircle(center, radius, Paint()..color = tokens.playerThumb);
    if (hasFocus) {
      canvas.drawCircle(
        center,
        radius + 3,
        Paint()
          ..color = tokens.borderFocus
          ..style = PaintingStyle.stroke
          ..strokeWidth = AppComponentSizes.buttonFocusRingWidth,
      );
    }
  }

  @override
  bool shouldRepaint(_TrackPainter old) =>
      old.played != played ||
      old.buffered != buffered ||
      old.isActive != isActive ||
      old.hasFocus != hasFocus;
}

/// The round button in the middle of a paused video.
class PlayerCenterButton extends StatelessWidget {
  const PlayerCenterButton({required this.isPlaying, required this.onPressed, super.key});

  final bool isPlaying;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Pressable(
    onPressed: onPressed,
    label: isPlaying ? context.l10n.playerPause : context.l10n.playerPlay,
    radius: AppRadii.full,
    minTarget: 64,
    builder: (context, states) => Container(
      width: 64,
      height: 64,
      alignment: Alignment.center,
      decoration: const BoxDecoration(color: AppMediaColors.playDisc, shape: BoxShape.circle),
      child: AppIconView(
        isPlaying ? AppIcons.pause : AppIcons.play,
        size: 32,
        filled: true,
        color: context.tokens.playerIcon,
      ),
    ),
  );
}

/// Appears only when waiting takes longer than half a second, so short stalls do not flicker.
class PlayerSpinner extends StatefulWidget {
  const PlayerSpinner({super.key});

  @override
  State<PlayerSpinner> createState() => _PlayerSpinnerState();
}

class _PlayerSpinnerState extends State<PlayerSpinner> {
  late final Timer _delay;
  bool _visible = false;

  @override
  void initState() {
    super.initState();
    _delay = Timer(const Duration(milliseconds: 500), () => setState(() => _visible = true));
  }

  @override
  void dispose() {
    _delay.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _visible
      ? AppSpinner(size: 40, color: context.tokens.mediaIcon, label: context.l10n.loading)
      : const SizedBox.shrink();
}

/// Own drawing of subtitles: the same look on both platforms, larger with the text size of the phone.
class PlayerSubtitle extends StatelessWidget {
  const PlayerSubtitle(this.text, {required this.languageCode, super.key});

  final String text;
  final String languageCode;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final isRtl = const {'ar', 'fa', 'he', 'ur'}.contains(languageCode.split('-').first);
    return Semantics(
      liveRegion: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: t.playerSubtitleBg,
          borderRadius: BorderRadius.circular(AppComponentSizes.playerSubtitleRadius),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppComponentSizes.playerSubtitlePaddingX,
            vertical: AppComponentSizes.playerSubtitlePaddingY,
          ),
          child: Text(
            text,
            textAlign: TextAlign.center,
            textDirection: isRtl ? TextDirection.rtl : TextDirection.ltr,
            locale: Locale(languageCode.split('-').first),
            style: context.text.subtitle.copyWith(color: t.playerSubtitleFg),
          ),
        ),
      ),
    );
  }
}

/// "Tap for sound" while the first video plays without it.
class PlayerSoundPill extends StatelessWidget {
  const PlayerSoundPill({required this.onPressed, super.key});

  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Pressable(
      onPressed: onPressed,
      radius: AppRadii.full,
      builder: (context, _) => Container(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4, vertical: AppSpacing.s2),
        decoration: BoxDecoration(
          color: AppMediaColors.playDisc,
          borderRadius: BorderRadius.circular(AppRadii.full),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: AppSpacing.s2,
          children: [
            AppIconView(AppIcons.soundOff, size: AppSizes.iconSm, color: t.mediaIcon),
            Flexible(
              child: Text(
                context.l10n.playerTapForSound,
                style: context.text.labelMd.copyWith(color: t.mediaText),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
