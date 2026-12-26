import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

/// A product as the store sells it, with the price in the person's own currency. In the apps the price text always comes
/// from the store (BR-411); the server never sends one.
@immutable
final class StoreProduct {
  const StoreProduct({required this.id, required this.priceText, this.details});

  final String id;
  final String priceText;

  /// The plugin's own object, needed to buy. Null in tests.
  final ProductDetails? details;
}

enum StoreTransactionStatus {
  /// The store waits for something (a parent's approval, a cash payment). Nothing is credited yet.
  pending,

  /// Paid. Only the server's check credits it.
  purchased,

  /// Delivered again by "Restore purchases" or after a restart. Checked like a purchase: the server credits each once.
  restored,
  canceled,
  failed,
}

/// One transaction of the store, as the server needs it.
@immutable
final class StoreTransaction {
  const StoreTransaction({
    required this.productId,
    required this.status,
    required this.serverData,
    required this.needsCompletion,
    this.id,
    this.raw,
  });

  final String productId;
  final StoreTransactionStatus status;

  /// What the server verifies: the StoreKit 2 signed transaction (JWS) on iOS, the purchase token on Android.
  final String serverData;

  /// The store must be told that the purchase was delivered, and only after the server confirmed it.
  final bool needsCompletion;

  /// The store's transaction id, when it has one.
  final String? id;
  final PurchaseDetails? raw;

  /// The same transaction delivered twice (a restore after a crash) keeps the same key.
  String get key => id ?? serverData;
}

/// The store of the phone (App Store or Google Play) as the app needs it. The plugin in the product, a fake in tests.
abstract interface class StoreBilling {
  Future<bool> isAvailable();

  /// The store's own products with these ids. Unknown ids are left out.
  Future<List<StoreProduct>> products(Set<String> ids);

  /// Every change of a transaction, also of ones that started in an earlier run.
  Stream<List<StoreTransaction>> get transactions;

  /// Starts the store's sheet for a coin pack. [accountToken] ties the purchase to the account that the server named
  /// (Apple appAccountToken, Google obfuscated account id). The answer arrives on [transactions].
  Future<void> buyConsumable(StoreProduct product, {required String accountToken});

  /// Asks the store to deliver the purchases of this store account again (App Review 3.1.1).
  Future<void> restore({String? accountToken});

  /// Tells the store that the server credited the purchase. Never before.
  Future<void> complete(StoreTransaction transaction);
}

/// The `in_app_purchase` plugin: StoreKit 2 on iOS 15+, Play Billing 8 on Android.
final class PluginStoreBilling implements StoreBilling {
  PluginStoreBilling([InAppPurchase? plugin]) : _plugin = plugin ?? InAppPurchase.instance;

  final InAppPurchase _plugin;

  @override
  Future<bool> isAvailable() => _plugin.isAvailable();

  @override
  Future<List<StoreProduct>> products(Set<String> ids) async {
    if (ids.isEmpty) return const [];
    final answer = await _plugin.queryProductDetails(ids);
    return [
      for (final details in answer.productDetails)
        StoreProduct(id: details.id, priceText: details.price, details: details),
    ];
  }

  @override
  Stream<List<StoreTransaction>> get transactions =>
      _plugin.purchaseStream.map((list) => [for (final purchase in list) _transaction(purchase)]);

  static StoreTransaction _transaction(PurchaseDetails purchase) => StoreTransaction(
    productId: purchase.productID,
    id: purchase.purchaseID,
    status: switch (purchase.status) {
      PurchaseStatus.pending => StoreTransactionStatus.pending,
      PurchaseStatus.purchased => StoreTransactionStatus.purchased,
      PurchaseStatus.restored => StoreTransactionStatus.restored,
      PurchaseStatus.canceled => StoreTransactionStatus.canceled,
      PurchaseStatus.error => StoreTransactionStatus.failed,
    },
    serverData: purchase.verificationData.serverVerificationData,
    needsCompletion: purchase.pendingCompletePurchase,
    raw: purchase,
  );

  @override
  Future<void> buyConsumable(StoreProduct product, {required String accountToken}) async {
    final details = product.details;
    if (details == null) throw StateError('A product without the store details cannot be bought');
    // autoConsume off: on Android the server consumes the purchase after it credited the coins.
    await _plugin.buyConsumable(
      purchaseParam: PurchaseParam(productDetails: details, applicationUserName: accountToken),
      autoConsume: false,
    );
  }

  @override
  Future<void> restore({String? accountToken}) => _plugin.restorePurchases(applicationUserName: accountToken);

  @override
  Future<void> complete(StoreTransaction transaction) async {
    final raw = transaction.raw;
    if (raw != null && raw.pendingCompletePurchase) await _plugin.completePurchase(raw);
  }
}
