import 'dart:async';

import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/router/app_router.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/app_harness.dart';
import '../support/catalog_json.dart';

void main() {
  JsonMap genre(String slug, String name) => {
    'slug': slug,
    'name': name,
    'id': 'g-$slug',
    'seriesCount': 4,
    'cover': null,
  };

  JsonMap list(String title) => {
    'items': [seriesCardJson(title: title)],
    'nextCursor': null,
    'totalCount': 1,
  };

  testWidgets('Explore is sorted and narrowed in the address, and Back leaves the list', (tester) async {
    final app = AppHarness(tester);
    app.answers.addAll({
      'GET /feed': feedPageJson([]),
      'GET /home': homeJson(),
      'GET /catalog/series': (http.Request request) => list('Sorted ${request.url.queryParameters['sort']}'),
    });
    await app.start();
    await app.go('/discover');
    unawaited(app.scope.read(routerProvider).push<void>('/discover/explore'));
    await app.settle();
    expect(find.text('Sorted null'), findsWidgets, reason: 'popular is the server default');

    await tester.tap(find.text('A-Z'));
    await app.settle();
    await tester.ensureVisible(find.text('Completed'));
    await tester.tap(find.text('Completed'));
    await app.settle();
    expect(app.location, '/discover/explore?sort=title&status=COMPLETED');
    final last = app.sent('GET /catalog/series').last.url.queryParameters;
    expect(last, allOf(containsPair('sort', 'title'), containsPair('status', 'COMPLETED')));
    expect(find.text('Sorted title'), findsWidgets);

    // A second tap takes the status away again.
    await tester.ensureVisible(find.text('Completed'));
    await tester.tap(find.text('Completed'));
    await app.settle();
    expect(app.location, '/discover/explore?sort=title');

    app.scope.read(routerProvider).pop();
    await app.settle();
    expect(app.location, '/discover');
    await app.stop();
  });

  testWidgets('trending is narrowed to a genre, and an empty list offers all languages', (tester) async {
    final app = AppHarness(tester);
    app.answers.addAll({
      'GET /feed': feedPageJson([]),
      'GET /catalog/genres': {
        'items': [genre('thriller', 'Thriller'), genre('romance', 'Romance')],
      },
      'GET /catalog/trending': (http.Request request) {
        final query = request.url.queryParameters;
        if (query['genre'] == 'thriller' && query['allLanguages'] != 'true') {
          return {'items': <Object?>[], 'nextCursor': null, 'computedAt': null};
        }
        return {
          'items': [
            {'rank': 1, 'isRising': false, 'series': seriesCardJson()},
          ],
          'nextCursor': null,
          'computedAt': null,
        };
      },
    });
    await app.start();
    await app.go('/discover/trending');
    expect(find.text('All genres'), findsOneWidget);
    expect(find.text('A-Z'), findsNothing, reason: 'trending keeps its ranking');

    await tester.tap(find.text('Thriller'));
    await app.settle();
    expect(app.sent('GET /catalog/trending').last.url.queryParameters['genre'], 'thriller');
    expect(find.text('Nothing here yet'), findsOneWidget);

    await tester.tap(find.text('Show all languages'));
    await app.settle();
    expect(app.location, '/discover/trending?genre=thriller&allLanguages=true');
    expect(find.text('Night Shift'), findsWidgets);
    await app.stop();
  });
}
