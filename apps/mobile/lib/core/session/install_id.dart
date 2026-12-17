import '../storage/key_value_store.dart';
import '../uuid.dart';

/// Random id of this installation (header X-Install-Id). The server keeps only its hash (BR-540).
final class InstallIdentity {
  InstallIdentity({required this.secure, required this.local});

  final KeyValueStore secure;
  final KeyValueStore local;

  static const _idKey = 'install.id';
  static const _markerKey = 'install.marker';

  late final Future<String> id = _load();

  /// The iOS Keychain survives an uninstall, the settings do not. Without the marker this is a new installation, so
  /// everything secret from the old one is dropped first.
  Future<String> _load() async {
    final isSameInstallation = await local.read(_markerKey) != null;
    if (isSameInstallation) {
      try {
        final stored = await secure.read(_idKey);
        if (stored != null) return stored;
      } on StoreUnreadable {
        return newUuid(); // for this run only: the stored one is still there
      }
    } else {
      for (final key in const [_idKey, 'session.account', 'session.guest']) {
        await secure.delete(key);
      }
    }
    final created = newUuid();
    await secure.write(_idKey, created);
    await local.write(_markerKey, '1');
    return created;
  }
}
