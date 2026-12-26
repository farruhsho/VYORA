# DASTOVIA: пакет для магазинов приложений (Google Play и App Store)

2026-12-21. Всё, что нужно владельцу, чтобы заполнить Play Console и App Store Connect: тексты, ответы на анкеты, графика и порядок действий. Русский текст первым, английский вторым (раздел «English» ниже).

**Claude не создаёт аккаунты, не платит, не принимает соглашения и не вводит ключи.** Это делает только владелец. Всё, что требует ключа, построено и показывает «ожидает настройки», пока владелец не введёт значение в админке (Интеграции, хранилище шифрует) или в переменной окружения, названной в документах.

Пакет приложения `com.dastovia.app` (D-030). Подстановки в квадратных скобках заполняет владелец: `[SITE]` = публичный адрес сайта (`PUBLIC_WEB_URL`), `[SUPPORT_EMAIL]` = почта поддержки (`PUBLIC_SUPPORT_EMAIL`), `[REVIEW_ACCOUNT_EMAIL]` = почта демо-аккаунта для проверяющих.

## 1. Файлы пакета

| Файл | Что внутри |
|---|---|
| [STORE_RELEASE_CHECKLIST.md](STORE_RELEASE_CHECKLIST.md) | Порядок действий владельца: аккаунты (Google Play 25 USD один раз, Apple 99 USD в год), D-U-N-S, соглашения, куда идёт каждый ключ, что ещё сделать в коде |
| [GOOGLE_PLAY.md](GOOGLE_PLAY.md) | Карточка Google Play и все ответы Play Console, ru и en |
| [APP_STORE.md](APP_STORE.md) | Карточка App Store и все ответы App Store Connect, ru и en |
| `assets/` | Графика, раздел 4 |
| `tools/` | Скрипты, которые сделали графику из настоящего приложения, раздел 5 |

## 2. Google Play: поле → где ответ

| Поле Play Console | Значение или место в GOOGLE_PLAY.md |
|---|---|
| Название (30) | `DASTOVIA: вертикальные сериалы` (30) / en `DASTOVIA: Vertical Dramas` (25), разд. 1 |
| Краткое описание (80) | разд. 1 (72 символа ru) |
| Полное описание (4000) | разд. 1, около 1350 символов ru, около 1250 en |
| Категория, теги | Развлечения (Entertainment); теги разд. 2 |
| E-mail для связи | `[SUPPORT_EMAIL]`, заполняет владелец |
| Сайт | `[SITE]` |
| Политика конфиденциальности | `[SITE]/ru/legal/privacy` (en: `/en/legal/privacy`) |
| URL удаления аккаунта | `[SITE]/ru/account-deletion` (en: `/en/account-deletion`) |
| Реклама | **Да**, только rewarded-видео AdMob, разд. 4 |
| Рекламный идентификатор | **Да** (AdMob), цель «Реклама», разд. 4 |
| Целевая аудитория | **Только 18+**, не Families, разд. 5 |
| Возрастной рейтинг (IARC) | разд. 6; ожидается PEGI 16 / USK 16 |
| Безопасность данных (Data safety) | разд. 7, таблица по типам данных со ссылками на код |
| Доступ к приложению | разд. 8: текст для проверяющих и как владелец сам создаёт демо-аккаунт (пароль только в консоли) |
| Прочие декларации (новостное приложение, госприложение, финансовые функции, здоровье, VPN) | разд. 9 |
| Товары в приложении | **Нет**: у компании из Кыргызстана нет платёжного профиля Google Play, поэтому в Android-приложении ничего не продаётся и нет ссылок на оплату на сайте (D-022, D-037) |

## 3. App Store: поле → где ответ

| Поле App Store Connect | Значение или место в APP_STORE.md |
|---|---|
| Название (30) | `DASTOVIA: вертикальные сериалы` / en `DASTOVIA: Vertical Dramas`, разд. 1 |
| Подзаголовок (30) | `Мини-сериалы, созданные ИИ` / `Short dramas made with AI` |
| Рекламный текст (170) | разд. 1 |
| Описание (4000) | тот же текст, что в Google Play |
| Ключевые слова (100) | разд. 1 (93 символа ru, 86 en), без слов из названия и подзаголовка |
| URL поддержки | `[SITE]/ru/support` (новая публичная страница, раздел 6 ниже) |
| Маркетинговый URL | `[SITE]/ru` |
| URL политики конфиденциальности | `[SITE]/ru/legal/privacy` |
| App Privacy (этикетки) | разд. 4 |
| Возрастной рейтинг | разд. 5; ожидается 16+ |
| Экспортный контроль | разд. 6: только HTTPS и шифрование ОС, `ITSAppUsesNonExemptEncryption = false` |
| Заметки для проверки | разд. 7 (ru) и English разд. 2 (вставлять как есть) |
| Скриншоты | разд. 3; загрузить два набора: `ios-6.9` и `ios-6.3` (`ios-6.5` запасной) |

