import 'package:app_mobile/core/storage/key_value_store.dart';

final class MemoryStore implements KeyValueStore {
  MemoryStore([Map<String, String>? values]) : values = {...?values};

  final Map<String, String> values;

  /// Thrown by every write while set, as a full or broken store of the phone would.
  Object? writeError;

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async {
    if (writeError case final error?) throw error;
    values[key] = value;
  }

  @override
  Future<void> delete(String key) async => values.remove(key);
}
