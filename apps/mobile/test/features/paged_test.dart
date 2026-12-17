import 'dart:async';

import 'package:app_mobile/features/common/page_states.dart';
import 'package:app_mobile/features/common/paged.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

final class _Letters extends PagedNotifier<String> {
  final pages = <String?, Completer<(List<String>, String?)>>{};

  @override
  Future<(List<String>, String?)> fetch(String? cursor) => (pages[cursor] = Completer()).future;
}

final _letters = AsyncNotifierProvider<_Letters, Paged<String>>(_Letters.new);

void main() {
  late ProviderContainer container;
  late _Letters list;

  List<String> items() => container.read(_letters).value!.items;

  setUp(() async {
    container = ProviderContainer(overrides: [personProvider.overrideWithValue('g:1')]);
    final first = container.read(_letters.future);
    list = container.read(_letters.notifier);
    await pumpEventQueue();
    list.pages[null]!.complete((['a', 'b', 'c'], 'p2'));
    await first;
  });

  tearDown(() => container.dispose());

  test('an item removed while the next page is on its way does not come back with that page', () async {
    final more = list.loadMore();
    final removal = list.removeWhere((item) => item == 'b' || item == 'd');
    expect(items(), ['a', 'c']);
    list.pages['p2']!.complete((['d', 'e'], null));
    await more;
    expect(items(), ['a', 'c', 'e']);

    list.confirm(removal);
    expect(items(), ['a', 'c', 'e']);
  });

  test(
    'a refused removal puts back only its items, where they were, and keeps the pages loaded since',
    () async {
      final removal = list.removeWhere((item) => item == 'b');
      final more = list.loadMore();
      list.pages['p2']!.complete((['d'], null));
      await more;
      expect(items(), ['a', 'c', 'd']);

      list.putBack(removal);
      expect(items(), ['a', 'b', 'c', 'd']);
      expect(container.read(_letters).value!.hasMore, isFalse);
    },
  );
}
