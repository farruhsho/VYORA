import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/dev/gallery.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/app_harness.dart';

/// The whole kit, section by section: nothing may overflow or throw, in either direction and with large text.
void main() {
  for (final (name, language, size, scale) in [
    ('English', AppLanguage.englishUs, const Size(390, 844), 1.0),
    ('Russian, 200 %, small', AppLanguage.russian, const Size(320, 640), 2.0),
    ('Arabic', AppLanguage.arabic, const Size(390, 844), 1.0),
    ('wide', AppLanguage.englishUs, const Size(1280, 900), 1.0),
  ]) {
    testWidgets('kit: $name', (tester) async {
      final problems = <String>{};
      var section = '';
      final original = FlutterError.onError;
      FlutterError.onError = (details) {
        final place = RegExp(r'lib/\w+/\w+\.dart:\d+').firstMatch(details.toString())?[0];
        problems.add('$section: ${details.exceptionAsString().split('\n').first} ($place)');
      };
      final app = AppHarness(tester);
      await app.start(language: language, size: size, textScale: scale);
      for (section in GalleryScreen.sections.keys) {
        await app.go('/dev/kit?section=$section');
        final list = find.byType(Scrollable).first;
        for (var page = 0; page < 12; page++) {
          await tester.drag(list, Offset(0, -size.height * 0.7), warnIfMissed: false);
          await tester.pump(const Duration(milliseconds: 200));
        }
      }
      await app.stop();
      FlutterError.onError = original;
      expect(problems, isEmpty);
    });
  }
}
