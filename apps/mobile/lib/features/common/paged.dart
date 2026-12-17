import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_exception.dart';
import 'page_states.dart';

/// Items loaded page by page with the cursor of the API.
@immutable
final class Paged<T> {
  const Paged(this.items, this.cursor, {this.isLoadingMore = false, this.moreError});

  final List<T> items;

  /// Null = nothing more.
  final String? cursor;
  final bool isLoadingMore;

  /// The next page failed; what is there stays.
  final ApiException? moreError;

  bool get hasMore => cursor != null;
}

/// Items taken off a list before the server confirmed it, to put back where they were when it refuses.
final class Removal<T> {
  Removal._(this.test, this.items);

  final bool Function(T item) test;
  final List<(int, T)> items;
}

/// A list that loads again for another person and can load its next page. Subclasses say how a page is fetched.
abstract class PagedNotifier<T> extends AsyncNotifier<Paged<T>> {
  Future<(List<T>, String?)> fetch(String? cursor);

  /// Removals that wait for the server: a page that arrives meanwhile must not bring their items back.
  final _pending = <Removal<T>>[];

  @override
  Future<Paged<T>> build() async {
    await sessionReady(ref);
    final (items, cursor) = await fetch(null);
    return Paged(items, cursor);
  }

  Future<void> loadMore() async {
    final current = state.value;
    if (current == null || !current.hasMore || current.isLoadingMore) return;
    state = AsyncData(Paged(current.items, current.cursor, isLoadingMore: true));
    try {
      final (items, cursor) = await fetch(current.cursor);
      if (!ref.mounted) return;
      // What is shown now, with the removals made while the page was on its way.
      final now = state.value?.items ?? current.items;
      final fresh = items.where((item) => !_pending.any((removal) => removal.test(item)));
      state = AsyncData(Paged([...now, ...fresh], cursor));
    } on ApiException catch (e) {
      if (!ref.mounted) return;
      state = AsyncData(Paged(state.value?.items ?? current.items, current.cursor, moreError: e));
    }
  }

  /// Takes the items off at once. Then either [confirm] or [putBack].
  Removal<T> removeWhere(bool Function(T item) test) {
    final current = state.value;
    final removal = Removal._(test, [
      for (final (index, item) in (current?.items ?? <T>[]).indexed)
        if (test(item)) (index, item),
    ]);
    _pending.add(removal);
    if (current != null) {
      state = AsyncData(
        Paged(
          current.items.where((item) => !test(item)).toList(),
          current.cursor,
          isLoadingMore: current.isLoadingMore,
        ),
      );
    }
    return removal;
  }

  /// The server removed them.
  void confirm(Removal<T> removal) => _pending.remove(removal);

  /// The server refused: only these items come back, where they were; pages that arrived meanwhile stay.
  void putBack(Removal<T> removal) {
    _pending.remove(removal);
    final current = state.value;
    if (current == null) return;
    final items = [...current.items];
    for (final (index, item) in removal.items) {
      items.insert(index.clamp(0, items.length), item);
    }
    state = AsyncData(
      Paged(items, current.cursor, isLoadingMore: current.isLoadingMore, moreError: current.moreError),
    );
  }
}
