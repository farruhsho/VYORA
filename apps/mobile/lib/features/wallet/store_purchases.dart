import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../core/billing/store_billing.dart';
import '../../core/session/session_manager.dart';
import '../../core/uuid.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_format.dart';
import '../common/page_states.dart';
import '../premium/premium_screen.dart';
import '../unlock/unlock_data.dart';
import 'wallet_data.dart';

/// The store of the phone. Tests put a fake in its place.
final storeBillingProvider = Provider<StoreBilling>((_) => PluginStoreBilling());

enum StorePlatform { apple, google }

/// The store this build sells through, or null where no store sale exists (web, desktop).
StorePlatform? get currentStorePlatform => switch (defaultTargetPlatform) {
  _ when kIsWeb => null,
  TargetPlatform.iOS => StorePlatform.apple,
  TargetPlatform.android => StorePlatform.google,
  _ => null,
};

/// A coin pack of the server with the store id of this platform.
typedef StoreOffer = ({ProductCoinPack pack, String storeProductId});

/// What the server allows to sell in this app: only when it says AVAILABLE for this platform, names the account binding of
/// this store and lists packs with ids of this store. Anything else is no sale: the wallet stays read-only (BR-400).
({List<StoreOffer> offers, String accountToken})? storeOffers(
  ProductCoinPackList list,
  StorePlatform platform,
) {
  if (list.availability != ProductAvailability.available) return null;
  final token = switch ((platform, list.accountBinding)) {
    (StorePlatform.apple, ProductAccountBindingApple(:final appAccountToken)) => appAccountToken,
    (StorePlatform.google, ProductAccountBindingGoogle(:final obfuscatedAccountId)) => obfuscatedAccountId,
    _ => null,
  };
  if (token == null || token.isEmpty) return null;
  final offers = <StoreOffer>[
    for (final pack in list.items)
      if (switch ((platform, pack.offer)) {
            (StorePlatform.apple, ProductOfferApple(:final storeProductId)) => storeProductId,
            (StorePlatform.google, ProductOfferGoogle(:final storeProductId)) => storeProductId,
            _ => null,
          }
          case final id?)
        (pack: pack, storeProductId: id),
  ];
  return offers.isEmpty ? null : (offers: offers, accountToken: token);
}

/// The coin packs that can be bought here and now, each with the price of the store, or null for no sale.
@immutable
final class StoreShelf {
  const StoreShelf({required this.items, required this.accountToken});

  final List<({ProductCoinPack pack, StoreProduct product})> items;
  final String accountToken;
}

final storeShelfProvider = FutureProvider.autoDispose<StoreShelf?>((ref) async {
  final platform = currentStorePlatform;
  if (platform == null) return null;
  await sessionReady(ref);
  if (ref.watch(sessionProvider) is! SessionAccount) return null;
  final ProductCoinPackList list;
  try {
    list = await ref.watch(apiProvider).monetization.listCoinPacks();
  } on ApiException {
    // The wallet works without the shop.
    return null;
  }
  final offer = storeOffers(list, platform);
  if (offer == null) return null;
  final billing = ref.watch(storeBillingProvider);
  if (!await billing.isAvailable()) return null;
  final products = {
    for (final product in await billing.products({for (final item in offer.offers) item.storeProductId}))
      product.id: product,
  };
  final items = [
    for (final item in offer.offers)
      if (products[item.storeProductId] case final product?) (pack: item.pack, product: product),
  ];
  if (items.isEmpty) return null;
  // Transactions of an earlier run (paid, not yet credited) arrive as soon as someone listens.
  ref.read(storePurchasesProvider.notifier).listen();
  return StoreShelf(items: items, accountToken: offer.accountToken);
});

/// What the last store transaction came to, as the server decided.
enum StoreNotice { pending, credited, creditedOtherAccount, failed, restoreStarted }

@immutable
final class StorePurchaseState {
  const StorePurchaseState({this.busyProductId, this.notice});

