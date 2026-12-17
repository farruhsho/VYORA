import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/ui/app_icon_button.dart';
import 'package:app_mobile/ui/app_icons.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/app_harness.dart';
import '../support/catalog_json.dart';

void main() {
  JsonMap watched(int number, Duration ago) => {
    'series': {
      'id': 's1',
      'contentType': 'SERIES',
      'slug': 'night-shift',
      'title': 'Night Shift',
      'poster': null,
      'isAiGenerated': true,
    },
    'episode': {
      'id': 's1-e$number',
      'number': number,
      'title': null,
      'durationMs': 120000,
      'thumbnail': null,
    },
    'positionMs': 60000,
    'durationMs': 120000,
    'completed': false,
    'watchedAt': encodeDateTime(DateTime.now().subtract(ago)),
  };

  testWidgets('the history is grouped by day, newest first, and a row opens its episode', (tester) async {
    final app = AppHarness(tester);
    final now = DateTime.now();
    final sinceMidnight = now.difference(DateTime(now.year, now.month, now.day));
    app.answers.addAll({
      'GET /feed': feedPageJson([]),
      'GET /me/continue-watching': {'items': <Object?>[], 'nextCursor': null},
      'GET /me/history': {
        'items': [
          watched(5, Duration.zero),
          watched(4, sinceMidnight + const Duration(hours: 2)),
          watched(3, const Duration(days: 4)),
          watched(2, const Duration(days: 20)),
        ],
        'nextCursor': null,
      },
    });
    await app.start(size: const Size(390, 1400));
    await app.go('/my-list');
    await tester.ensureVisible(find.text('History'));
    await tester.tap(find.text('History'));
    await app.settle();
    expect(app.location, '/my-list/history');
    expect(
      find.byWidgetPredicate((widget) => widget is AppIconButton && widget.icon == AppIcons.back),
      findsNothing,
      reason: 'the tabs are one page',
    );

    final headings = ['Today', 'Yesterday', 'This week', 'Earlier'];
    final tops = [for (final heading in headings) tester.getTopLeft(find.text(heading)).dy];
    expect(tops, orderedEquals([...tops]..sort()));

    await tester.tap(find.textContaining('Ep 4 ·'));
    await app.settle();
    expect(app.location, '/series/night-shift/ep/4');
    await app.stop();
  });
}
