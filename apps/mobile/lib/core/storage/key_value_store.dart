import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../errors/error_reporter.dart';

/// Small texts by key.
abstract interface class KeyValueStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

/// The key store of the phone gives no answer now. What it holds is still there: never treat this as "nothing stored".
final class StoreUnreadable implements Exception {
  const StoreUnreadable(this.key);

  final String key;

  @override
  String toString() => 'StoreUnreadable($key)';
}

/// Keychain on iOS, Keystore-encrypted storage on Android. For tokens and the install id only.
///
/// Right after a restart or with a busy key store one read can fail and the next one works. So a read is tried again, and
/// when that does not help, the caller hears [StoreUnreadable] instead of "nothing stored": the tokens stay where they are.
/// After a restored backup the entries can be broken for good. Then the next write replaces them.
final class SecureStore implements KeyValueStore {
  SecureStore(
    this._errors, {
    FlutterSecureStorage? storage,
    this.retryDelays = const [Duration(milliseconds: 100), Duration(milliseconds: 400), Duration(seconds: 1)],
  }) : _storage =
           storage ??
           const FlutterSecureStorage(
             // Readable while the phone is locked, so that audio can go on; never copied to another device.
             iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
             // The plugin would delete everything after one failed read.
             aOptions: AndroidOptions(resetOnError: false),
           );

  final FlutterSecureStorage _storage;
  final ErrorReporter _errors;
  final List<Duration> retryDelays;

  @override
  Future<String?> read(String key) async {
    for (var attempt = 0; ; attempt++) {
      try {
        return await _storage.read(key: key);
      } on Object catch (e, stack) {
        if (attempt < retryDelays.length) {
          await Future<void>.delayed(retryDelays[attempt]);
          continue;
        }
        _errors.report(e, stack, context: 'storage.secure.read');
        throw StoreUnreadable(key);
      }
    }
  }

  @override
  Future<void> write(String key, String value) async {
    try {
      await _storage.write(key: key, value: value);
    } on Object {
      // Broken entries cannot be overwritten, only removed first. Whatever else is broken goes with them.
      await delete(key);
      try {
        await _storage.write(key: key, value: value, aOptions: const AndroidOptions());
      } on Object catch (e, stack) {
        _errors.report(e, stack, context: 'storage.secure.write');
      }
    }
  }

  @override
  Future<void> delete(String key) async {
    try {
      await _storage.delete(key: key);
    } on Object catch (e, stack) {
      _errors.report(e, stack, context: 'storage.secure.delete');
    }
  }
}

/// Settings and the offline queue. Not encrypted: never put a token here.
final class LocalStore implements KeyValueStore {
  LocalStore(this._preferences);

  final SharedPreferencesAsync _preferences;

  @override
  Future<String?> read(String key) => _preferences.getString(key);

  @override
  Future<void> write(String key, String value) => _preferences.setString(key, value);

  @override
  Future<void> delete(String key) => _preferences.remove(key);
}
