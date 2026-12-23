# Simple by default (2026-12-23)

The founder, after opening the studio and the panel for the first time: «Что-то студия для создания не очень понятен, и чтобы можно было импортировать сценарий с Word и так далее, остальные места тоже очень много текста и головняк». This page is the answer. It applies to every staff screen, and to viewer screens where they explain too much.

## Rules for every screen

1. **One screen, one next step.** The main button is visible without scrolling and says what happens. Everything a beginner does not need is behind one press («Ещё настройки», «Подробнее»), never deleted.
2. **Words beside icons.** No menu of bare icons on a screen of 840 px or more.
3. **No paragraph under a title.** An explanation lives behind a small «?» button next to the title (`components/ui/HelpTip.tsx`: a press opens the text in place, works by keyboard and touch, `aria-expanded`). A visible hint has at most 60 characters.
4. **Texts that protect money or data stay visible** at the moment of the decision: the price, «нельзя отменить», what a switch changes. Short, but never hidden.
5. **Nothing technical in sight:** slugs, licence names, BR numbers, gate codes such as «G1», «промпт-шаблон», versions. They go behind «Подробнее».
6. **One message at a time.** When something is missing, one line says what and one button fixes it.
7. **Typed work is not lost by one stray press.** A dialog with something typed in it asks «Закрыть без сохранения?» before Escape, a press beside it or «Отмена» closes it (`components/ui/useCloseQuestion.tsx`). An untouched dialog closes at once.
8. Plain Russian and plain English, both complete. No functionality is lost, no permission check, no confirmation of a payment.

## Studio

- **Menu:** «Мои сериалы», «Снять клип», «Очередь», «Модели и цены».
- **Home (`/studio`):** two large cards on top: «Снять сериал по сценарию» (Word, text file or paste) and «Снять один клип». Below: my projects as cards with a picture or letter, the title, «снято 3 из 16» and one button «Продолжить». The table with filters stays behind «Таблицей». Without a key of a paid seller and without a free model: one line «Чтобы снимать, подключите HappyWan» with its button.
- **The way of a series:** «1 Актёры → 2 Сценарий → 3 Съёмка» at the top of the series page, the board and the page «Актёры» (`features/studio/SeriesPath.tsx`). Three plain steps, each a link with its state («2 актёра», «Ждёт утверждения», «Снято 1 из 3»). Actors come first and never block: nobody has to make them before a script or a take. Links with `?script=1` open the script (board) or the import (a series without an episode).
- **Actors (`/studio/p/<series>/actors`):** cards with a face, one button «Новый актёр». Name, look («Возраст от 25 …»), photos of the face and of the full height. Only invented adults; the line about it stays visible.
- **A series from a script:** one dialog. File (.docx, .txt, .md) or pasted text → at once what was found («5 сцен · 16 шотов · 80 с») with the list of shots → title → «Создать сериал». It makes the project, episode 1 and the frozen script and opens the board. The words of a file never leave the browser before that press.
- **What a script may look like:** our own shots («ШОТ 07 · 5 с · …»), the scene cards of the skill `detalnyy-scenariy` («СЦЕНА 03 | 0:10–0:15 | 5 с» with «Действие:», «Реплика:», «Камера:» …), and an ordinary film script (headings with or without a number, a name in capitals on its own line and the speech below it). Text without written shots gets shots by rule, without AI: one paragraph of action with the line that follows it is one shot of 5 s, and its prompt is put together from the text. The card «Проверьте сценарий» on the board says that the program wrote these texts and that a press on a shot opens them. A line that may be speech («Кай: да») is named under «Проверьте эти места».
- **Board:** while the script is not approved, one card: «Проверьте сценарий» → «Утвердить и создать шоты». This one press approves the script (gate G1, by the person who presses) and makes the scenes and shots. When the author may not approve own work, an owner sees «Вы работаете один? Разрешите утверждать свою работу» with a button that changes the platform setting; everybody else sees whom to ask.
- **The next step on the board:** one line above the scenes: «Снять шот 1.1», or «Выбрать дубль: шот 1.1» when its takes are ready. While the series has no actors, «Сначала создать актёров» stands beside it. The line is gone when every shot has its take. With HappyWan alone shots are made one at a time, each in its own form with the price on the button, so the board has no «Снять сцену» and no «Снять 2 дубля» then; both are there with a free local model. A card without a picture shows what happens in the shot; it is red only while finished takes wait for a choice.
- **After a take was started** the panel of a shot shows «Дубли» with its progress. The first take of a shot is chosen with one press; only a change of the chosen take asks first.
- **Clip (`/studio/generate`) and the panel of a shot:** from top to bottom «Что происходит в кадре», «Актёры» (tap the people who play), «Фото» (optional), length, quality, the button with its price «Создать · ≈ 0,13 $». The model is chosen for the person: the one used last, otherwise the only ready one, otherwise the cheapest HappyWan; a small line shows it with «Сменить». Presets, number of takes, end frame, sound, references and the rest are under «Ещё настройки», which stays open once opened. Nothing is started or paid without the price dialog.
- **Actors in a clip:** their photos and the lines «Image 1 is …» join the take when it is priced, saved and started. The text field keeps only the person's words; what is added can be read under «Ещё настройки». A video that starts with a photo cannot have actors (the model refuses both), so the form changes the photo to a picture and says so. Only HappyWan films actors; the free model says that in one line.

## Admin

- **Menu:** the four shortcuts, then the groups closed, each opens with a press; the group of the open page is open. What was opened is remembered on this computer.
- **Numbers:** the badge «Факт» stands once at the heading, not on every card. Filters are one line («7 дней · все страны») that opens on a press. The exact dates and the city of the time stand behind the «?» of the title.
- **Connections:** one seller is enough, and only fal.ai has the main button «Ввести ключ» until a seller has a key.
- **Ads:** first the state of Google ads in one card and one button «Подключить Google AdMob» with three short steps. The daily limit and the stop switch below. Networks, places, limits by country, consent and history behind «Подробнее».
