import 'package:app_mobile/ui/app_media_cards.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/app_harness.dart';
import '../support/catalog_json.dart';

void main() {
  late AppHarness app;

  void serveSeries({required int episodes, required int lockedFrom, int? resumeAt}) {
    app.answers.addAll({
      'GET /feed': feedPageJson([]),
      'GET /series/night-shift': seriesDetailsJson(episodes: episodes),
      'GET /series/s1/episodes': episodeListJson(count: episodes, lockedFrom: lockedFrom),
      'GET /series/s1/viewer-state': viewerStateJson(
        resume: resumeAt == null ? null : resumeJson(episodeId: 's1-e$resumeAt', number: resumeAt),
      ),
      'GET /series/s1/related': {'items': <Object?>[], 'nextCursor': null, 'totalCount': 0},
    });
  }

  testWidgets(
    'on a phone the first episode row shows without scrolling, and play continues where the person is',
    (tester) async {
      app = AppHarness(tester);
      serveSeries(episodes: 3, lockedFrom: 3, resumeAt: 2);
      await app.start(size: const Size(390, 844));
      await app.go('/series/night-shift');

      final firstRow = find.byType(AppEpisodeTile).first;
      expect(tester.getBottomLeft(firstRow).dy, lessThanOrEqualTo(844));
      expect(find.text('Continue episode 2'), findsOneWidget);
      await app.stop();
    },
  );

  testWidgets('a long series is shown in ranges, opened at the episode the person is at', (tester) async {
    app = AppHarness(tester);
    serveSeries(episodes: 62, lockedFrom: 11, resumeAt: 45);
    await app.start();
    await app.go('/series/night-shift/episodes');

    expect(find.text('62 episodes · The first 10 episodes are free.'), findsOneWidget);
    expect(find.text('Locked episodes: 60 coins each'), findsOneWidget, reason: 'one price, said once');
    expect(find.text('45'), findsOneWidget);
    expect(find.text('12'), findsNothing);

    await tester.tap(find.text('1-30'));
    await app.settle();
    await tester.tap(find.text('12'));
    await app.settle();
    expect(app.location, '/series/night-shift/ep/12');
    await app.stop();
  });
}
