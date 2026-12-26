import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';

import '../../generated/models.g.dart';

/// The Google client id of the iOS app (`<number>-<id>.apps.googleusercontent.com`), from the founder's Google Cloud
/// project. Built in with `--dart-define=GOOGLE_IOS_CLIENT_ID=...`; Android needs none (its client is matched by the package
/// name and the signing certificate). Empty = Google sign-in stays hidden on iOS: awaiting configuration.
const googleIosClientId = String.fromEnvironment('GOOGLE_IOS_CLIENT_ID');

/// Why a sign-in through a provider did not give a token.
enum OAuthFailure {
  /// The person closed the provider's sheet. Nothing to say.
  canceled,

  /// The build or the provider is not set up for this app (client id, SHA-1, capability): awaiting configuration.
  notConfigured,

  /// Anything else: no network, the provider failed.
  failed,
}

final class OAuthException implements Exception {
  const OAuthException(this.failure, [this.detail]);

  final OAuthFailure failure;

  /// For the error report only; never shown.
  final String? detail;

  @override
  String toString() => 'OAuthException(${failure.name}${detail == null ? '' : ': $detail'})';
}

/// The identity sheets of Google and Apple on the phone. They only hand over an ID token; the server checks it (signature,
/// issuer, audience, nonce) and decides everything else (`POST /auth/oauth/:provider`).
abstract interface class OAuthClient {
  /// Whether this build and platform can show the sheet of [provider] at all.
  bool supports(OAuthProviderParam provider);

  /// Shows the sheet. [serverClientId] is the client id that the server lists in `/auth/config` (the audience it accepts).
  /// Throws [OAuthException].
  Future<OAuthCredential> signIn(OAuthProviderParam provider, {required String serverClientId});
}

/// Google Sign-In (Credential Manager on Android, GoogleSignIn SDK on iOS) and Sign in with Apple (iOS only).
final class PlatformOAuthClient implements OAuthClient {
  PlatformOAuthClient({TargetPlatform? platform, this.iosGoogleClientId = googleIosClientId})
    : _platform = platform ?? defaultTargetPlatform;

  final TargetPlatform _platform;
  final String iosGoogleClientId;

  /// google_sign_in allows one `initialize` per run: its nonce is fixed for the run. The server refuses any token a second
  /// time, so a nonce shared by the sign-ins of one run does not let a token be replayed.
  Future<void>? _googleReady;
  final String _googleNonce = newNonce();

  bool get _isIos => !kIsWeb && _platform == TargetPlatform.iOS;
  bool get _isAndroid => !kIsWeb && _platform == TargetPlatform.android;

  @override
  bool supports(OAuthProviderParam provider) => switch (provider) {
    OAuthProviderParam.google => _isAndroid || (_isIos && iosGoogleClientId.isNotEmpty),
    // Apple on Android needs a web redirect through a Services ID; v1 offers Apple on iOS only.
    OAuthProviderParam.apple => _isIos,
    OAuthProviderParam.unknown => false,
  };

  @override
  Future<OAuthCredential> signIn(OAuthProviderParam provider, {required String serverClientId}) {
    if (!supports(provider)) throw const OAuthException(OAuthFailure.notConfigured);
    return switch (provider) {
      OAuthProviderParam.google => _google(serverClientId),
      _ => _apple(),
    };
  }

  Future<OAuthCredential> _google(String serverClientId) async {
    try {
      await (_googleReady ??= GoogleSignIn.instance.initialize(
        clientId: _isIos ? iosGoogleClientId : null,
        serverClientId: serverClientId,
        nonce: _googleNonce,
      ));
      final account = await GoogleSignIn.instance.authenticate();
      final idToken = account.authentication.idToken;
      if (idToken == null || idToken.isEmpty) {
        throw const OAuthException(OAuthFailure.failed, 'no id token');
      }
      // The app keeps no Google session: the next sign-in shows the account picker again.
      unawaited(GoogleSignIn.instance.signOut().catchError((_) {}));
      return OAuthCredential(idToken: idToken, nonce: _googleNonce);
    } on GoogleSignInException catch (e) {
      throw OAuthException(switch (e.code) {
        GoogleSignInExceptionCode.canceled || GoogleSignInExceptionCode.interrupted => OAuthFailure.canceled,
        GoogleSignInExceptionCode.clientConfigurationError ||
        GoogleSignInExceptionCode.providerConfigurationError => OAuthFailure.notConfigured,
        _ => OAuthFailure.failed,
      }, e.code.name);
    }
  }

  Future<OAuthCredential> _apple() async {
    final nonce = newNonce();
    try {
      final apple = await SignInWithApple.getAppleIDCredential(
        scopes: const [AppleIDAuthorizationScopes.email, AppleIDAuthorizationScopes.fullName],
        nonce: nonce,
      );
      final idToken = apple.identityToken;
      if (idToken == null || idToken.isEmpty) {
        throw const OAuthException(OAuthFailure.failed, 'no identity token');
      }
      return OAuthCredential(idToken: idToken, nonce: nonce, authorizationCode: apple.authorizationCode);
    } on SignInWithAppleAuthorizationException catch (e) {
      throw OAuthException(switch (e.code) {
        AuthorizationErrorCode.canceled => OAuthFailure.canceled,
        _ => OAuthFailure.failed,
      }, e.code.name);
    } on SignInWithAppleNotSupportedException catch (e) {
      throw OAuthException(OAuthFailure.notConfigured, e.message);
    }
  }
}

/// 32 random bytes as URL-safe text, for the `nonce` of an identity request.
String newNonce() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  final random = Random.secure();
  return List.generate(43, (_) => chars[random.nextInt(chars.length)]).join();
}

/// The providers whose button the app shows: the server has them AVAILABLE with a client id, and this build supports them.
/// On iOS Google is only offered together with Apple (App Review 4.8): when Apple waits for configuration, Google is hidden
/// there too.
List<({OAuthProviderParam provider, String clientId})> offeredProviders(
  AuthConfig config,
  OAuthClient client, {
  required bool isIos,
  bool pairAppleWithGoogle = true,
}) {
  final ready = {
    for (final item in config.providers)
      if (item.status == AuthConfigProvidersItemStatus.available &&
          (item.clientId?.isNotEmpty ?? false) &&
          client.supports(item.provider) &&
          // A new Apple sign-in only while the server revokes Apple's token at deletion (App Review 5.1.1(v)). A new
          // sign-in that confirms an existing Apple account (account deletion) is still offered.
          (item.provider != OAuthProviderParam.apple ||
              !pairAppleWithGoogle ||
              (item.tokenRevokedOnDeletion ?? false)))
        item.provider: item.clientId!,
  };
  if (isIos && pairAppleWithGoogle && !ready.containsKey(OAuthProviderParam.apple)) {
    ready.remove(OAuthProviderParam.google);
  }
  // Apple first on iOS, as Apple's guidelines show it at least as prominently as the others.
  final order = isIos
      ? [OAuthProviderParam.apple, OAuthProviderParam.google]
      : [OAuthProviderParam.google, OAuthProviderParam.apple];
  return [
    for (final provider in order)
      if (ready[provider] case final clientId?) (provider: provider, clientId: clientId),
  ];
}
