# Google Play: карточка и ответы для Play Console

Подготовлено 2026-12-21 для приложения **DASTOVIA**, пакет `com.dastovia.app`. Всё, что владелец вводит сам (почта, демо-аккаунт, ссылки на домен), стоит в квадратных скобках: `[SUPPORT_EMAIL]`, `[SITE]`. `[SITE]` означает публичный адрес сайта, то же значение, что и `PUBLIC_WEB_URL` в env веб-приложения.

Claude не создаёт аккаунты, не принимает соглашения, не платит и не вводит ключи. Эти поля заполняет владелец в Play Console.

**Как устроена первая версия:** в Android-приложении ничего не продаётся. Google не открывает профиль продавца (merchant) компании из Кыргызстана, поэтому Play Billing недоступен, а ссылка на оплату через FreedomPay внутри приложения запрещена правилами Google Play. Серии открываются бесплатно: первая сразу, следующие за просмотр рекламы, до **10 в день** на пользователя. Каждое открытие действует 72 часа.

---

## Русский

### 1. Тексты карточки (Store listing, язык ru-RU)

| Поле | Лимит | Текст | Символов |
|---|---|---|---|
| Название приложения | 30 | `DASTOVIA: вертикальные сериалы` | 30 |
| Краткое описание | 80 | `Кинематографичные мини-сериалы для телефона. Серии бесплатно за рекламу.` | 72 |
| Полное описание | 4000 | см. ниже | ~1350 |

**Полное описание (ru):**

```
DASTOVIA — вертикальные мини-сериалы, снятые для телефона. Держите телефон как обычно: кадр заполняет весь экран, серия идёт пару минут, а история цепляет с первой сцены.

Все сериалы DASTOVIA — оригинальные истории, созданные нашей студией с помощью ИИ: сценарий, актёры, музыка и озвучка. Картинка — кинематографичная, а не нарисованная.

ЧТО ВНУТРИ
• Лента «Для вас»: листайте вверх и смотрите следующую историю.
• Каталог по жанрам: фэнтези, драма и другие, разделы «Топ» и «Новинки».
• Первая серия каждого сериала — бесплатно и без регистрации.
• Следующие серии открываются за просмотр короткой рекламы: до 10 серий в день, каждая открывается на 72 часа.
• Озвучка и субтитры на нескольких языках, у части сериалов — до 15 языков.
• Автопереход к следующей серии (можно выключить в настройках).
• История просмотров и избранное. С аккаунтом они сохраняются на всех ваших устройствах.

БЕЗ РЕГИСТРАЦИИ
Первые серии можно смотреть сразу, как гость. Бесплатный аккаунт сохраняет историю и список на всех устройствах.

ВОЗРАСТ
В каталоге есть сериалы с возрастной маркировкой 16+. Возраст указан на каждом сериале и в углу кадра.

КОНФИДЕНЦИАЛЬНОСТЬ
Удалить аккаунт можно в приложении: Профиль → Настройки → Удалить аккаунт, или на сайте [SITE]/ru/account-deletion. Политика конфиденциальности: [SITE]/ru/legal/privacy.

Вопросы и предложения: [SUPPORT_EMAIL]
```

Чего в тексте нет намеренно: цен, монет, VIP и ссылок на оплату (в Android-версии нет продаж), слов «лучший», «№1» и обещаний «новый сериал каждый день» (Google запрещает непроверяемые заявления в карточке).

### 2. Категория, теги, контакты

| Поле | Значение |
|---|---|
| Тип приложения | Приложение (не игра) |
| Категория | **Развлечения** (Entertainment) |
| Теги (до 5, выбираются из списка Google) | Предлагаем: «Фильмы и сериалы» / «TV & movies», «Потоковое видео» / «Video streaming», «Драма», «Развлечения». Выберите ближайшие варианты из списка в Play Console |
| E-mail для связи (виден всем) | `[SUPPORT_EMAIL]` (тот же адрес, что `PUBLIC_SUPPORT_EMAIL` на сайте) |
| Сайт | `[SITE]` |
| Телефон | не обязательно, можно оставить пустым |
| Политика конфиденциальности | `[SITE]/ru/legal/privacy` |
| Удаление аккаунта (Data safety) | `[SITE]/ru/account-deletion` |

### 3. Графика

| Поле Play Console | Файл | Размер |
|---|---|---|
| Значок приложения | `assets/play/icon-512.png` | 512×512, 32-бит PNG |
| Графический баннер (Feature graphic), ru | `assets/play/feature-graphic-ru.png` | 1024×500, без прозрачности |
| Графический баннер, en | `assets/play/feature-graphic-en.png` | 1024×500 |
| Скриншоты телефона, ru (7 шт.) | `assets/play/ru/phone-01-feed.jpg` … `phone-07-profile.jpg` | 1080×1920 (9:16) |
| Скриншоты телефона, en (7 шт.) | `assets/play/en/phone-01-feed.jpg` … | 1080×1920 |

