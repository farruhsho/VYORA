import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// True when the person made the text so large that two things no longer fit beside each other on a phone.
bool hasLargeText(BuildContext context) => MediaQuery.textScalerOf(context).scale(10) >= 14;

/// A row of a list: [start], the [content] and something at its [end]. With large text [end] moves below the content.
class AppListRow extends StatelessWidget {
  const AppListRow({
    required this.content,
    this.start,
    this.end,
    this.crossAxisAlignment = CrossAxisAlignment.center,
    super.key,
  });

  final Widget? start;
  final Widget content;
  final Widget? end;
  final CrossAxisAlignment crossAxisAlignment;

  @override
  Widget build(BuildContext context) {
    final end = this.end;
    final isStacked = end != null && hasLargeText(context);
    return Row(
      crossAxisAlignment: isStacked ? CrossAxisAlignment.start : crossAxisAlignment,
      spacing: AppSpacing.s3,
      children: [
        if (start case final start?) start,
        Expanded(
          child: isStacked
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: AppSpacing.s2,
                  children: [content, end],
                )
              : content,
        ),
        if (!isStacked && end != null) end,
      ],
    );
  }
}