## 4. Графика (`assets/`)

Вся графика сделана из настоящего приложения и фирменного стиля: кадры сериала «РАНГ: ПЕПЕЛ» со стенда, логотип и значок из `brand/final/`, шрифты из `brand/fonts/` (Playfair Display для заголовков, как в логотипе Monument, и Inter). Стоковых картинок нет.

| Файл | Размер | Куда |
|---|---|---|
| `assets/play/icon-512.png` | 512×512 PNG | Play: значок (из `brand/final/app-icon/android/play-store-512.png`) |
| `assets/play/feature-graphic-ru.png`, `feature-graphic-en.png` | 1024×500, без прозрачности | Play: графический баннер |
| `assets/play/feature-frame-*.png` | 720×1280 | исходные кадры эпизода 1 для баннера, загружать не нужно |
| `assets/play/{ru,en}/phone-01-feed.jpg` … `phone-07-profile.jpg` | 1080×1920 (9:16), 7 шт. | Play: скриншоты телефона |
| `assets/appstore/icon-1024.png` | 1024×1024 без прозрачности | Apple: значок (в сборке он уже есть) |
| `assets/appstore/{ru,en}/ios-6.3/01…07.jpg` | 1206×2622 | Apple: iPhone, Dynamic Island, средний экран (загрузить) |
| `assets/appstore/{ru,en}/ios-6.9/01…07.jpg` | 1320×2868 | Apple: iPhone 6,9", Dynamic Island, большой экран (загрузить) |
| `assets/appstore/{ru,en}/ios-6.5/01…07.jpg` | 1284×2778 | Apple: iPhone 6,5", если попросят |
| iPad 13" | не сделаны | не нужны, если iOS v1 только для iPhone (`TARGETED_DEVICE_FAMILY = 1`, D-037) |

Скриншоты и подписи (что они обещают; каждое обещание должно быть правдой в опубликованном приложении):

| № | Экран | Подпись ru | Подпись en |
|---|---|---|---|
| 01 | Лента | Кино, снятое для телефона / Вертикальные мини-сериалы | Cinema made for your phone / Vertical short dramas |
| 02 | Главная | Сериалы, созданные с ИИ / Кинематографичная картинка | Series made with AI / With a cinematic look |
| 03 | Каталог с жанрами | Весь каталог по жанрам / Топ, новинки и жанры | Browse by genre / Top, new and genres |
| 04 | Страница сериала | Первая серия — бесплатно / Без регистрации | Episode one is free / No sign-up needed |
| 05 | Меню плеера | Озвучка и субтитры / Смотрите на своём языке | Dubbing and subtitles / Watch in your own language |
| 06 | Открытие серии | Серия за рекламу / До 10 серий в день бесплатно | Unlock with an ad / Up to 10 free episodes a day |
| 07 | Профиль | История и избранное / Продолжайте с того же места | Your history and favourites / Pick up where you left off |

Подпись 06 зависит от настройки «10 открытий в день» (D-036). Если владелец изменит число, переснимите 06 и поправьте тексты карточек.

### Что проверить перед загрузкой скриншотов

- **Скриншоты сняты с веб-приложения на экране телефона** (тот же дизайн и те же данные), а не с нативной сборки. На 06 видны слова сайта «С аккаунтом: 40 монет» и «Для покупок нужен аккаунт», а в приложениях v1 ничего не продаётся. Перед отправкой **в оба магазина** переснимите все скриншоты с нативных сборок (Play: с Android, Apple: с iOS), иначе возможен отказ: Apple 2.3.1, Google Play правила о метаданных (R-021). На 05 в меню видна пометка VIP у «Скачать»: в приложении её нет.
- 06 снят на стенде, где включена настройка `guest.rewarded_unlocks_enabled` (на рабочем сервере по умолчанию выключена, D-035). Тексты карточек написаны так, что верны при любом её значении.

## 5. Как переснять графику (`tools/`)

Нужны Node, пакеты репозитория (`@playwright/test`, `sharp`) и Edge в Windows (ничего не скачивается). Из корня репозитория:

```
node docs/store/tools/capture.mjs http://192.168.0.105:3000 <папка для сырых кадров> [id кадра]
node docs/store/tools/compose.mjs <папка сырых кадров> docs/store/assets
node docs/store/tools/feature.mjs http://192.168.0.105:3000 docs/store/assets
```

