import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/providers.dart';
import '../../core/session/session_manager.dart';
import '../../generated/models.g.dart';
import '../../l10n/generated/app_localizations.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_money.dart';
import '../../ui/app_navigation.dart';
import '../common/page_states.dart';

/// The plan of the person signed in, from every source (PREM-003, BR-610). Null for a guest.
final entitlementsProvider = FutureProvider.autoDispose<PremiumOverview?>((ref) async {
  await sessionReady(ref);
  if (ref.watch(sessionProvider) is! SessionAccount) return null;
  return ref.watch(apiProvider).monetization.getEntitlements();
});

/// V16, read only: what the person's plan is and what it gives. The app sells no plan and links to no web payment
/// (BR-400, R-016): in-app routes are off until a store sells for the company.
class PremiumScreen extends ConsumerWidget {
  const PremiumScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final overview = ref.watch(entitlementsProvider);
    return Scaffold(
      appBar: AppTopBar(title: l10n.planTitle),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(entitlementsProvider.future),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(AppSpacing.s4, AppSpacing.s2, AppSpacing.s4, AppSpacing.s16),
          children: [
            const OfflineBanner(padding: EdgeInsets.only(bottom: AppSpacing.s3)),
            AsyncBody(
              value: overview,
              onRetry: () => retryPage(ref, () => ref.invalidate(entitlementsProvider)),
              loading: const AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
              data: (context, overview) => overview == null
                  ? AppEmptyState(
                      icon: AppIcons.premium,
                      title: l10n.planGuestTitle,
                      body: l10n.planGuestBody,
                      action: AppButton.primary(
                        label: l10n.accountSignIn,
                        onPressed: () => context.push('/login?next=/premium'),
                      ),
                    )
                  : _Overview(overview: overview),
            ),
          ],
        ),
      ),
    );
  }
}

class _Overview extends StatelessWidget {
  const _Overview({required this.overview});

  final PremiumOverview overview;

  /// What still gives access or waits for a payment; ended rows are history, not a plan.
  static bool _isCurrent(PremiumEntitlement item) => switch (item.state) {
    EntitlementState.active ||
    EntitlementState.grace ||
    EntitlementState.onHold ||
    EntitlementState.paused ||
    EntitlementState.pending => true,
    _ => false,
  };

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final current = overview.items.where(_isCurrent).toList();
    final hasPaymentProblem = current.any(
      (item) => item.state == EntitlementState.grace || item.state == EntitlementState.onHold,
    );
    final benefits = planBenefits(l10n, overview.benefits);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: AppSpacing.s4,
      children: [
        if (hasPaymentProblem) AppBanner(body: l10n.planPaymentProblem, variant: AppBannerVariant.warning),
        if (current.isEmpty)
          AppCard(
            child: Text(l10n.planFree, style: context.text.titleMd.copyWith(color: t.textPrimary)),
          )
        else
          for (final item in current) _Entitlement(item: item),
        if (benefits.isNotEmpty) ...[
          const SizedBox(height: AppSpacing.s2),
          Semantics(
            header: true,
            child: Text(l10n.planGives, style: context.text.titleMd.copyWith(color: t.textPrimary)),
          ),
          for (final benefit in benefits)
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: AppSpacing.s2,
              children: [
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: AppIconView(AppIcons.check, size: AppSizes.iconSm, color: t.statusSuccessFg),
                ),
                Expanded(
                  child: Text(benefit, style: context.text.bodyMd.copyWith(color: t.textPrimary)),
                ),
              ],
            ),
        ],
      ],
    );
  }
}

class _Entitlement extends StatelessWidget {
  const _Entitlement({required this.item});

  final PremiumEntitlement item;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final manage = item.manageUrl;
    // A store subscription is managed in that store, on its own phone. Nothing here leads to a payment page.
    final isThisStore = switch (item.store) {
      BillingStore.google => defaultTargetPlatform == TargetPlatform.android,
      BillingStore.apple => defaultTargetPlatform == TargetPlatform.iOS,
      _ => false,
    };
    final isRenewing = item.autoRenew && item.state == EntitlementState.active;
    return AppPremiumStatusCard(
      planName: item.planName ?? tierName(l10n, item.tier),
      state: switch (item.state) {
        EntitlementState.active => AppPremiumState.active,
        EntitlementState.grace => AppPremiumState.grace,
        EntitlementState.onHold => AppPremiumState.onHold,
        EntitlementState.paused => AppPremiumState.paused,
        EntitlementState.pending => AppPremiumState.pending,
        _ => AppPremiumState.expired,
      },
      renewsAt: isRenewing ? item.periodEnd : null,
      accessUntil: isRenewing ? null : item.accessUntil ?? item.periodEnd,
      actionLabel: isThisStore && manage != null
          ? (item.store == BillingStore.apple ? l10n.planManageApple : l10n.planManageGoogle)
          : null,
      onAction: isThisStore && manage != null
          ? () => unawaited(launchUrl(Uri.parse(manage), mode: LaunchMode.externalApplication))
          : null,
    );
  }
}

String tierName(AppLocalizations l10n, PlanTier tier) => switch (tier) {
  PlanTier.basic => l10n.tierBasic,
  PlanTier.standard => l10n.tierStandard,
  PlanTier.premium => l10n.tierPremium,
  PlanTier.custom => l10n.tierCustom,
  PlanTier.free || PlanTier.unknown => l10n.tierFree,
};

/// The flags of a plan as lines a person reads (BR-601). Nothing the app cannot do is promised.
List<String> planBenefits(AppLocalizations l10n, PlanBenefits benefits) {
  final content = switch (benefits.contentAccess) {
    PlanContentAccess.all => l10n.planEveryEpisode,
    PlanContentAccess.standard => l10n.planStandardSeries,
    PlanContentAccess.selected => l10n.planSelectedSeries,
    PlanContentAccess.freeOnly => l10n.planFreeEpisodes,
    PlanContentAccess.unknown => null,
  };
  final ads = switch (benefits.adExperience) {
    PlanAdExperience.adFree => l10n.planNoAds,
    PlanAdExperience.reducedAds => l10n.planFewerAds,
    PlanAdExperience.fullAds || PlanAdExperience.unknown => null,
  };
  return [
    if (content != null) content,
    if (ads != null) ads,
    if (benefits.earlyAccess) l10n.planEarlyAccess,
    if (benefits.maxQualityHeight > 0) l10n.planQuality('${benefits.maxQualityHeight}'),
    if (benefits.maxStreams > 0) l10n.planScreens(benefits.maxStreams),
  ];
}
