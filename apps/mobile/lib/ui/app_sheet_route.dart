import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Sheet from the bottom that leaves at once (QUALITY_BAR 3). Flutter's own one plays its opening curve backwards when it
/// closes, so it hardly moves for the first half of the time, and it offers no way to change that curve. Pulling, throwing and
/// the rule of the half way still come from [BottomSheet].
final class AppSheetRoute<T> extends PopupRoute<T> {
  AppSheetRoute({
    required this.builder,
    required this.reduceMotion,
    required this.barrierColor,
    required this.barrierLabel,
    this.barrierDismissible = true,
  });

  final WidgetBuilder builder;

  /// The sheet then fades and does not move.
  final bool reduceMotion;

  @override
  final Color barrierColor;
  @override
  final String barrierLabel;
  @override
  final bool barrierDismissible;

  @override
  Duration get transitionDuration => reduceMotion ? AppDurations.fadeReduced : AppDurations.moderate;
  @override
  Duration get reverseTransitionDuration => reduceMotion ? AppDurations.fadeReduced : AppDurations.base;

  late final AnimationController _controller;

  @override
  AnimationController createAnimationController() => _controller = super.createAnimationController();

  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) =>
      Semantics(
        scopesRoute: true,
        explicitChildNodes: true,
        child: _SheetBody(
          controller: _controller,
          builder: builder,
          reduceMotion: reduceMotion,
          enableDrag: barrierDismissible,
        ),
      );
}

class _SheetBody extends StatefulWidget {
  const _SheetBody({
    required this.controller,
    required this.builder,
    required this.reduceMotion,
    required this.enableDrag,
  });

  final AnimationController controller;
  final WidgetBuilder builder;
  final bool reduceMotion;
  final bool enableDrag;

  @override
  State<_SheetBody> createState() => _SheetBodyState();
}

class _SheetBodyState extends State<_SheetBody> {
  /// How much of the sheet is shown (0 to 1), and where the current movement began. Every change of direction starts at the
  /// place where the sheet is, so nothing jumps.
  double _shown = 0;
  double _fromShown = 0;
  double _fromValue = 0;
  bool _dragging = false;

  AnimationController get _controller => widget.controller;

  @override
  void initState() {
    super.initState();
    _controller
      ..addListener(_tick)
      ..addStatusListener(_turn);
  }

  @override
  void dispose() {
    _controller
      ..removeListener(_tick)
      ..removeStatusListener(_turn);
    super.dispose();
  }

  void _mark() {
    _fromShown = _shown;
    _fromValue = _controller.value;
  }

  void _turn(AnimationStatus status) {
    if (!_dragging && status.isAnimating) _mark();
  }

  void _tick() {
    final value = _controller.value;
    if (_dragging || widget.reduceMotion) {
      _shown = value;
    } else if (_controller.status == AnimationStatus.reverse) {
      // The value runs down to 0, so the curve is turned round to start fast.
      _shown = _fromValue <= 0
          ? 0
          : _fromShown * AppEasings.standard.flipped.transform((value / _fromValue).clamp(0.0, 1.0));
    } else {
      _shown = _fromValue >= 1
          ? 1
          : _fromShown +
                (1 - _fromShown) *
                    AppEasings.enter.transform(((value - _fromValue) / (1 - _fromValue)).clamp(0.0, 1.0));
    }
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _controller,
    builder: (context, child) => Align(
      alignment: Alignment.bottomCenter,
      child: widget.reduceMotion
          ? Opacity(opacity: _shown, child: child)
          : FractionalTranslation(translation: Offset(0, 1 - _shown), child: child),
    ),
    child: BottomSheet(
      animationController: _controller,
      enableDrag: widget.enableDrag,
      showDragHandle: false,
      backgroundColor: Colors.transparent,
      elevation: 0,
      constraints: const BoxConstraints(),
      onDragStart: (_) {
        // A finger may catch the sheet while it still moves. From here the value is the place itself.
        _dragging = true;
        _controller.value = _shown;
      },
      onDragEnd: (_, {required isClosing}) {
        _dragging = false;
        _mark();
      },
      onClosing: () {
        if (ModalRoute.of(context)?.isCurrent ?? false) Navigator.pop(context);
      },
      builder: widget.builder,
    ),
  );
}
