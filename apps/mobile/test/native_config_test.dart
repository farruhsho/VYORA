import 'dart:io';

import 'package:app_mobile/generated/brand.g.dart';
import 'package:app_mobile/theme/app_theme.dart';
import 'package:flutter_test/flutter_test.dart';

String _read(String path) => File(path).readAsStringSync();

/// Things outside Dart that must agree with it. iOS cannot be built on every computer, so its project is checked as text.
void main() {
  test('the launch screens have the colour of the app', () {
    final color = AppTokens.dark.bgBase;
    final hex = color.toARGB32().toRadixString(16).substring(2);
    expect(_read('android/app/src/main/res/values/colors.xml').toLowerCase(), contains('>#$hex<'));
    expect(_read('web/index.html'), contains('#$hex'));
    expect(
      _read('ios/Runner/Base.lproj/LaunchScreen.storyboard'),
      contains(
        'red="${color.r.toStringAsFixed(6)}" green="${color.g.toStringAsFixed(6)}" '
        'blue="${color.b.toStringAsFixed(6)}"',
      ),
    );
  });

  test('the product name is only in generated files', () {
    const generated = ['brand.g.dart', 'brand.properties', 'Brand.xcconfig', 'app_tokens.g.dart'];
    final found = [
      for (final folder in ['lib', 'android/app', 'ios/Runner', 'ios/Flutter', 'web'])
        for (final entity in Directory(folder).listSync(recursive: true))
          if (entity is File &&
              RegExp(r'\.(dart|kts|xml|plist|xcconfig|html|json|swift|arb)$').hasMatch(entity.path) &&
              !generated.any(entity.path.endsWith) &&
              entity
                  .readAsStringSync()
                  // The id in the stores, decided once and never shown (D-016).
                  .replaceAll('com.dastovia.app', '')
                  .toLowerCase()
                  .contains(Brand.name.toLowerCase()))
            entity.path,
    ];
    expect(found, isEmpty);
  });

  test('production has no exception for connections without https', () {
    expect(Directory('android/app/src/prod').existsSync(), isFalse);
    expect(_read('android/app/src/main/AndroidManifest.xml'), isNot(contains('usesCleartextTraffic')));
    expect(_read('android/app/src/main/AndroidManifest.xml'), contains('android:allowBackup="false"'));
  });

  test('iOS: every flavour has its configurations, settings files and scheme', () {
    final project = _read('ios/Runner.xcodeproj/project.pbxproj');
    for (final flavor in ['dev', 'prod']) {
      for (final mode in ['Debug', 'Profile', 'Release']) {
        final name = '$mode-$flavor';
        // Project, app target and test target.
        expect(RegExp('name = "$name";').allMatches(project), hasLength(3), reason: name);
        expect(_read('ios/Flutter/$name.xcconfig'), contains('Flavor-$flavor.xcconfig'));
        expect(_read('ios/Podfile'), contains("'$name'"));
      }
      final scheme = _read('ios/Runner.xcodeproj/xcshareddata/xcschemes/$flavor.xcscheme');
      final used = RegExp(r'buildConfiguration = "([\w-]+)"').allMatches(scheme).map((match) => match[1]!);
      expect(used, everyElement(endsWith('-$flavor')));
    }
    final ids = RegExp(
      r'^\t\t([0-9A-F]{24}) .*= ?\{',
      multiLine: true,
    ).allMatches(project).map((match) => match[1]!);
    expect(ids.toSet(), hasLength(ids.length), reason: 'ids are unique');
  });

  test(
    'AdMob: Google\'s sample app id outside release builds; release takes ours or runs without the SDK',
    () {
      const sample = 'ca-app-pub-3940256099942544~3347511713';
      expect(_read('android/app/src/debug/AndroidManifest.xml'), contains(sample));
      expect(_read('android/app/src/main/AndroidManifest.xml'), contains(r'android:value="${admobAppId}"'));
      // Without an id the Android SDK would stop the app at its start: its start-up provider is left out.
      expect(
        _read('android/app/src/noAdmob/AndroidManifest.xml'),
        allOf(contains('com.google.android.gms.ads.MobileAdsInitProvider'), contains('tools:node="remove"')),
      );
      expect(_read('ios/Runner/Info.plist'), contains('<string>\$(ADMOB_APP_ID)</string>'));
      expect(_read('ios/Flutter/Debug.xcconfig'), contains('ADMOB_APP_ID = $sample'));
      for (final flavor in ['dev', 'prod']) {
        expect(_read('ios/Flutter/Profile-$flavor.xcconfig'), contains('ADMOB_APP_ID = $sample'));
        expect(_read('ios/Flutter/Release-$flavor.xcconfig'), isNot(contains('ADMOB_APP_ID')));
      }
      final release = _read('ios/Flutter/Release.xcconfig');
      expect(release, isNot(contains(sample)), reason: 'a release build never takes the sample id');
      expect(release, contains(RegExp(r'^ADMOB_APP_ID =\s*$', multiLine: true)));
      expect(release, contains('#include? "AdMob.xcconfig"'));
      expect(
        _read('ios/.gitignore'),
        contains('Flutter/AdMob.xcconfig'),
        reason: 'the id of our account stays out of git',
      );
    },
  );
}