Скриншоты планшета и Chromebook не обязательны. Видео (YouTube) не обязательно.

**Перед загрузкой в Play Console переснимите все скриншоты с Android-сборки** (`docs/store/tools/`, README, раздел 5). Сейчас они сняты с веб-приложения на экране телефона: на 06 видно «С аккаунтом: 40 монет» и «Для покупок нужен аккаунт», на 05 пометка VIP. В Android-версии ничего не продаётся, поэтому такие скриншоты вводят в заблуждение и нарушают правила Google Play о метаданных (R-021).

### 4. Реклама (Ads)

| Вопрос | Ответ |
|---|---|
| Есть ли в приложении реклама? | **Да.** В карточке появится пометка «Есть реклама». |
| Какая | Rewarded-видео AdMob: человек сам нажимает «Посмотреть рекламу и открыть серию». Межстраничной и баннерной рекламы нет. |
| Рекламный идентификатор (Advertising ID) | **Да, используется**: его читает Google Mobile Ads SDK. Цель: «Реклама или маркетинг». Разрешение `com.google.android.gms.permission.AD_ID` SDK добавляет в манифест сам. |

### 5. Целевая аудитория (Target audience and content)

| Вопрос | Ответ |
|---|---|
| Возрастные группы | **Только «18 лет и старше»** |
| Привлекает ли приложение детей? | Нет. Графика и тексты без детских персонажей и мультяшного стиля. |
| Программа Families | Не участвуем. С аудиторией только 18+ правила Families не применяются. |

**Что сделать владельцу до отправки:** сейчас по умолчанию регистрироваться можно с 13 лет (настройка `account.min_age`, правило BR-1400). Чтобы ответ «18+» совпадал с тем, что делает приложение, поставьте в админке `account.min_age` = 18 (это допустимое значение, диапазон 13–21). Если хотите пускать с 16, выберите в Play группы «16–17» и «18+» и поставьте 16. Юрист должен согласовать это с политикой конфиденциальности, где сейчас написано «с 14 лет».

### 6. Возрастной рейтинг (анкета IARC)

Play присылает анкету IARC и по ответам выдаёт рейтинги ESRB, PEGI, USK и других стран. Ответы ниже даны по правилам каталога (docs/legal/AGE_CONTENT_RULES.md: категории 0+, 13+, 16+, 18+; гостям показывается максимум 16+). Перед отправкой проверьте, нет ли в каталоге опубликованных сериалов 18+: если есть, ответы про насилие и сексуальность надо поднять.

| Раздел анкеты | Ответ | Почему |
|---|---|---|
| Категория | «Все остальные типы приложений» (не игра, не соцсеть) | Видеосервис |
| Насилие | Да: реалистичное насилие без натурализма (драки, угрозы, кровь без крупных планов) | Драмы и фэнтези 16+ |
| Страх, ужасы | Да, умеренно: напряжённые и пугающие сцены | Сюжетные сцены |
| Сексуальность | Только намёки и поцелуи; наготы и сексуальных сцен нет | Правила каталога запрещают откровенный контент |
| Нецензурная лексика | Умеренная, редко | Диалоги драм |
| Алкоголь, табак, наркотики | Упоминания возможны, без пропаганды | Пропаганда наркотиков запрещена правилами |
| Азартные игры, симуляция казино | Нет | |
| Взаимодействие пользователей (чаты, комментарии, загрузка контента) | **Нет** | Комментариев и чатов нет, кнопка «Поделиться» только отправляет ссылку |
| Передаёт ли приложение местоположение другим пользователям | Нет | |
| Цифровые покупки | **Нет** (в Android-версии ничего не продаётся) | Если позже включите продажи, анкету нужно пройти заново |
| Неограниченный доступ в интернет (встроенный браузер) | Нет | |

Ожидаемый результат: **PEGI 16, ESRB Teen или Mature 17+, USK 16**. Точную оценку выставляет IARC.

### 7. Безопасность данных (Data safety)

Ответы описывают **релизную сборку**: с AdMob (rewarded-реклама) и с Sentry (отчёты о сбоях). Сейчас обе интеграции ждут настройки: AdMob ждёт app id от владельца, Sentry ждёт DSN. Отвечайте так, как будет работать опубликованная сборка. Если выпускаете сборку без Sentry, строки «Сбои» и «Диагностика» всё равно остаются из-за AdMob. Ответы по AdMob сверьте со страницей справки AdMob о раскрытии данных для формы Data safety (раздел «Data disclosure» в справке Google Mobile Ads SDK) в момент заполнения: здесь она не открывалась.

