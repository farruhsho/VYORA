import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Base of everything that can be pressed: hover, pressed and focus states, keyboard, the focus ring (BRAND 12), a touch
/// area of at least 44 x 44 and the role for screen readers.
class Pressable extends StatefulWidget {
  const Pressable({
    required this.builder,
    required this.onPressed,
    this.onLongPress,
    this.label,
    this.hint,
    this.selected,
    this.toggled,
    this.checked,
    this.inMutuallyExclusiveGroup = false,
    this.radius = AppRadii.control,
    this.minTarget = AppSizes.touchTarget,
    this.focusNode,
    this.autofocus = false,
    super.key,
  });

  final Widget Function(BuildContext context, Set<WidgetState> states) builder;

  /// Null = disabled.
  final VoidCallback? onPressed;
  final VoidCallback? onLongPress;

  /// Replaces what the content says to screen readers. Null = the texts inside are read.
  final String? label;
  final String? hint;
  final bool? selected;
  final bool? toggled;
  final bool? checked;
  final bool inMutuallyExclusiveGroup;
  final double radius;
  final double minTarget;
  final FocusNode? focusNode;
  final bool autofocus;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> {
  bool _hovered = false;
  bool _pressed = false;
  bool _focused = false;

  bool get _enabled => widget.onPressed != null;

  void _setPressed(bool value) {
    if (_pressed != value) setState(() => _pressed = value);
  }

  @override
  Widget build(BuildContext context) {
    final states = {
      if (!_enabled) WidgetState.disabled,
      if (_enabled && _hovered) WidgetState.hovered,
      if (_enabled && _pressed) WidgetState.pressed,
      if (_focused) WidgetState.focused,
      if (widget.selected ?? widget.toggled ?? widget.checked ?? false) WidgetState.selected,
    };
    Widget content = CustomPaint(
      foregroundPainter: _focused ? _FocusRing(context.tokens.borderFocus, widget.radius) : null,
      child: widget.builder(context, states),
    );
    if (widget.minTarget > 0) {
      content = ConstrainedBox(
        constraints: BoxConstraints(minWidth: widget.minTarget, minHeight: widget.minTarget),
        child: Center(widthFactor: 1, heightFactor: 1, child: content),
      );
    }
    return Semantics(
      container: true,
      button: widget.checked == null,
      enabled: _enabled,
      label: widget.label,
      hint: widget.hint,
      selected: widget.selected,
      toggled: widget.toggled,
      checked: widget.checked,
      inMutuallyExclusiveGroup: widget.inMutuallyExclusiveGroup ? true : null,
      excludeSemantics: widget.label != null,
      onTap: widget.label != null ? widget.onPressed : null,
      child: FocusableActionDetector(
        enabled: _enabled,
        focusNode: widget.focusNode,
        autofocus: widget.autofocus,
        mouseCursor: _enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
        onShowHoverHighlight: (value) => setState(() => _hovered = value),
        onShowFocusHighlight: (value) => setState(() => _focused = value),
        actions: {
          ActivateIntent: CallbackAction<ActivateIntent>(
            onInvoke: (_) {
              widget.onPressed?.call();
              return null;
            },
          ),
        },
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onPressed,
          onLongPress: _enabled ? widget.onLongPress : null,
          onTapDown: _enabled ? (_) => _setPressed(true) : null,
          onTapUp: _enabled ? (_) => _setPressed(false) : null,
          onTapCancel: _enabled ? () => _setPressed(false) : null,
          child: content,
        ),
      ),
    );
  }
}

/// Drawn outside the widget, so showing it moves nothing.
class _FocusRing extends CustomPainter {
  const _FocusRing(this.color, this.radius);

  final Color color;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    const width = AppComponentSizes.buttonFocusRingWidth;
    const distance = AppComponentSizes.buttonFocusRingOffset + width / 2;
    final rect = (Offset.zero & size).inflate(distance);
    final corner = Radius.circular((radius + distance).clamp(0, rect.shortestSide / 2));
    canvas.drawRRect(
      RRect.fromRectAndRadius(rect, corner),
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = width,
    );
  }

  @override
  bool shouldRepaint(_FocusRing old) => old.color != color || old.radius != radius;
}
