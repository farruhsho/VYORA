import 'package:app_mobile/core/errors/error_reporter.dart';
import 'package:app_mobile/core/progress/progress_queue.dart';
import 'package:app_mobile/generated/api.g.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/fake_api.dart';
import '../support/memory_store.dart';

void main() {
  late FakeApi api;
  late MemoryStore store;
  late ErrorReporter errors;
  String? owner;

  ProgressQueue queue() =>
      ProgressQueue(store: store, api: () => PlaybackApi(api), errors: errors, owner: () => owner);

  ProgressRecord record(int seconds, {String episode = 'e1', String by = 'g:1', DateTime? at}) =>
      ProgressRecord(
        owner: by,
        episodeId: episode,
        position: Duration(seconds: seconds),
        watched: const Duration(seconds: 10),
        at: at ?? DateTime.now().toUtc(),
      );

  setUp(() {
    api = FakeApi()
      ..on('playback.reportProgress', (call) {
        final events = call.body!['events']! as List<Object?>;
        return {
          'accepted': events.length,
          'rejected': <Object?>[],
          'completedEpisodeIds': <Object?>[],
          'autoUnlocks': <Object?>[],
        };
      });
    store = MemoryStore();
    errors = ErrorReporter();
    owner = 'g:1';
  });

  List<Object?> sent([int batch = 0]) =>
      api.callsTo('playback.reportProgress')[batch].body!['events']! as List<Object?>;

  test('neighbours become one record, a jump back starts a new one', () async {
    final q = queue();
    await q.add(record(10));
    await q.add(record(20));
    await q.add(record(5));
    await q.add(record(15, episode: 'e2'));
    expect(await q.length, 3);
    await q.flush();
    expect(sent().first, allOf(containsPair('positionMs', 20000), containsPair('watchedMs', 20000)));
    expect(await q.length, 0);
    expect(store.values, isEmpty);
  });

  test('offline records survive a restart and go out later', () async {
    api.fail('playback.reportProgress', offline);
    final q = queue();
    await q.add(record(10));
    await q.flush();
    expect(await q.length, 1);

    final afterRestart = queue();
    api.heal('playback.reportProgress');
    await afterRestart.flush();
    expect(api.callsTo('playback.reportProgress'), hasLength(2));
    expect(await afterRestart.length, 0);
  });

  test('never sends what somebody else watched on this phone', () async {
    final q = queue();
    await q.add(record(10));
    owner = 'u:2';
    await q.flush();
    expect(api.callsTo('playback.reportProgress'), isEmpty);
    expect(await q.length, 1);
  });

  test('sends at most 500 at once and drops what is older than 30 days', () async {
    final q = queue();
    await q.add(record(1, at: DateTime.now().toUtc().subtract(const Duration(days: 31))));
    for (var i = 0; i < 501; i++) {
      await q.add(record(10, episode: 'e$i'));
    }
    await q.flush();
    expect(sent(0), hasLength(500));
    expect(sent(1), hasLength(1));
  });

  test('a batch the server refuses for ever is dropped and reported', () async {
    api.fail('playback.reportProgress', refused);
    final q = queue();
    await q.add(record(10));
    await q.flush();
    expect(await q.length, 0);
    expect(errors.recent.single.context, 'progress.flush');
  });

  test('broken storage starts empty instead of failing', () async {
    store.values['progress.queue'] = '[{"o":1}]';
    expect(await queue().length, 0);
    expect(errors.recent, hasLength(1));
  });
}