`shots.mjs` задаёт размеры (CSS-ширина × масштаб 3 = пиксели), экраны и подписи. `capture.mjs` открывает сайт гостем на телефонном экране, `compose.mjs` кладёт полосу с подписью в фирменном стиле и сохраняет JPG без прозрачности, `feature.mjs` делает баннер 1024×500 из кадров эпизода 1 и копирует значки. Когда мобильная сборка будет запускаться на эмуляторе, сырые кадры можно снять с неё (тот же размер 1080×1920 и т. д.) и прогнать только `compose.mjs`.

## 6. Юридические страницы (проверено 2026-12-21 на стенде, без входа)

| Страница | Адрес | Состояние |
|---|---|---|
| Политика конфиденциальности | `/ru/legal/privacy`, `/en/legal/privacy` | 200, но **показывает заглушку разработки**. Проект текста ru и en: `apps/backend/prisma/seed/legal/privacy.*.md` (создаётся неопубликованным, с пометкой «черновик, нужна проверка юриста»). Юрист проверяет, владелец заполняет [скобки] и публикует в админке (Юридические документы). До этого в магазины подавать нельзя (R-019) |
| Условия использования (оферта) | `/ru/legal/terms`, `/en/legal/terms` | то же: заглушка, черновик `terms.*.md`. Отдельной страницы `/legal/offer` нет: черновик `offer.*.md` ждёт своего типа документа |
| Удаление аккаунта | `/ru/account-deletion`, `/en/account-deletion` | 200, готово: путь в приложении и на сайте, 30 дней на отмену, что удаляется и что хранится, подписки магазинов, имя разработчика из `PUBLIC_DEVELOPER_NAME` |
| Поддержка | `/ru/support`, `/en/support` | **новая** (2026-12-21): частые вопросы, адрес из `PUBLIC_SUPPORT_EMAIL` (пока не задан, страница честно пишет, что адрес ещё не опубликован), ссылки на документы. URL поддержки для App Store |
| app-ads.txt | `[SITE]/app-ads.txt` | 404, пока не задан `ADMOB_PUBLISHER_ID` (ожидает настройки) |
| assetlinks.json, apple-app-site-association | `[SITE]/.well-known/…` | 404, пока не заданы `ANDROID_SHA256_CERT_FINGERPRINTS` и `APPLE_TEAM_ID` |

Тексты политики уже учитывают AdMob, форму согласия Google UMP, ATT на iOS, вход через Google и Apple на сайте, FreedomPay на сайте и удаление аккаунта. Политика сейчас говорит «с 14 лет», карточки отвечают «аудитория 18+»: юрист выбирает возраст, владелец ставит `account.min_age` так же.

## 7. Что известно о состоянии приложения (на что опираются ответы)

- Ответы Data safety и App Privacy описывают **релизную сборку с AdMob** (ветка W2-6, коммит `31a8457`: `google_mobile_ads` и форма согласия Google). В текущем рабочем дереве `feature/player-reels-ads` этого плагина ещё нет: `admob_rewarded_ads.dart` стоит как «ожидает настройки». Sentry в мобильной сборке ждёт DSN; если выпускать без него, строки «Сбои» и «Диагностика» всё равно нужны из-за AdMob.
- Вход в приложениях: почта и пароль; кнопки «Войти через Google» и «Войти через Apple» появляются, когда владелец включит провайдера в админке. На iOS Google показывается только вместе с Apple (Apple 4.8, `offeredProviders` в `oauth_client.dart`). Ответы о данных (имя, e-mail) это учитывают.
- iOS: `TARGETED_DEVICE_FAMILY` сейчас `1,2`; для «только iPhone» поставить `1`. Ещё нужны `NSUserTrackingUsageDescription`, `GADApplicationIdentifier`, `ITSAppUsesNonExemptEncryption = false`, `PrivacyInfo.xcprivacy` (CA92.1). Это задачи мобильной ветки, список в STORE_RELEASE_CHECKLIST.md, раздел 3.
- Android: целевой API 36 (требование Google с 31.08.2026). В сборке нет Play Billing, потому что продаж нет.

## 8. Правила магазинов, на которые опирается пакет (проверено 2026-12-21)

