import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

String _read(String path) => File(path).readAsStringSync();

/// What the stores check in the native projects. iOS cannot be built on every computer, so it is checked as text.
void main() {
  test('Android: Play target level, R8 and the upload key outside git', () {
    final gradle = _read('android/app/build.gradle.kts');
    expect(gradle, contains('val playTargetSdk = 36'));
    expect(gradle, contains('targetSdk = maxOf(flutter.targetSdkVersion, playTargetSdk)'));
    expect(gradle, contains('isMinifyEnabled = true'));
    expect(gradle, contains('"proguard-rules.pro"'));
    expect(File('android/app/proguard-rules.pro').existsSync(), isTrue);
    expect(gradle, contains('NOT SIGNED FOR UPLOAD'), reason: 'a debug-signed release says so');
    expect(
      gradle,
      contains('isDebuggable = !hasUploadKey'),
      reason: 'Play refuses it if it is uploaded by mistake',
    );
    expect(_read('android/.gitignore'), contains('key.properties'));
    expect(_read('android/key.properties.example'), isNot(matches(RegExp(r'Password=\S'))));
    expect(
      gradle,
      contains('applicationId = "com.dastovia.app"'),
      reason: 'can never change after the first upload',
    );
  });

  test('Android: only the permissions the app uses', () {
    final manifest = _read('android/app/src/main/AndroidManifest.xml');
    final permissions = RegExp(
      r'uses-permission android:name="([^"]+)"',
    ).allMatches(manifest).map((m) => m[1]).toSet();
    expect(permissions, {'android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE'});
  });

  test('iOS: privacy manifest, export compliance, tracking text, Sign in with Apple, iPhone only', () {
    final project = _read('ios/Runner.xcodeproj/project.pbxproj');
    expect(project, contains('/* PrivacyInfo.xcprivacy in Resources */,'), reason: 'copied into the app');
    expect(project, contains('/* InfoPlist.strings in Resources */,'));
    expect(RegExp('CODE_SIGN_ENTITLEMENTS = Runner/Runner.entitlements;').allMatches(project), hasLength(6));
    expect(project, isNot(contains('TARGETED_DEVICE_FAMILY = "1,2"')), reason: 'no iPad review in v1');
    expect(project, isNot(contains('IPHONEOS_DEPLOYMENT_TARGET = 13.0')));
    expect(_read('ios/Podfile'), contains("platform :ios, '15.0'"));

    final privacy = _read('ios/Runner/PrivacyInfo.xcprivacy');
    expect(privacy, contains('NSPrivacyAccessedAPICategoryUserDefaults'));
    expect(privacy, contains('CA92.1'));

    final info = _read('ios/Runner/Info.plist');
    expect(info, contains('<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>'));
    // The tracking purpose string only together with the ad SDK (GADApplicationIdentifier, branch wave2-extras): without
    // an ad SDK nothing asks the ATT question, and App Review rejects a purpose string with no request (5.1.2). With it,
    // the key must be there, or iOS ends the app when the ATT question is asked.
    expect(
      info.contains('NSUserTrackingUsageDescription'),
      info.contains('GADApplicationIdentifier'),
      reason: 'NSUserTrackingUsageDescription goes in with the ads merge, never without it',
    );
    expect(info, contains(r'<string>$(GOOGLE_REVERSED_CLIENT_ID)</string>'));
    for (final language in ['en', 'ru']) {
      expect(
        _read('ios/Runner/$language.lproj/InfoPlist.strings'),
        contains('"NSUserTrackingUsageDescription"'),
        reason: 'ready for the ads merge; a translation of a key Info.plist does not have is ignored',
      );
    }
    expect(_read('ios/Runner/Runner.entitlements'), contains('com.apple.developer.applesignin'));
    for (final flavor in ['dev', 'prod']) {
      expect(_read('ios/Flutter/Flavor-$flavor.xcconfig'), contains('#include "SignIn.xcconfig"'));
    }
  });

  test('the iOS build in CI only runs by hand', () {
    final workflow = _read('../../.github/workflows/ios-build.yml');
    expect(workflow, contains('workflow_dispatch'));
    expect(workflow, isNot(contains('\n  push:')));
    expect(workflow, isNot(contains('pull_request')));
  });
}
