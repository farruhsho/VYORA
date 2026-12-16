import 'dart:convert';
import 'dart:io';

import 'package:app_mobile/core/api/api_exception.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/generated/brand.g.dart';
import 'package:app_mobile/generated/contract.g.dart';
import 'package:app_mobile/l10n/error_texts.dart';
import 'package:app_mobile/l10n/generated/app_localizations.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, Object?> _arb(String name) =>
    jsonDecode(File('lib/l10n/arb/app_$name.arb').readAsStringSync()) as Map<String, Object?>;

Map<String, String> _messages(String name) => {
  for (final MapEntry(:key, :value) in _arb(name).entries)
    if (!key.startsWith('@')) key: value! as String,
};

/// Names of the placeholders, also inside plurals.
Set<String> _placeholders(String message) => {
  for (final match in RegExp(r'\{(\w+)(?=[,}])').allMatches(message)) match[1]!,
};

void main() {
  final files = [
    for (final file in Directory('lib/l10n/arb').listSync())
      RegExp(r'app_(\w+)\.arb$').firstMatch(file.path)![1]!,
  ];
  final english = _messages('en');

  test('there is a file for every language', () {
    final codes = {for (final language in AppLanguage.values) '${language.locale}'.replaceAll('-', '_')};
    final withoutFile = codes.where(
      (code) => !files.contains(code) && !files.contains(code.split('_').first),
    );
    expect(withoutFile, isEmpty);
  });

  test('Russian has every message', () {
    expect(english.keys.toSet().difference(_messages('ru').keys.toSet()), isEmpty);
  });

  test('no file has a message or a placeholder that English does not have', () {
    for (final file in files) {
      for (final MapEntry(:key, :value) in _messages(file).entries) {
        expect(english, contains(key), reason: '$file: $key');
        expect(_placeholders(value), _placeholders(english[key]!), reason: '$file: $key');
      }
    }
  });

  test('plurals have every category of their language', () {
    const categories = {
      'ru': ['one', 'few', 'many', 'other'],
      'ar': ['zero', 'one', 'two', 'few', 'many', 'other'],
    };
    for (final MapEntry(key: file, value: needed) in categories.entries) {
      for (final MapEntry(:key, :value) in _messages(file).entries) {
        if (!value.contains(', plural,')) continue;
        for (final category in needed) {
          expect(value, matches(RegExp('\\b$category ?\\{')), reason: '$file: $key needs "$category"');
        }
      }
    }
  });

  test('the product name is never part of a message', () {
    for (final file in files) {
      for (final MapEntry(:key, :value) in _messages(file).entries) {
        expect(value.toLowerCase(), isNot(contains(Brand.name.toLowerCase())), reason: '$file: $key');
      }
    }
  });

  test('every error of the API has a text without codes, in English and Russian', () async {
    for (final language in [AppLanguage.englishUs, AppLanguage.russian]) {
      final l10n = await AppLocalizations.delegate.load(language.locale);
      for (final code in ApiErrorCode.values) {
        final text = errorText(l10n, ApiException(code: code, routeId: 'x', status: 418));
        expect(text, isNotEmpty);
        expect(text, isNot(matches(RegExp(r'[A-Z]+_[A-Z]+|418'))), reason: '$code');
      }
    }
  });

  test('waiting times are said in minutes', () async {
    final l10n = await AppLocalizations.delegate.load(AppLanguage.russian.locale);
    String wait(int seconds) => errorText(
      l10n,
      ApiException(
        code: ApiErrorCode.rateLimited,
        routeId: 'x',
        status: 429,
        retryAfter: Duration(seconds: seconds),
      ),
    );
    expect(wait(90), contains('2 минуты'));
    expect(wait(300), contains('5 минут'));
    expect(wait(5), isNot(contains('1')));
  });
}