| Правило | Источник |
|---|---|
| Play: новые приложения целятся в Android 16 (API 36) | developer.android.com/google/play/requirements/target-sdk |
| Play: Data safety обязателен, включая данные SDK (AdMob) | support.google.com/googleplay/android-developer/answer/10144311 |
| Play: удаление аккаунта в приложении и по веб-ссылке, имя разработчика как в карточке | support.google.com/googleplay/android-developer/answer/13327111 |
| Play: политика конфиденциальности как обычная веб-страница без входа | support.google.com/googleplay/android-developer/answer/9859455 |
| Play: декларация рекламы, рейтинг, доступ для проверяющих | там же |
| Play: только 18+ = вне Families | support.google.com/googleplay/android-developer/answer/9893335 |
| Play: личный аккаунт — закрытый тест 12 тестировщиков 14 дней (R-020) | support.google.com/googleplay/android-developer/answer/14151465 |
| Play: организация — D-U-N-S | support.google.com/googleplay/android-developer/answer/13628312 |
| Play: цифровые товары только через Play Billing, без ссылок на оплату на сайте | support.google.com/googleplay/android-developer/answer/9858738 |
| Apple 4.8, 5.1.1(v), 5.1.2 (ATT), 3.1.1 (IAP), 2.1 | developer.apple.com/app-store/review/guidelines/ |
| Apple: этикетки App Privacy, манифест приватности, Xcode 26 | developer.apple.com/news/upcoming-requirements/ |
| Apple: возрастные категории 4+, 9+, 13+, 16+, 18+ | developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions |
| Apple: размеры скриншотов | developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications |
| Apple: 99 USD в год, D-U-N-S для организации | developer.apple.com/programs/enroll/ |

Не проверено на официальных страницах в этот день: освобождение организаций от закрытого теста Google, точная сумма взноса Google (25 USD со слов основателя), точная таблица раскрытия данных AdMob (сверить при заполнении формы).

---

## English

# DASTOVIA store listing pack (Google Play and App Store)

2026-12-21. Everything the owner needs to fill in Play Console and App Store Connect. **Claude creates no accounts, pays nothing, accepts no agreements and enters no keys**; the owner does. Anything that needs a credential is built and shows "awaiting configuration" until the owner enters it in the admin Integrations vault (encrypted) or the documented env name. Package id `com.dastovia.app`. Placeholders: `[SITE]` (`PUBLIC_WEB_URL`), `[SUPPORT_EMAIL]` (`PUBLIC_SUPPORT_EMAIL`), `[REVIEW_ACCOUNT_EMAIL]`.

**Files.** `STORE_RELEASE_CHECKLIST.md` (owner's step-by-step, in Russian), `GOOGLE_PLAY.md` and `APP_STORE.md` (every field and questionnaire answer, Russian then English), `assets/` (graphics), `tools/` (scripts that made the graphics from the real app).

**Google Play.** Name `DASTOVIA: Vertical Dramas`; short and full descriptions in GOOGLE_PLAY.md English section 1; category Entertainment; contact `[SUPPORT_EMAIL]`; privacy `[SITE]/en/legal/privacy`; delete-account URL `[SITE]/en/account-deletion`; contains ads: yes (AdMob rewarded only); Advertising ID: yes; target audience 18+ only, not Families; IARC answers in section 6 (expected PEGI 16); Data safety in section 7; reviewer access text in section 8 (the owner creates the demo account; the password goes only into the console); no in-app products (a Kyrgyz company gets no Play merchant profile, D-022, D-037).

**App Store.** Name `DASTOVIA: Vertical Dramas`, subtitle `Short dramas made with AI`, promotional text, description, keywords (86 characters), support URL `[SITE]/en/support`, marketing URL `[SITE]/en`, privacy URL `[SITE]/en/legal/privacy`, App Privacy labels, age rating (expected 16+), export compliance (exempt: HTTPS and OS crypto only), and the App Review notes to paste as is: all in APP_STORE.md.

**Graphics.** Play icon 512×512, feature graphic 1024×500 (ru and en) from real frames of episode 1 of "RANK: ASH", 7 phone screenshots 1080×1920 per language; Apple icon 1024×1024 without alpha, 7 screenshots per language at 1320×2868 and 1206×2622 (upload both) and 1284×2778 (fallback). No iPad shots: iOS v1 is iPhone only (set `TARGETED_DEVICE_FAMILY = 1`). Captions in the table in section 4. Before submitting to either store, retake all shots from the native builds (Android for Play, iOS for Apple): the web screens show coin, VIP and purchase wording that the v1 apps do not have (R-021). Regenerate with the commands in section 5.

**Legal pages** (checked on the stand without sign-in): privacy and terms answer 200 but still show the development placeholder; drafts in `apps/backend/prisma/seed/legal/*.md` are seeded unpublished for the lawyer and the owner to publish in the admin (R-019). Account deletion is complete. The support page `/{ru,en}/support` is new. `app-ads.txt`, `assetlinks.json` and `apple-app-site-association` answer 404 until `ADMOB_PUBLISHER_ID`, `ANDROID_SHA256_CERT_FINGERPRINTS` and `APPLE_TEAM_ID` are set.

**Sources** of the store rules: the table in section 8.
