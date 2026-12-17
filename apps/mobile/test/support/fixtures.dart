import 'package:app_mobile/app/environment.dart';
import 'package:app_mobile/app/providers.dart';
import 'package:app_mobile/app/start_values.dart';
import 'package:app_mobile/core/errors/error_reporter.dart';
import 'package:app_mobile/core/language/app_language.dart';
import 'package:app_mobile/core/storage/key_value_store.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import 'memory_store.dart';

StartValues startValues({
  Uri? apiBaseUrl,
  http.Client? httpClient,
  KeyValueStore? local,
  KeyValueStore? secure,
  AppLanguage language = AppLanguage.englishUs,
  AppFlavor flavor = AppFlavor.dev,
  ErrorReporter? errors,
  bool isDataSaverOn = false,
}) => StartValues(
  environment: Environment(flavor: flavor, apiBaseUrl: apiBaseUrl ?? Uri.parse('http://api.test')),
  errors: errors ?? ErrorReporter(),
  localStore: local ?? MemoryStore(),
  secureStore: secure ?? MemoryStore(),
  language: language,
  appVersion: '1.2.3',
  httpClient: httpClient,
  isDataSaverOn: isDataSaverOn,
);

ProviderContainer container(StartValues values) =>
    ProviderContainer(overrides: [startValuesProvider.overrideWithValue(values)], retry: (_, _) => null);
