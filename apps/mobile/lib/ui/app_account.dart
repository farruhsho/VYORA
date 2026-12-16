import 'package:flutter/material.dart';
import 'package:intl/intl.dart' show DateFormat;

import '../theme/app_theme.dart';
import 'app_button.dart';
import 'app_form.dart';
import 'app_icon_button.dart';
import 'app_icons.dart';
import 'app_options.dart';
import 'pressable.dart';

/// COMPONENTS 5.4: what the guest of this device did, and whether the account takes it over.
class AppMergePrompt extends StatelessWidget {
  const AppMergePrompt({
    required this.episodes,
    required this.favorites,
    required this.likes,
    required this.onKeep,
    required this.onStartFresh,
    this.loading = false,
    super.key,
  });

  final int episodes;
  final int favorites;
  final int likes;
  final VoidCallback? onKeep;
  final VoidCallback? onStartFresh;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      spacing: AppSpacing.s3,
      children: [
        Text(
          [
            if (episodes > 0) l10n.mergeEpisodes(episodes),
            if (favorites > 0) l10n.mergeFavorites(favorites),
            if (likes > 0) l10n.mergeLikes(likes),
          ].join(' · '),
          style: context.text.bodyMd.copyWith(color: context.tokens.textSecondary),
        ),
        AppButton.primary(
          label: l10n.mergeKeep,
          size: AppButtonSize.lg,
          fullWidth: true,
          autofocus: true,
          loading: loading,
          onPressed: onKeep,
        ),
        AppButton(
          label: l10n.mergeFresh,
          size: AppButtonSize.lg,
          fullWidth: true,
          onPressed: loading ? null : onStartFresh,
        ),
      ],
    );
  }
}

/// COMPONENTS 7 NotificationRow.
class AppNotificationRow extends StatelessWidget {
  const AppNotificationRow({
    required this.icon,
    required this.title,
    required this.body,
    required this.time,
    required this.isUnread,
    required this.onPressed,
    super.key,
  });

  final AppIcon icon;
  final String title;
  final String body;
  final String time;
  final bool isUnread;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Pressable(
      onPressed: onPressed,
      label: [if (isUnread) context.l10n.unread, title, body, time].join(', '),
      radius: AppRadii.sm,
      builder: (context, states) => Container(
        color: states.contains(WidgetState.pressed) ? t.overlayPressed : null,
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.s3),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: AppSpacing.s3,
          children: [
            AppIconView(icon, size: AppSizes.iconSm, color: isUnread ? t.textPrimary : t.textTertiary),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: (isUnread ? context.text.titleSm : context.text.bodyMd).copyWith(
                      color: t.textPrimary,
                    ),
                  ),
                  Text(body, style: context.text.bodySm.copyWith(color: t.textSecondary)),
                  Text(time, style: context.text.caption.copyWith(color: t.textTertiary)),
                ],
              ),
            ),
            if (isUnread) const Padding(padding: EdgeInsets.only(top: 6), child: AppDot()),
          ],
        ),
      ),
    );
  }
}

/// COMPONENTS 7 ConsentCheckbox. Never ticked in advance. The documents open with buttons of their own, so that reading one
/// does not accept it.
class AppConsentCheckbox extends StatelessWidget {
  const AppConsentCheckbox({
    required this.label,
    required this.value,
    required this.onChanged,
    this.links = const [],
    this.error,
    super.key,
  });

  final String label;
  final bool value;
  final ValueChanged<bool>? onChanged;

  /// Name of a document and what opens it.
  final List<(String, VoidCallback)> links;
  final String? error;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      AppToggle.checkbox(label: label, value: value, onChanged: onChanged),
      if (links.isNotEmpty)
        Padding(
          padding: const EdgeInsetsDirectional.only(start: 36),
          child: Wrap(
            spacing: AppSpacing.s4,
            children: [
              for (final (name, open) in links)
                AppButton(label: name, variant: AppButtonVariant.link, onPressed: open),
            ],
          ),
        ),
      if (error case final error?)
        Padding(
          padding: const EdgeInsetsDirectional.only(start: 36),
          child: Semantics(
            liveRegion: true,
            child: Text(error, style: context.text.bodySm.copyWith(color: context.tokens.inputError)),
          ),
        ),
    ],
  );
}

/// COMPONENTS 7 AgeGate: month and year of birth. It asks without saying which age is expected, so that nobody is invited to
/// enter another one (J-04). The server decides.
class AppBirthDateFields extends StatelessWidget {
  const AppBirthDateFields({
    required this.month,
    required this.year,
    required this.onChanged,
    this.error,
    super.key,
  });

  /// 1 to 12.
  final int? month;
  final int? year;
  final void Function(int? month, int? year) onChanged;
  final String? error;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final thisYear = DateTime.now().year;
    final months = DateFormat.MMMM(l10n.localeName).dateSymbols.STANDALONEMONTHS;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: AppSpacing.s3,
      children: [
        Expanded(
          flex: 3,
          child: AppSelect<int>(
            label: l10n.birthMonth,
            value: month,
            error: error,
            options: [for (var value = 1; value <= 12; value++) AppOption(value, months[value - 1])],
            onChanged: (value) => onChanged(value, year),
          ),
        ),
        Expanded(
          flex: 2,
          child: AppSelect<int>(
            label: l10n.birthYear,
            value: year,
            options: [for (var value = thisYear; value > thisYear - 110; value--) AppOption(value, '$value')],
            onChanged: (value) => onChanged(month, value),
          ),
        ),
      ],
    );
  }
}
