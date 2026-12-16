# Messages

`arb/app_en.arb` is the template: every message starts there, with a description and placeholders. `flutter pub get` (or `flutter gen-l10n`) writes `generated/`, which is not committed.

| Files | State |
|---|---|
| `app_en`, `app_ru` | Complete. `test/l10n_test.dart` fails when a Russian message is missing. |
| `app_en_GB` | Only what differs from US English. |
| `app_ky` | Navigation, system pages, player, locked episode. |
| Others | Navigation, language page, system pages, connection errors. |

A missing message falls back to English; `build/untranslated.json` lists them after each generation. All languages except English need a review by a native speaker before release.

Rules: ICU plurals with every category of the language (Russian: one, few, many, other); no joined sentences; no product name in a message (use the `brand` placeholder); Uzbek uses ʻ (U+02BB).
