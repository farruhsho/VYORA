# App Store: карточка и ответы для App Store Connect

Подготовлено 2026-12-21 для приложения **DASTOVIA**, bundle id `com.dastovia.app`. Поля в квадратных скобках заполняет владелец: `[SITE]` (то же, что `PUBLIC_WEB_URL`), `[SUPPORT_EMAIL]`, `[REVIEW_ACCOUNT_EMAIL]`.

Claude не создаёт аккаунты, не принимает соглашения, не платит и не вводит ключи. Apple Developer Program (99 USD в год) оформляет и оплачивает владелец.

**Как устроена первая версия для iOS:** продаж в приложении нет. По правилу 3.1.1 монеты и открытие серий внутри iOS-приложения можно продавать только через In-App Purchase, а исключение для «reader»-приложений (3.1.3(a)) к монетам и покупке отдельных серий не подходит. In-App Purchase в первой версии отложен, поэтому приложение ничего не продаёт и не упоминает цены сайта. Серии открываются бесплатно: первая сразу, следующие за рекламу, до 10 в день. Только iPhone (iPad в первой версии выключен, см. README, раздел «Что ещё сделать в коде»).

---

## Русский

### 1. Тексты (локализация «Русский»)

| Поле | Лимит | Текст | Символов |
|---|---|---|---|
| Название | 30 | `DASTOVIA: вертикальные сериалы` | 30 |
| Подзаголовок | 30 | `Мини-сериалы, созданные ИИ` | 26 |
| Рекламный текст (можно менять без новой версии) | 170 | `Новые серии «РАНГ: ПЕПЕЛ» уже в приложении. Первая серия бесплатно, следующие откройте за короткую рекламу: до 10 серий в день.` | 127 |
| Ключевые слова | 100 | `драма,фэнтези,кино,дорамы,короткие истории,эпизоды,фильмы,мелодрама,триллер,шоу,онлайн,сюжеты` | 93 |
| Что нового (первая версия) | 4000 | `Первая версия DASTOVIA: лента вертикальных сериалов, каталог по жанрам, озвучка и субтитры, открытие серий за рекламу.` | 118 |
| Описание | 4000 | текст из GOOGLE_PLAY.md, раздел 1 (ru), без изменений | ~1350 |

Ключевые слова не повторяют слова из названия и подзаголовка: Apple и так их учитывает. Чужие торговые марки (названия других сервисов) в ключевых словах запрещены, их нет.

### 2. URL и контакты

| Поле | Значение |
|---|---|
| URL поддержки (обязательно) | `[SITE]/ru/support` (публичная страница: частые вопросы, адрес из `PUBLIC_SUPPORT_EMAIL`, ссылки на документы) |
| Маркетинговый URL (необязательно) | `[SITE]/ru` |
| URL политики конфиденциальности (обязательно) | `[SITE]/ru/legal/privacy` |
| Авторские права | `© 2026 [ЮРИДИЧЕСКОЕ ЛИЦО ИЛИ ИМЯ ВЛАДЕЛЬЦА]` |
| Основная категория | **Развлечения** (Entertainment) |
| Дополнительная категория | Фото и видео (Photo & Video), по желанию |

### 3. Графика

| Поле | Файлы | Размер |
|---|---|---|
| Значок (в сборке, App Store берёт его из приложения) | `assets/appstore/icon-1024.png` (копия `brand/final/app-icon/ios/...1024x1024@1x.png`) | 1024×1024, без прозрачности |
| iPhone 6,9" (Dynamic Island, большой экран), **загрузить** | `assets/appstore/{ru,en}/ios-6.9/01-feed.jpg` … `07-profile.jpg` | 1320×2868 |
| iPhone 6,3" (Dynamic Island, средний экран), **загрузить** | `assets/appstore/{ru,en}/ios-6.3/…` | 1206×2622 |
| iPhone 6,5" (Face ID, большой экран), запасной | `assets/appstore/{ru,en}/ios-6.5/…` | 1284×2778 |
| iPad 13" | не нужны, если приложение только для iPhone | — |