  /// The pack whose store sheet is open or whose payment the server checks.
  final String? busyProductId;
  final StoreNotice? notice;
}

final storePurchasesProvider = NotifierProvider<StorePurchases, StorePurchaseState>(StorePurchases.new);

/// Store purchase -> the server checks it with the store and credits the coins (`/payments/apple/transactions` or
/// `/payments/google/purchases`) -> only then the store is told the purchase was delivered. The app never credits or
/// unlocks anything itself.
final class StorePurchases extends Notifier<StorePurchaseState> {
  StreamSubscription<List<StoreTransaction>>? _subscription;

  /// One idempotency key per store transaction, so that a retry is the same request to the server.
  final Map<String, String> _keys = {};

  @override
  StorePurchaseState build() {
    ref.onDispose(() => _subscription?.cancel());
    return const StorePurchaseState();
  }

  /// Starts listening to the store. Called once the server allows a sale; before, the store is never touched.
  void listen() {
    _subscription ??= ref
        .read(storeBillingProvider)
        .transactions
        .listen(
          (list) => unawaited(_handle(list)),
          onError: (Object error, StackTrace stack) =>
              ref.read(errorReporterProvider).report(error, stack, context: 'store.transactions'),
        );
  }

  Future<void> buy(StoreProduct product, {required String accountToken}) async {
    listen();
    state = StorePurchaseState(busyProductId: product.id);
    try {
      await ref.read(storeBillingProvider).buyConsumable(product, accountToken: accountToken);
    } on Object catch (error, stack) {
      ref.read(errorReporterProvider).report(error, stack, context: 'store.buy');
      state = const StorePurchaseState(notice: StoreNotice.failed);
    }
  }

  Future<void> restore({required String accountToken}) async {
    listen();
    state = const StorePurchaseState(notice: StoreNotice.restoreStarted);
    try {
      await ref.read(storeBillingProvider).restore(accountToken: accountToken);
    } on Object catch (error, stack) {
      ref.read(errorReporterProvider).report(error, stack, context: 'store.restore');
      state = const StorePurchaseState(notice: StoreNotice.failed);
    }
  }

  /// The notice was shown.
  void seen() => state = StorePurchaseState(busyProductId: state.busyProductId);

  Future<void> _handle(List<StoreTransaction> transactions) async {
    for (final transaction in transactions) {
      switch (transaction.status) {
        case StoreTransactionStatus.pending:
          state = const StorePurchaseState(notice: StoreNotice.pending);
        case StoreTransactionStatus.canceled:
          state = const StorePurchaseState();
          // A cancelled purchase still has to be finished on iOS, or it comes back at every start.
          await _complete(transaction);
        case StoreTransactionStatus.failed:
          state = const StorePurchaseState(notice: StoreNotice.failed);
          await _complete(transaction);
        case StoreTransactionStatus.purchased || StoreTransactionStatus.restored:
          await _verify(transaction);
      }
    }
  }

