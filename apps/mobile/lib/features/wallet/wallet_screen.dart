import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api_exception.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_format.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_money.dart';
import '../../ui/app_navigation.dart';
import '../../ui/app_sheet.dart';
import '../common/page_states.dart';
import '../common/paged.dart';
import '../settings/settings_screens.dart';
import '../unlock/unlock_data.dart';
import 'store_purchases.dart';
import 'wallet_data.dart';

/// V12. The balance as the server counts it and where coins came from and went (WAL-001, WAL-002). The app sells only
/// through the store of the phone and only while the server allows it ([StoreCoinPacks]); there is never a link to another
/// shop (BR-400, ARCHITECTURE 23).
class WalletScreen extends ConsumerWidget {
  const WalletScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final t = context.tokens;
    final wallet = ref.watch(walletProvider);
    ref.listen(walletProvider, (_, next) {
      if (next.value case final known?) ref.read(lastWalletProvider.notifier).keep(known);
    });
    // Without a connection the last balance stays, with the time it was true (V12 Off).
    final last = ref.watch(lastWalletProvider);
    final offline = switch (wallet.error) {
      ApiException(isConnectionProblem: true) => last,
      _ => null,
    };
    final recent = ref.watch(recentLedgerProvider);
    Future<void> reload() async {
      ref
        ..invalidate(walletProvider)
        ..invalidate(recentLedgerProvider);
      try {
        await ref.read(walletProvider.future);
      } on Object {
        // The page says it: the last balance offline, the error otherwise.
      }
    }

    return Scaffold(
      appBar: AppTopBar(title: l10n.walletTitle),
      body: RefreshIndicator(
        onRefresh: reload,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(AppSpacing.s4, AppSpacing.s2, AppSpacing.s4, AppSpacing.s16),
          children: [
            const OfflineBanner(padding: EdgeInsets.only(bottom: AppSpacing.s3)),
            if (offline != null)
              _Balance(wallet: offline.wallet, updatedAt: offline.at)
            else
              AsyncBody(
                value: wallet,
                onRetry: () => retryPage(ref, () => unawaited(reload())),
                loading: const AppCoinBalance.header(balance: null),
                data: (context, wallet) =>
                    wallet == null ? const SizedBox.shrink() : _Balance(wallet: wallet),
              ),
            // Only while the server sells through the store of this phone; otherwise nothing is shown.
            const StoreCoinPacks(),
            const SizedBox(height: AppSpacing.s8),
            // With large text "See all" goes below the heading instead of pushing it off the screen.
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: AppSpacing.s2,
              children: [
                Semantics(
                  header: true,
                  child: Text(l10n.walletRecent, style: context.text.titleMd.copyWith(color: t.textPrimary)),
                ),
                if (recent.value?.items.isNotEmpty ?? false)
                  AppButton(
                    label: l10n.actionSeeAll,
                    variant: AppButtonVariant.ghost,
                    onPressed: () => context.push('/wallet/history'),
                  ),
              ],
            ),
            if (!wallet.hasError)
              AsyncBody(
                value: recent,
                onRetry: () => ref.invalidate(recentLedgerProvider),
                loading: const Column(
                  spacing: AppSpacing.s3,
                  children: [
                    AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
                    AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
                  ],
                ),
                data: (context, page) => page.items.isEmpty
                    ? Padding(
                        padding: const EdgeInsets.symmetric(vertical: AppSpacing.s4),
                        child: Text(
                          l10n.ledgerEmptyBody,
                          style: context.text.bodyMd.copyWith(color: t.textSecondary),
                        ),
                      )
                    : Column(children: [for (final entry in page.items) LedgerRow(entry: entry)]),
              ),
            const SizedBox(height: AppSpacing.s4),
            SettingsRow(
              icon: AppIcons.unlocked,
              label: l10n.walletUnlocked,
              onPressed: () => context.go('/my-list/unlocked'),
            ),
            const SizedBox(height: AppSpacing.s6),
            Text(l10n.walletNoCash, style: context.text.bodySm.copyWith(color: t.textTertiary)),
          ],
        ),
      ),
    );
  }
}