**Загрузите два набора: `ios-6.9` и `ios-6.3`.** Страница Apple «Screenshot specifications» (прочитана 2026-12-21) называет обязательным класс «Dynamic Island, средний экран» (1206×2622), а класс «Face ID, большой экран» (6,5") обязателен, если нет скриншотов «Dynamic Island, большой экран» (6,9", 1320×2868). Прежние справки Apple называли обязательным 6,9" или 6,5". С двумя наборами 6,9" и 6,3" выполнены оба прочтения, остальные классы App Store Connect уменьшит сам. Набор `ios-6.5` нужен, только если App Store Connect его попросит. Скриншоты JPG без прозрачности, до 10 на размер.

**Перед загрузкой переснимите все наборы с iOS-сборки** (R-021): сейчас они сняты с веб-приложения, и на 06 видны монеты и «Для покупок нужен аккаунт», а на 05 пометка VIP, которых в iOS-версии нет (правило 2.3.1).

### 4. Конфиденциальность приложения (App Privacy)

Ответы для релизной сборки с AdMob и Sentry, как в GOOGLE_PLAY.md. Политика конфиденциальности: `[SITE]/ru/legal/privacy`.

**Сбор данных: «Да, мы собираем данные».**

| Тип данных Apple | Связаны с пользователем? | Используются для отслеживания? | Цели |
|---|---|---|---|
| Контактные данные → Адрес e-mail | Да (из формы регистрации, или от Apple либо Google при входе через них; при «Скрыть e-mail» у Apple это адрес-пересыльщик Apple) | Нет | Функциональность приложения |
| Контактные данные → Имя | Да (если указано в профиле или передано Apple либо Google при входе) | Нет | Функциональность приложения |
| Идентификаторы → Идентификатор пользователя | Да | Нет | Функциональность приложения |
| Идентификаторы → Идентификатор устройства | **Да**: номер установки сервер хранит хешем, но связывает с аккаунтом (`DeviceAccountLink`), а хеш, привязанный к аккаунту, Apple считает связанным; IDFA только при согласии ATT | **Да, только IDFA и только после согласия в окне ATT** | Реклама третьих лиц (AdMob), функциональность (лимит открытий, защита от мошенничества) |
| Использование → Взаимодействие с продуктом | Да | Нет | Функциональность, аналитика |
| Использование → Рекламные данные | Нет | **Да, если человек разрешил отслеживание** | Реклама третьих лиц |
| Местоположение → Приблизительное | **Да** (страна по IP хранится в аккаунте: `countryCode`, `rewardCountryCode`) | Нет | Функциональность (права на показ по стране), реклама третьих лиц |
| Диагностика → Данные о сбоях | Нет | Нет | Функциональность, аналитика |
| Диагностика → Данные о производительности, другие диагностические данные | Нет | Нет | Аналитика |
| Другие данные → месяц и год рождения | Да | Нет | Функциональность (возрастные ограничения) |
| Покупки, финансовая информация, контакты, фото, геолокация, здоровье | **Не собираются** | — | — |

**Отслеживание (ATT).** Если в iOS-сборке есть AdMob, приложение должно показать системное окно App Tracking Transparency до запроса персонализированной рекламы. Если человек откажется, реклама показывается неперсонализированной и **открытие серии за рекламу работает так же** (правило 5.1.2: награда не может зависеть от согласия на отслеживание).

### 5. Возрастной рейтинг (новая анкета Apple, 2026)

| Вопрос | Ответ |
|---|---|
| Насилие (реалистичное) | Нечасто или умеренно |
| Насилие (мультипликационное, фэнтези) | Нечасто или умеренно |
| Продолжительное натуралистичное или садистское насилие | Нет |
| Темы для взрослых или наводящие на размышления | **Часто** (драмы 16+) |
| Сексуальный контент или нагота | Нет (только намёки) |
| Откровенный сексуальный контент | Нет |
| Ненормативная лексика, грубый юмор | Нечасто или умеренно |
| Алкоголь, табак, наркотики (упоминание) | Нечасто или умеренно |
| Ужасы, страх | Нечасто или умеренно |
| Медицинская информация | Нет |
| Азартные игры, симуляция | Нет |
| Конкурсы | Нет |
| Неограниченный доступ в интернет | Нет |
| Пользовательский контент, общение пользователей | Нет |
| Реклама | Да |
| Родительский контроль, проверка возраста | Проверка возраста: да, месяц и год рождения при регистрации |

