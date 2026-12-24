# One prompt, one film: specification

2026-12-24, second version after a review against the code, the official pages and 12 new prompts. The studies, drafts and prompt sets named below are in `docs/design/one-prompt/`. For DASTOVIA Video Studio, `C:/project/dastovia-studio`. Packages 1 to 3 are built (`one-prompt/HANDOVER.md`), nothing is filmed or paid for yet. Details and evidence: `split.md` (dividing), `join.md` (joining), `model.md` (the model), all beside this file. Where this file differs from them, this file wins.

**In short.** He pastes one text. The studio divides it into shots by free rules and shows them as cards. One press and one price make ONE HappyWan clip of up to 45 seconds with the cuts inside it, so nothing is glued. When the rules are not sure, his whole text is sent as he wrote it (only brands, likenesses and the negative tail are replaced) and the model divides it; the opening view from outside stays. Series boards, which have many takes, get a free «Собрать серию» that joins them on the laptop.

## 1. What the person sees
### «Снять клип» (`/studio/generate`), when HappyWan makes a video
1. He pastes his text into «Что происходит в кадре». No new field, no new button.
2. If the text holds two or more moments, cards appear under the field 600 ms after the last key. They need no touch. The length chips disappear, because the sum of the cards is the length; the quality chips stay.
3. The button shows the price of that sum: «Создать · ≈ 0,28 $» (fal; with Alibaba about 0,31 $, its price includes tax). It opens the price dialog that exists (`CostDialog`). Nothing is paid without it.
4. One finished video appears in the viewer, with the new button «Скачать».

His prompt looks like this. The line of a card keeps the language of his text (rules cannot translate); the rest is in the language of the panel.

| Card | Caption | Line |
|---|---|---|
| 1 · 3 с | Общий план, снаружи · **добавила студия** | Машина снаружи |
| 2 · 3 с | Деталь, внутри | Alex’s hand holding a modern smartphone; the screen lights up with a new message |
| 3 · 5 с | Крупно, внутри | Alex’s expression changes from relaxed confidence to genuine shock |

Heading «Как это будет снято», under it «3 кадра · 11 с» (the column is 288 px wide on his laptop) and at its right, always at the same place, the way to the other view: «Весь текст сразу» or «Снять по кадрам» (it changes what is bought, so it does not sound like a look). «снаружи / внутри» stands only on clips that have both. After a change the link «Вернуть как было» appears below the cards, so that they do not move under his finger. Nothing else is in sight. A pasted text takes four lines once its cards are there, and the price dialog names the shots again, one line each.

**When the rules are not sure** (section 2, step 9) there are at most two cards: the studio's outside view, if there is one, and «Снимем по порядку, как вы написали» with the shots that were found as grey lines to read. The second has only «Секунды». Cards he removed or changed count here too: `composeClip` leaves their sentences out of the whole text or puts his new words in, and everything else stays as he wrote it (a changed length alone changes no word). The length of the whole text goes with the cards, so nobody pays for a removed one, until he sets that length himself. A text whose cards are longer than 45 seconds goes out whole as well, sure or not, and is filmed in 45 seconds: one line names the real length. Only when he looks at the shots is the button blocked, and one press («Уместить в 45 секунд») goes back. A changed card counts as his choice of «По кадрам».

**A pressed card** opens in place, one at a time: «Что видно» (text), «Секунды» (2, 3, 4, 5, 6, 8, 10), «Камера» («Снаружи» / «Внутри», only on clips with a vehicle or a building, and not on the view that the studio added), «Реплика» and «Кто говорит» (only when there is a line), then «Готово» and «Убрать кадр» (not on the last remaining card). When he edits the text again, a changed or removed card keeps his change as long as its sentence is still there.

**«Ещё настройки»** gets one row «Как снимать»: «По кадрам», «Весь текст сразу», «Одним планом» (the length chips come back), and two closed parts: «Что изменила студия» (pairs such as «Netflix → premium streaming») and «Что получит модель» (the full text).

**No cards at all:** one moment, a free local model, the mode «Кадр», a text over 4,000 characters, a series script, or a text that asks for one take («одним планом», «без склеек», "single continuous shot", "no cuts"). The form then works as today. A "Negative prompt: …" tail becomes short lines (`singleText`), because the model has no such field; over 4,000 characters nothing is changed at all.

### A shot of the board (`context.kind === 'shot'`)
Nothing is divided by itself: a shot from a script is already one planned moment with its own length. It starts with «Одним планом»; the row «Как снимать» is there when its text holds several moments. The film of the whole episode is section 4. The rule of the skill `ai-serial` for series, one scene per clip until he decides otherwise, stays as it is; his words are the decision for «Снять клип» only.

