import 'dart:async';
import 'dart:convert';

import '../../generated/api.g.dart';
import '../../generated/contract.g.dart';
import '../../generated/models.g.dart';
import '../api/api_exception.dart';
import '../api/json.dart';
import '../errors/error_reporter.dart';
import '../storage/key_value_store.dart';

/// One watched stretch, as it waits on the device.
final class ProgressRecord {
  const ProgressRecord({
    required this.owner,
    required this.episodeId,
    required this.position,
    required this.watched,
    required this.at,
    this.playbackSessionId,
    this.audioLanguage,
  });

  /// `SessionState.ownerKey` of the person who watched. Never sent for somebody else.
  final String owner;
  final String episodeId;
  final String? playbackSessionId;
  final Duration position;

  /// Time really played since the previous record.
  final Duration watched;
  final String? audioLanguage;
  final DateTime at;

  ProgressEvent toEvent() => ProgressEvent(
    episodeId: episodeId,
    playbackSessionId: playbackSessionId,
    positionMs: position.inMilliseconds,
    watchedMs: watched.inMilliseconds,
    audioLanguage: audioLanguage,
    clientTs: at,
  );

  /// Joins two neighbours of the same playback. Only while the position moves forward: after a jump back both positions
  /// matter, because the first one may have completed the episode.
  ProgressRecord? mergedWith(ProgressRecord next) {
    final same =
        next.owner == owner &&
        next.episodeId == episodeId &&
        next.playbackSessionId == playbackSessionId &&
        next.audioLanguage == audioLanguage;
    if (!same || next.position < position) return null;
    return ProgressRecord(
      owner: owner,
      episodeId: episodeId,
      playbackSessionId: playbackSessionId,
      audioLanguage: audioLanguage,
      position: next.position,
      watched: watched + next.watched,
      at: next.at,
    );
  }

  JsonMap toJson() => {
    'o': owner,
    'e': episodeId,
    's': ?playbackSessionId,
    'p': position.inMilliseconds,
    'w': watched.inMilliseconds,
    'a': ?audioLanguage,
    't': encodeDateTime(at),
  };

  static ProgressRecord decode(Object? value) {
    final json = asMap(value);
    return ProgressRecord(
      owner: readField(json, 'o', asString),
      episodeId: readField(json, 'e', asString),
      playbackSessionId: readField(json, 's', nullable(asString)),
      position: Duration(milliseconds: readField(json, 'p', asInt)),
      watched: Duration(milliseconds: readField(json, 'w', asInt)),
      audioLanguage: readField(json, 'a', nullable(asString)),
      at: readField(json, 't', asDateTime),
    );
  }
}

/// Progress that has not reached the server yet (BR-763). Survives a restart of the app. Sending a batch twice changes
/// nothing on the server, so a record is deleted only after an answer.
final class ProgressQueue {
  ProgressQueue({required this.store, required this.api, required this.errors, required this.owner});

  final KeyValueStore store;
  final PlaybackApi Function() api;
  final ErrorReporter errors;

  /// The current person, null while there is no session.
  final String? Function() owner;

  static const _key = 'progress.queue';

  /// What a client may keep (BR-763); the oldest go first.
  static const maxRecords = ProgressBatchLimits.maxEvents;

  final _results = StreamController<ProgressBatchResult>.broadcast();
  late final Future<List<ProgressRecord>> _records = _load();
  Future<void>? _sending;
  Future<void> _saving = Future.value();

  /// Answers of the server: completed episodes and automatic unlocks to show.
  Stream<ProgressBatchResult> get results => _results.stream;

  Future<int> get length async => (await _records).length;

  Future<List<ProgressRecord>> _load() async {
    try {
      final text = await store.read(_key);
      return text == null ? [] : [...listOf(ProgressRecord.decode)(jsonDecode(text))];
    } on Exception catch (e, stack) {
      errors.report(e, stack, context: 'progress.load');
      return [];
    }
  }

  Future<void> add(ProgressRecord record) async {
    final records = await _records;
    // A record that is being sent must not change any more.
    final merged = _sending == null && records.isNotEmpty ? records.last.mergedWith(record) : null;
    if (merged != null) {
      records.last = merged;
    } else {
      records.add(record);
      if (records.length > maxRecords) records.removeRange(0, records.length - maxRecords);
    }
    await _save();
  }

  /// "Clear data on this device": what [owner] watched and did not send yet is not sent any more.
  Future<void> forget(String owner) async {
    final records = await _records;
    // A batch on its way is answered first; its records are removed after that.
    await _sending;
    records.removeWhere((record) => record.owner == owner);
    await _save();
  }

  /// Sends everything that belongs to the current person. Without a connection the records stay.
  Future<void> flush() => _sending ??= _flush().whenComplete(() => _sending = null);

  Future<void> _flush() async {
    final records = await _records;
    final oldest = DateTime.now().toUtc().subtract(ProgressBatchLimits.maxAge);
    records.removeWhere((record) => record.at.isBefore(oldest));
    while (true) {
      final person = owner();
      if (person == null) return;
      final batch = records
          .where((record) => record.owner == person)
          .take(ProgressBatchLimits.maxEvents)
          .toList();
      if (batch.isEmpty) return;
      try {
        final result = await api().reportProgress(
          body: ProgressBatchRequest(events: [for (final record in batch) record.toEvent()]),
        );
        if (!_results.isClosed) _results.add(result);
      } on ApiException catch (e, stack) {
        if (e.isTemporary || e.status == 401) return;
        // The server refuses the batch as a whole and would do so for ever.
        errors.report(e, stack, context: 'progress.flush');
      }
      final sent = Set<ProgressRecord>.identity()..addAll(batch);
      records.removeWhere(sent.contains);
      await _save();
    }
  }

  Future<void> _save() => _saving = _saving.then((_) async {
    final records = await _records;
    try {
      if (records.isEmpty) {
        await store.delete(_key);
      } else {
        await store.write(_key, jsonEncode([for (final record in records) record.toJson()]));
      }
    } on Exception catch (e, stack) {
      errors.report(e, stack, context: 'progress.save');
    }
  });

  void dispose() => unawaited(_results.close());
}
