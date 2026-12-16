import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_icon_button.dart';
import 'app_icons.dart';
import 'app_labels.dart';
import 'app_layout.dart';
import 'pressable.dart';

@immutable
final class AppOption<T extends Object> {
  const AppOption(this.value, this.label, {this.description, this.locale, this.isEnabled = true});

  final T value;
  final String label;
  final String? description;

  /// Language of [label], for pronunciation and for the right glyphs.
  final Locale? locale;
  final bool isEnabled;
}

/// Rows of which one is chosen. Says "selected" with a tick, not only with colour.
class AppOptionList<T extends Object> extends StatelessWidget {
  const AppOptionList({
    required this.options,
    required this.value,
    required this.onChanged,
    this.trailing,
    super.key,
  });

  final List<AppOption<T>> options;
  final T? value;
  final ValueChanged<T>? onChanged;

  /// For example badges or a spinner.
  final Widget? Function(AppOption<T> option)? trailing;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      for (final option in options)
        AppOptionRow(
          label: option.label,
          description: option.description,
          locale: option.locale,
          selected: option.value == value,
          trailing: trailing?.call(option),
          onPressed: onChanged == null || !option.isEnabled ? null : () => onChanged!(option.value),
        ),
    ],
  );
}

class AppOptionRow extends StatelessWidget {
  const AppOptionRow({
    required this.label,
    required this.selected,
    required this.onPressed,
    this.description,
    this.trailing,
    this.locale,
    super.key,
  });

  final String label;
  final String? description;
  final bool selected;
  final VoidCallback? onPressed;
  final Widget? trailing;
  final Locale? locale;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final style = selected ? context.text.bodyLg.semibold : context.text.bodyLg;
    return Pressable(
      onPressed: onPressed,
      checked: selected,
      inMutuallyExclusiveGroup: true,
      radius: AppRadii.sm,
      builder: (context, states) => Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s3, vertical: AppSpacing.s2),
        decoration: BoxDecoration(
          color: states.contains(WidgetState.pressed)
              ? t.overlayPressed
              : states.contains(WidgetState.hovered)
              ? t.overlayHover
              : null,
          borderRadius: BorderRadius.circular(AppRadii.sm),
        ),
        child: Row(
          spacing: AppSpacing.s3,
          children: [
            Expanded(
              child: AppListRow(
                end: trailing,
                content: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text.rich(
                      TextSpan(text: label, locale: locale),
                      locale: locale,
                      style: style.copyWith(
                        color: onPressed == null && !selected ? t.textDisabled : t.textPrimary,
                      ),
                    ),
                    if (description case final description?)
                      Text(description, style: context.text.bodySm.copyWith(color: t.textSecondary)),
                  ],
                ),
              ),
            ),
            SizedBox.square(
              dimension: AppSizes.iconMd,
              child: selected ? AppIconView(AppIcons.check, color: t.accentText) : null,
            ),
          ],
        ),
      ),
    );
  }
}

enum _ToggleKind { toggle, checkbox, radio }

/// COMPONENTS 2.4. The whole row is the touch area.
class AppToggle extends StatelessWidget {
  /// A setting that applies at once.
  const AppToggle.switcher({
    required this.label,
    required bool this.value,
    required this.onChanged,
    this.description,
    super.key,
  }) : _kind = _ToggleKind.toggle;

  /// Consent and multiple choice. Consent is never ticked in advance (BR-410). Null = some of a group.
  const AppToggle.checkbox({
    required this.label,
    required this.value,
    required this.onChanged,
    this.description,
    super.key,
  }) : _kind = _ToggleKind.checkbox;

  const AppToggle.radio({
    required this.label,
    required bool this.value,
    required this.onChanged,
    this.description,
    super.key,
  }) : _kind = _ToggleKind.radio;

  final String label;
  final String? description;
  final bool? value;
  final ValueChanged<bool>? onChanged;
  final _ToggleKind _kind;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final isOn = value ?? false;
    final enabled = onChanged != null;
    final control = switch (_kind) {
      _ToggleKind.toggle => _SwitchTrack(isOn: isOn),
      _ToggleKind.checkbox => _Box(value: value),
      _ToggleKind.radio => _RadioDot(isOn: isOn),
    };
    final texts = Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(label, style: context.text.bodyLg.copyWith(color: t.textPrimary)),
          if (description case final description?)
            Text(description, style: context.text.bodySm.copyWith(color: t.textSecondary)),
        ],
      ),
    );
    return Pressable(
      onPressed: !enabled
          ? null
          : _kind == _ToggleKind.radio && isOn
          ? () {}
          : () => onChanged!(!isOn),
      toggled: _kind == _ToggleKind.toggle ? isOn : null,
      checked: _kind == _ToggleKind.toggle ? null : isOn,
      inMutuallyExclusiveGroup: _kind == _ToggleKind.radio,
      radius: AppRadii.sm,
      builder: (context, _) => Opacity(
        opacity: enabled ? 1 : AppOpacity.disabled,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: AppSpacing.s2),
          child: Row(
            spacing: AppSpacing.s3,
            crossAxisAlignment: description == null ? CrossAxisAlignment.center : CrossAxisAlignment.start,
            children: _kind == _ToggleKind.toggle ? [texts, control] : [control, texts],
          ),
        ),
      ),
    );
  }
}

