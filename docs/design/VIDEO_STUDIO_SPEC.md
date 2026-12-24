# DASTOVIA Видеостудия: final spec (judged and merged)

Repository: `C:/project/dastovia-studio`, branch `feature/video-studio` (HEAD d52d532 + PR #2).

## 0. The verdict

All three scores are 1-10.

| Criterion | A. Generator-first | B. Series-first («Съёмочная доска») | C. Operator-first («Монтажный стол») |
|---|---|---|---|
| Convenience (Higgsfield/Syntx-level ease) | 9: one screen, three actions to the first take, a sandbox | 8: the composer is a side drawer that expands to the Higgsfield 2-column view | 7: powerful, but dense (tree, composer and takes on one screen, plus the batch dialog) |
| Fit for series production with locked characters | 6: series is a "collection attached to a shot", the board is secondary | 10: the 2-shots-per-5-second-scene rule, the cast chips with the G2 lock, the story strip, the gate chips | 9: the to-do filters, the stale handling, the overnight batch |
| Feasibility (current schema, contracts, one RTX 4070 8 GB) | 9: no schema change; the sandbox is just a project | 9: no schema change; the bound route set is realistic | 6: the critics need a Python port, the queue pause, the hardware chip (RAM/disk are not available from the backend), and a `GenerateShotRequest.kind` contract change |
| Honesty (no fake functionality; paid = awaiting configuration) | 9 | 9 (it hides tabs that are not built, per plan rule 6) | 8 (the morning report and the hardware chip are partly data we do not have) |
| Quality bar (cinematic, photoreal) | 8: lints and the safe-tears preset | 9: lints, the key-QC hint, the "Говорящий план" preset, one hero face per shot | 9: automatic critics (but deferred) |
| **Total (of 50)** | **41** | **45** | **39** |

**Winner: B (series-first) as the base.** Grafted onto it:
- **From A:**
  - the composer is ONE component, reused in a **Песочница** (sandbox) generator at `/studio/generate`, which is what the founder literally asked for ("как на хиксфилд");
  - the 3-pane Higgsfield layout (composer | stage | takes);
  - the Stage with 2-up compare;
  - the "Повторить настройки / Новый сид" quick actions;
  - the automatic second step of the spend flow for $0 jobs;
  - the GPU chip in the top strip;
  - the shared ModelCatalog used in 3 places (the Syntx idea).
- **From C:**
  - a standalone `/studio/queue` page with single-GPU honesty and bulk cancel;
  - the stale banner ("nothing regenerates automatically");
  - the board filters as a to-do list («Без ключа · Без дубля · Ошибки · Устарели»);
  - ETAs from measured timings;
  - the kill-switch label;
  - the batch-scope idea (deferred as «Ночная пачка»);
  - the brightness-drift check (deferred to P2).

## 1. Non-negotiable rules (these apply to every package)

1. **No paid generation.**
   - Paid models are seeded `isEnabled=false`. Their provider is `AWAITING_CONFIGURATION` and the platform budget is 0 (`authorizations.json` grants are `[]`, D-032).
   - The UI shows the models greyed out with their registry price and the reason «Ожидает настройки · нет разрешения владельца (D-032)».
   - There is no button anywhere that can start a paid job. The server refuses with `MODEL_NOT_ELIGIBLE` / `INTEGRATION_AWAITING_CONFIGURATION` / `BUDGET_NOT_SET`.
2. **Never fake.**
   - The `dev-mock` adapter runs only when `ENABLE_DEV_MOCK_PROVIDERS` is on; its results are `is_test`, carry a red «ТЕСТ» badge and cannot pass a gate.
   - These are shown disabled, each with its real reason:
     - prompt enhance: «Ожидает настройки: нет локальной LLM»;
     - breakDownScript: the same reason;
     - lip sync, TTS and finish: «Локальный раннер не подключён»;
     - premium: «Премиум-модели ожидают настройки».
   - No fake progress percent. No fake preset previews (presets show text only until our own loops exist).
3. **The free local path is the working path.**
   - Models: FLUX.2 klein 4B for keys, Wan 2.2 TI2V-5B + LongLive 4-step for takes.
   - Both run through the ComfyUI HTTP API at `COMFYUI_URL`. ComfyUI stays a separate process (GPL-3.0) and is never started from the web.
4. **API keys never reach the browser.** Takes are served only from the media origin or a signed `media` access-url, never from `COMFYUI_URL`. CSP is unchanged.
5. **Money and budget logic is server-side only.**
   - The two-step spend rule applies even at $0: call without `estimateToken` to get the price, then call with the token and a NEW Idempotency-Key.
   - For a $0 estimate the client fires step 2 automatically, without a dialog. For more than $0 a CostEstimate dialog is shown (never reachable in the MVP).
6. **Quality bar (cinematic and photoreal).**
   - The measured recipe is the default: 704×1280, 73 frames, 4 steps, cfg 1, shift 5, LoRA few-step 1.0 / cfg 0.5, VAEDecodeTiled 512, 24 fps.
   - The keyframe carries the identity.
   - Prompt lints and physics presets are built in; this fixes the founder's "milky tears" complaint.

## 2. Information architecture and navigation

### Studio sidebar (STUDIO_NAV)

| Order | Label (ru) | Route | Permission | MVP |
|---|---|---|---|---|
| 1 | Проекты | `/studio` (exists; extended with episode progress) | studio.project.read | yes |
| 2 | Генератор | `/studio/generate` (sandbox, or `?shot=` for shot context) | studio.generate | **yes, new** |
| 3 | Очередь | `/studio/queue` (existing nav item, set ready:true) | studio.generate \| ai.queue.manage | **yes** |
| 4 | Модели | `/studio/models` (read-only Syntx catalogue) | studio.generate \| ai.registry.read | **yes, new** |
| 5 | Персонажи | `/studio/characters` | — | P2, stays ready:false |
| 6 | Проверка дублей | `/studio/review` (phone) | — | P2 |
| 7 | Расходы | `/studio/costs` | — | P2, stays ready:false |

### Inside a project
- `/studio/p/[projectId]` is the «Сериал» page:
  - an episode grid with a progress bar (shots with a selected take / all shots);
  - buttons «Пустая серия» (createEpisodes) and «Сценарий» (a script textarea: saveScriptDraft → createScriptVersion → G1 decide).
- `/studio/p/[projectId]/episodes/[episodeId]` is the **«Съёмочная доска»**, the heart of the studio.
  - `?shot=<id>` opens the shot panel (deep-linkable).
  - A project sub-nav sits in the header: a Series › Episode switcher plus tabs. Only «Доска» exists in the MVP; tabs that are not built are hidden, never shown disabled.

### Admin
- `/admin/ai/models` is set to ready:true. It is the same ModelCatalog in admin mode: read-only plus provider check in the MVP (permission ai.registry.read).
- The other `/admin/ai/*` items stay ready:false.

### Shell
- Board and Generator use `StaffShell contained` (fixed height).
- Below 840 px they show EmptyState «Откройте на широком экране».
- Between 840 and 1199 px the left rail collapses to icons.

## 3. Shared components (one composer, learned once)

All live in `apps/web/src/features/video-studio/` and are used by both the Board shot panel and `/studio/generate`.

### 3.1 Composer (one column, top to bottom, nothing hidden in tabs)

1. **Режим** (segmented Tabs): «Видео» (VIDEO_GENERATION) | «Кадр» (IMAGE_GENERATION, the keyframe).
2. **Модель** (the ModelPicker card).
   - It shows the routed default plus badges: «Бесплатно · локально», «Закреплена», «9:16 · до 4 с».
   - Clicking it opens a side Sheet with the ModelCatalog, filtered by mode. Groups:
     - «Рекомендовано»;
     - «Локальные бесплатные»;
     - «Не установлены — нет файлов модели»;
     - «Платные — ожидают настройки» (price shown, disabled, reason taken from `ai.listModelOptions` `excluded[].reason`).
3. **В кадре** (shot context only). Cast chips from the scene's SceneCharacter rows.
   - A lock icon means the identity version is locked.
   - A red chip «Личность не закреплена (G2)» disables Generate.
   - In the MVP there is no character UI (W4-3). Shots without characters pass G2 trivially, and the identity is carried by the keyframe.
4. **Кадры** (frames).
   - The «Первый кадр» slot is FIRST_FRAME. The «+ конечный кадр» slot is LAST_FRAME; it is disabled with «Модель не умеет конечный кадр» when the model's capabilities lack it, which is the case for Wan 5B.
   - Slot menu:
     - «Загрузить» (Dropzone → media.uploads multipart);
     - «Из дублей-кадров» (pick an image take);
     - «Сгенерировать кадр» (switches the mode to Кадр with the same prompt; the chosen image comes back into the slot).
   - A visible 9:16 704×1280 crop overlay reads «Будет обрезано по центру до 9:16».
   - An empty slot in video mode means t2v, with the hint «Без кадра — только для мест и спин: лица придумаются».
   - Key-QC hint under the slot: «Проверьте ключ: слёзы, капли, искры — видео их повторит».
5. **Ссылки** (Кадр mode only; at most 3 refs for FLUX.2 klein). Manual image-asset chips. @-mentions are P2.
6. **Промпт.**
   - A multiline autosize Input with a counter.
   - Placeholder: «Действие → реакция других → одна камера. Внешность уже в ключе.»
   - The suffix «Cinematic film scene, realistic physics, natural motion.» is always shown and editable.
   - Lint chips appear below; they are warnings, never blocks (§3.4).
   - The negative prompt field is hidden for cfg-1 models, with the note «При cfg 1 негатив не работает — пишите, что должно быть».
   - «Улучшить» is disabled with its awaiting-configuration reason.
7. **Пресеты.** Chip rows, at most one choice per row:
   - Камера: Статика, Медленный наезд, Отъезд, Ручная камера, Панорама, Облёт, Кран вверх.
   - Свет: Ночной неон, Золотой час, Дождливая ночь, Нуар.
   - Оптика: 35 мм, 85 мм портрет, Малая ГРИП.
   - Физика: «Слёзы-вода», «Без частиц», «Спокойные волосы», «Говорящий план».
   - A preset appends its English fragment at the end of the prompt between invisible markers `⟦cam⟧…⟦/cam⟧`. The text stays visible and editable. Changing the camera chip replaces only that fragment.
   - The camera preset also sets `Shot.cameraMovement` (its ru label).
   - «Говорящий план» sets the length to 97 frames and shows the hint «Первый кадр — губы сомкнуты, лицо 280–320 px».
8. **Параметры.**
   - «Длительность»: RadioCards 73 кадра · 3 с (default) / 81 · 3,4 с / 97 · 4 с (говорящий).
     - These map to `settings.durationSec` 3.04 / 3.38 / 4.04 at fps 24; the adapter rounds to 4k+1.
     - Above 81 frames: warning «после ~80 кадра появляются чужие лица».
     - 121 frames is not offered.
   - «Дублей»: 1-4 (default 2).
   - «Размер»: 704×1280 (финал) | 480×832 «черновик».
   - Collapsed «Дополнительно»: seed (empty = auto), read-only recipe values (4 шага · cfg 1 · shift 5 · LoRA 1.0/0.5).
9. **Generate button** (sticky footer, primary lg; Ctrl+Enter).
   - Label: «Снять {n} дубля · бесплатно · ~{eta}».
   - The ETA comes from the estimate response, which uses seeded timings: ~100 s per 73-frame take, ~207 s per 97-frame take, 15-35 s per key. It adds «+ очередь ~N мин» when jobs are ahead. With no data the ETA reads «время неизвестно».
   - Disabled states, each with its reason:
     - «ComfyUI не запущен — запустите локальный сервер»;
     - «Платная модель · нет разрешения владельца»;
     - «Сначала закрепите личность: {name} (G2)»;
     - «Генерация отключена владельцем» (kill switch `ai_generation`);
     - «Лимит задач на сегодня исчерпан».
   - Autosave in shot context: setShotPrompt + updateShot every 10 s and on Generate; the composer shows «Сохранено 12:41».

### 3.2 Stage (centre, the Higgsfield results view)
- StudioPreview is a plain `<video>` (9:16, loop) fed by the signed access-url. It plays with sound; the sound button lies on the picture and the choice is remembered. Controls: frame step ← →, scrub Slider, 0.5x/1x (not on a phone).
- While the newest take is being made it stands here with «Снимаем… 0:18» and no yellow button, and plays here when it is ready.
- «Сравнить» opens a 2-up view with synced playback. 4-up is P2.
- Metadata line: `model key@version · сид 2 · 73 кадра · 704×1280 · 1:38` plus a disclosure «Промпт этого дубля».
- A «Модель изменилась после этого дубля» badge appears when the take's model key differs from the current routing.
- Usable-window marks: the first 8 and the last 8 frames are shaded «обрезать», with the hint «Берите 1,5–2,5 с из дубля».
- Take action bar:
  - «★ Выбрать этот дубль» (shot context; selectTake; a confirm explains that it voids the G4 approval);
  - «Повторить настройки»;
  - «Новый сид»;
  - «Тот же сид, новый промпт»;
  - «Сделать первым кадром шота» (image takes; setShotPrompt FIRST_FRAME);
  - «Брак…» (ReasonDialog with tags: Слёзы/жидкость как пятно, Частицы/снег, Чужие руки/люди в кадре, Лицо поплыло, Новый человек, Кадр темнеет, Мультяшные волосы, Слабое движение, Другое) and a field «Своими словами»; a comment alone is enough. In the MVP the reason is kept in sessionStorage, because `ai.rateResult` is U-10.
  - «Переснять» is the yellow button above the picture of a rejected take. It maps the tags to positive `instruction` text and adds his own words («Most important in this new take: …»); the form and the price dialog show both in his language. Example: tears → "Her cheeks stay clean and dry; clear tears only brim on the lower lids."
  - «В липсинк» is disabled: «Локальный раннер не подключён».
  - «Прикрепить к шоту…» (sandbox only) is P2 and hidden in the MVP.

### 3.3 Takes column (right) and JobStatus states
- Header «Дубли шота 1.2 · 5» or «Песочница · 23». Filters: Все / Видео / Кадры / Выбранный / Брак.
- 2-column grid of 9:16 thumbs; hovering plays the loop. Each card shows a take number, the model short name, the seed, «★ Основной», «ТЕСТ», and the reject tag.
- GenerationJobStatus mapped to card states:

| Status | Card |
|---|---|
| QUEUED | «В очереди · позиция {n}» + «Отменить» (ai.cancelJob) |
| SUBMITTING / RUNNING | Stage text from job and attempt data: «Ждёт GPU» (attempt error PROVIDER_CAPACITY / lock), «Генерация…», «Импорт и проверка файла». Elapsed vs ETA «1:12 из ~1:40». No percent unless the server sends `progress`. |
| SUCCEEDED | Thumbnail. Toast «Дубль готов» with «Показать». Document title «(1) Готово». |
| FAILED_NEEDS_REVIEW | Red card with the mapped message («Не хватило видеопамяти», «Ошибка графа ComfyUI: …», «ComfyUI недоступен») + «Повторить» (ai.retryJob) |
| UNKNOWN_NEEDS_RECONCILE | Amber card «Статус неизвестен — сверяем с ComfyUI, повторно не отправляем». **No retry button.** |
| PENDING_APPROVAL / BLOCKED_BUDGET | «Нужен бюджет или одобрение» (never for $0 jobs) |
| REJECTED_SAFETY | «Промпт отклонён проверкой: {rule}» |
| CANCELLED | Greyed out |

- Polling: TanStack `refetchInterval` 3 s while any visible job is unfinished, otherwise 0. No SSE (U-10).

### 3.4 Prompt lint
A pure shared module, `packages/contracts/src/video-studio.ts`, used by the web client and the adapter's `problems()`.

| Rule id | Detects | ru message | Fix action |
|---|---|---|---|
| `negation` | never / no longer / никогда / "без" + noun in the positive prompt | «Отрицание вызывает обратное — опишите, что должно быть» | — |
| `tears-cheek` | tear(s)/teardrop running/streaming/streaking/rolling down (the) cheek(s); слёзы текут/катятся по щекам | «Слёзы станут белыми полосами» | «Слёзы-вода» |
| `particles-closeup` | glitter/dust/sparkles/sparks/snow/particles while framing is close-up or talking | «Частицы превращаются в хлопья и мешают липсинку» | «Без частиц» |
| `shatter` | shatter/explode into shards | «Разлом выглядит как фейерверк — переставьте сцену» | — |
| `negative-cfg1` | a negative prompt with cfg 1 | «Негатив не работает при cfg 1» | — |
| `t2v-face` | video mode, no first frame, a person word present | «Без первого кадра лицо будет другим» | — |
| `appearance-in-video` | hair/eyes colour/dress words in a video prompt | «Внешность берётся из ключа» | — |
| `frames-long` | frames > 81 | «После ~80 кадра появляются чужие лица» | — |

Errors (server rejects with INVALID_INPUT): width or height not a multiple of 32; frames not 4k+1, or more than 121; more than 3 refs.

## 4. Screen: «Съёмочная доска» (episode board)

```
┌ Header: Сериал › Эпизод 1 ▾ | [Доска] | [● Очередь 2] [GPU: свободен] [Бесплатно · локально] ┐
├ Stepper: Сценарий(G1) · Сцены · Ключи 6/12 · Дубли 4/12 · Выбрано 3/12 · Липсинк — · Монтаж — · QC — · Публикация —   (future steps "скоро") │
├──────────────┬────────────────────────────────────────────┬─────────────────────────────────────┤
│ LEFT 260px   │ CENTRE: scene rows                          │ RIGHT: Шот-панель (Sheet side 520px,│
│ Фильтр:      │ Сцена 1 · 5,0 с из 5,0 · Крыша ночью        │ «Развернуть» = full-width           │
│ Все/Без ключа│ [1.1 card][1.2 card][+ шот]                 │ Higgsfield 3-pane: Composer|Stage|  │
│ /Без дубля/  │ Сцена 2 · 2,5 с ⚠ нет выбранного дубля       │ Takes)                              │
│ Ошибки/Устар.│ …   [+ Сцена]                               │ Tabs: Съёмка · Дубли(n) · Детали    │
├──────────────┴────────────────────────────────────────────┴─────────────────────────────────────┤
│ STORYBOARD STRIP: selected take | key | red gap per shot in order · 1:42 / план 2:00 · ▶ Смотреть подряд │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Shot card** (about 140 px wide, 9:16)
- Thumbnail priority: the selected take (plays on hover), then the newest take, then the keyframe, then the words of the shot, then «Опишите, что происходит».
- Header: `1.2 · 2,5 с · camera chip`.
- A ⚠ badge appears when the prompt has lint warnings.
- Status chip: Черновик / Готов к съёмке / В очереди №n / Съёмка 1:12 из ~1:40 / Дублей: n / Выбран дубль n / Одобрен ✓ / Устарел / Ошибка / Статус неизвестен / Платная модель · нет разрешения.
- A red outline means no selected take.
- Enter opens the shot; arrow keys move between cards. A "⋯" menu holds «Снять 2 дубля», «Дублировать шот», «Удалить».
- No reorder in the MVP (setShotOrder is U-11).

**Scene row**
- Number · the summed trimmed duration against 5,0 с (warns below 4 or above 6) · location text.
- «Снять сцену» calls generateScene. A confirm first: «{n} шотов × 2 дубля · бесплатно · ≈ {eta}».
- «Изменить сцену» calls updateScene.
- When the scene is stale: the banner «Сцена изменилась — дубли устарели» with «Оставить» (keepStaleScene) or «Переснять». Nothing regenerates automatically.

**Board header actions**
- «Авто-шоты (2 на сцену)» creates 2 shots of durationMs 2500 for each scene that has none, with default settings `{aspectRatio:'9:16', resolution:'704x1280', durationSec:3.04, fps:24}`.
- «Снять все шоты без дублей» is P2 (generateEpisodeShots); hidden in the MVP.
- «+ Сцена» opens a dialog: title, description, location text.

**States**
- Empty episode: «Сцен пока нет» + «Добавить сцену».
- No approved script version: Banner «Сначала утвердите сценарий (G1)» with a link to the project page.
- ComfyUI down: warning Banner «Локальная GPU не подключена: запустите ComfyUI (COMFYUI_URL)».
- GPU lock held by someone else: info Banner «GPU занята: {owner}. Задания ждут в очереди».
- Loading: skeleton cards. Error: ErrorState with retry (GET only).

**Детали tab**
- Description, framing and duration (updateShot); the references list; the job history.
- Gate chips G1-G5.
- G4: «Одобрить дубль» / «Вернуть» through studio.decideGate (permission studio.gate.decide). A model never approves.

**Strip**: «Смотреть подряд» is a client-side playlist of the selected mp4s, trimmed to the usable window by `currentTime`. It is not a render.

## 5. Screen: «Генератор» `/studio/generate` (sandbox)
- Uses the same three panes as the expanded shot panel.
- Top strip: the context switcher [Песочница ▾] / [Сериал › Эп › Шот] · the GPU chip · the queue button with a badge.
- **Sandbox context**: a lazily created ProductionProject «Песочница — {displayName}» with `publishable=false`, one per user.
  - Endpoint: the web calls `studio.listProjects?kind=sandbox`. If the filter is not in the contract, it calls `studio.createProject` with a reserved slug `sandbox-{userId}` and finds it again by slug.
  - Jobs go through `ai.createJobs` with `target:{projectId}`.
  - Sandbox results can never pass a publication gate.
- **Shot context** (`?shot=`): the composer is pre-filled from the shot and Generate calls `studio.generateShot`, exactly as in the board panel.
- «Прикрепить к шоту» is P2 and hidden.

## 6. Screen: «Очередь» `/studio/queue` (plus a drawer from the header button)
- Top card: «Сейчас на GPU»: the job, its context link, its stage, elapsed vs ETA.
  - Line: «Один GPU: задачи выполняются по одной. Всего ≈ {min} мин».
  - The GPU lock owner is shown if a foreign owner holds it.
- DataTable (compact): position · context (Песочница or Сериал › Эп › Шот) · model · takes · JobStatus with «Попытка n из m» · ETA · author · actions (Отменить / Повторить).
  - Filters: Активные / Готовые / Ошибки / Требуют проверки.
  - Bulk cancel.
- Data: `ai.listJobs` (own jobs; ai.queue.manage sees everyone's). Admins also get `ai.getQueue`.
- Pause and resume (`ai.setQueueState`) are P2.

## 7. Screen: «Модели» (Syntx view): `/studio/models` (read) and `/admin/ai/models` (admin)
- Task tabs: Видео · Картинки · Липсинк · Голос · Текст · Музыка. Search, plus filters «Доступна сейчас / Платные / Не установлены».
- Model card:
  - name and `key@version`;
  - status badge:
    - «Работает · локально · 0 $» (green);
    - «Нет файлов модели» (grey);
    - «Платно · ожидает настройки» (with price, e.g. «$0.05/с»);
    - «Нет адаптера» (Seedance, Kling, Veo, LTX, PixVerse);
    - «Отклонена» (collapsed);
  - the pinned flag; modes (t2v/i2v/ref/lip sync); max frames and fps; VRAM need and «помещается на этой машине: да/нет»; licence and «коммерческое использование: да/нет/проверить» with its verification date;
  - measured speed (from `capabilities.timings`, e.g. «≈34 с сэмплинг + 67 с декод на 73 кадра»).
- «Рекомендовано для задачи» strip from `ai.listRouting`.
- Provider strip (admin, and the studio read view if permitted):
  - ComfyUI «Подключено · 127.0.0.1:8188 · VRAM 4,1/8 ГБ», or «Ожидает настройки: задайте COMFYUI_URL»;
  - «Проверить подключение» runs `ai.testProvider` and lists missing model files;
  - paid providers show «Ключ не задан».
- No enable toggles and no key UI in the MVP. Keys are P2, owner only, masked.

## 8. End-to-end flow (free, local)
1. «Новый проект» (createProject) → «Эпизод» (createEpisodes) → «Сценарий» (saveScriptDraft → createScriptVersion → decideGate G1 «Утвердить сценарий»).
2. On the board: «+ Сцена» (createScene, which needs the scriptVersionId of the approved version) → «Авто-шоты» (createShot ×2).
3. Open shot 1.1, choose Кадр mode, prompt the character block + action + the «Слёзы-вода» preset if needed, then «Сгенерировать 3 кадра».
   - This calls `ai.createJobs` {taskType IMAGE_GENERATION, target {projectId, episodeId, sceneId, shotId}, settings {resolution '1088x1920'… the episode size, count 3}}.
   - Then «Сделать первым кадром шота» → setShotPrompt with references [{assetId, kind FIRST_FRAME}].
4. Video mode: prompt + «Медленный наезд» → «Снять 2 дубля · бесплатно · ~3–4 мин».
   - This calls `studio.generateShot` {takes:2} without a token, receives the estimate ($0), then calls it again with the estimateToken and a new key.
5. Worker: ai.dispatch → comfyui.submit (GPU lock, upload start image, POST /prompt) → ai.poll → ai.import (importGenerated → GenerationResult + $0 cost line + `ai.job.finished` outbox event; delete the ComfyUI output).
6. Takes appear. Compare, then «★ Выбрать» (selectTake) → G4 «Одобрить дубль» (decideGate).
7. The strip «Смотреть подряд» checks rhythm. Lip sync, cut, QC and publication are P2/P3 and shown on the Stepper as «скоро».

## 9. Backend

### 9.1 Modules (new folders; disjoint ownership)
- `apps/backend/src/modules/ai/`: AiModule, layer 3 (already in module-layers.json). It cannot import studio-core (layer 4), so **gate checks run in the studio shots module before calling the gateway**.
- `apps/backend/src/modules/ai/adapters/comfyui/`: the ComfyUI adapter (a separate package in the same module tree; the module registers it through the `AI_ADAPTERS` multi-provider token).
- `apps/backend/src/modules/studio/story/`: StudioStoryModule (W4-2 subset).
- `apps/backend/src/modules/studio/shots/`: StudioShotsModule (W4-4 slice).

### 9.2 Adapter interface
Fixed here so packages can build in parallel. File `modules/ai/adapters/adapter.types.ts`, owned by WP-1. The file is the truth; since D-045 it also has:
- on the adapter: `runsModel(modelKey)`, `configured(modelKey)`, `cancel()` that can answer whether it was in time, an optional `findByJob`;
- on the input: `cloud` (`CloudVideoAsk`: resolution, whole seconds, ratio, sound, region) and `endImage`;
- on `ProviderError`: `mayBeCharged` (the seller may bill the failure) and `userText` (the text for the screen);
- the interfaces `PaidSeller` (`priceRegion`, `sizeOf`) and `AiAdapterOutputReader` (`readOutput`), and `ForeignHostError`.

```ts
export interface AiAdapter {
  key: string;                        // 'comfyui' | 'dev-mock'
  taskTypes: AiTaskType[];
  idempotentSubmit: boolean;          // comfyui: false
  configured(): Promise<{ ok: true } | { ok: false; reason: string }>; // 'set COMFYUI_URL' | 'awaiting files: …'
  test(): Promise<ProviderTestResult>; // {ok, latencyMs, details: {devices?, vramFreeMb?, vramTotalMb?, missingFiles: string[], lockOwner: string|null}}
  estimate(input: AdapterJobInput): { costMicrosUsd: 0n; etaSec: number | null; warnings: LintFinding[]; errors: LintFinding[] };
  submit(input: AdapterJobInput, ctx: { attemptKey: string; jobId: string }): Promise<SubmitResult>;
  poll(providerRequestId: string): Promise<PollResult>;
  cancel(providerRequestId: string): Promise<void>;
  findByJob(jobId: string): Promise<{ providerRequestId: string } | null>; // reconcile, never resubmit
  cleanup?(outputs: ProviderFile[]): Promise<void>;
}
type SubmitResult = { kind: 'ACCEPTED'; providerRequestId: string; pollAfterMs: number };
class ProviderError { code: 'INVALID_INPUT'|'TRANSIENT'|'UNKNOWN_STATE'|'PROVIDER_CAPACITY'|'CONTENT_REJECTED'|'AUTH'; mayHaveBeenAccepted: boolean; retryAfterMs?: number; message: string }
type PollResult = { state: 'RUNNING'; progress: { stage: string; step?: number; steps?: number } | null }
  | { state: 'DONE'; files: ProviderFile[]; meta: Record<string, unknown> }
  | { state: 'FAILED'; error: ProviderError } | { state: 'NOT_FOUND' };
type ProviderFile = { url: string; kind: 'VIDEO'|'IMAGE'; seed: number|null; width: number; height: number; durationMs: number|null; fileName: string };
type AdapterJobInput = { taskType: AiTaskType; modelKey: string; recipe: ModelRecipe; prompt: string; negativePrompt: string|null;
  startImage: {assetId: string; bytes: () => Promise<Buffer>; sha256: string} | null; refs: same[]; width: number; height: number; frames: number|null; seed: number; steps?: number };
```

The gateway turns `settings.count = N` into N attempts' worth of graphs. MVP rule: **one GenerationJob per take**, seeds `base+i`, created in one transaction under one request idempotency key with the derived per-job keys `${requestKey}:${i}`. This keeps the CHECK `provider idempotency key = jobId:attemptNo` intact.

### 9.3 Seed
`apps/backend/prisma/seed/ai-registry.ts` exports `seedAiRegistry(prisma)`. It is idempotent (upsert by key) and reads `production/models/registry.json` (path resolved from the repository root).
- Providers:
  - `local-oss` uses adapterKey `comfyui`. Its status is ACTIVE when `COMFYUI_URL` is set at seed time, otherwise AWAITING_CONFIGURATION. The runtime `configured()` is the truth.
  - alibaba, bytedance, kling, google, pixverse, lightricks, anthropic: AWAITING_CONFIGURATION, adapterKey = the provider key. Only `alibaba` and `fal-ai` (new since D-045) have an adapter in this build; the others stay «нет адаптера».
- Models:
  - pinned local video and image models: `isEnabled=true`, maxConcurrency 1, wallTimeoutSec 1800 (video) / 300 (image), commercialUseAllowed=true with a verification date (Apache-2.0);
  - LatentSync: commercialUseAllowed=null («проверить»);
  - candidates or models without files: `isEnabled=false` with reason «нет файлов модели»;
  - paid models: `isEnabled=false`, except HappyWan, which the seed switches on once (D-045). If the owner switches it off later, it stays off;
  - rejected keys are skipped;
  - `capabilities` JSON holds modes, maxFrames, fps, vramGb, fitsThisMachine, licence, timings, recipe {steps, cfg, shift, loras, files[{name, sha256?}]}.
- Prices:
  - **explicit $0 AiModelPrice rows** for the local models;
  - registry list prices for paid models (unit per second, per image or per 1M tokens);
  - HappyWan: one row per region and resolution with a start and an end, from its `studio` block (9.10).
- AiConfiguration: VIDEO_GENERATION → wan 5B, IMAGE_GENERATION → flux2 klein. (2026-12-23: the 5B weights are deleted, D-038. The seed switches the model off and sets no VIDEO_GENERATION default.)
- Budgets: none are created by the seed. The gateway lazily creates a per-user and per-project AiBudget with limit 0 and maxJobs from `ai.quota.user_daily_jobs`.

### 9.4 Services (modules/ai)
- **AiRegistryService.candidates(taskType, {projectId, publishable, modelId?})** returns `{eligible[], excluded[{modelId, reason}]}`. Reasons, in order:
  - «модель выключена»;
  - «провайдер ожидает настройки»;
  - «нет адаптера»;
  - «нет разрешения владельца (D-032)» (price > 0; HappyWan has the grant D-045, see 9.10);
  - «платная модель: запускает только владелец (D-045)»;
  - «нет цены» (a null price is never zero);
  - «коммерческое использование не подтверждено» (publishable project, BR-1337);
  - «нет файлов модели» (from cached adapter `configured()`).
- **AiGatewayService**
  - `estimate(actor, cmd)` checks kill switch, quota, eligibility, lint and safety. It returns {costMicrosUsd, etaSec (seeded timings × takes + queue ahead), warnings, errors, estimateToken}.
  - The token is an HMAC (key derived with HMAC-SHA256(CREDENTIALS_MASTER_KEY, 'ai-estimate-token:v1')) over the canonical body hash + actor id + expiry 10 min. For a paid take it also holds a fingerprint of the prices, and it ends no later than the price does.
  - `submit(tx, actor, cmd)` creates GenerationJob rows QUEUED (or PENDING_APPROVAL if cost > threshold, BLOCKED_BUDGET if over budget), reserves on AiBudget with a conditional UPDATE in scope_key order, and enqueues `ai.dispatch` through the outbox in the same tx.
  - Also `cancel` and `retry`. Error codes as in the contract.
- **PromptSafetyService.check(prompt)**: a rule list (real-name blocklist file, minors terms) → PROMPT_BLOCKED or REJECTED_SAFETY. Output safety stays PENDING.

### 9.5 Jobs (handlers for queues that already exist on worker-ai)
- `ai.dispatch {generationJobId}`:
  1. lock the job FOR UPDATE SKIP LOCKED;
  2. take the model slot (pg advisory lock on modelId; maxConcurrency 1);
  3. insert attempt n (key `jobId:n`);
  4. commit;
  5. call `adapter.submit` outside the tx;
  6. store `providerRequestId`, then enqueue `ai.poll`.
  - PROVIDER_CAPACITY (GPU lock busy) re-enqueues with retryAfter and does not consume an attempt.
  - UNKNOWN_STATE sets the job UNKNOWN_NEEDS_RECONCILE.
- `ai.poll {attemptId, poll}`: RUNNING re-enqueues with backoff (5 s up to 30 s) and enforces wallTimeoutSec; DONE enqueues `ai.import`; FAILED maps to FAILED_NEEDS_REVIEW, or retries if TRANSIENT and attempts remain.
- `ai.import {attemptId}`: for each file, `MediaAssetsService.importGenerated({url, allowedHosts:[host(COMFYUI_URL)], kind, projectId, isTest})`, then GenerationResult {assetId, seed, width, height, durationMs, contentHash, meta{graphHash, modelKeys, loras, steps, cfg, shift, frames, promptVersion}}, a $0 cost line, settle the reservation, set SUCCEEDED, update the circuit, write the outbox event `ai.job.finished`, then `adapter.cleanup` and POST /free.
- `ai.reconcile`: `adapter.findByJob(jobId)` and resume polling if found; otherwise FAILED_NEEDS_REVIEW «не найдено в ComfyUI». It never resubmits.
- `ai.sweep` (cron */5): attempts with no poll for 10 minutes go to reconcile; expired reservations are released.

### 9.6 ComfyUI adapter (`modules/ai/adapters/comfyui/`)
- `graphs.ts` holds pure builders ported from vyora-lab comfy_client / wan_fast:
  - `buildKlein({prompt, refs, w, h, seed, steps=4})`;
  - `buildWan5b({prompt, startImage|null, w=704, h=1280, frames=73, seed, steps=4, cfg=1, shift=5, loraFew=1, loraCfg=0.5, tile=512})` ending in CreateVideo(fps 24) → SaveVideo(mp4, h264).
  - Each returns `{graph, modelFiles, graphHash}`.
- `problems.ts` re-exports the lint from contracts plus the size/frame/ref errors.
- `http.ts`: fetch with long tolerant timeouts (240 s per status call).
- Inputs are uploaded with `POST /upload/image` (type=input, overwrite=false) as `dst_<assetId>_<sha8>.png`.
- `submit` sends `POST /prompt {prompt, client_id: attemptKey, extra_data:{dastovia_job: jobId}}`. Error mapping:
  - node_errors → INVALID_INPUT (`mayHaveBeenAccepted` false);
  - ECONNREFUSED → TRANSIENT (false);
  - timeout after send → UNKNOWN_STATE (true).
- `poll` reads `/history/{id}`, then `/queue`. An execution_error containing OOM / "out of memory" maps to PROVIDER_CAPACITY.
- `cancel`: `/queue {delete}` when pending, `/interrupt` when running.
- `findByJob` scans /queue and /history for `extra_data.dastovia_job`.
- `test` calls `/system_stats` and `/object_info/UNETLoader` (+ CLIPLoader, VAELoader, LoraLoaderModelOnly) and reports missing files.
- `gpu-lock.ts`:
  - when the host is 127.0.0.1/localhost and `COMFYUI_GPU_LOCK_PATH` is set (default unset; dev sets `C:/project/vyora-lab/GPU_LOCK.txt`), take the lock with the owner format `dastovia-backend pid host lock=<uuid>` using exclusive create;
  - a foreign owner → PROVIDER_CAPACITY «GPU занята: {owner}»;
  - never steal or delete a foreign lock;
  - release once the prompt has left the queue.
- ETA defaults (seconds) live in the registry `capabilities.timings`: klein 7/13/19/32 by ref count; wan 73f 100, 81f 140, 97f 207, 480×832 73f 50.

### 9.7 Routes bound in this build (all exist in contracts and are not UNBOUND)
- **ai** (`modules/ai/ai.controller.ts`, `ai-admin.controller.ts`):
  - user: `ai.listModelOptions`, `ai.createEstimate`, `ai.createJobs`, `ai.listJobs`, `ai.getJob`, `ai.cancelJob` (audited), `ai.retryJob`;
  - admin read: `ai.listProviders`, `ai.getProvider`, `ai.listModels`, `ai.getModel`, `ai.listModelPrices`, `ai.listRouting`, `ai.listAdapters`, `ai.testProvider`, `ai.getQueue`, `ai.listBudgets`;
  - owner: `ai.setBudget` (the limits per day and month, D-045).
- **studio story** (`modules/studio/story/`): `studio.createProject`, `studio.listProjects` (only if not already bound; check the publication controller), `studio.getProject`, `studio.createEpisodes`, `studio.listEpisodes`, `studio.getScript`, `studio.saveScriptDraft`, `studio.createScriptVersion`, `studio.listScenes`, `studio.createScene`, `studio.getScene`, `studio.updateScene`, `studio.deleteScene`, `studio.keepStaleScene`, `studio.decideGate` (G1 and G4 only in the MVP; others → GATE_NOT_PASSED «не поддерживается в этой сборке»), `studio.getPipeline`.
- **studio shots** (`modules/studio/shots/`): `studio.listShots`, `studio.createShot`, `studio.getShot`, `studio.updateShot`, `studio.deleteShot`, `studio.setShotPrompt`, `studio.generateShot`, `studio.listTakes`, `studio.selectTake`, `studio.generateScene`.
- Every studio route resolves its project with `ProjectsService.requireProject(actor, projectId, perm)`; another user's project returns 404.
- Idempotent routes declare `@Route(route, 'header')`.
- `generateShot` checks G1 (approved script version) and G2 (every SceneCharacter with a locked identityVersionId; none → pass) through `GatesService`, then builds the command (VIDEO_GENERATION, subject ids, prompt + settings + FIRST_FRAME/LAST_FRAME refs, qualityStage DRAFT, `forPublication = project.publishable`) and calls `AiGatewayService.submit(tx, …)`. It sets Shot.status GENERATING and activeJob.
- `selectTake`, in one tx: Shot.selectedResultId + status SELECTED + GenerationResult.isSelected (unset the others) + `GatesService.artifactChanged` (voids G4, marks the cut stale) + `AuditService.record`.
- `ai.job.finished` consumer in the shots module: updates Shot.status GENERATED/FAILED.

### 9.8 Tables
All exist; **no schema or migration change in the MVP**.

### 9.9 Deferred contract and schema change requests (P2, integrator)
1. Unbind U-10 `ai.rateResult` (reject reasons persisted).
2. Unbind U-11 `studio.setShotOrder` and `studio.previewShotPrompt`.
3. Unbind U-10 `ai.streamJob` / `streamJobs`, plus an optional `progress{stage,step,steps}` on the job summary (the adapter reads ComfyUI /ws).
4. New `studio.attachResultToShot` / `studio.uploadTake`, using a $0 "manual" provider job and attempt (no schema change).
5. Presets as PromptTemplate rows.
6. `quality.critic` queue for the critics (brightness drift, SFace, milky-streak detector through a lab-runner shim).

### 9.10 HappyWan, the paid cloud model (D-045, 2026-12-23)
One model, two sellers. The person picks the seller by picking the row in the model list; fal.ai stands first.

| | fal.ai | Alibaba Cloud Model Studio |
|---|---|---|
| Registry key | `fal-ai.happywan@2026-12-07` | `alibaba.happywan@2026-12-07`, `alibaba.happywan@prime-2026-12-07` |
| Integration (admin, A32) | `fal-ai`: `apiKey` | `alibaba-model-studio`: `region`, `workspaceId`, `apiKey` |
| Address | `https://queue.fal.run/alibaba/happy-wan/…` | `https://{workspaceId}.{region}.maas.aliyuncs.com/api/v1/…`, regions `ap-southeast-1`, `ap-northeast-1`, `eu-central-1` |
| Price, USD per second of output at 480p / 720p / 1080p | 0.025 / 0.05 / 0.10 until 2027-01-14 00:00 UTC, then 0.05 / 0.10 / 0.20, before tax | Singapore 0.05 / 0.10 / 0.20; Tokyo and Frankfurt 0.041256 / 0.082513 / 0.165025; Prime 0.068 / 0.14 / 0.28 and 0.0636 / 0.127199 / 0.254399. Plus 12 % VAT |
| Failed takes | Code 500 and above: free. Code 422: may be billed, so booked in full | Free |
| Result files | `v3b.fal.media`, `v3.fal.media`, `fal.media` | the documented `dashscope-result*` buckets, and the same name in the region of the account |

- **Code:** `modules/ai/adapters/happywan/`. `happywan.adapter.ts` holds what is the same, `fal.adapter.ts` and `alibaba.adapter.ts` speak the two protocols, `seller-http.ts` makes the calls through `SafeHttpClient`, `pictures.ts` turns input pictures into small data URIs (our site is not on the internet).
- **What can be asked for** (`happyWanProblems()` in the contracts): 2 to 45 whole seconds; 480p, 720p or 1080p; 9:16, 16:9, 1:1 or 3:4; 24 fps; sound on or off (`nativeAudio`); text only, a first frame, a first and a last frame, or up to 30 reference pictures (the model would take 50, a job of our API carries 30). A last frame alone is refused, because no seller documents it. Frames and reference pictures cannot be mixed. A picture needs 240 pixels on its short side and a ratio of at most 8:1; one that has not is refused before anything is sent, because fal.ai may bill a refusal. A side above 8000 pixels (the limit of Alibaba) is no reason to refuse: `pictures.ts` makes the picture smaller, never below 240 pixels on the short side. No seed and no negative prompt. Nothing is rounded or replaced: a shot with the size of the local model gets an error that says what to choose.
- **Prices** are rows of `ai_model_prices` with `conditions {region, resolution}`, `effective_from` and `effective_to`, written by the seed from the `studio` block of the registry, with the source address and the date of the check. `ai-prices.ts` counts whole micro-dollars and rounds the total up. No price for the region and resolution: the take is blocked.
- **Order of a paid take:**
  1. `estimate`: the exact price with tax, the seller, the end of the price, both limits. Blocked for everybody but the owner, without a key, without a limit, over a limit, or above the `costCapMicrosUsd` that the caller gave for this action.
  2. `submit` with the signed token: the price is counted again and must be the same (GONE otherwise). In one transaction: the price and one second to spare are reserved on `PLATFORM_DAILY` and `PLATFORM_MONTHLY` (conditional UPDATE, so two requests cannot both take the last money), the job is created with its price, and the audit log gets `ai.paid_job.start`. The spare second (`METER_MARGIN_MS`) is there because the seller bills the seconds of the finished file: 5.04 for a take of 5.
     A confirmation starts one paid action. Its hash is stored in `staff_operations` in the same transaction; a second use with another idempotency key gets GONE. A repeat with the same key gets the first answer, also for a manual retry (`ai.retryJob`), whatever became of the take since.
  3. `ai.dispatch` looks once more: generation is switched on, the confirmation is younger than 2 hours, the price is still in force, the reservation is there, and the owner has not lowered a limit below what is spent and reserved (`LIMIT_LOWERED`). It then prepares the pictures and looks again directly before the request, also for a cancellation (`beforeSend`). Then it sends the take once.
  4. `ai.poll` asks every 5 to 30 seconds for up to 24 hours; `ai.import` fetches the file at once and tries again for 23 hours when the line breaks or this computer has no memory or disk space for the checks: after 30 seconds, 1, 2, 4 and then every 5 minutes. The take says what it waits for. The signed address is never stored.
  5. The seconds the seller reports replace the reservation (cost line `METERED`), and the rest goes back. A take that costs more than was held for it is logged, and its card names both amounts.
- **Failures:**

| What happened | Sent again by itself | Money |
|---|---|---|
| Wrong key, no credit, refused settings, no connection | No | Given back |
| The seller is busy (429) | Yes, it was not accepted | Stays reserved |
| Refused content | No | Alibaba: given back. fal.ai (422): booked in full |
| No answer after sending | Never | Booked in full (`ANSWER_LOST`) |
| The task is unknown after 15 minutes, or older than 24 hours | No | Booked in full (`TASK_EXPIRED`) |
| Stopped before the request left: price changed, confirmation too old, limit lowered, generation switched off, cancelled | No | Given back |
| The file is on a foreign host | The file is asked for again for 23 hours, at most every 5 minutes, never from that host unless a release adds it (K-043) | The seconds that were made |
| Cancelled before it ran / too late | - | Given back / the take still arrives and is paid |

- **Connection test:** asks for a task that does not exist. A wrong key is told from a right one, and nothing is generated.
- **Limits:** `PUT /admin/ai/budgets` (`ai.setBudget`, owner with a fresh sign-in, reason, version). Both start at 0.
- **Screens** (web, 2026-12-23):
  - **Keys:** `/admin/settings?tab=integrations`, section «Платное видео: HappyWan» (`features/integrations/VideoSellers.tsx`), fal.ai first. Short lines on each card say where each value is, with links to the official pages. The region starts at Singapore. A key is never shown again, only its mask. Over plain http on any address but this computer a warning asks to enter the key at `http://localhost:3000/admin`.
  - **Limits:** `/admin/ai/settings` (`features/spend-limits/`): per day and per month, spent, on hold, left. Both start at 0, and the page says that nothing paid starts before both are set.
  - **Composer:** a paid row is marked «Платно» with its seller and today's prices. Choosing one replaces the local controls: seconds 2 to 45, 480p/720p/1080p with the price of a second, sound, and either frames or numbered pictures ("Image 1"). It starts with 5 seconds, 480p, one take. The button names the price («Создать, 0,125 $»); a dialog shows seller, seconds, quality, tax and total, and only its button spends.
  - **Never chosen for the person:** a paid row is no default, and a stored shot gets its seconds and quality back but not the paid model.
  - **No free video model:** the composer opens without a model, says that HappyWan is there and paid, and has a button to the list. It never opens on a paid model or on the test card of the mock provider, and names ComfyUI only for a model that runs in it.
  - **States:** no key, limit 0, limit too small, no price, refused key, refused picture. Each has a link to the screen that solves it (in a new tab, so the text stays) or the button «Изменить и снять снова». A lost answer has no repeat button. What our own server stopped or could not fetch is told by its code, not by the class it shares with refusals of the seller: a changed price can be confirmed again, a paid video without its file has no button that would pay twice.
  - **Cancel:** the question says that a video which is already being made cannot be stopped, is paid in full and arrives. After it the card says «Останавливаем…» and has no second cancel.
  - **Prompt:** the seller documents English and Chinese only. The field says so and warns about Russian text without stopping it.
  - **Phone:** the generator works on a narrow screen with three tabs («Съёмка», «Просмотр», «Дубли»). On a tablet the takes stand under the viewer.
  - **Our own answer lost** (no connection, 500, 502, 503 or 504, or a cut answer: the web server answers 503 when the API breaks off): the start is asked once more with the same token and idempotency key, so it cannot buy twice. After that the page says to look at the takes first.
- **Sources, read on 2026-12-23:** https://fal.ai/models/alibaba/happy-wan/image-to-video, …/reference-to-video, …/text-to-video; https://fal.ai/docs/documentation/model-apis/inference/queue, …/errors, …/fal-cdn; https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference, https://www.alibabacloud.com/help/en/model-studio/model-pricing, https://www.alibabacloud.com/help/en/model-studio/error-code; VAT: https://www.alibabacloud.com/en/notice/notice_of_tax_rule_changes_in_kyrgyzstan_814.

### 9.11 Four free faces for an actor (2026-12-24)
In the dialog of an actor (`features/studio-actors`), beside the upload. No new route, table, preset or job type.

- **The way:** a line about the look, or taps on short choices that write this line (woman or man, age from 25, hair, build, character; one question at a time) → «Нарисовать 4 лица · бесплатно» → four places fill one after another → a tap on a face makes it the main photo → «Нарисовать · бесплатно» under «В полный рост» draws two pictures of the same person → «Сохранить». After the first tap on a face the button of the full height is the bright one and comes into sight. «Ещё 4» draws four other people; the faces that are there already stay below the new places, also when the new round is stopped or fails.
- **Free only:** `ai.createJobs` with four `IMAGE_GENERATION` jobs, the series and the actor as target, and the model named (`local-oss.flux2@klein-4b-fp8`). A named model has no fallback. `costCapMicrosUsd` is 1 and the price step always answers "no", so an order with a price is not started. The pictures also stand under «Из кадров».
- **The words** (`packages/contracts/src/casting-faces.ts`, pure, tested): the model gets four different written people, not one text with four seeds. There are 12 women and 12 men with their own bones, eyes, brows, nose, lips, hair and mark; after three rounds the parts are mixed anew. What the person asked for replaces the same part in all four. Everything else is the same for all: age, plain light grey background, large soft light from the front, fine natural skin texture, black top (unless the line names clothes), whole face visible, 832x1216.
- **His Russian line:** a table turns words about sex, age, hair, eyes, skin, build, clothes, marks and character into English. What the table does not know goes to the model as he wrote it, and the screen names these words, three at most: «Эти слова могут не сработать: … и ещё 2». From seven unknown pieces on, the line is a whole passport from a script: only the look is drawn, and one line says so.
- **In doubt nothing is guessed.** The sex comes from the person in the nominative («муж героини» is a man), from endings only when all of them agree and none belongs to a thing («выразительная внешность» says nothing); otherwise the dialog asks «Кто это?». An adjective beside a thing stays with the thing («высокие каблуки» make nobody tall). «Без» goes on over «и» and commas: «без бороды и усов». A line without commas is cut at its nouns, and an adjective goes to the noun it agrees with in number, gender and case: «с чёлкой голубые глаза» are blue eyes. One adjective for two nouns counts for both («волосы и борода седые»). A noun that says nothing alone («глаза») is named as not understood.
- **Full height:** the chosen face goes along as a `FACE_FRONT` reference, 1088x1920. In the casting of 2026-12 this kept the person (SFace 0.81 to 0.86, the same person from 0.363). It is two pictures to choose from, because hands and feet fail more often than faces. With another drawn face the full height of the former one is taken out, also a saved or an uploaded one: «Прежнее фото убрано: на нём другое лицо. Вернуть». It comes back with its face, and the bright button is then the one that draws the new full height. A full height that was there before any face goes too, because a drawn face is always somebody new. When the face was removed first and another photo comes after it, the full height that was drawn from the old face goes as well. Of an uploaded face nobody knows whether it is the same person, so an uploaded full height stays beside it.
- **Who may be drawn:** the server (`PromptSafetyService`) checks his own line (`text`) and the English words for minors, real people (full names in every Russian case), nudity (`NUDITY`) and a likeness («похожа на …», `LIKENESS`). The last two are pure rules in `packages/contracts/src/casting-faces-rules.ts`, and the dialog asks the same ones before the order. The prompt of a film shot meets a narrower nudity rule: only a naked person counts, not «снимает пальто», «бельё на верёвке» or a boxer stripped to the waist. A negative prompt may name what must not be there.
- **Once per press:** the idempotency key follows from the newest picture of the actor, so a double press, a second tab and a repeat after a lost answer carry one key. While a round runs there is no button for another one. «Остановить» cancels the last picture first.
- **Coming back:** the pictures are read from the jobs of the actor (`characterId`). The first press therefore creates the actor. The cards of the page say «Лица рисуются» or «Выберите лицо», by the same function as the dialog (`choiceOf`). A round is decided when it was over before the last photo was saved; faces that were still being drawn at that moment wait for him.
- **When nothing can be drawn** the dialog says it in one line and leaves the upload:

| State | Seen from | Line |
|---|---|---|
| ComfyUI is off before the order | the option has `PROVIDER_NOT_CONFIGURED` | «Программа для картинок выключена. Загрузите фото.» and «Проверить ещё раз» |
| Model files are missing | `NO_MODEL_FILES` | «Рисовать лица здесь пока нечем…» |
| Off after the order | job `QUEUED` or failed, `TRANSIENT` | it tries again, then says that the program went off |
| Video card taken (lock file) | job `QUEUED`, `PROVIDER_CAPACITY`, «GPU занята» | «Видеокарта занята. Начну сам, когда она освободится…» |
| Video memory is short | job `PROVIDER_CAPACITY`, «Не хватило видеопамяти» | it tries again, then says that memory was short |

- **Not covered:** nobody looks at free memory before an order. A ComfyUI that is killed in the middle of a picture looks like work until the time limit of 300 seconds.
- **Tests:** `packages/contracts/src/casting-faces.spec.ts` and `casting-faces-rules.spec.ts`, `apps/backend/src/modules/ai/__tests__/prompt-safety.spec.ts`, `apps/backend/test/ai/faces.int.spec.ts` (against a fake ComfyUI), `apps/web/src/features/studio-actors/DrawFaces.test.tsx`.

### 9.12 Subtitles from the script (2026-12-24)
Below a finished film stands one line: «Субтитры готовы. Посмотрите их один раз.» In the window the film plays, the line of the moment stands on the picture and is marked in the list. A press on a line plays it and opens it: words, «Раньше» and «Позже» (half a second), «Убрать». One button, «Готово». Nothing is paid or generated.

- **The words** come from the «Реплика:» of each shot on the board, which holds the script with his later corrections; a shot whose text names no line falls back to the script it was made from. The name of the speaker and directions are left out, voices off screen stay. The screen says that these are the words of the script and asks him to listen. Below «Реплика:» everybody who answers is heard until the next label: «Глеб: «Это я.»», «— Это я.», «Пауза. «Сейчас же.»». «Реплика (Инга):», «Реплика Инги:» and «Реплика 1:» are the same label. «Инга молчит.» and «без слов» are no words.
- **No words, no line:** «В сценарии нет реплик…» stands there only when the film is whole and every shot of the episode says that nobody speaks. For a film of a part (`NOT_WHOLE`), or with shots that say nothing about it (`NO_SCRIPT`), the card shows nothing.
- **The place in time** follows from the plan of the film (`params.takes` with their trims). A line covers its shot, at most 7 seconds; several share it by their number of words. A line only knows when it starts, so lines cannot overlap and never leave their shot. Rows: one up to 32 letters, else two of at most 38. A mark asks to shorten what is under a second, faster than `languages.max_reading_cps`, or longer than two rows. Rules: `packages/contracts/src/captions.ts`, pure, used by server and screen.
- **Sound is not used** to place a line. There is no real take with speech yet that could show it is better than the rule, and a loud noise would move the words to the wrong place.
- **Routes** (`captions.routes.ts`): `GET` and `PUT /studio/episodes/:episodeId/captions`. Reading needs `studio.project.read`, saving `content.edit`. The body names the film (`renderId`), so lines of an older film are refused (`FILM_CHANGED`), and the time of the last saving that the window was opened with (`savedAt`), so a second window does not overwrite corrections that it has not seen (`LINES_CHANGED`). The same lines once more are always accepted.
- **Kept in the row of the film**, `render_jobs.params.captions`: no table and no migration. Another film therefore has no saved subtitles. Its lines come from the script again and the state is OUTDATED: corrected words stay for every equal line of the script; a place in time and a removal stay only with the same take. When he comes back to a film that was saved before, and has corrected words in another one since, the newer words are put over its lines and it is OUTDATED too.
- **The file is `.srt`** (UTF-8, «Название, серия 1.srt»): video editors, players on a computer and YouTube open it, `.vtt` is mostly for browsers. Viewers get WebVTT from the usual `SUBTITLE_PACKAGE` job, made from this file.
- **The track** in the original language is made by `TracksService.createVersion` when the film is the video of the episode, otherwise as soon as it becomes that (`CaptionVideoEvents`: `render.finished` of a new package, `video.returned` when this film was the video before). It goes public with the approval of the episode (`publishOriginal`). The same lines twice make one file and one track. A track that somebody uploaded for this video is not replaced by the events, and lines that are OUTDATED wait for him. Of a film that cannot become the video (a small one, or a part) the card says only «Субтитры готовы.».
- **An episode that is out already:** a new track waits, because nothing publishes one track alone (see K-013). The card says so and names the way: unpublish, publish again.
- **Not covered:** clips from one pasted prompt, and dialogue that stands only in the block of a scene and in no shot.

## 10. MVP scope (this build)
**In:**
- the AI core with the comfyui and dev-mock adapters and the registry seed;
- the studio story subset and the shots slice;
- the shared composer, stage, takes and queue drawer;
- the board, the project page, the sandbox generator, the queue page, the models catalogue (studio and admin read);
- en and ru strings;
- tests.

**Deferred, shown honestly disabled or hidden:**

| Phase | Items |
|---|---|
| P2 | rateResult persistence, SSE progress, shot reorder, «Прикрепить к шоту», upload clip as take, end frame for models that support it, «Последний кадр → следующий шот», @-mentions + the Character Library (W4-3), «Снять все шоты без дублей» (generateEpisodeShots) + «Ночная пачка», queue pause, preset preview loops, automatic critics, mobile «Проверка дублей», key management |
| P3 | lab-runner shim (TTS, LatentSync, finish_1080), timeline and cut, render, G5 QC, publication flow from the board |
| P4 | paid providers, only after a founder grant + key + server budget. HappyWan has its grant, its server part and its screens (D-045, 9.10) |

## 11. Tests (definition of done)

**Backend**, Jest, existing pattern, embedded Postgres harness `apps/backend/test/harness`:
- `graphs.spec`: node classes and wiring for buildKlein and buildWan5b against the exported kit JSON structure (copy the needed fixtures into `adapters/comfyui/__fixtures__/`, never read vyora-lab at test time) with recipe deltas; frames 4k+1; sizes multiples of 32.
- `problems.spec` and the contracts lint spec: every rule, including both Russian and English tear phrases.
- `comfyui.adapter.spec` against a local fake HTTP server:
  - accepted;
  - node_errors → INVALID_INPUT;
  - refused → TRANSIENT;
  - timeout after send → UNKNOWN_STATE and no second /prompt;
  - OOM → PROVIDER_CAPACITY;
  - cancel pending vs running;
  - findByJob;
  - a foreign GPU lock → PROVIDER_CAPACITY and the file untouched;
  - test() lists missing files.
- `gateway.int-spec` (dev-mock, is_test):
  - estimate → createJobs with token → dispatch → poll → import → results with an asset and a $0 cost line;
  - a $0 job goes QUEUED, not PENDING_APPROVAL;
  - the same key → same jobs;
  - a token reused with a different body → refused;
  - paid model → MODEL_NOT_ELIGIBLE / INTEGRATION_AWAITING_CONFIGURATION;
  - cancelled job → the attempt insert is refused (trigger);
  - a crash between submit and store → UNKNOWN_NEEDS_RECONCILE → reconcile finds it and does not resubmit;
  - daily quota → GENERATION_LIMIT_REACHED;
  - kill switch.
- `seed.spec`: local models have $0 price rows; paid models are disabled.
- `story.int-spec`: project → episode → script version → G1 → scene; 404 for another user's project.
- `shots.int-spec`:
  - generateShot uses the FIRST_FRAME ref;
  - G1 missing → GATE_NOT_PASSED(G1);
  - unlocked SceneCharacter → GATE_NOT_PASSED(G2);
  - selectTake sets all three fields + voids G4 + writes an audit row;
  - generateScene skips shots that already have a usable take;
  - 404 cross-owner.
- `startup.spec` still passes (no bound route in UNBOUND).
- HappyWan (D-045), always against a fake seller on 127.0.0.1:
  - `happywan.adapters.spec`: both protocols, the mapping of errors, hosts, the connection test, and that no key appears in a message;
  - `ai-prices.spec`: rounding, tax, the end of the sale;
  - `test/ai/paid-sellers.spec`: limit 0, limit reached, two requests at once, wrong key, refused content, lost answer, expired task, foreign host, cancel, retry and its repeat, a confirmation used twice, a lowered limit, the last look before sending, cost cap, price change;
  - `shots.int.spec`: 45 seconds with sound for the owner and for nobody else.

**Web**, Vitest, `renderApp` en and ru, network stub:
- `promptLint` (via contracts);
- composer:
  - a preset inserts an editable fragment, and replacing it changes only that fragment;
  - lint chips render;
  - the label reads «бесплатно» with the ETA;
  - a paid model is disabled with its reason;
  - the G2 chip blocks;
  - ComfyUI down disables Generate;
- two-step generate sends the token and a new idempotency key, with no dialog at $0;
- TakeCard covers all statuses, and UNKNOWN_NEEDS_RECONCILE has no retry;
- selectTake shows the G4 confirm;
- HappyWan (D-045, 9.10): `cloud.test`, `Composer.cloud.test`, `CloudTakes.test`, `spend.test`, `integrations/sellers.test`, `integrations/unencrypted.test`, `spend-limits/SpendLimits.test`;
- ShotCard status mapping;
- the board's empty and G1 banners;
- ModelCatalog badges;
- the queue table;
- `nav.test` passes; the ru namespaces are complete (tsc).

**Manual GPU smoke** (owner present, GPU_LOCK free, disk ≥ 6 GB free): one key plus 2 takes of one e01 shot. Expect about 30 s for the key and about 3-4 min for the takes. Record the timings in `docs/DEVELOPMENT_LOG.md`.

## 12. Key ru labels
The namespaces are `studio` (shared, owned by WP-5) and `studioScreens` (owned by WP-6). Labels follow sections 3-7:

Съёмочная доска, Генератор, Песочница, Очередь, Модели, Видео, Кадр, Первый кадр, Последний кадр, Сгенерировать кадр, Сделать первым кадром шота, Промпт, Пресеты, Камера, Свет, Оптика, Физика, Слёзы-вода, Без частиц, Говорящий план, Длительность, Дублей, Черновик, Дополнительно, «Снять {n, plural, one {# дубль} few {# дубля} other {# дублей}} · бесплатно · ~{eta}», Выбрать этот дубль, Повторить настройки, Новый сид, Тот же сид, новый промпт, Брак…, Переснять с учётом брака, Сравнить, Смотреть подряд, Авто-шоты (2 на сцену), Снять сцену, Ожидает настройки, Нет разрешения владельца (D-032), Нет файлов модели, Нет адаптера, Работает · локально · 0 $, GPU свободен, GPU занята: {owner}, ComfyUI не запущен, Локальный раннер не подключён, Статус неизвестен — сверяем с ComfyUI, повторно не отправляем, Не хватило видеопамяти, Откройте на широком экране.
