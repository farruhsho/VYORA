import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_button.dart';
import 'app_format.dart';
import 'app_icons.dart';
import 'app_labels.dart';
import 'app_layout.dart';

/// COMPONENTS 7 AdRewardButton. The person starts the ad; nothing starts it by itself (BR-500).
class AppAdRewardButton extends StatelessWidget {
  const AppAdRewardButton({
    required this.label,
    required this.onPressed,
    this.blockedReason,
    this.note,
    this.loading = false,
    super.key,
  });

  /// "Watch an ad · +10 coins"
  final String label;
  final VoidCallback? onPressed;
  final String? blockedReason;

  /// "6 left today"
  final String? note;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final line = blockedReason ?? note;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: AppSpacing.s1,
      children: [
        AppButton(
          label: label,
          iconStart: AppIcons.watchAd,
          fullWidth: true,
          loading: loading,
          hint: blockedReason,
          onPressed: blockedReason == null ? onPressed : null,
        ),
        if (line != null)
          Text(
            line,
            textAlign: TextAlign.center,
            style: context.text.bodySm.copyWith(color: context.tokens.textSecondary),
          ),
      ],
    );
  }
}

enum AppCheckInState { claimed, today, locked, missed }

@immutable
final class AppCheckInDay {
  const AppCheckInDay(this.coins, this.state);

  final int coins;
  final AppCheckInState state;
}

/// COMPONENTS 7 CheckInStrip. Today is the only bright cell; a missed day is stated without blame.
class AppCheckInStrip extends StatelessWidget {
  const AppCheckInStrip({
    required this.days,
    required this.onClaim,
    this.claimNote,
    this.loading = false,
    super.key,
  });

  final List<AppCheckInDay> days;

  /// Null when today's bonus is taken or not open yet.
  final VoidCallback? onClaim;

  /// "Opens at 00:00"
  final String? claimNote;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: AppSpacing.s3,
      children: [
        // Seven cells share the width of a phone: their texts grow to 1.2 at most.
        MediaQuery.withClampedTextScaling(
          maxScaleFactor: 1.2,
          child: Row(
            spacing: 6,
            children: [
              for (final (index, day) in days.indexed) Expanded(child: _cell(context, index + 1, day)),
            ],
          ),
        ),
        AppButton.primary(label: l10n.rewardClaim, fullWidth: true, loading: loading, onPressed: onClaim),
        if (claimNote case final note?)
          Text(
            note,
            textAlign: TextAlign.center,
            style: context.text.bodySm.copyWith(color: context.tokens.textSecondary),
          ),
      ],
    );
  }

  Widget _cell(BuildContext context, int number, AppCheckInDay day) {
    final t = context.tokens;
    final l10n = context.l10n;
    final isToday = day.state == AppCheckInState.today;
    final isClaimed = day.state == AppCheckInState.claimed;
    final state = switch (day.state) {
      AppCheckInState.claimed => l10n.rewardClaimed,
      AppCheckInState.today => l10n.rewardToday,
      AppCheckInState.missed => l10n.rewardMissed,
      AppCheckInState.locked => null,
    };
    return Semantics(
      label: [l10n.rewardDay(number), AppFormat.of(context).coins(day.coins), ?state].join(', '),
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.s2, horizontal: 2),
        decoration: BoxDecoration(
          color: isToday ? t.accentSubtle : t.surface2,
          borderRadius: BorderRadius.circular(AppRadii.sm),
          border: Border.all(color: isToday ? t.accentDefault : t.borderSubtle, width: isToday ? 2 : 1),
        ),
        child: Column(
          spacing: AppSpacing.s1,
          children: [
            Text('$number', style: context.text.caption.copyWith(color: t.textTertiary)),
            if (isClaimed)
              AppIconView(AppIcons.check, size: AppSizes.iconSm, color: t.statusSuccessFg)
            else if (day.state == AppCheckInState.missed)
              AppIconView(AppIcons.minus, size: AppSizes.iconSm, color: t.textTertiary)
            else
              AppCoinIcon(size: AppSizes.iconSm, color: isToday ? t.featureCoin : t.textTertiary),
            FittedBox(
              child: Text(
                '${day.coins}',
                style: context.text.labelMd.copyWith(color: isToday ? t.textPrimary : t.textSecondary),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

enum AppTaskState { inProgress, claimable, claimed, expired }

/// COMPONENTS 7 TaskRow.
class AppTaskRow extends StatelessWidget {
  const AppTaskRow({
    required this.title,
    required this.current,
    required this.target,
    required this.coins,
    required this.state,
    this.resetNote,
    this.onClaim,
    this.onGo,
    this.loading = false,
    super.key,
  });

  final String title;
  final int current;
  final int target;
  final int coins;
  final AppTaskState state;

  /// "Resets in 5 h"
  final String? resetNote;
  final VoidCallback? onClaim;
  final VoidCallback? onGo;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l10n = context.l10n;
    final progress = l10n.progressOf('$current', '$target');
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.s3),
      child: AppListRow(
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: AppSpacing.s1,
          children: [
            Text(title, style: context.text.titleSm.copyWith(color: t.textPrimary)),
            AppPriceTag.coins(coins),
            if (state == AppTaskState.inProgress && target > 1)
              Semantics(
                label: progress,
                excludeSemantics: true,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(2),
                  child: LinearProgressIndicator(
                    value: target == 0 ? 0 : current / target,
                    minHeight: 4,
                    color: t.accentDefault,
                    backgroundColor: t.surfaceRaised,
                  ),
                ),
              ),
            Text(
              [progress, ?resetNote].join(' · '),
              style: context.text.caption.copyWith(color: t.textTertiary),
            ),
          ],
        ),
        end: switch (state) {
          AppTaskState.claimable => AppButton.primary(
            label: l10n.rewardClaim,
            loading: loading,
            onPressed: onClaim,
          ),
          AppTaskState.inProgress => AppButton(label: l10n.rewardGo, onPressed: onGo),
          AppTaskState.claimed => Text(
            l10n.rewardClaimed,
            style: context.text.labelMd.copyWith(color: t.statusSuccessFg),
          ),
          AppTaskState.expired => Text(
            l10n.rewardExpired,
            style: context.text.labelMd.copyWith(color: t.textTertiary),
          ),
        },
      ),
    );
  }
}
