# Simple by default (2026-12-23)

The founder, after opening the studio and the panel for the first time: «Что-то студия для создания не очень понятен, и чтобы можно было импортировать сценарий с Word и так далее, остальные места тоже очень много текста и головняк». This page is the answer. It applies to every staff screen, and to viewer screens where they explain too much.

## Rules for every screen

1. **One screen, one next step.** The main button is visible without scrolling and says what happens. Everything a beginner does not need is behind one press («Ещё настройки», «Подробнее»), never deleted.
2. **Words beside icons.** No menu of bare icons on a screen of 840 px or more.
3. **No paragraph under a title.** An explanation lives behind a small «?» button next to the title (`components/ui/HelpTip.tsx`: a press opens the text in place, works by keyboard and touch, `aria-expanded`). A visible hint has at most 60 characters.
4. **Texts that protect money or data stay visible** at the moment of the decision: the price, «нельзя отменить», what a switch changes. Short, but never hidden.
5. **Nothing technical in sight:** slugs, licence names, BR numbers, gate codes such as «G1», «промпт-шаблон», versions. They go behind «Подробнее».
6. **One message at a time.** When something is missing, one line says what and one button fixes it.
7. Plain Russian and plain English, both complete. No functionality is lost, no permission check, no confirmation of a payment.

## Studio

- **Menu:** «Мои сериалы», «Снять клип», «Очередь», «Модели и цены».
- **Home (`/studio`):** two large cards on top: «Снять сериал по сценарию» (Word, text file or paste) and «Снять один клип». Below: my projects as cards with a picture or letter, the title, «снято 3 из 16» and one button «Продолжить». The table with filters stays behind «Таблицей». Without a key of a paid seller and without a free model: one line «Чтобы снимать, подключите HappyWan» with its button.
- **A series from a script:** one dialog. File (.docx, .txt, .md) or pasted text → at once what was found («5 сцен · 16 шотов · 80 с») with the list of shots → title → «Создать сериал». It makes the project, episode 1 and the frozen script and opens the board. The words of a file never leave the browser before that press.
- **What a script may look like:** our own shots («ШОТ 07 · 5 с · …»), the scene cards of the skill `detalnyy-scenariy` («СЦЕНА 03 | 0:10–0:15 | 5 с» with «Действие:», «Реплика:», «Камера:» …), and an ordinary film script (headings with or without a number, a name in capitals on its own line and the speech below it). Text without written shots gets shots by rule, without AI: one paragraph of action with the line that follows it is one shot of 5 s, and its prompt is put together from the text. The dialog says that these prompts were made by rule and should be read before shooting.
- **Board:** while the script is not approved, one card: «Проверьте сценарий» → «Утвердить и создать шоты». This one press approves the script (gate G1, by the person who presses) and makes the scenes and shots. When the author may not approve own work, an owner sees «Вы работаете один? Разрешите утверждать свою работу» with a button that changes the platform setting; everybody else sees whom to ask.
- **Clip (`/studio/generate`) and the panel of a shot:** from top to bottom «Что происходит в кадре», «Фото» (optional), length, quality, the button with its price «Создать · ≈ 0,13 $». The model is chosen for the person: the one used last, otherwise the only ready one, otherwise the cheapest HappyWan; a small line shows it with «Сменить». Presets, number of takes, end frame, sound, references and the rest are under «Ещё настройки», which stays open once opened. Nothing is started or paid without the price dialog.

## Admin

- **Menu:** the four shortcuts, then the groups closed, each opens with a press; the group of the open page is open. What was opened is remembered on this computer.
- **Numbers:** the badge «Факт» stands once at the heading, not on every card. Filters are one line («7 дней · все страны») that opens on a press.
- **Ads:** first the state of Google ads in one card and one button «Подключить Google AdMob» with three short steps. The daily limit and the stop switch below. Networks, places, limits by country, consent and history behind «Подробнее».
