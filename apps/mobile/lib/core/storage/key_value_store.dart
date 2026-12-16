import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../errors/error_reporter.dart';

/// Small texts by key.
abstract interface class KeyValueStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

/// Keychain on iOS, Keystore-encrypted storage on Android. For tokens and the install id only.
///
/// A key store can become unreadable, for example after a restored backup. Nobody can repair that from inside the app, so
/// a failure counts as "nothing stored": the person signs in again instead of meeting a crash at every start.
final class SecureStore implements KeyValueStore {
  SecureStore(this._errors, {FlutterSecureStorage? storage})
    : _storage =
          storage ??
          const FlutterSecureStorage(
            // Readable while the phone is locked, so that audio can go on; never copied to another device.
            iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
          );

  final FlutterSecureStorage _storage;
  final ErrorReporter _errors;

  @override
  Future<String?> read(String key) async {
    try {
      return await _storage.read(key: key);
    } on Object catch (e, stack) {
      _errors.report(e, stack, context: 'storage.secure.read');
      await delete(key);
      return null;
    }
  }

  @override
  Future<void> write(String key, String value) async {
    try {
      await _storage.write(key: key, value: value);
    } on Object catch (e, stack) {
      _errors.report(e, stack, context: 'storage.secure.write');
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
