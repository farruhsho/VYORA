import 'dart:async';

import 'package:app_mobile/core/ads/tracking_consent.dart';
import 'package:app_mobile/core/auth/oauth_client.dart';
import 'package:app_mobile/core/billing/store_billing.dart';
import 'package:app_mobile/generated/models.g.dart';

/// A store for tests (is_test): it sells what [prices] lists and delivers what a test [emit]s. It never credits anything;
/// only the fake server of a test does.
final class FakeStoreBilling implements StoreBilling {
  FakeStoreBilling({this.prices = const {}, this.available = true});

  final Map<String, String> prices;
  bool available;
  final bought = <({String productId, String accountToken})>[];
  final completed = <StoreTransaction>[];
  int restores = 0;
  int queries = 0;
  final _transactions = StreamController<List<StoreTransaction>>.broadcast();

  bool get isTest => true;

  @override
  Future<bool> isAvailable() async => available;

  @override
  Future<List<StoreProduct>> products(Set<String> ids) async {
    queries++;
    return [
      for (final id in ids)
        if (prices[id] case final price?) StoreProduct(id: id, priceText: price),
    ];
  }

  @override
  Stream<List<StoreTransaction>> get transactions => _transactions.stream;

  @override
  Future<void> buyConsumable(StoreProduct product, {required String accountToken}) async =>
      bought.add((productId: product.id, accountToken: accountToken));

  @override
  Future<void> restore({String? accountToken}) async => restores++;

  @override
  Future<void> complete(StoreTransaction transaction) async => completed.add(transaction);

  void emit(StoreTransaction transaction) => _transactions.add([transaction]);
}

/// Google or Apple for tests: hands out a token the fake server accepts.
final class FakeOAuthClient implements OAuthClient {
  FakeOAuthClient({this.supported = const {OAuthProviderParam.google}, this.failure});

  final Set<OAuthProviderParam> supported;
  OAuthFailure? failure;
  final asked = <({OAuthProviderParam provider, String serverClientId})>[];

  @override
  bool supports(OAuthProviderParam provider) => supported.contains(provider);

  @override
  Future<OAuthCredential> signIn(OAuthProviderParam provider, {required String serverClientId}) async {
    asked.add((provider: provider, serverClientId: serverClientId));
    if (failure case final failure?) throw OAuthException(failure);
    return OAuthCredential(idToken: 'id-token-${provider.wire}', nonce: 'nonce-of-the-test');
  }
}

/// Apple's tracking question with a fixed answer.
final class FakeTracking implements TrackingConsent {
  FakeTracking(this.answer);

  final TrackingPermission answer;
  int asked = 0;

  @override
  Future<TrackingPermission> request() async {
    asked++;
    return answer;
  }
}