  Future<void> _verify(StoreTransaction transaction) async {
    final platform = currentStorePlatform;
    if (platform == null || transaction.serverData.isEmpty) return;
    state = StorePurchaseState(busyProductId: transaction.productId);
    final api = ref.read(apiProvider).monetization;
    final key = _keys[transaction.key] ??= newUuid();
    try {
      final result = switch (platform) {
        StorePlatform.apple => await api.submitApplePurchase(
          body: PurchaseAppleRequest(signedTransaction: transaction.serverData),
          idempotencyKey: key,
        ),
        StorePlatform.google => await api.submitGooglePurchase(
          body: PurchaseGoogleRequest(
            storeProductId: transaction.productId,
            purchaseToken: transaction.serverData,
          ),
          idempotencyKey: key,
        ),
      };
      switch (result.status) {
        case PurchaseVerificationStatus.completed || PurchaseVerificationStatus.creditedOtherAccount:
          // The server has the payment: now, and only now, the store may forget it.
          await _complete(transaction);
          _keys.remove(transaction.key);
          ref
            ..invalidate(walletProvider)
            ..invalidate(recentLedgerProvider)
            ..invalidate(entitlementsProvider);
          state = StorePurchaseState(
            notice: result.status == PurchaseVerificationStatus.completed
                ? StoreNotice.credited
                : StoreNotice.creditedOtherAccount,
          );
        case PurchaseVerificationStatus.pending || PurchaseVerificationStatus.unknown:
          // Not finished: the store delivers it again, and the server credits it once.
          state = const StorePurchaseState(notice: StoreNotice.pending);
      }
    } on ApiException catch (error, stack) {
      // Not completed: the store keeps the purchase, "Restore purchases" or the next start sends it again.
      if (!error.isTemporary) ref.read(errorReporterProvider).report(error, stack, context: 'store.verify');
      state = const StorePurchaseState(notice: StoreNotice.failed);
    }
  }

  Future<void> _complete(StoreTransaction transaction) async {
    if (!transaction.needsCompletion) return;
    try {
      await ref.read(storeBillingProvider).complete(transaction);
    } on Object catch (error, stack) {
      ref.read(errorReporterProvider).report(error, stack, context: 'store.complete');
    }
  }
}

/// Coin packs of the store, shown only while the server sells through the store of this phone. Otherwise nothing: the
/// wallet keeps its read-only text and has no price, no "buy" and no link to another shop (BR-400, App Review 3.1.1,
/// Google Play payments policy).
class StoreCoinPacks extends ConsumerWidget {
  const StoreCoinPacks({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final t = context.tokens;
    final shelf = ref.watch(storeShelfProvider).value;
    if (shelf == null) return const SizedBox.shrink();
    final purchase = ref.watch(storePurchasesProvider);
    ref.listen(storePurchasesProvider.select((state) => state.notice), (_, notice) {
      final text = switch (notice) {
        StoreNotice.pending => l10n.storePending,
        StoreNotice.credited => l10n.storeCredited,
        StoreNotice.creditedOtherAccount => l10n.storeCreditedOther,
        StoreNotice.failed => l10n.storeFailed,
        StoreNotice.restoreStarted || null => null,
      };
      if (text == null) return;
      AppToasts.show(context, AppToast(text));
      ref.read(storePurchasesProvider.notifier).seen();
    });
    final format = AppFormat.of(context);
    final busy = purchase.busyProductId != null;
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.s6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: AppSpacing.s3,
        children: [
          Semantics(
            header: true,
            child: Text(l10n.storeTitle, style: context.text.titleMd.copyWith(color: t.textPrimary)),
          ),
          for (final (:pack, :product) in shelf.items)
            Row(
              key: ValueKey('store-pack-${pack.id}'),
              spacing: AppSpacing.s3,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        format.coins(pack.coins),
                        style: context.text.titleSm.copyWith(color: t.textPrimary),
                      ),
                      if (pack.bonusCoins > 0)
                        Text(
                          l10n.storeBonus(format.coins(pack.bonusCoins)),
                          style: context.text.bodySm.copyWith(color: t.textSecondary),
                        ),
                    ],
                  ),
                ),
                AppButton.primary(
                  label: product.priceText,
                  loading: purchase.busyProductId == product.id,
                  onPressed: busy
                      ? null
                      : () => unawaited(
                          ref
                              .read(storePurchasesProvider.notifier)
                              .buy(product, accountToken: shelf.accountToken),
                        ),
                ),
              ],
            ),
          AppButton(
            label: l10n.storeRestore,
            variant: AppButtonVariant.link,
            onPressed: busy
                ? null
                : () => unawaited(
                    ref.read(storePurchasesProvider.notifier).restore(accountToken: shelf.accountToken),
                  ),
          ),
        ],
      ),
    );
  }
}
