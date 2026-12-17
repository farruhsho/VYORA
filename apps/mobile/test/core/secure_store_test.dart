import 'package:app_mobile/core/errors/error_reporter.dart';
import 'package:app_mobile/core/storage/key_value_store.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('plugins.it_nomads.com/flutter_secure_storage');
  final values = <String, String>{};
  var failingReads = 0;
  var reads = 0;

  setUp(() {
    values
      ..clear()
      ..['session.account'] = '{"userId":"u1"}';
    failingReads = 0;
    reads = 0;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (
      call,
    ) async {
      final arguments = (call.arguments as Map<Object?, Object?>?) ?? const {};
      final key = arguments['key'] as String?;
      switch (call.method) {
        case 'read':
          reads++;
          if (failingReads > 0) {
            failingReads--;
            throw PlatformException(code: 'Exception encountered', message: 'the key store is busy');
          }
          return values[key];
        case 'write':
          values[key!] = arguments['value']! as String;
        case 'delete':
          values.remove(key);
      }
      return null;
    });
  });
  tearDown(
    () => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      channel,
      null,
    ),
  );

  SecureStore store() => SecureStore(ErrorReporter(), retryDelays: const [Duration.zero, Duration.zero]);

  test('one failed read is tried again and finds what is stored', () async {
    failingReads = 1;
    expect(await store().read('session.account'), '{"userId":"u1"}');
    expect(reads, 2);
  });

  test('a key store that keeps failing says so instead of "nothing stored", and keeps the entry', () async {
    failingReads = 10;
    await expectLater(store().read('session.account'), throwsA(isA<StoreUnreadable>()));
    expect(reads, 3, reason: 'the first try and two more');
    expect(values, contains('session.account'));
  });
}
