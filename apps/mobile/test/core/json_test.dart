import 'package:app_mobile/core/api/json.dart';
import 'package:app_mobile/generated/models.g.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('a wrong field is reported with its full path', () {
    final decode = listOf((value) => readField(asMap(value), 'price', asInt));
    expect(
      () => readField(
        {
          'offers': [
            {'price': 60},
            {'price': '60'},
          ],
        },
        'offers',
        decode,
      ),
      throwsA(isA<JsonDecodeException>().having((e) => e.path, 'path', 'offers[1].price')),
    );
  });

  test('values of a newer server do not break this version', () {
    expect(AccessRewardBlock.decode('SOMETHING_NEW'), AccessRewardBlock.unknown);
    expect(AccessDecision.decode({'status': 'SOMETHING_NEW'}), isA<AccessDecisionUnknown>());
  });

  test('a request leaves out what is not set and can clear a value', () {
    expect(const UpdatePreferencesRequest(uiLocale: 'ru').toJson(), {'uiLocale': 'ru'});
    expect(const UpdatePreferencesRequest(subtitleLanguage: Settable.clear()).toJson(), {
      'subtitleLanguage': null,
    });
  });

  test('times go out in UTC with milliseconds', () {
    expect(encodeDateTime(DateTime.utc(2026, 12, 17, 1, 2, 3, 4, 5)), '2026-12-17T01:02:03.004Z');
    expect(asDateTime('2026-12-17T06:00:00+06:00'), DateTime.utc(2026, 12, 17));
  });

  test('whole numbers may arrive as 60.0', () => expect(asInt(60.0), 60));
}
