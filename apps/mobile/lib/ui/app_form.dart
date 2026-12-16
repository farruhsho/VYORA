import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/app_theme.dart';
import 'app_button.dart';
import 'app_icon_button.dart';
import 'app_icons.dart';
import 'app_options.dart';
import 'app_sheet.dart';
import 'pressable.dart';

enum AppInputType { text, email, password, newPassword, number, multiline, code }

/// Above and below one line of text, so that the field has the height of the token. Larger text makes it higher.
double _fieldPadding(BuildContext context) {
  final style = context.text.bodyMd;
  return (AppComponentSizes.inputHeight - style.fontSize! * style.height!) / 2;
}

/// COMPONENTS 2.1 with 2.2: one labelled field with helper text, error and counter.
///
/// The label is always visible and the error names the field, because a placeholder disappears and a red border alone says
/// nothing to a screen reader.
class AppInput extends StatefulWidget {
  const AppInput({
    required this.label,
    this.controller,
    this.type = AppInputType.text,
    this.placeholder,
    this.helper,
    this.error,
    this.isRequired = false,
    this.maxLength,
    this.suffix,
    this.enabled = true,
    this.autofocus = false,
    this.focusNode,
    this.textInputAction,
    this.onChanged,
    this.onSubmitted,
    super.key,
  });

  final String label;
  final TextEditingController? controller;
  final AppInputType type;
  final String? placeholder;
  final String? helper;

  /// "Enter an address like name@example.com". The field name is added for screen readers.
  final String? error;
  final bool isRequired;

  /// Shows a counter.
  final int? maxLength;

  /// Unit behind the value: "coins".
  final String? suffix;
  final bool enabled;
  final bool autofocus;
  final FocusNode? focusNode;
  final TextInputAction? textInputAction;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;

  @override
  State<AppInput> createState() => _AppInputState();
}

class _AppInputState extends State<AppInput> {
  late final TextEditingController _ownController = TextEditingController();
  bool _hidden = true;

  TextEditingController get _controller => widget.controller ?? _ownController;
  bool get _isPassword => widget.type == AppInputType.password || widget.type == AppInputType.newPassword;

  @override
  void dispose() {
    _ownController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final error = widget.error;
    OutlineInputBorder border(Color color, [double width = AppComponentSizes.inputBorderWidth]) =>
        OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppComponentSizes.inputRadius),
          borderSide: BorderSide(color: color, width: width),
        );
    final multiline = widget.type == AppInputType.multiline;
    final field = TextField(
      controller: _controller,
      focusNode: widget.focusNode,
      enabled: widget.enabled,
      autofocus: widget.autofocus,
      obscureText: _isPassword && _hidden,
      enableSuggestions:
          !_isPassword && widget.type != AppInputType.email && widget.type != AppInputType.code,
      autocorrect: widget.type == AppInputType.text || multiline,
      keyboardType: switch (widget.type) {
        AppInputType.email => TextInputType.emailAddress,
        AppInputType.number || AppInputType.code => TextInputType.number,
        AppInputType.multiline => TextInputType.multiline,
        _ => TextInputType.text,
      },
      autofillHints: switch (widget.type) {
        AppInputType.email => const [AutofillHints.email],
        AppInputType.password => const [AutofillHints.password],
        AppInputType.newPassword => const [AutofillHints.newPassword],
        AppInputType.code => const [AutofillHints.oneTimeCode],
        _ => null,
      },
      inputFormatters: [
        if (widget.type == AppInputType.number || widget.type == AppInputType.code)
          FilteringTextInputFormatter.digitsOnly,
        if (widget.type == AppInputType.code) LengthLimitingTextInputFormatter(6),
        if (widget.maxLength case final max?) LengthLimitingTextInputFormatter(max),
      ],
      minLines: multiline ? 3 : 1,
      maxLines: multiline ? 8 : 1,
      textInputAction: widget.textInputAction,
      onChanged: widget.onChanged,
      onSubmitted: widget.onSubmitted,
      style: context.text.bodyMd.copyWith(color: widget.enabled ? t.inputFg : t.textDisabled),
      decoration: InputDecoration(
        isDense: true,
        filled: true,
        fillColor: widget.enabled ? t.inputBg : t.inputBgDisabled,
        hoverColor: Colors.transparent,
        hintText: widget.placeholder,
        hintStyle: context.text.bodyMd.copyWith(color: t.inputPlaceholder),
        contentPadding: EdgeInsets.symmetric(
          horizontal: AppComponentSizes.inputPaddingX,
          vertical: _fieldPadding(context),
        ),
        suffixText: widget.suffix,
        suffixStyle: context.text.bodyMd.copyWith(color: t.textSecondary),
        suffixIcon: _isPassword
            ? AppIconButton(
                icon: _hidden ? AppIcons.show : AppIcons.hide,
                iconSize: AppSizes.iconSm,
                label: _hidden ? context.l10n.passwordShow : context.l10n.passwordHide,
                onPressed: () => setState(() => _hidden = !_hidden),
              )
            : null,
        enabledBorder: border(error == null ? t.inputBorder : t.inputBorderError),
        disabledBorder: border(t.borderSubtle),
        focusedBorder: border(
          error == null ? t.inputBorderFocus : t.inputBorderError,
          AppComponentSizes.inputBorderWidthFocus,
        ),
      ),
    );
    return AppFormField(
      label: widget.label,
      isRequired: widget.isRequired,
      helper: widget.helper,
      error: error,
      counter: widget.maxLength == null
          ? null
          : ValueListenableBuilder(
              valueListenable: _controller,
              builder: (context, value, _) => _Counter(value.text.characters.length, widget.maxLength!),
            ),
      child: field,
    );
  }
}