class _SwitchTrack extends StatelessWidget {
  const _SwitchTrack({required this.isOn});

  final bool isOn;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final duration = AppMotion.adaptive(context, AppDurations.fast);
    return AnimatedContainer(
      duration: duration,
      width: 48,
      height: 28,
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: isOn ? t.accentDefault : t.surfaceRaised,
        borderRadius: BorderRadius.circular(AppRadii.full),
        border: Border.all(color: isOn ? t.accentDefault : t.borderInput),
      ),
      child: AnimatedAlign(
        duration: duration,
        alignment: isOn ? AlignmentDirectional.centerEnd : AlignmentDirectional.centerStart,
        child: Container(
          width: 20,
          height: 20,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: isOn ? t.textOnAccent : t.textPrimary, shape: BoxShape.circle),
          child: isOn ? AppIconView(AppIcons.check, size: 14, color: t.accentDefault) : null,
        ),
      ),
    );
  }
}

class _Box extends StatelessWidget {
  const _Box({required this.value});

  final bool? value;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final filled = value ?? true;
    return Container(
      width: 24,
      height: 24,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: filled ? t.accentDefault : Colors.transparent,
        borderRadius: BorderRadius.circular(AppRadii.xs),
        border: Border.all(color: filled ? t.accentDefault : t.borderInput, width: 1.5),
      ),
      child: filled
          ? AppIconView(value == null ? AppIcons.minus : AppIcons.check, size: 18, color: t.textOnAccent)
          : null,
    );
  }
}

class _RadioDot extends StatelessWidget {
  const _RadioDot({required this.isOn});

  final bool isOn;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Container(
      width: 24,
      height: 24,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: Border.all(color: isOn ? t.accentDefault : t.borderInput, width: isOn ? 2 : 1.5),
      ),
      child: isOn
          ? Container(
              width: 12,
              height: 12,
              decoration: BoxDecoration(color: t.accentDefault, shape: BoxShape.circle),
            )
          : null,
    );
  }
}

/// One language as people call it themselves. Never a flag.
@immutable
final class AppLanguageOption {
  const AppLanguageOption({
    required this.code,
    required this.endonym,
    this.exonym,
    this.locale,
    this.badges = const [],
  });

  final String code;
  final String endonym;

  /// The name in the interface language: "German".
  final String? exonym;
  final Locale? locale;

  /// "AI voice", "Auto-translated" (BR-1107).
  final List<String> badges;
}

/// COMPONENTS 2.6, for the interface language and for the audio and subtitle tracks of a video.
class AppLanguagePicker extends StatelessWidget {
  const AppLanguagePicker({
    required this.options,
    required this.value,
    required this.onChanged,
    this.offLabel,
    this.onTurnOff,
    super.key,
  });

  final List<AppLanguageOption> options;
  final String? value;
  final ValueChanged<String>? onChanged;

  /// First row of the subtitle list: "Off".
  final String? offLabel;
  final VoidCallback? onTurnOff;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (offLabel case final label?)
        AppOptionRow(label: label, selected: value == null, onPressed: onTurnOff),
      for (final option in options)
        AppOptionRow(
          label: option.endonym,
          description: option.exonym == option.endonym ? null : option.exonym,
          locale: option.locale,
          selected: option.code == value,
          onPressed: onChanged == null ? null : () => onChanged!(option.code),
          trailing: option.badges.isEmpty
              ? null
              : Wrap(
                  spacing: AppSpacing.s1,
                  children: [
                    for (final badge in option.badges) AppBadge(label: badge, variant: AppBadgeVariant.ai),
                  ],
                ),
        ),
    ],
  );
}

/// COMPONENTS 2.6, `content-order`: the languages a person watches in, best first. Moving works with buttons, so nobody has
/// to drag (WCAG 2.2, 2.5.7).
class AppLanguageOrderList extends StatelessWidget {
  const AppLanguageOrderList({required this.languages, required this.onChanged, super.key});

  final List<AppLanguageOption> languages;
  final ValueChanged<List<AppLanguageOption>> onChanged;

  void _move(int from, int to) {
    final next = [...languages];
    next.insert(to, next.removeAt(from));
    onChanged(next);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Column(
      children: [
        for (final (index, language) in languages.indexed)
          Row(
            children: [
              SizedBox(
                width: 32,
                child: Text('${index + 1}', style: context.text.numericMd.copyWith(color: t.textTertiary)),
              ),
              Expanded(
                child: Text(
                  language.endonym,
                  locale: language.locale,
                  style: context.text.bodyLg.copyWith(color: t.textPrimary),
                ),
              ),
              AppIconButton(
                icon: AppIcons.up,
                label: context.l10n.moveUp(language.endonym),
                onPressed: index == 0 ? null : () => _move(index, index - 1),
              ),
              AppIconButton(
                icon: AppIcons.down,
                label: context.l10n.moveDown(language.endonym),
                onPressed: index == languages.length - 1 ? null : () => _move(index, index + 1),
              ),
              AppIconButton(
                icon: AppIcons.close,
                label: context.l10n.removeItem(language.endonym),
                onPressed: languages.length == 1 ? null : () => onChanged([...languages]..removeAt(index)),
              ),
            ],
          ),
      ],
    );
  }
}
