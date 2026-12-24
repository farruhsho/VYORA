# One prompt, one film: handover of the pure files (work package 1, part 1), 2026-12-24
Specification: `docs/design/ONE_PROMPT.md`. Files, all in `packages/contracts/`: `src/{one-prompt,one-prompt-words,one-prompt-schema,minors}.ts`,
`src/{one-prompt,minors}.spec.ts`, `test/one-prompt.{corpus,unseen,third,fresh-a,fresh-b}.json`. All are run by `npm test`.

## Exports
`one-prompt.ts` (no zod, no I/O): types `ShotSize CameraMove Container CameraPlace ClipNote ClipShot ClipPlan Division FilmHow ShotChange`; constant
`ONE_PROMPT` (`maxTextChars` 4000, `maxShots` 22, `shotSec` 2..10, `filmSec` 2..45, `maxActionChars` 400, `maxLineChars` 300).
- `divide(text: string): Division` = `{kind:'film', plan: ClipPlan}` or `{kind:'one'|'script'|'long-text'|'empty'}`. Never throws.
- `filmOf(plan, {firstFrame: boolean}): ClipPlan` begins with his photo when there is one.
- `totalSeconds(plan, how: 'shots'|'story'): number` is the length to price and to send.
- `changeShot(plan, id, {action?, seconds?, side?, line?}): ClipPlan`; id `'whole'` = the card of the whole text, seconds only.
- `removeShot(plan, id)`, `showOutside(plan)`, `keepChanges(before, after)`: each returns a new `ClipPlan`.
- `castOf(plan, actors: readonly string[]): {plan, known, withoutPhoto, asked: {actor, people} | null, idle, roles}`: the same name, his own answer
  (`playedBy(plan, actor, name | null)`, kept in `plan.cast`), or the only one who can be meant. Otherwise `asked`; `idle` play nobody.
- `changesIn(plan, how)`: what was replaced in the text that is really sent.
- `castWithin(plan, actors)`: forgets what he said about everybody else. `roles` of `castOf` names who plays somebody with another name.
- `composeClip(plan, {how, known: readonly string[], sound: boolean}): string` is the text for HappyWan. `how: 'story'` leaves out the sentences of
  removed cards and puts the words of changed cards in (`storyNow`); everything else stays as he wrote it. `retold` says that the words of a card
  are his, `edited` also that only its seconds or its side are. `wholeSeconds` goes with the cards until he sets it (`ownLength`).
- `singleText(text, {noCuts: boolean}): string` for «Одним планом».
- `checkPlan(value: unknown, text: string): string[]`, `[]` = usable. For stored plans and a later text model.
`one-prompt-schema.ts` (zod): `ClipPlanSchema ClipShotSchema ClipLineSchema ClipNoteSchema CameraPlaceSchema`. `minors.ts`: `minorIn(text: string): string | null`, the
words it found, and `mentionsMinor(text: string): boolean`.

## Text, cards, request (one pure function `clipRequest(values)` for price, estimate, autosave and start)
```ts
const division = divide(text);                              // at most 600 ms after the last key
if (division.kind !== 'film') return { prompt: singleText(text, { noCuts: false }) }; // his length chips; empty, script, long-text: message, blocked
let plan = filmOf(division.plan, { firstFrame });
if (old) plan = keepChanges(old, plan);                     // his changes survive further typing
const cast = castOf(plan, actorNames);                      // cast.withoutPhoto: say it on the form
const how = plan.sure ? 'shots' : 'story';                  // the start value; he may switch it
const prompt = composeClip(cast.plan, { how, known: cast.known, sound });
const durationSec = totalSeconds(cast.plan, how);           // always equals the last time in the text
```
- `too-long` stops the cards only. The whole text always fits into 45 s with the outside view, so such a plan starts as 'story'. More than 22
  shots: store `plan: null` with a job; a draft keeps them.
- Unsure: show the card «Снимем по порядку, как вы написали» (`plan.wholeSeconds`), it sends every word of his. Sure: show the cards. Always show them before payment.
- `offerOutside` → the button «Добавить вид снаружи» → `showOutside(plan)`. `changed` → what was replaced. `who-speaks` → ask who speaks.
- Inside or outside on a card: `sideOf(shot.at)`.
- Load lazily: `await import('@platform/contracts/dist/one-prompt')`. Minified 343 KB, 132 KB gzip. Do not add it to `index.ts` for that reason.

