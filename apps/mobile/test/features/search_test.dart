import 'package:app_mobile/core/api/json.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/app_harness.dart';
import '../support/catalog_json.dart';

void main() {
  JsonMap page(int from, int count, {String? next, String matching = 'FULL'}) => {
    'items': [
      for (var i = from; i < from + count; i++)
        seriesCardJson(id: 's$i', slug: 'series-$i', title: 'Series $i'),
    ],
    'nextCursor': next,
    'totalCount': 30,
    'matching': matching,
    'fallback': <Object?>[],
  };

  testWidgets('results load page by page near the end of the list', (tester) async {
    final app = AppHarness(tester);
    app.answers.addAll({
      'GET /feed': feedPageJson([]),
      'GET /search': (http.Request request) => switch (request.url.queryParameters['cursor']) {
        null => page(0, 20, next: 'p2'),
        'p2' => page(20, 10),
        _ => 404,
      },
    });
    await app.start();
    await app.go('/search?q=series');
    expect(find.text('Series 0'), findsOneWidget);

    await tester.dragUntilVisible(find.text('Series 29'), find.byType(ListView), const Offset(0, -400));
    await app.settle();

    final next = app.sent('GET /search').where((request) => request.url.queryParameters['cursor'] == 'p2');
    expect(next.single.url.queryParameters['q'], 'series');
    expect(find.text('Series 29'), findsOneWidget);
    await app.stop();
  });

  testWidgets('when only titles could be compared, the results say so', (tester) async {
    final app = AppHarness(tester);
    app.answers.addAll({'GET /feed': feedPageJson([]), 'GET /search': page(0, 2, matching: 'TITLE_PREFIX')});
    await app.start();
    await app.go('/search?q=ser');
    expect(find.text('Showing title matches only'), findsOneWidget);
    expect(find.text('Series 1'), findsOneWidget);
    await app.stop();
  });
}