class _Counter extends StatelessWidget {
  const _Counter(this.current, this.max);

  final int current;
  final int max;

  @override
  Widget build(BuildContext context) => Text(
    '$current / $max',
    semanticsLabel: context.l10n.fieldCounter('$current', '$max'),
    textDirection: TextDirection.ltr,
    style: context.text.bodySm.copyWith(color: context.tokens.inputHelper),
  );
}

/// Label, "Required", helper, error and counter around any control.
class AppFormField extends StatelessWidget {
  const AppFormField({
    required this.label,
    required this.child,
    this.isRequired = false,
    this.helper,
    this.error,
    this.counter,
    super.key,
  });

  final String label;
  final Widget child;
  final bool isRequired;
  final String? helper;
  final String? error;
  final Widget? counter;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      spacing: AppSpacing.s2,
      children: [
        ExcludeSemantics(
          child: Wrap(
            spacing: AppSpacing.s2,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(label, style: context.text.titleSm.copyWith(color: t.inputLabel)),
              if (isRequired)
                Text(context.l10n.fieldRequired, style: context.text.bodySm.copyWith(color: t.inputHelper)),
            ],
          ),
        ),
        Semantics(
          label: isRequired ? '$label, ${context.l10n.fieldRequired}' : label,
          hint: error ?? helper,
          child: child,
        ),
        if (error != null || helper != null || counter != null)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: AppSpacing.s2,
            children: [
              if (error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 1),
                  child: AppIconView(AppIcons.error, size: AppSizes.iconXs, color: t.inputError),
                ),
              Expanded(
                child: error != null
                    ? Semantics(
                        liveRegion: true,
                        child: Text(
                          error!,
                          semanticsLabel: '$label: $error',
                          style: context.text.bodySm.copyWith(color: t.inputError),
                        ),
                      )
                    : Text(helper ?? '', style: context.text.bodySm.copyWith(color: t.inputHelper)),
              ),
              if (counter case final counter?) counter,
            ],
          ),
      ],
    );
  }
}

/// COMPONENTS 2.3. Opens a sheet with the options.
class AppSelect<T extends Object> extends StatelessWidget {
  const AppSelect({
    required this.label,
    required this.options,
    required this.value,
    required this.onChanged,
    this.placeholder,
    this.isRequired = false,
    this.helper,
    this.error,
    super.key,
  });