## Wired (packages 2 and 3)
- Form: `apps/web/src/features/video-studio/`. `clipPlan.ts` keeps the cards of one text, `clipRequest.ts` makes the only request (price, estimate,
  autosave, «Что получит модель», start), `ShotCards.tsx` and `ShotCard.tsx` show them. Tests of the whole form: `Composer.onePrompt.test.tsx`.
- The rules are loaded when a text needs them (`loadClipTools`). The first files of `/studio/generate` grew by 7.6 KB gzip without them;
  `firstBundle.test.ts` fails when a file of the page imports them as a value. While they are on their way the button waits and names no price. When
  they cannot be loaded, a new text is filmed without cards, a shot that has cards waits, and «Повторить» loads them again.
- `settings.onePrompt = {text, how, plan}` is stored with a shot and a job (`one-prompt-schema.ts`), read back with `checkPlan`. No seller receives it.
- Server: `prompt-safety.service.ts` uses `mentionsMinor`, also on `settings.onePrompt.text`.
- `rejectTagToInstruction(tags, {hasCuts: true})` for clips with cuts. `sideOf(at)` is exported.
- `isOutsideRewritten(plan)`: he changed the words of the studio's opening card. `keepChanges` keeps them then.
- `castOf`: the whole text keeps his names, so it ends with "In this story Anna is Лена from the images." when the actor has another name.
- `one-prompt.ts` imports `isPromptByRule` from `script-text.ts`: run the tests again when that file changes.

## Doubts that were added after the review of the form
Any of these sends the whole text: words of his that stand nowhere in what the model would get (`unsaid`: looks before a role, a thing nobody drew);
two kinds of vehicles in one film (a plane, then a car); English without verb endings ("girl find old phone"); a line without its end; a length he
wishes that the shots cannot take. Repaired instead of doubted: who sits at the wheel, a vehicle that is the subject or has somebody in front of it
is filmed from outside, voices on the phone are off-screen, «Имя: фраза» is a line, a "Negative prompt" says every item ("No rain. No cars."), a
length he writes is met, the request («Сделай чёрно-белый страшный ролик») stays in the whole text and goes into the look of the cards.

## How far to trust it
Prompts the rules had never seen, first run: `fresh-b` (20) 3 right and sure, 16 unsure, 1 sure and wrong. 130 others: 64 sure, 11 of them wrong.
46 of the review of the form: 20 sure, 8 of them seriously wrong, 6 of these with a vehicle. After the repair 20 new prompts with vehicles, read by the
person who repaired it: 9 sure, 1 with a wrong speaker (repaired after), 1 with a camera on the wrong side, 11 unsure. So expect half unsure, and
one sure plan in six to eight with a fault: that is why the cards and the shots in the price dialog are there. The thresholds in the spec are higher
because they are tuned. 4,000 characters: 20 to 50 ms, up to 140 ms on the very first call; 1,000 quotes in one text: 200 ms.

## Weak spots, one example each
- Story knowledge, sure and wrong: 'Two men argue in front of a restaurant. The cook drops a pan.' → the cook stands in the street.
- Camera, sure: «Он выключает фары и сворачивает в лес» → follows the man on foot; people on the front seats are "on the back seat" for the camera.
- Which "he", unsure: «Ему приходит фото: его жена целует его брата. «Разворачивай», — говорит он» → speaker «Брат».
- English inside a Russian text, unsure: «Кухня. She takes the ticket.» → the sentence lands in the style, not in a shot.
- Backstory, unsure: «История такая: Нина работает швеёй десять лет.» → becomes a shot.
- Russian in Latin letters without full stops, unsure and badly cut: 'pyot kofe zahodit muzhchina' → «Кофе заходит мужчина». Send the whole text.
- 'Inside a hospital…' without a word about the outside → no outside view, only the button «Добавить вид снаружи».
- `singleText` keeps brands: nothing is divided, so there is no place that would show him the replacement.
- `mentionsMinor` refuses '16-year-old whisky', 'no children' and the surname «Малышкина»; a child who is only implied is not found.
- A camera wish for one shot ("locked-off wide for shot 1", n03) lands in the look of all shots.
