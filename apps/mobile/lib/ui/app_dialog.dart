import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_button.dart';

/// Question before an action. [confirmLabel] names the action: "Delete account", never "OK".
@immutable
final class AppConfirm {
  const AppConfirm({
    required this.title,
    required this.body,
    required this.confirmLabel,
    this.cancelLabel,
    this.isDanger = false,
  });

  final String title;
  final String body;
  final String confirmLabel;
  final String? cancelLabel;
  final bool isDanger;
}

/// False also when the dialog was closed without an answer.
Future<bool> showAppConfirm(BuildContext context, AppConfirm question) async {
  final answer = await showAppDialog<bool>(
    context,
    builder: (context) => AppDialog(
      title: question.title,
      body: Text(question.body),
      actions: [
        AppButton(
          label: question.cancelLabel ?? context.l10n.actionCancel,
          onPressed: () => Navigator.pop(context, false),
        ),
        AppButton(
          label: question.confirmLabel,
          variant: question.isDanger ? AppButtonVariant.danger : AppButtonVariant.primary,
          onPressed: () => Navigator.pop(context, true),
        ),
      ],
    ),
  );
  return answer ?? false;
}

Future<T?> showAppDialog<T>(
  BuildContext context, {
  required WidgetBuilder builder,
  bool dismissible = true,
}) => showDialog<T>(
  context: context,
  barrierDismissible: dismissible,
  barrierColor: context.tokens.overlayScrim,
  animationStyle: AnimationStyle(
    duration: AppMotion.adaptive(context, AppDurations.moderate),
    reverseDuration: AppMotion.adaptive(context, AppDurations.base),
    curve: AppEasings.enter,
  ),
  builder: (context) => PopScope(canPop: dismissible, child: builder(context)),
);

/// COMPONENTS 5.1. Shown with [showAppDialog].
class AppDialog extends StatelessWidget {
  const AppDialog({required this.title, required this.body, required this.actions, super.key});

  final String title;
  final Widget body;

  /// The main action last. They stand in one line when there is room, below each other otherwise.
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    return Dialog(
      backgroundColor: Colors.transparent,
      elevation: 0,
      insetPadding: const EdgeInsets.all(AppSpacing.s6),
      child: Container(
        constraints: const BoxConstraints(maxWidth: 560),
        decoration: BoxDecoration(
          color: tokens.surface2,
          borderRadius: BorderRadius.circular(AppRadii.dialog),
          boxShadow: tokens.shadowE4,
        ),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.s6),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: AppSpacing.s3,
            children: [
              Semantics(
                header: true,
                namesRoute: true,
                child: Text(title, style: context.text.titleLg.copyWith(color: tokens.textPrimary)),
              ),
              DefaultTextStyle(
                style: context.text.bodyMd.copyWith(color: tokens.textSecondary),
                child: body,
              ),
              const SizedBox(height: AppSpacing.s1),
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: OverflowBar(
                  spacing: AppSpacing.s3,
                  overflowSpacing: AppSpacing.s3,
                  overflowAlignment: OverflowBarAlignment.end,
                  overflowDirection: VerticalDirection.up,
                  children: actions,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