  final String label;
  final List<AppOption<T>> options;
  final T? value;
  final ValueChanged<T>? onChanged;
  final String? placeholder;
  final bool isRequired;
  final String? helper;
  final String? error;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final current = options.where((option) => option.value == value).firstOrNull;
    return AppFormField(
      label: label,
      isRequired: isRequired,
      helper: helper,
      error: error,
      child: Pressable(
        onPressed: onChanged == null ? null : () => unawaited(_open(context)),
        radius: AppComponentSizes.inputRadius,
        builder: (context, states) => Container(
          constraints: const BoxConstraints(minHeight: AppComponentSizes.inputHeight),
          padding: const EdgeInsets.symmetric(
            horizontal: AppComponentSizes.inputPaddingX,
            vertical: AppSpacing.s3,
          ),
          decoration: BoxDecoration(
            color: onChanged == null ? t.inputBgDisabled : t.inputBg,
            borderRadius: BorderRadius.circular(AppComponentSizes.inputRadius),
            border: Border.all(
              color: error != null
                  ? t.inputBorderError
                  : states.contains(WidgetState.hovered)
                  ? t.inputBorderHover
                  : t.inputBorder,
            ),
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  current?.label ?? placeholder ?? '',
                  style: context.text.bodyMd.copyWith(
                    color: current == null ? t.inputPlaceholder : t.inputFg,
                  ),
                ),
              ),
              AppIconView(AppIcons.down, size: AppSizes.iconSm, color: t.textSecondary),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _open(BuildContext context) async {
    final choice = await showAppSheet<T>(
      context,
      title: label,
      builder: (context) => AppOptionList<T>(
        options: options,
        value: value,
        onChanged: (choice) => Navigator.pop(context, choice),
      ),
    );
    if (choice != null) onChanged?.call(choice);
  }
}

/// COMPONENTS 2.5. [onChanged] comes 250 ms after the last key.
class AppSearchBar extends StatefulWidget {
  const AppSearchBar({
    required this.placeholder,
    required this.onChanged,
    this.onSubmitted,
    this.loading = false,
    this.autofocus = false,
    this.controller,
    super.key,
  });

  final String placeholder;
  final ValueChanged<String> onChanged;
  final ValueChanged<String>? onSubmitted;
  final bool loading;
  final bool autofocus;
  final TextEditingController? controller;

  @override
  State<AppSearchBar> createState() => _AppSearchBarState();
}

class _AppSearchBarState extends State<AppSearchBar> {
  late final TextEditingController _ownController = TextEditingController();
  Timer? _delay;

  TextEditingController get _controller => widget.controller ?? _ownController;

  @override
  void dispose() {
    _delay?.cancel();
    _ownController.dispose();
    super.dispose();
  }

  void _changed(String value) {
    _delay?.cancel();
    _delay = Timer(const Duration(milliseconds: 250), () => widget.onChanged(value));
  }

  void _clear() {
    _delay?.cancel();
    _controller.clear();
    widget.onChanged('');
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    OutlineInputBorder border(Color color, [double width = 1]) => OutlineInputBorder(
      borderRadius: BorderRadius.circular(AppRadii.full),
      borderSide: BorderSide(color: color, width: width),
    );
    return Semantics(
      label: widget.placeholder,
      child: TextField(
        controller: _controller,
        autofocus: widget.autofocus,
        textInputAction: TextInputAction.search,
        onChanged: _changed,
        onSubmitted: (value) {
          _delay?.cancel();
          (widget.onSubmitted ?? widget.onChanged)(value.trim());
        },
        style: context.text.bodyMd.copyWith(color: t.inputFg),
        decoration: InputDecoration(
          isDense: true,
          filled: true,
          fillColor: t.inputBg,
          hoverColor: Colors.transparent,
          hintText: widget.placeholder,
          hintStyle: context.text.bodyMd.copyWith(color: t.inputPlaceholder),
          contentPadding: EdgeInsets.symmetric(vertical: _fieldPadding(context)),
          prefixIcon: Padding(
            padding: const EdgeInsetsDirectional.only(start: AppSpacing.s4, end: AppSpacing.s2),
            child: widget.loading
                ? AppSpinner(size: AppSizes.iconSm, color: t.textSecondary)
                : AppIconView(AppIcons.search, size: AppSizes.iconSm, color: t.textSecondary),
          ),
          prefixIconConstraints: const BoxConstraints(),
          suffixIcon: ValueListenableBuilder(
            valueListenable: _controller,
            builder: (context, value, _) => value.text.isEmpty
                ? const SizedBox(width: AppSpacing.s4)
                : AppIconButton(
                    icon: AppIcons.close,
                    iconSize: AppSizes.iconSm,
                    label: context.l10n.searchClear,
                    onPressed: _clear,
                  ),
          ),
          suffixIconConstraints: const BoxConstraints(),
          enabledBorder: border(t.inputBorder),
          focusedBorder: border(t.inputBorderFocus, AppComponentSizes.inputBorderWidthFocus),
        ),
      ),
    );
  }
}
