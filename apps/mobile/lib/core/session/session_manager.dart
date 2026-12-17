import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../../generated/api.g.dart';
import '../../generated/contract.g.dart';
import '../../generated/models.g.dart';
import '../api/api_client.dart';
import '../api/api_exception.dart';
import '../api/json.dart';
import '../errors/error_reporter.dart';
import '../storage/key_value_store.dart';
import 'install_id.dart';

sealed class SessionState {
  const SessionState();

  /// Whose data a stored record belongs to; null while nobody is identified.
  String? get ownerKey => null;
}

/// The stored session is being read, or the first guest session is being created.
final class SessionStarting extends SessionState {
  const SessionStarting();
}

final class SessionGuest extends SessionState {
  const SessionGuest(this.guestId, {this.endedBecause, this.isSignInUnreadable = false});

  final String guestId;

  /// Set when an account session ended by itself, for example `refreshTokenReused`: the sign-in page says why.
  final ApiErrorCode? endedBecause;

  /// The key store of the phone gave no answer. Maybe somebody is signed in; nothing was deleted. Ask for
  /// [SessionManager.readAgain], and say so instead of showing a signed-out app without a word.
  final bool isSignInUnreadable;

  @override
  String get ownerKey => 'g:$guestId';
}

final class SessionAccount extends SessionState {
  const SessionAccount({required this.userId, required this.sessionId});

  final String userId;
  final String sessionId;

  @override
  String get ownerKey => 'u:$userId';
}

/// No session could be created. The app stays usable for what it has stored and tries again when asked to.
final class SessionUnavailable extends SessionState {
  const SessionUnavailable(this.error);

  final ApiException error;
}

/// Owns the tokens: keeps them in secure storage, renews them once for all waiting calls, falls back to a guest session.
/// Tokens never leave this class except to the API client.
final class SessionManager extends ValueNotifier<SessionState> implements ApiCredentials {
  SessionManager({
    required this.secure,
    required this.install,
    required this.errors,
    required this.auth,
    required this.uiLocale,
    this.retryDelays = const [Duration(milliseconds: 500), Duration(seconds: 1), Duration(seconds: 2)],
  }) : super(const SessionStarting());

  final KeyValueStore secure;
  final InstallIdentity install;
  final ErrorReporter errors;

  /// A function, because the API client needs this object first.
  final AuthApi Function() auth;
  final String Function() uiLocale;

  /// Pauses before the next try to create a guest session (J-01 F2).
  final List<Duration> retryDelays;

  static const _accountKey = 'session.account';
  static const _guestKey = 'session.guest';

  _Account? _account;
  _Guest? _guest;
  Future<void>? _starting;
  Future<bool>? _creatingGuest;
  Future<bool>? _renewing;
  Future<void>? _loading;

  /// Keys that could not be read. They are not written either, until a new sign-in replaces them.
  final _unreadable = <String>{};

  /// Reads the stored session or creates a guest session. Safe to call again after a failure.
  Future<void> start() => _starting ??= _start().whenComplete(() => _starting = null);

  Future<void> _start() async {
    await _load();
    if (_account case final account?) {
      value = SessionAccount(userId: account.userId, sessionId: account.sessionId);
    } else if (_guest case final guest? when guest.expiresAt.isAfter(DateTime.now())) {
      value = _asGuest(guest.id);
    } else {
      await _createGuest();
    }
  }

  SessionGuest _asGuest(String id, {ApiErrorCode? endedBecause}) => SessionGuest(
    id,
    endedBecause: endedBecause,
    isSignInUnreadable: _unreadable.contains(_accountKey),
  );

  /// After the key store gave no answer: asks once more, when the person wants it and when the app comes back to the
  /// front. True when it answered.
  Future<bool> readAgain() async {
    if (_unreadable.isEmpty) return true;
    final temporary = _guest;
    _loading = null;
    await _load();
    if (_unreadable.isNotEmpty) {
      _guest ??= temporary;
      return false;
    }
    if (_guest == null && temporary != null) {
      _guest = temporary;
      await secure.write(_guestKey, jsonEncode(temporary.toJson()));
    }
    await start();
    return true;
  }

  /// Once, also when several calls start together: a second read could bring back a session that has just been replaced.
  Future<void> _load() => _loading ??= _readStored();

  Future<void> _readStored() async {
    await install.id; // drops what an earlier installation left behind
    _unreadable.clear();
    _account = await _read(_accountKey, _Account.fromJson);
    _guest = await _read(_guestKey, _Guest.fromJson);
  }

  Future<T?> _read<T>(String key, T Function(JsonMap json) decode) async {
    final String? text;
    try {
      text = await secure.read(key);
    } on StoreUnreadable {
      _unreadable.add(key);
      return null;
    }
    if (text == null) return null;
    try {
      return decode(asMap(jsonDecode(text)));
    } on Exception catch (e, stack) {
      errors.report(e, stack, context: 'session.read');
      await secure.delete(key);
      return null;
    }
  }