class _Balance extends StatelessWidget {
  const _Balance({required this.wallet, this.updatedAt});

  final Wallet wallet;

  /// Set when the balance is the last one known, not the one of now.
  final DateTime? updatedAt;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    final expiry = wallet.nextExpiry;
    final updatedAt = this.updatedAt;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: AppSpacing.s1,
      children: [
        AppCoinBalance.header(
          balance: wallet.balance,
          split: l10n.balanceSplit(format.number(wallet.purchased), format.number(wallet.bonus)),
          note: expiry == null
              ? null
              : l10n.balanceExpiring(format.coins(expiry.coins), format.date(expiry.expiresAt)),
          debt: wallet.debt,
          isFrozen: wallet.status == WalletStatus.frozen,
        ),
        if (wallet.test > 0)
          Text(
            l10n.walletTestCoins(format.coins(wallet.test)),
            style: context.text.bodySm.copyWith(color: context.tokens.textTertiary),
          ),
        if (updatedAt != null)
          Text(
            l10n.balanceUpdated(
              DateUtils.isSameDay(updatedAt, DateTime.now())
                  ? format.time(updatedAt)
                  : format.dateTime(updatedAt),
            ),
            style: context.text.bodySm.copyWith(color: context.tokens.textTertiary),
          ),
      ],
    );
  }
}

/// One row of the ledger. A tap opens its details, a long press copies its reference for support.
class LedgerRow extends StatelessWidget {
  const LedgerRow({required this.entry, super.key});

  final LedgerEntry entry;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final title = ledgerTitle(l10n, entry);
    return AppLedgerRow(
      icon: ledgerIcon(entry),
      title: title,
      amount: entry.amount,
      balanceAfter: entry.balanceAfter,
      date: entry.createdAt,
      note: ledgerNote(l10n, entry),
      reference: entry.operationId,
      onCopied: () => AppToasts.show(context, AppToast(l10n.ledgerCopied)),
      onPressed: () => unawaited(
        showAppSheet<void>(
          context,
          title: title,
          builder: (_) => LedgerDetails(entry: entry),
        ),
      ),
    );
  }
}

/// V12 row detail: what one row did, which coins a spend used, and the reference support asks for. Everything here is what
/// the server wrote in the ledger.
class LedgerDetails extends StatelessWidget {
  const LedgerDetails({required this.entry, super.key});

  final LedgerEntry entry;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final format = AppFormat.of(context);
    final note = ledgerNote(l10n, entry);
    final parts = entry.amount < 0
        ? entry.parts.map((part) => ledgerPartText(l10n, part)).nonNulls.toList()
        : const <String>[];
    final body = context.text.bodyMd.copyWith(color: t.textSecondary);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: AppSpacing.s2,
      children: [
        Row(
          spacing: AppSpacing.s2,
          children: [
            AppCoinIcon(size: AppSizes.iconLg, color: t.featureCoin),
            Text(
              '${entry.amount > 0 ? '+' : '−'}${format.number(entry.amount.abs())}',
              textDirection: TextDirection.ltr,
              style: context.text.numericLg.copyWith(
                color: entry.amount > 0 ? t.statusSuccessFg : t.textPrimary,
              ),
            ),
          ],
        ),
        if (note != null) Text(note, style: body),
        Text(l10n.ledgerBalanceAfter(format.number(entry.balanceAfter)), style: body),
        Text(format.dateTime(entry.createdAt), style: body),
        if (parts.isNotEmpty) ...[
          const SizedBox(height: AppSpacing.s2),
          Text(l10n.ledgerPaidWith, style: context.text.titleSm.copyWith(color: t.textPrimary)),
          for (final part in parts) Text(part, style: body),
        ],
        const SizedBox(height: AppSpacing.s2),
        Text(
          l10n.ledgerReference(entry.operationId),
          style: context.text.bodySm.copyWith(color: t.textTertiary),
        ),
        AppButton(
          label: l10n.ledgerCopyReference,
          variant: AppButtonVariant.secondary,
          fullWidth: true,
          onPressed: () async {
            await Clipboard.setData(ClipboardData(text: entry.operationId));
            if (context.mounted) AppToasts.show(context, AppToast(l10n.ledgerCopied));
          },
        ),
      ],
    );
  }
}

