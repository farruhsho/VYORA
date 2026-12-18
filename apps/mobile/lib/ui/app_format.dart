import 'dart:math' show pow;

import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart';

import '../l10n/generated/app_localizations.dart';

/// Numbers, dates and times in the interface language. Prices in money are never formatted here: stores and payment
/// providers give them as finished text (BR-411).
final class AppFormat {
  AppFormat(this._l10n);

  factory AppFormat.of(BuildContext context) => AppFormat(AppLocalizations.of(context));

  final AppLocalizations _l10n;

  String get _locale => _l10n.localeName;

  String number(int value) => NumberFormat.decimalPattern(_locale).format(value);

  /// 12.4K
  String compact(int value) =>
      value < 1000 ? number(value) : NumberFormat.compact(locale: _locale).format(value);

  /// "60 coins"
  String coins(int value) => _l10n.coinsAmount(value, number(value));

  /// Only for "about €0.59" beside a price in coins, from an amount the server gave (BR-412).
  String approximateMoney(int amountMinor, String currency) {
    final format = NumberFormat.simpleCurrency(locale: _locale, name: currency);
    return format.format(amountMinor / pow(10, format.decimalDigits ?? 2));
  }

  /// "20 Dec"
  String date(DateTime value) => DateFormat.MMMd(_locale).format(value.toLocal());

  /// "20 Dec, 14:05"
  String dateTime(DateTime value) => '${date(value)}, ${time(value)}';

  /// "14:05"
  String time(DateTime value) => DateFormat.jm(_locale).format(value.toLocal());

  /// A moment within the next day by its time only, a later one with its date.
  String soon(DateTime value, DateTime now) =>
      value.difference(now) < const Duration(hours: 24) ? time(value) : dateTime(value);

  /// "1:12" or "1:02:05". Always left to right, as on every player.
  static String clock(Duration value) {
    final seconds = value.inSeconds < 0 ? 0 : value.inSeconds;
    String two(int part) => part.toString().padLeft(2, '0');
    final minutes = seconds ~/ 60 % 60;
    final hours = seconds ~/ 3600;
    return hours > 0 ? '$hours:${two(minutes)}:${two(seconds % 60)}' : '$minutes:${two(seconds % 60)}';
  }
}
