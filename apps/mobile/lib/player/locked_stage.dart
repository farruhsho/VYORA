import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import '../ui/app_button.dart';
import '../ui/app_icons.dart';
import '../ui/app_media_cards.dart';
import 'feed_item.dart';

/// The locked episode (V11, QUALITY_BAR): the 9:16 still fills the frame, a black layer of 48 % lies over it, and the sheet
/// with the offers comes from the bottom. The picture moves up with the sheet so that the face stays between the top bar and
/// the sheet. After "Not now" the whole picture is back with one button that opens the sheet again.
///
/// The sheet follows the finger and closes past half its height or on a flick. In: 280 ms `enter`; out: 200 ms `standard`.
class LockedStage extends StatefulWidget {
  const LockedStage({required this.item, required this.sheet, this.isInitiallyOpen = true, super.key});

  final PlayerItem item;

  /// Usually an `AppLockedEpisodePanel`.
  final Widget sheet;
  final bool isInitiallyOpen;

  /// Closes the sheet around [context], for "Not now" of a player that stays on the episode.
  static void closeSheet(BuildContext context) =>
      context.findAncestorStateOfType<_LockedStageState>()?.close();

  @override
  State<LockedStage> createState() => _LockedStageState();
}

class _LockedStageState extends State<LockedStage> with SingleTickerProviderStateMixin {
  late final AnimationController _shown = AnimationController(vsync: this, value: 0);
  final _sheetKey = GlobalKey();
  final _opener = FocusNode();
  double _sheetHeight = 0;

  static const _layer = Color(0x7A000000); // black 48 %
  static const _topBar = AppSizes.topbarHeight;

  bool get _reduceMotion => MediaQuery.disableAnimationsOf(context);

  @override
  void initState() {
    super.initState();
    // The first frame shows the whole picture; then the sheet arrives and the picture makes room for it.
    if (widget.isInitiallyOpen) WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? open() : null);
  }

  @override
  void dispose() {
    _shown.dispose();
    _opener.dispose();
    super.dispose();
  }

  void open() => _shown.animateTo(
    1,
    duration: _reduceMotion ? AppDurations.fadeReduced : AppDurations.moderate,
    curve: _reduceMotion ? Curves.linear : AppEasings.enter,
  );

  void close() {
    _shown.animateBack(
      0,
      duration: _reduceMotion ? AppDurations.fadeReduced : AppDurations.base,
      curve: _reduceMotion ? Curves.linear : AppEasings.standard,
    );
    _opener.requestFocus();
  }

  void _drag(DragUpdateDetails details) {
    if (_sheetHeight <= 0) return;
    _shown.value -= details.primaryDelta! / _sheetHeight;
  }

  void _dragEnd(DragEndDetails details) {
    final velocity = details.primaryVelocity ?? 0;
    if (velocity > 700 || (velocity > -300 && _shown.value < 0.5)) return close();
    open();
  }

  /// How far the picture moves up when the sheet is fully open: the middle of the face goes to the middle of the space
  /// between the top bar and the sheet. Without focal data nothing moves.
  double _shift(Size frame, double topInset) {
    final face = widget.item.faceCenter;
    if (face == null || _sheetHeight <= 0) return 0;
    final aspect = widget.item.imageAspect ?? AppAspect.cover;
    final shownHeight = frame.height > frame.width / aspect ? frame.height : frame.width / aspect;
    final faceAt = (frame.height - shownHeight) / 2 + face * shownHeight;
    final target = (topInset + _topBar + frame.height - _sheetHeight) / 2;
    return (target - faceAt).clamp(-_sheetHeight, 0.0);
  }

  void _measure() {
    final height = _sheetKey.currentContext?.size?.height ?? 0;
    if (height != _sheetHeight && mounted) setState(() => _sheetHeight = height);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final item = widget.item;
    final padding = MediaQuery.paddingOf(context);
    WidgetsBinding.instance.addPostFrameCallback((_) => _measure());
    return LayoutBuilder(
      builder: (context, constraints) {
        final frame = constraints.biggest;
        final shift = _shift(frame, padding.top);
        return AnimatedBuilder(
          animation: _shown,
          builder: (context, _) {
            final shown = _shown.value;
            final isOpen = shown > 0;
            return Stack(
              fit: StackFit.expand,
              children: [
                Transform.translate(
                  offset: Offset(0, _reduceMotion ? 0 : shift * shown),
                  child: ExcludeSemantics(
                    child: AppPicture(image: item.image, color: item.color ?? t.bgCanvas),
                  ),
                ),
                IgnorePointer(
                  ignoring: !isOpen,
                  child: GestureDetector(
                    onTap: close,
                    excludeFromSemantics: true,
                    child: Opacity(
                      opacity: shown,
                      child: const ColoredBox(color: _layer),
                    ),
                  ),
                ),
                PositionedDirectional(
                  start: AppSpacing.s4,
                  end: AppSpacing.s4,
                  bottom: padding.bottom + AppSpacing.s6,
                  child: IgnorePointer(
                    ignoring: shown > 0.5,
                    child: ExcludeSemantics(
                      excluding: shown > 0.5,
                      child: Opacity(
                        opacity: (1 - shown * 2).clamp(0.0, 1.0),
                        child: Focus(
                          focusNode: _opener,
                          skipTraversal: true,
                          child: AppButton.primary(
                            label: item.episodeNumber == null
                                ? l10n.lockedOpenFilm
                                : l10n.lockedOpenEpisode(item.episodeNumber!),
                            size: AppButtonSize.lg,
                            fullWidth: true,
                            iconStart: AppIcons.lock,
                            onPressed: open,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                Align(
                  alignment: Alignment.bottomCenter,
                  child: IgnorePointer(
                    ignoring: !isOpen,
                    child: ExcludeSemantics(
                      excluding: !isOpen,
                      child: Opacity(
                        opacity: _reduceMotion ? shown : 1,
                        child: FractionalTranslation(
                          translation: Offset(0, _reduceMotion ? 0 : 1 - shown),
                          child: _sheet(context, frame, padding),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        );
      },
    );
  }

  Widget _sheet(BuildContext context, Size frame, EdgeInsets padding) {
    final t = context.tokens;
    return Container(
      key: _sheetKey,
      width: double.infinity,
      constraints: BoxConstraints(
        maxWidth: AppSizes.readingMax,
        maxHeight: frame.height - padding.top - _topBar,
      ),
      decoration: BoxDecoration(
        color: t.surface2,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadii.sheet)),
      ),
      child: Semantics(
        scopesRoute: true,
        explicitChildNodes: true,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              onVerticalDragUpdate: _drag,
              onVerticalDragEnd: _dragEnd,
              excludeFromSemantics: true,
              child: SizedBox(
                width: double.infinity,
                height: AppSpacing.s6,
                child: Center(
                  child: Container(
                    width: 36,
                    height: 4,
                    decoration: BoxDecoration(
                      color: t.borderStrong,
                      borderRadius: BorderRadius.circular(AppRadii.full),
                    ),
                  ),
                ),
              ),
            ),
            Flexible(
              child: SingleChildScrollView(
                padding: EdgeInsetsDirectional.fromSTEB(
                  AppSpacing.s5,
                  0,
                  AppSpacing.s5,
                  padding.bottom + AppSpacing.s2,
                ),
                child: widget.sheet,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
