/// Readers and writers used by the generated models. They fail with the path of the bad field, because a mismatch with the
/// contract is found much faster from "items[3].series.slug" than from a type error.
library;

typedef JsonMap = Map<String, Object?>;
typedef Decoder<T> = T Function(Object? value);

final class JsonDecodeException implements Exception {
  const JsonDecodeException(this.reason, [this.path = '']);

  final String reason;
  final String path;

  JsonDecodeException within(String parent) =>
      JsonDecodeException(reason, path.isEmpty || path.startsWith('[') ? '$parent$path' : '$parent.$path');

  @override
  String toString() => 'JsonDecodeException at "$path": $reason';
}

/// An enum that travels as text.
abstract interface class WireEnum {
  String get wire;
}

/// Value of a request field that may be left out or cleared: leave the field null to keep the current value, send
/// `Settable(null)` to clear it.
final class Settable<T extends Object> {
  const Settable(this.value);
  const Settable.clear() : value = null;

  final T? value;
}

T readField<T>(JsonMap json, String key, Decoder<T> decode) {
  try {
    return decode(json[key]);
  } on JsonDecodeException catch (e) {
    throw e.within(key);
  }
}

Never _expected(String what, Object? value) =>
    throw JsonDecodeException('expected $what, got ${value == null ? 'null' : value.runtimeType}');

String asString(Object? value) => value is String ? value : _expected('text', value);
bool asBool(Object? value) => value is bool ? value : _expected('true or false', value);
double asDouble(Object? value) => value is num ? value.toDouble() : _expected('a number', value);
Object? asAny(Object? value) => value;
void asNothing(Object? _) {}

int asInt(Object? value) {
  if (value is int) return value;
  if (value is double && value == value.truncateToDouble()) return value.toInt();
  _expected('a whole number', value);
}

DateTime asDateTime(Object? value) {
  final parsed = value is String ? DateTime.tryParse(value) : null;
  return parsed?.toUtc() ?? _expected('a time', value);
}

JsonMap asMap(Object? value) => value is JsonMap ? value : _expected('an object', value);

E asEnum<E extends WireEnum>(List<E> values, Object? value, E fallback) {
  final wire = asString(value);
  for (final candidate in values) {
    if (candidate.wire == wire) return candidate;
  }
  return fallback;
}

Decoder<T?> nullable<T extends Object>(Decoder<T> decode) =>
    (value) => value == null ? null : decode(value);

Decoder<List<T>> listOf<T>(Decoder<T> decode) => (value) {
  if (value is! List<Object?>) _expected('a list', value);
  return List<T>.unmodifiable([
    for (final (index, item) in value.indexed) readField({'[$index]': item}, '[$index]', decode),
  ]);
};

Decoder<Map<String, T>> mapOf<T>(Decoder<T> decode) => (value) {
  final json = asMap(value);
  return Map<String, T>.unmodifiable({for (final key in json.keys) key: readField(json, key, decode)});
};

/// The API accepts UTC only and at most milliseconds are meaningful.
String encodeDateTime(DateTime value) {
  final utc = value.toUtc();
  return DateTime.fromMillisecondsSinceEpoch(utc.millisecondsSinceEpoch, isUtc: true).toIso8601String();
}