### Final words
New keys `onePrompt.*` in `apps/web/src/i18n/messages/{ru,en}/studio.json`:

| Key | Russian | English |
|---|---|---|
| `title` | Как это будет снято | How it will be filmed |
| `sum` | {n, plural, one {# кадр} few {# кадра} many {# кадров} other {# кадра}} · {seconds} с | {n, plural, one {# shot} other {# shots}} · {seconds} s |
| `added` | добавила студия | added by the studio |
| `size.wide` `.medium` `.close` `.detail`, `side.outside` `.inside` | Общий план · Средний план · Крупно · Деталь, снаружи · внутри | Wide shot · Medium shot · Close-up · Detail, outside · inside |
| `outside.car` `.train` `.bus` `.plane` `.ship` `.house` `.building` | Машина / Поезд / Автобус / Самолёт / Корабль / Дом / Здание снаружи | The car / train / bus / plane / ship / house / building from outside |
| `whole` | Снимем по порядку, как вы написали | Filmed in order, as you wrote it |
| `seen` `seconds` `camera` `line` `speaker` | Что видно · Секунды · Камера · Реплика · Кто говорит | What is seen · Seconds · Camera · Line · Who speaks |
| `done` `remove` `undo` `showOutside` | Готово · Убрать кадр · Вернуть как было · Добавить вид снаружи · 3 с | Done · Remove shot · Undo my changes · Add an outside view · 3 s |
| `name.shot` (heard, not seen) | Кадр 3, 5 секунд | Shot 3, 5 seconds |
| `how` `how.shots` `.story` `.single` | Как снимать · По кадрам · Весь текст сразу · Одним планом | How to film · Shot by shot · The whole text · One shot |
| `sent` `changed` `download` | Что получит модель · Что изменила студия · Скачать | What the model receives · What the studio changed · Download |

«Кадр» is a part of the clip here. The still picture of the form is «Картинка» / Picture.

One message at a time above the cards, the first that applies. The first four also block the button; while `too-long` is shown, `lint.cloud-duration` is not.

| Code | Russian | English | Press |
|---|---|---|---|
| `child` (from `minorIn`) | Студия снимает только взрослых: {word} | The studio films adults only: {word} | none |
| `script` | Похоже на сценарий серии | This looks like a series script | «Снять сериал по сценарию» opens the import with his text · «Всё равно снять клип» |
| `too-long`, cards only | Длиннее 45 секунд | Over 45 seconds | «Уместить в 45 секунд» |
| `who-plays` | Кого играет {actor}? | Whom does {actor} play? | one button for each person left, and «Никого» |
| `who-speaks` | Кто говорит «{line}»? | Who says “{line}”? | one button for each person of the text, and «За кадром»; without people it opens the card |
| `squeezed`, whole text | Событий на {seconds} с, клип не длиннее 45 с | The events take {seconds} s, a clip is 45 s at most | none |
| `unsure`, cards | Не вошло: {words}; without lost words: Проверьте кадры: студия могла что-то упустить | Left out: {words}; Check the shots: the studio may have missed something | none |
| `first-frame` | Клип начнётся с вашего фото | The clip will start with your photo | none |
| `cyrillic` | the existing `cloud.promptCyrillic`, tested on the text that is sent (transliteration becomes Cyrillic there) | the same | none |
| `idle-actor` | В тексте нет роли: {actor} | No role in the text: {actor} | none |
| `no-photo` | {name}: выберите актёра, чтобы лицо не менялось | {name}: choose an actor to keep the face the same | moves to the row «Актёры» |

«Добавить вид снаружи · 3 с» is a dashed card above card 1, only when the place is known and its outside is not (`offerOutside`).

When the rules cannot be loaded, one line says «Кадры не загрузились. Повторите или обновите страницу» with «Повторить». A new text can be filmed without cards then; a shot that has cards is neither saved nor sold, because it would lose them.

### One thing is priced, shown and sent
Seconds and price now depend on the text, and today the form prices a text 800 ms old (`debouncedPrompt`), prefers that sum on the button and starts with the newest text. So:
- `ComposerValues` gets `clip: { text, how, plan } | null`; `prompt` stays the text he typed. **One pure function `clipRequest(values)`** gives prompt, seconds and settings. The list price, the estimate, `cloudProblems`, the autosave and the start all use it, and nothing else builds a request. It divides again by itself when `clip.text` is not the present text.
- While the cards are older than the text (at most 600 ms) the button names no price; a press then divides the new text first and asks the price for exactly that. While the rules are being loaded the button is blocked, and a shot that has cards is not saved. The total of the server is shown only when it was asked for exactly this request, otherwise the list price.
- `takes` stays 1 unless he changes it under «Ещё настройки»; the button then shows the whole sum. The exact price, seconds and seller stand in `CostDialog`, from the signed estimate of the same body, before anything is paid.
- **Reshoot, a fault that existed until 24 December (K-052):** «Переснять с учётом брака» sent `input.instruction`, but nothing in `modules/ai` reads it; only `generateShot` adds it to the text (`promptWith`). In the sandbox a paid repeat is the old text again. In the sandbox `clipRequest` adds it to the text the same way and does not send the field; on the board it stays a field of `generateShot`, because the stored text of a shot must not keep it. For clips with cuts `rejectTagToInstruction` gets wordings that fit: "the same person … from the first to the last frame" contradicts an outside view without people.

## 2. The pure module `packages/contracts/src/one-prompt.ts`
Pure TypeScript, no zod, no dependency, imported as `@platform/contracts/dist/one-prompt` like `script-text`. The word lists go into `one-prompt-words.ts`. The base is `split.mjs` and `words.mjs`; the steps, tables and texts are in `split.md`, sections 4 to 8. **It is not enough to port them.** On `corpus.json` and `unseen.json`, on which they were tuned, 49 of 60 are exact. On 12 new ordinary prompts (`third.json`, `node check-third.mjs`) the draft made none without a fault, and called 9 of them sure. The seven laws below are what the port has to add.

```ts
export const ONE_PROMPT = { version: 1, maxTextChars: 4_000, maxShots: 22, shotSec: { min: 2, max: 10 }, filmSec: { min: 2, max: 45 },
  maxActionChars: 400, maxLineChars: 300 } as const;
export type ShotSize = 'wide' | 'medium' | 'close' | 'detail';
export type ClipNote = 'too-long' | 'who-speaks' | 'unsure' | 'past' | 'real-name' | 'brand' | 'screen-text' | 'glass' | 'age';
export interface ClipShot {
  id: string;                       // 's1', 's2'…; 'studio' for the added shot
  src: string;                      // his words the shot comes from; '' for 'studio'
  seconds: number; size: ShotSize;
  at: CameraPlace;                  // the 18 codes of split.md section 6: 'car.outside', 'car.front_passenger', 'room.eye'…
  move: CameraMove | null; cameraWords: string | null; action: string; person: string | null;
  line: { speaker: string | null; offScreen: boolean; words: string; manner: string | null } | null;
  sounds: string[]; join: 'start' | 'cut' | 'sound' | 'movement' | 'look'; edited: boolean;
  retold?: boolean;                 // what is seen or said is his now, not only the seconds: the whole text says it too
}
export interface ClipPlan {
  v: 1; madeBy: 'rules' | 'model'; language: 'en' | 'ru'; sure: boolean; notes: ClipNote[];
  shots: ClipShot[]; wholeSeconds: number;   // length of the card «Весь ваш текст»: at first the sum of the shots found, at least 5; then it goes with the cards
  ownLength?: boolean;              // he set wholeSeconds himself, so it stays
  shared: { style: string[]; place: string[]; light: string[]; people: { name: string; look: string }[]; placeKnown: boolean; crowd: boolean; music: boolean };
  container: Container | null;      // car, train, bus, plane, ship, house, building
  offerOutside: boolean;
  keep: string[]; never: string[];  // out of his negative prompt: positive words, short lines
  story: string;                    // his text after the replacements, without the negative tail
  changed: { from: string; to: string; why: ClipNote }[];
  lost: string[];                   // his words that are in no shot, no setup and no list
  removed: string[];                // src of the shots he took out; '' is the studio's
  cast: { actor: string; name: string | null }[];   // whom an actor plays, where he said it; null: nobody
}
export type Division = { kind: 'film'; plan: ClipPlan } | { kind: 'one' | 'script' | 'long-text' | 'empty' };

divide(text: string): Division                                   // never throws, same text gives the same answer
filmOf(plan, { firstFrame }): ClipPlan                           // with a first frame the studio's shot is left out
totalSeconds(plan, how): number
composeClip(plan, { how: 'shots' | 'story', known: string[], sound: boolean }): string   // known: names shown on pictures
singleText(text, { noCuts: boolean }): string                    // his words, the "Negative prompt" tail turned into short lines
changeShot(plan, id, { action?, seconds?, side?, line? }): ClipPlan
removeShot(plan, id): ClipPlan      showOutside(plan): ClipPlan
keepChanges(before: ClipPlan, after: ClipPlan): ClipPlan         // by src; equal sentences by their order
castOf(plan, actors: string[]): { plan: ClipPlan; known: string[]; withoutPhoto: string[]; asked: { actor, people } | null; idle: string[] }   // section 5
playedBy(plan, actor, name | null): ClipPlan                     // his answer to `asked`
changesIn(plan, how): ClipPlan['changed']                        // only what is true for the text that is sent
checkPlan(value: unknown, text: string): string[]                // [] = usable; for stored plans and a later text model
```

**Algorithm, in order:** (1) empty, a script, over 4,000 characters, a house prompt (`isPromptByRule`), one take asked for, or **the studio's own text** (begins with "A live-action film scene": today it is divided a second time, into three shots of 13 s) → stop here. A script means scene headings (ИНТ./НАТ./INT./EXT.) or shots or cards as `script-text.ts` writes them; shots he numbered himself («Сцена 1.», "Shot 1 (3s):") are not one; (2) take out the preset markers `⟦…⟧`, whose words become camera or style; language; transliteration to Cyrillic; (3) cut off the negative prompt; (4) protect quotes, replace likenesses, brands, message text and "reflected in the glass"; (5) shots he numbered stay as he divided them, otherwise sentences, and clauses where there is no punctuation; (6) pieces without an action become the setup, each visible event one shot, at most two actions of the same person; (7) the outside shot when all six conditions of `split.md` section 5 hold; when only the outside is unknown, `offerOutside`; (8) size, seconds, camera place and join; (9) `sure`, by the laws; (10) sum: at least 5 s. Above 45 s the longest shots shrink to 3 s (to 2 s only details and the studio's shot; Runware advises 4 to 6 s and seven to nine shots for 45 s), otherwise `too-long`.

**The seven laws.** Each is a check inside `divide` and a test on all prompts. When one cannot be kept, `sure` is false and `how` starts as `'story'`.

1. **No event disappears.** A piece with a verb never goes into the setup, not even when the verb is unknown: it becomes a card. Drafts that failed: "takes off his headphones" among the style words; "Ira (25) and Max (30) fight on a bridge" as the place; «Десять лет назад он не сел в тот поезд» as the place. Every word of the text is in a shot, the setup or a list, or it stands in `lost`; format words, labels and words of speech ("she says") excepted. Any other word in `lost` means not sure.
2. **Nothing is invented.** The studio's shot uses the noun of the vehicle or building and the adjectives directly before it, nothing else. Failed: «красную розу» made a red car; "sits in his car" gave "The his car"; «Девушка сидит в кафе и ждет, снаружи».
3. **His sentence stays his sentence.** Only the listed replacements change it. A missing subject is added only before a verb of a person («Идёт сильный дождь» became «Девушка идёт сильный дождь»; "Tears fill her eyes" became "Sofia tears fill her eyes"). A pronoun becomes a name only when exactly one person of that sex was named. Names keep their capital. Brands that stand after an adjective must not double it ("a black dark premium car").
4. **The camera stands where the sentence is.** It goes inside only from a sentence that says so (inside, in the car, внутри, в доме, садится в) and outside with a sentence that says so (подъезжает, выходит из машины, gets out, lands, on the porch, roof, balcony, street, bridge). A person stays on his side until a sentence moves him: Марк, who came by car, knocks from outside also after a shot of Ева in the house. After "walks into a bar" the next shot is inside. "At / by the window" is inside in both languages. A first event outside means the studio adds nothing. In the draft this failed in 10 of the 48 prompts outside the corpus, for example the camera inside the house while a jeep drives up to it.
5. **Labels are not story.** Scene, Setting, Character(s), Action, Camera, Lighting, Style, Mood, Audio, Negative and «Сцена, Герой, Действие, Камера, Свет, Стиль, Звук» at the start of a line or sentence say where their words go. Texts from ChatGPT look like this; the draft kept the label in the shot and lost the whole camera line. "Make a video:" and «Сделай видео» are dropped, and "Cinematic, 9:16" is not a person.
6. **A line belongs to who says it.** The subject of the verb of speech speaks. "A voice says" is off-screen: `Off-screen voice, in English: "…" Nobody in the frame speaks.` No subject at all → `who-speaks`; until he answers, the person of the shot speaks.
7. **Cuts and sound are described truthfully.** `look` ("eyeline match") only when somebody looked in the shot before, otherwise `cut` ("Hard cut."). "becomes muffled" only when the camera goes in from rain, wind or a street; into a club or a party the sound "opens up".

Also: a text without any action (a sunset over the sea) returns `one`; sentences he writes about pictures himself ("Image 1 is the ring") go unchanged into the setup; `finish` is split into `openingShot()` and `joinsOf()`, because removing, adding and changing need both.

**`how: 'story'`** is the header line, the studio's outside shot with its time if there is one, then `From 0:03 until 0:14 film this story in its own order, every event in a shot of its own, 2 to 5 seconds each, with hard cuts:` and his whole text (`story`), then the closing lines (no text, no watermarks, no music). It has no derived "Place", "People" or "Look": the draft put wrong pieces there even in this form.

**`packages/contracts/src/minors.ts`: `mentionsMinor(text): boolean`.** One rule for web and server. Move `MINOR_TERMS` and the Russian age rule there from `prompt-safety.service.ts` and add: boy(s), little / young girl, a / the / her baby, and the transliterated forms (devochka, malchik, rebenok, shkolnitsa). `boy`, `young girl` and «юная девушка» pass when the same sentence gives an age of 18 or more. The only thing that is loosened are spans of time: «прожили вместе 5 лет» is refused today.

**Stored without a migration.** One optional field in `GenerationSettingsSchema` (`ai.ts`): `onePrompt: z.strictObject({ text: text(1, 4_000), how: z.enum(['shots', 'story', 'single']), plan: ClipPlanSchema.nullable() })`; `ClipPlanSchema` lives in the new `one-prompt-schema.ts`. It is written whenever the text that is sent differs from the text he typed. `plan` is null for `single` and for a plan with more than 22 shots (which blocks the button anyway), so the autosave of a board never fails on it. It travels with `shot.settings` and `job.input.settings`. `input.prompt` stays the exact text that is paid for, and `durationSec` is `totalSeconds`. **Reading it back:** `initialValues`, `valuesFromJobInput` and `parseDraft` list their fields one by one, so each needs `clip`. First `splitActorLines` takes the actors from the sent prompt as today, then `prompt` becomes `onePrompt.text`. A stored plan that `checkPlan` refuses is thrown away and the text divided again.

**Tests** (`src/one-prompt.spec.ts`, Node's runner like `script-text.spec.ts`). Copy `corpus.json`, `unseen.json` and `third.json` to `packages/contracts/test/one-prompt.*.json`, port `judge()` from `check.mjs`. Required: corpus at least 23 of 24 exact, unseen at least 26 of 36 (`one` counts as one shot); **in all 72 no plan is `sure` and wrong** (order, side of the camera, a broken law; sides stand in `corpus.json`, `third.json` and `unseenSides`); at least 36 of the first 60 stay sure (44 today), so that doubt is not the way out. Then ten prompts nobody has seen, written by another person, before the web part starts. Also: his composed prompt letter for letter; dividing the composed text gives `one`; ranges join and end at `totalSeconds`; change, remove, show and undo; no exception on empty, 4,000-character and emoji-only input; 4,000 characters in under 100 ms.

### What the model receives for his prompt
3 shots, `durationSec` 11, 9:16. On fal $0.28 at 480p, $0.55 at 720p, $1.10 at 1080p until 14 January 2027 00:00 UTC, then double.

```text
A live-action film scene, 3 shots with hard cuts.

OVERALL SETUP
Place and time: nighttime, heavy rain falling over a luxury European city, a black luxury sedan.
People: Alex: a handsome 27-year-old man with dark chestnut slightly messy hair, hazel-green eyes, sharp jawline and light stubble, wearing a tailored black suit and white shirt.
Look: A photorealistic cinematic romantic thriller, realistic skin pores, natural facial microexpressions, cinematic lighting, shallow depth of field, 35mm film look, subtle handheld camera movement, premium streaming drama aesthetic.
Always: live-action footage of real people, natural skin with visible pores, natural hands, the same face in every shot, the same hairstyle in every shot.
Same people, same clothes, same light and same weather in every shot. Cuts only at the times given below.
No on-screen text, no subtitles. No watermarks, no logos. No music. No other people.

Shot 1 (0:00–0:03): Wide shot, the camera is outside, low above the road, a few metres from the car. The black luxury sedan rolls slowly along the wet street, street lights slide over its roof; its windows are dark; heavy rain falling over a luxury European city. No people in this shot. Sound: rain, a low engine and tyres on the road.
Shot 2 (0:03–0:06): Hard cut, the same sound goes on without a gap and becomes muffled. Extreme close-up, the camera is inside the car, on the front passenger seat, turned back to Alex on the back seat. Alex’s hand holding a modern smartphone; the screen lights up with a new message. The camera stays inside the car until the end. Sound: rain, muffled by the roof of the car, one short vibration of the phone.
Shot 3 (0:06–0:11): Cut on action, the movement goes on. Close-up, the camera is inside the car, on the front passenger seat, turned back to Alex on the back seat, slow push-in. Camera slowly pushes toward his eyes, the light of the phone screen is reflected in them. Alex’s expression changes from relaxed confidence to genuine shock. Sound: rain, muffled by the roof of the car.

Nobody speaks, all lips stay closed.
```

With `sound: false` the "Sound:" parts are left out. A line is written as `Vera speaks in Russian: "…" Only Vera’s lips move.`; the language follows the letters of the line.

## 3. A text model for doubtful prompts: not in the first version, but tried early
The first version works without one: when the rules doubt, his whole text goes to HappyWan. The gateway refuses prices per token, the backend has no text adapter, and no text model was tried on this task. The price is no obstacle: about $0.001 to $0.003 per division with `anthropic/claude-haiku-5.5` or `openai/gpt-6-luna` through the existing fal key (list prices of 24 December 2026; the margin of fal is unknown), against $0.28 for one spoiled clip.

**The result on the 12 new prompts says that rules alone will not carry his style of writing for long.** So the trial of three models, ten divisions each, at most about $0.52, is put to him right after package 1, not after ten spoiled clips. **The seam:** `madeBy: 'model'`, `checkPlan()` and `keepChanges()` exist from the start; a model only delivers a `ClipPlan` and must keep the same laws. When it is built: the task `SCENE_BREAKDOWN`, the daily and monthly limits that exist, a reserve of at most $0.01 per call, the price on its own button «Разделить точнее · ≈ 0,003 $», one repeat, then the free rules again. A model could also translate, which rules cannot.

## 4. Joining takes into one film
It is needed only on the board. One clip is already one file. Takes of the sandbox belong to no episode and are not joined.

**The card** `FilmCard`, above the scenes, from the first take on (keys `film.*` in `studioScreens.json`):

| State | Russian | English | Buttons |
|---|---|---|---|
| takes missing | Снято 14 из 16 | 14 of 16 shot | «Собрать что есть» / Join what there is |
| all there | Всё снято | Everything is shot | «Собрать серию» / Join the episode; under it «Бесплатно · около 2 минут» / Free · about 2 minutes (calculated from the shots that have a take) |
| waiting, running | В очереди · Собираем серию · 40 % | In the queue · Joining the episode · 40 % | «Отменить» / Cancel |
| ready | player with sound, length | the same | «Смотреть фильм», «Скачать» / Download, «Сделать видео серии» / Use as the episode video, which is the yellow one once the film was watched |
| ready, in 480p | Снято в 480p. Для зрителей нужно 720p | Shot at 480p. Viewers need 720p | «Снять в 720p: 3 шота · ≈ 0,75 $» / Shoot in 720p: 3 shots · ≈ $0.75, yellow once the film was watched. It opens the first small shot with 720p chosen; after its take was chosen the way leads to the next one. The price is a sum for reading: each shot is paid in its own dialog |
| ready in 720p, some shots smaller | Шот 1.1 снят в 480p | Shot 1.1 is in 480p | the same button, never yellow |
| other takes chosen since | Вы выбрали другие дубли | You have chosen other takes | «Собрать заново» / Join again |
| shots filmed since | Есть новые шоты | There are new shots | «Собрать заново» / Join again |
| anything else that changes the film: a shot deleted, another order | Доска с тех пор изменилась | The board has changed since | «Собрать заново» / Join again |
| cancelled, while an older film is there | Прежний фильм · 1:12 | Earlier film · 1:12 | «Смотреть фильм» with «Скачать» for that film; «Это видео серии» stays while it is true |
| failed, while an older film is there | the text of the state | the same | the button of the state, and «Смотреть фильм» with «Скачать» for the older film |
| shots skipped that still have no take | Без шотов 2.3 и 4.1 | Without shots 2.3 and 4.1 | «Открыть шот 2.3» / Open shot 2.3 |
| failed | the text of the error code | the same | «Повторить» / Try again; when one shot is the cause, «Открыть шот 2.3» is the main button |

A film counts as changed only when joining again would give another film: empty shots that were added since are named as missing, and nothing more. «Это видео серии» stands there as long as it is true, also under a changed board.

Error codes with texts: `join.md` section 10. English: `DISK_FULL` "The disk is almost full. Free 1 GB", `MEMORY_LOW` "Not enough memory. Close other programs", `TAKE_NOT_READABLE` "Shot 2.3 does not open. Shoot it again", `TAKE_BLACK` "Shot 2.3 is black. Shoot it again", others "It did not work. Try again". Everything else stands under «Подробнее».

**Contract** (`packages/contracts/src/studio.ts`, additive): `timelineVersion` becomes optional, `RenderJobSchema` gets `film` (nullable), both exactly as in `join.md` section 4. Correct the comment that calls PREVIEW a low-resolution file. `route-plan.ts` needs no change: only `streamRender` and `getRenderLog` stand in it.

**Backend:** the new module `apps/backend/src/modules/studio/timeline/` with the job kind `EPISODE_ASSEMBLY` on the queue `media.render`. It binds `createRender`, `getRender`, `listRenders`, `cancelRender` and `retryRender`; create and retry with `keyStore: 'staff_operations'`. No migration: the list of takes is frozen in `render_jobs.params`. Follow `join.md` for the plan and idempotency (4), the steps (5), the ffmpeg commands (6; run again on 2026-12-24 with three synthetic clips, one of another shape and one without sound: 144 of 144 frames, no warning), the calculation (7), the special cases (8) and the limits (9). The points that must not be missed:

- **Takes:** the chosen one, otherwise the newest finished one; script order; no scenes of a replaced script. Both buttons of the card send `PREVIEW`, which skips missing shots and lists them. `FINAL` (refuses and names the shots) stays for the API and makes the same file.
- **Automatic first film:** on `ai.job.finished`, when every shot has a take, no video job of the episode is unfinished and there is no film yet. Later films need a press. It is free.
- **Picture and sound:** 480x854, 720x1280 or 1080x1920 by the most frequent take width (480p stays 480p; a local take of 704 px grows by 2 %); 24 fps; hard cuts; 40 ms sound fades; −16 LUFS for the whole film. HappyWan takes are used whole, except up to 12 empty frames per end; takes of the local model lose 8 frames per end. `sound.txt` can have one line more than `light.txt`; the frames of the picture count.
- **Cancel:** `join.md` promises 5 to 10 seconds, but `onPosition` cannot wait and `work.progress()` rejects with `ClaimLost`. Copying `.catch(() => {})` from `video-package.handler.ts` would leave only the heartbeat of 20 s. The handler aborts its own controller when progress rejects.
- **Laptop:** one ffmpeg at a time, 4 threads, below normal priority; 900 MB of free memory; the calculated disk need plus 500 MB; at most 60 shots and 10 minutes. Estimate for 80 s: 1.5 minutes at 720p, 3 at 1080p.
- **Old films:** only the newest per episode stays, plus any film that is a source of an episode video. Never call `MediaAssetsService.remove` for such a source: it marks the video as failed. A film that was removed and is wanted again needs a new `targetId` (`join.md` section 4), otherwise `enqueue` answers with the old row and no file.
- **File names:** the film is «Завтра тебя хоронят, серия 1.mp4». A single clip has no `originalFilename`, so `files.service.ts` would name the download by a bare id without an ending. Use `dastovia-<last 8 of the id>.<ending by mimeType>`; the first 8 are a time and equal for clips of the same minute.

**On to the episode:** «Сделать видео серии» → `media.setEpisodeSource` (needs `content.edit`), only when `film.canBeEpisodeVideo` (whole, with sound, at least 720 wide). Takes he has not chosen are asked about first: «Взять показанные дубли?» → «Взять» (Use the takes of this film? → Use them), then `studio.selectTake` for each; it refuses a shot whose scene was changed, and then the card names that shot and stops. When the film cannot be used, one line says why: «Снято в 480p. Для зрителей нужно 720p» / "Shot at 480p. Viewers need 720p". Then the yellow button is «К публикации» / Go to publishing: the page of the episode in the admin, for people who may open it and only until the episode is out. The card itself publishes nothing: that stays closed by `production-check.ts` (`PRODUCTION_NOT_CHECKED`) and needs captions.

## 5. Actors in a prompt with several shots
- `cloudPromptOf` stays `[actor lines, text]`. The lines of `actorPrompt()` remain the first paragraph, unchanged, because `splitActorLines` reads them back from there. The composed text follows after an empty line.
- `castOf` matches the chosen actors to the people of the plan by first name, without regard to case or alphabet («Алекс» = Alex). When there is exactly one actor and one person, they are the same even if the names differ; the shots then use the actor's name, as in the "Image" line.
- **A look is never described twice.** A person with a picture disappears from "People:"; the picture decides about face, hair and clothes. A person without a picture keeps the description in words, and `no-photo` tells him that the face may change: with text only, one published 45-second test changed a head at the first cut (OpenArt).
- The studio's shot says "No people in this shot", so an actor does not appear outside.
- Actors and a first-frame photo exclude each other (existing rule of the form). A first frame also removes the studio's shot, because the clip then begins with that photo (`filmOf`, message `first-frame`). Ordinary pictures («Фото» as a sample) change nothing.

## 6. Work packages
Start after the present edits of the form, the board, `script-text.ts` and «Актёры» are committed. Order: 1, then 2 and 3 in either order, then 4. Only the orchestrator edits `app.module.ts` (one import, `StudioTimelineModule`), the status documents and `docs/DECISIONS.md`. It also copies this file, the three studies, the two drafts and the three sets of prompts into the repository first, because the scratchpad may be cleared.

**1. Contracts.** Files: `packages/contracts/src/{one-prompt,one-prompt-words,one-prompt-schema,minors}.ts`, `one-prompt.spec.ts`, `minors.spec.ts`, `ai.ts`, `studio.ts`, `video-studio.ts` (reshoot wordings), `package.json` (both spec files in `test`), `test/one-prompt.*.json`.
Accepted when: `npm test` in the package passes with the thresholds of section 2; his prompt gives the text above letter for letter; old settings without `onePrompt` still parse; `mentionsMinor` finds "a little girl runs", "a boy opens the door", «ей 15 лет» and "malenkaya devochka", and passes "boyfriend", "after 5 years of marriage", «прожили вместе 5 лет» and «Мальчишник».

**2. Backend.** Files: `apps/backend/src/modules/studio/timeline/**`; `modules/media/{media-assets.service,media-views,media.types,render.service,files.service}.ts`, `media/ffmpeg/media-tools.ts` and their specs; `modules/studio/story/story-scenes.service.ts` and a new shared function for "scene of a replaced script"; `modules/studio/shots/shots.service.ts`; `modules/ai/{ai-gateway.service,prompt-safety.service}.ts` and specs; `apps/backend/test/studio-films/**`.
Accepted when: the tests listed in `join.md` section 11 pass (exact frame count, −16 LUFS ±1, cancel within 10 s leaves no file, the same request twice makes one film, too little disk starts no ffmpeg, 404 for strangers, 403 without the right); every route is bound once; `renderJobView` returns `film: null` for other kinds; the estimate, the start and `setShotPrompt` refuse a child in `settings.onePrompt.text` with `PROMPT_BLOCKED` even when the composed prompt does not mention one (`mentionsMinor` only: `check()` on that text would also block a likeness that was already taken out); a clip downloads with a name and `.mp4`.

**3. Clip form.** Files: `apps/web/src/features/video-studio/{ShotCards.tsx,clipRequest.ts,DownloadButton.tsx}` (new; no two names that differ only in case), `Composer.tsx`, `CloudSections.tsx`, `MoreSettings.tsx`, `cloud.ts`, `logic.ts`, `draft.ts`, `Stage.tsx`, their tests, and `studio.json` in ru and en.
Accepted when: his prompt pasted shows three cards and «Создать · ≈ 0,28 $» (fal) without another press, and exactly one job with 11 s and the text above is sent after the price dialog; **for every way of filming the priced and the sent request are the same object, also when he types and presses within 100 ms**; a doubtful prompt shows «Весь ваш текст» and sends every word of it; every card can be changed, removed and restored, and the price follows; «Одним планом» brings the length chips back; two sentences typed into a board shot divide nothing; reload and «Повторить настройки» restore text, cards and actors; a reshoot sends its instruction once; the free model sends his text as before; only one message is visible; cards work by keyboard with targets of 44 px and at 360 px width; both languages complete.

**4. Board.** Files: `apps/web/src/features/studio-board/{FilmCard.tsx,film.ts,useFilm.ts}` and tests (new), `BoardPage.tsx` (one line above the scenes), `logic.ts` and `StoryboardStrip.tsx` (`usableWindow` trims only takes of the local model, as `StudioPreview` already does), `studioScreens.json` in ru and en.
Accepted when: each state of the table in section 4 has a test; the card asks for the job every 2 s only while it waits or runs; a film of 480p offers no «Сделать видео серии»; a changed take shows «Собрать заново»; a real run on the laptop joins two free local takes, plays with sound and downloads under its name.

## 7. What is not promised
- **That HappyWan films this text as written.** Nothing was filmed. His prompt costs $0.28 to try at 480p and needs his yes. That the car was missing because no outside view was asked for is our reading; we did not see the clip. Details he does not write are assumed: Alex sits on the back seat, the car is shown for 3 seconds.
- **That the rules understand every prompt.** See the numbers in section 2. The cards must be looked at; in doubt his own text is sent and the model chooses the cuts, which is safer but not exact.
- **Repairing one shot.** One bad shot means paying for the whole clip again.
- **Russian prompts.** The API reference names only English and Chinese as prompt languages. "Dozens of languages" at Runware is about speech and on-screen text; Alibaba's guide uses the same words without saying which, and Russian is not named. Russian speech over cuts is untested.
- **The same face without an actor's picture,** and **exact cuts:** in published tests (OpenArt, Martini; a few takes each, none vertical) they landed within about half a second. Shots of 3 seconds are shorter than Runware's advice, and two actions in one short shot can blur.
- **Films over 45 seconds from one prompt.** They go through a script and the board.
- **Seamless sound between joined takes.** Every seam has a 40 ms dip, and the noise of rain changes a little. No real HappyWan file has gone through the joining yet.
- **That viewers can see a joined film.** The publication check of studio episodes is not built.
