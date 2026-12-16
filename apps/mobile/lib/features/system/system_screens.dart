import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/providers.dart';
import '../../generated/brand.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icons.dart';

class NotFoundScreen extends StatelessWidget {
  const NotFoundScreen({required this.onStart, super.key});

  final void Function(BuildContext context) onStart;

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: AppEmptyState(
        icon: AppIcons.notFound,
        title: context.l10n.notFoundTitle,
        body: context.l10n.notFoundBody,
        action: AppButton.primary(label: context.l10n.notFoundAction, onPressed: () => onStart(context)),
      ),
    ),
  );
}

/// The server refuses this version of the app (APP_UPDATE_REQUIRED).
class UpdateRequiredScreen extends ConsumerWidget {
  const UpdateRequiredScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final links = ref.watch(appConfigProvider).value?.storeLinks;
    final link = defaultTargetPlatform == TargetPlatform.iOS ? links?.appStore : links?.googlePlay;
    return Scaffold(
      body: SafeArea(
        child: AppEmptyState(
          icon: AppIcons.update,
          title: context.l10n.updateTitle,
          body: context.l10n.updateBody,
          // Without an address from the server there is no button that would lead nowhere.
          action: link == null
              ? null
              : AppButton.primary(
                  label: context.l10n.updateAction,
                  onPressed: () =>
                      unawaited(launchUrl(Uri.parse(link), mode: LaunchMode.externalApplication)),
                ),
        ),
      ),
    );
  }
}

/// The server does not offer the product in this country (REGION_NOT_SERVED).
class RegionUnavailableScreen extends StatelessWidget {
  const RegionUnavailableScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: AppEmptyState(
        icon: AppIcons.region,
        title: context.l10n.regionTitle(Brand.name),
        body: context.l10n.regionBody,
      ),
    ),
  );
}

/// The start failed before there was an app. [details] is only given in development.
class StartFailedView extends StatelessWidget {
  const StartFailedView({required this.onRetry, this.details, super.key});

  final VoidCallback onRetry;
  final String? details;

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: AppEmptyState(
        icon: AppIcons.alert,
        title: context.l10n.startFailedTitle,
        body: context.l10n.startFailedBody,
        reference: details,
        action: AppButton.primary(label: context.l10n.actionRetry, onPressed: onRetry),
      ),
    ),
  );
}