Ожидаемый рейтинг: **16+**. Если в каталоге появятся сериалы 18+ с частым насилием, ответ про насилие станет «часто» и рейтинг будет 18+.

### 6. Экспортный контроль (шифрование)

| Вопрос | Ответ |
|---|---|
| Использует ли приложение шифрование? | Только стандартное шифрование ОС: HTTPS/TLS и Keychain |
| Подпадает ли под исключение | Да, освобождено. Несвободного (non-exempt) шифрования нет |
| Что поставить в Info.plist | `ITSAppUsesNonExemptEncryption` = `false`, тогда App Store Connect не будет спрашивать при каждой загрузке |

### 7. Заметки для проверки (App Review Information)

Контактное лицо: имя, телефон и e-mail владельца. Демо-аккаунт: тот же, что для Google Play (GOOGLE_PLAY.md, раздел 8). Пароль вписывается только в App Store Connect. Текст заметки ниже на английском, так как его читают проверяющие Apple.

---

## English

### 1. Texts (English (U.S.))

| Field | Limit | Text | Chars |
|---|---|---|---|
| Name | 30 | `DASTOVIA: Vertical Dramas` | 25 |
| Subtitle | 30 | `Short dramas made with AI` | 25 |
| Promotional text | 170 | `New episodes of RANK: ASH are in. Episode 1 is free; unlock the next ones with a short ad, up to 10 episodes a day.` | 115 |
| Keywords | 100 | `series,mini,fantasy,movies,stories,episodes,tv,reels,romance,thriller,shows,watch,plot` | 86 |
| What's New | 4000 | `The first version of DASTOVIA: a feed of vertical series, a catalog by genre, dubbing and subtitles, and episodes you unlock with an ad.` | 136 |
| Description | 4000 | the English full description in GOOGLE_PLAY.md, section 1 | ~1250 |

**URLs:** support `[SITE]/en/support` (public FAQ page with the `PUBLIC_SUPPORT_EMAIL` address), marketing `[SITE]/en`, privacy `[SITE]/en/legal/privacy`. **Category:** Entertainment.

### 2. App Review notes (paste as is)

```
DASTOVIA is a streaming app for original vertical short dramas produced by our studio with AI tools. Users do not generate or upload content.

How to review without an account: open the app and watch as a guest.
- Episode 1 of every series is free.
- To unlock a later episode (sign in with the demo account below; for guests this depends on a server setting), tap it and choose "Watch an ad and unlock". A rewarded ad plays (Google AdMob); the episode then stays open for 72 hours. Limit: 10 ad unlocks per user per day. If tracking is declined in the ATT prompt, the ads are non-personalised and the unlock works the same.

There are no in-app purchases in this version and the app links to no outside payment.

Account features (history and My list on all devices, account deletion):
  Email: [REVIEW_ACCOUNT_EMAIL]
  Password: [entered by the owner here only]
The account has no two-factor authentication and needs no email code.
Sign-in: email and password. If Google sign-in is enabled on our server, the app shows "Continue with Google" on iOS only together with "Sign in with Apple" (guideline 4.8); otherwise neither button is shown.
Account deletion starts in the app: Profile > Settings > Delete account (guideline 5.1.1(v)). Web: [SITE]/en/account-deletion.
Content is rated 16+; the rating is shown on each series and in the corner of the picture.
```

### 3. App Privacy, age rating, export compliance in short

- **Data linked to the user:** email and name (from the sign-up form, or from Apple or Google when the user signs in with them; name optional), user ID, device ID (install ID, stored hashed but linked to the account), coarse location (country from IP, stored on the account), product interaction, month and year of birth. **Not linked:** crash and performance data. **Used to track:** only the IDFA and advertising data, and only after the user allows tracking in the ATT prompt. **Not collected:** purchases, financial info, contacts, photos, precise location, health.
- **Age rating:** frequent mature themes, infrequent or mild realistic violence, fear, profanity and drug references; no sexual content or nudity; no gambling; no user-generated content; ads: yes. Expected **16+**.
- **Export compliance:** only OS encryption (HTTPS/TLS, Keychain): exempt. Set `ITSAppUsesNonExemptEncryption` to `false` in Info.plist.