**Общие вопросы**

| Вопрос | Ответ |
|---|---|
| Собирает или передаёт ли приложение данные пользователей? | Да |
| Все ли данные шифруются при передаче? | **Да** (только HTTPS) |
| Можно ли запросить удаление данных? | **Да**: в приложении (Профиль → Настройки → Удалить аккаунт) и на `[SITE]/ru/account-deletion` |
| Соответствие политике Families | Не применяется (аудитория 18+) |
| Независимая проверка безопасности (MASA) | Нет |

**Типы данных**

| Тип в Play Console | Собирается | Передаётся третьим лицам | Обязательно? | Цели | Откуда в коде |
|---|---|---|---|---|---|
| Личная информация → Адрес электронной почты | Да | Нет | Нет (можно смотреть гостем) | Работа приложения, управление аккаунтом, безопасность и предотвращение мошенничества, сообщения разработчика (письма о входе и удалении) | Регистрация по почте (`auth_screens.dart`) или вход через Google, если владелец его включил: тогда адрес приходит от Google (`oauth_buttons.dart`) |
| Личная информация → Имя | Да (имя в профиле, если человек его укажет, или имя из аккаунта Google при входе через Google) | Нет | Нет | Работа приложения, управление аккаунтом | Профиль, вход через Google |
| Личная информация → Идентификаторы пользователя | Да (номер аккаунта) | Нет | Нет | Работа приложения, управление аккаунтом, безопасность | Аккаунт на сервере |
| Личная информация → Другое | Да: месяц и год рождения | Нет | Нет (только при регистрации) | Работа приложения (возрастные ограничения), соблюдение закона | Шаг «birth» регистрации, BR-1401 |
| Местоположение → Приблизительное | Да: страна по IP-адресу | Да (AdMob определяет регион по IP) | Да | Работа приложения (права на показ в стране), безопасность, реклама | Сервер, AdMob |
| Действия в приложении → Взаимодействие с приложением | Да: что смотрели, место остановки, лайки, список, открытия серий за рекламу | Да (AdMob получает данные о взаимодействии с рекламой) | Да | Работа приложения, аналитика, реклама, предотвращение мошенничества | Прогресс просмотра, `ads` на сервере |
| Действия в приложении → История поиска в приложении | Да: поисковые запросы отправляются на сервер | Нет | Нет | Работа приложения | Поиск |
| Сведения о приложении и производительности → Журналы сбоев | Да | Да (AdMob) | Да | Аналитика, работа приложения | Sentry (ждёт DSN), AdMob |
| Сведения о приложении и производительности → Диагностика | Да | Да (AdMob) | Да | Аналитика, работа приложения | Sentry, AdMob |
| Идентификаторы устройства или другие идентификаторы | Да: случайный номер установки (сервер хранит только хеш, BR-540) и рекламный идентификатор Android | Да: рекламный идентификатор получает AdMob | Да | Безопасность и предотвращение мошенничества (лимит 10 открытий в день), реклама | `install_id.dart`, AdMob |
| Финансовая информация (покупки, платёжные данные) | **Нет** | Нет | — | В Android-версии ничего не продаётся. Покупки на сайте идут через FreedomPay, приложение их не собирает | — |
| Контакты, фото, файлы, сообщения, здоровье, аудио, календарь, точное местоположение | Нет | Нет | — | — | Разрешений на них нет в AndroidManifest |

Пометка «данные обрабатываются эфемерно» не ставится ни для одной строки, потому что данные хранятся.

### 8. Доступ к приложению (App access) для проверяющих

Выберите «Часть функций доступна только после входа» и вставьте текст ниже. Пароль владелец вписывает только в поле Play Console, в репозиторий и в чаты его не записывает.

```
DASTOVIA works without an account: open the app and watch as a guest.
- Episode 1 of every series is free.
- Later episodes unlock with a rewarded ad (sign in with the demo account below; for guests this depends on a server setting): tap a locked episode, then "Watch an ad and unlock". Up to 10 unlocks per day; each lasts 72 hours.
- The app sells nothing on Android in this version: no in-app purchases, no links to outside payment.

Sign in with the demo account to test rewarded unlocks (for guests they depend on an owner setting), history and My list across devices, and account deletion.
Demo account (no two-factor authentication, no email code needed):
  Email: [REVIEW_ACCOUNT_EMAIL]
  Password: [entered by the owner in Play Console only]
Account deletion: Profile > Settings > Delete account, or [SITE]/en/account-deletion.
```