  /// Shared by all callers, so that a busy start never opens two guest sessions.
  Future<bool> _createGuest({ApiErrorCode? endedBecause}) =>
      _creatingGuest ??= _tryCreateGuest(endedBecause).whenComplete(() => _creatingGuest = null);

  Future<bool> _tryCreateGuest(ApiErrorCode? endedBecause) async {
    for (var attempt = 0; ; attempt++) {
      try {
        final session = await auth().createGuestSession(
          body: CreateGuestSessionRequest(uiLocale: uiLocale()),
        );
        final guest = _Guest(id: session.id, token: session.token, expiresAt: session.expiresAt);
        _guest = guest;
        if (!_unreadable.contains(_guestKey)) await secure.write(_guestKey, jsonEncode(guest.toJson()));
        value = _asGuest(session.id, endedBecause: endedBecause);
        return true;
      } on ApiException catch (e) {
        if (!e.isTemporary || attempt >= retryDelays.length) {
          value = SessionUnavailable(e);
          return false;
        }
        await Future<void>.delayed(retryDelays[attempt]);
      }
    }
  }

  /// Call with the session of every successful sign-in step.
  Future<void> signedIn(AuthSession session) async {
    await _load();
    _unreadable.clear();
    await _store(session);
    value = SessionAccount(userId: session.userId, sessionId: session.sessionId);
  }

  Future<void> _store(AuthSession session) async {
    final tokens = session.tokens;
    if (tokens == null) {
      throw StateError('The server sent no tokens: is X-Client-Platform set to ANDROID or IOS?');
    }
    final account = _Account(
      userId: session.userId,
      sessionId: session.sessionId,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    );
    _account = account;
    await secure.write(_accountKey, jsonEncode(account.toJson()));
  }

  Future<void> signOut() async {
    try {
      await auth().logout();
    } on ApiException catch (e, stack) {
      // The session then ends by itself on the server; this device forgets it now.
      errors.report(e, stack, context: 'session.signOut');
    }
    await _endAccount();
  }

  /// After a merge or "clear data on this device": the old guest session is gone on the server.
  Future<void> forgetGuest() async {
    _guest = null;
    await secure.delete(_guestKey);
    if (_account == null) await _createGuest();
  }

  Future<void> _endAccount({ApiErrorCode? because}) async {
    _account = null;
    await secure.delete(_accountKey);
    if (_guest case final guest? when guest.expiresAt.isAfter(DateTime.now())) {
      value = _asGuest(guest.id, endedBecause: because);
    } else {
      await _createGuest(endedBecause: because);
    }
  }

  @override
  Future<ApiTokens> tokens() async {
    await _load();
    return (access: _account?.accessToken, guest: _guest?.token);
  }

  @override
  Future<bool> renew(ApiTokens used) {
    return _renewing ??= _renew(used).whenComplete(() => _renewing = null);
  }

  Future<bool> _renew(ApiTokens used) async {
    final account = _account;
    if (account == null) {
      // Another call already got a new guest session, or the account session ended while this call was on its way.
      if (_guest?.token != used.guest) return true;
      _guest = null;
      await secure.delete(_guestKey);
      return _createGuest();
    }
    if (account.accessToken != used.access) return true;
    try {
      await _store(await auth().refresh(body: RefreshRequest(refreshToken: account.refreshToken)));
      return true;
    } on ApiException catch (e) {
      if (e.isTemporary) rethrow;
      await _endAccount(because: e.code);
      return false;
    }
  }
}

final class _Account {
  const _Account({
    required this.userId,
    required this.sessionId,
    required this.accessToken,
    required this.refreshToken,
  });

  final String userId;
  final String sessionId;
  final String accessToken;
  final String refreshToken;

  factory _Account.fromJson(JsonMap json) => _Account(
    userId: readField(json, 'userId', asString),
    sessionId: readField(json, 'sessionId', asString),
    accessToken: readField(json, 'accessToken', asString),
    refreshToken: readField(json, 'refreshToken', asString),
  );

  JsonMap toJson() => {
    'userId': userId,
    'sessionId': sessionId,
    'accessToken': accessToken,
    'refreshToken': refreshToken,
  };
}

final class _Guest {
  const _Guest({required this.id, required this.token, required this.expiresAt});

  final String id;

  /// Null in the browser preview: the API gives tokens to apps only.
  final String? token;
  final DateTime expiresAt;

  factory _Guest.fromJson(JsonMap json) => _Guest(
    id: readField(json, 'id', asString),
    token: readField(json, 'token', nullable(asString)),
    expiresAt: readField(json, 'expiresAt', asDateTime),
  );

  JsonMap toJson() => {'id': id, 'token': token, 'expiresAt': encodeDateTime(expiresAt)};
}