/// V12 history: every row, by kind (WAL-002).
class WalletHistoryScreen extends ConsumerStatefulWidget {
  const WalletHistoryScreen({super.key});

  @override
  ConsumerState<WalletHistoryScreen> createState() => _WalletHistoryScreenState();
}

class _WalletHistoryScreenState extends ConsumerState<WalletHistoryScreen> {
  LedgerFilter? _filter;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final provider = ledgerProvider(_filter);
    final list = ref.watch(provider);
    final notifier = ref.read(provider.notifier);
    return Scaffold(
      appBar: AppTopBar(title: l10n.walletHistory),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4),
            child: AppTabs<_Filter>(
              tabs: [
                AppTab(const _Filter(null), l10n.ledgerAll),
                AppTab(const _Filter(LedgerFilter.purchased), l10n.ledgerPurchased),
                AppTab(const _Filter(LedgerFilter.earned), l10n.ledgerEarned),
                AppTab(const _Filter(LedgerFilter.spent), l10n.ledgerSpent),
                AppTab(const _Filter(LedgerFilter.expired), l10n.ledgerExpiredTab),
              ],
              value: _Filter(_filter),
              onChanged: (filter) => setState(() => _filter = filter.value),
            ),
          ),
          const OfflineBanner(),
          Expanded(
            child: AsyncBody(
              value: list,
              onRetry: () => retryPage(ref, () => ref.invalidate(provider)),
              loading: const Padding(
                padding: EdgeInsets.all(AppSpacing.s4),
                child: Column(
                  spacing: AppSpacing.s3,
                  children: [
                    AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
                    AppSkeleton(shape: AppSkeletonShape.row, width: double.infinity),
                  ],
                ),
              ),
              data: (context, page) => page.items.isEmpty
                  ? AppEmptyState(
                      icon: AppIcons.rewards,
                      title: _filter == null ? l10n.ledgerEmptyTitle : l10n.ledgerEmptyFilterTitle,
                      body: _filter == null ? l10n.ledgerEmptyBody : l10n.ledgerEmptyFilterBody,
                    )
                  : _Rows(
                      page: page,
                      onMore: notifier.loadMore,
                      onRefresh: () => ref.refresh(provider.future),
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

/// A tab value; the filter "all" is null, which a tab cannot hold.
@immutable
final class _Filter {
  const _Filter(this.value);

  final LedgerFilter? value;

  @override
  bool operator ==(Object other) => other is _Filter && other.value == value;

  @override
  int get hashCode => value.hashCode;
}

class _Rows extends StatelessWidget {
  const _Rows({required this.page, required this.onMore, required this.onRefresh});

  final Paged<LedgerEntry> page;
  final Future<void> Function() onMore;
  final Future<Object?> Function() onRefresh;

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: onRefresh,
    child: NotificationListener<ScrollNotification>(
      onNotification: (scroll) {
        if (scroll.metrics.extentAfter < 400) unawaited(onMore());
        return false;
      },
      child: ListView.builder(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4, vertical: AppSpacing.s2),
        itemCount: page.items.length + (page.hasMore ? 1 : 0),
        itemBuilder: (context, index) {
          if (index < page.items.length) return LedgerRow(entry: page.items[index]);
          if (page.moreError != null) {
            return Center(
              child: AppButton(
                label: context.l10n.actionRetry,
                variant: AppButtonVariant.secondary,
                onPressed: onMore,
              ),
            );
          }
          return const Padding(
            padding: EdgeInsets.all(AppSpacing.s4),
            child: Center(child: AppSpinner()),
          );
        },
      ),
    ),
  );
}