**Как владельцу создать демо-аккаунт (один раз, перед отправкой):**
1. Заведите отдельный почтовый ящик только для проверки магазинами, например `review@[ваш домен]`. Не используйте личную почту и личный пароль.
2. На рабочем сайте `[SITE]/ru/register` зарегистрируйтесь с этим адресом, месяц рождения укажите так, чтобы возраст был 18+, подтвердите почту по письму.
3. Не включайте двухфакторную защиту для этого аккаунта: Google требует аккаунт без 2FA.
4. Проверьте вход в приложении и что видна кнопка «Удалить аккаунт». **Не удаляйте** этот аккаунт до окончания проверки.
5. Тот же аккаунт подходит и для App Store (см. APP_STORE.md).

### 9. Прочие декларации Play Console

| Декларация | Ответ |
|---|---|
| Новостное приложение | Нет |
| Приложение для госорганов | Нет |
| Финансовые функции | Нет |
| Приложение для здоровья | Нет |
| Отслеживание COVID-19 | Нет |
| Фоновое местоположение, доступ ко всем файлам, SMS и звонки | Нет, таких разрешений нет |
| Foreground service | Нет |
| Контент, созданный ИИ (генеративный ИИ) | Приложение показывает видео, созданные студией DASTOVIA с ИИ; пользователи ничего не генерируют. Если Play спросит про AI-generated content, ответ: генерации внутри приложения нет |
| Целевой API | Сборка должна целиться в Android 16 (API 36) или выше: требование Google для новых приложений и обновлений с 31.08.2026 |

---

## English

### 1. Listing texts (en-US)

| Field | Limit | Text | Chars |
|---|---|---|---|
| App name | 30 | `DASTOVIA: Vertical Dramas` | 25 |
| Short description | 80 | `Cinematic short dramas for your phone. Unlock episodes free by watching an ad.` | 78 |
| Full description | 4000 | below | ~1250 |

```
DASTOVIA is vertical short drama made for your phone. Hold your phone the usual way: the picture fills the screen, an episode runs a couple of minutes, and the story hooks you from the first scene.

Every DASTOVIA series is an original story produced by our studio with AI: script, cast, music and voices. The look is cinematic, not drawn.

WHAT'S INSIDE
• "For you" feed: swipe up for the next story.
• Catalog by genre: fantasy, drama and more, plus Top and New.
• Episode 1 of every series is free, with no sign-up.
• Later episodes unlock when you watch a short ad: up to 10 episodes a day, each unlocked for 72 hours.
• Dubbing and subtitles in several languages, up to 15 for some series.
• Autoplay of the next episode (you can turn it off in settings).
• Watch history and favourites. With an account they follow you to every device.

NO SIGN-UP NEEDED
Start watching right away as a guest. A free account keeps your history and list on every device.

AGE
Some series are rated 16+. The rating is shown on every series and in the corner of the picture.

PRIVACY
Delete your account in the app (Profile > Settings > Delete account) or at [SITE]/en/account-deletion. Privacy policy: [SITE]/en/legal/privacy.

Questions and ideas: [SUPPORT_EMAIL]
```

### 2. Answers in short

- **Category:** Entertainment. **Contact e-mail:** `[SUPPORT_EMAIL]`. **Privacy policy:** `[SITE]/en/legal/privacy`. **Delete-account URL:** `[SITE]/en/account-deletion`.
- **Ads:** yes, AdMob rewarded video only, started by the user. **Advertising ID:** yes, used by the Google Mobile Ads SDK for advertising.
- **Target audience:** 18 and over only, not in Families. Set `account.min_age` to 18 in the admin so the app matches.
- **Content rating (IARC):** not a game; realistic non-graphic violence; moderate fear; suggestive themes only, no nudity or sex; infrequent mild profanity; drug references possible without promotion; no gambling; **no user interaction**; no location sharing; **no digital purchases**; no unrestricted web access. Expected PEGI 16 / ESRB Teen-Mature / USK 16.
- **Data safety:** collected: email, name (optional), user ID, month and year of birth, approximate location (country from IP), app interactions (watch progress, likes, list, ad unlocks), in-app search history, crash logs, diagnostics, device IDs (install ID, Android advertising ID). Shared with AdMob for advertising: approximate location, ad interactions, diagnostics, advertising ID. Not collected: financial info, contacts, photos, files, messages, precise location. Encrypted in transit: yes. Deletion: yes, in the app and at the URL.
- **App access:** guest mode covers everything except account features; demo-account text in section 8 above.
- **Target API:** Android 16 (API 36) or higher.
