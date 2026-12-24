# One prompt, one film: handover of the pure files (work package 1, part 1), 2026-12-24
Specification: `docs/design/ONE_PROMPT.md`. Files, all in `packages/contracts/`: `src/{one-prompt,one-prompt-words,one-prompt-schema,minors}.ts`,
`src/{one-prompt,minors}.spec.ts`, `test/one-prompt.{corpus,unseen,third,fresh-a,fresh-b}.json`. 138 tests pass. Nothing is committed or wired.

## Exports
`one-prompt.ts` (no zod, no I/O): types `ShotSize CameraMove Container CameraPlace ClipNote ClipShot ClipPlan Division FilmHow ShotChange`; constant
`ONE_PROMPT` (`maxTextChars` 4000, `maxShots` 22, `shotSec` 2..10, `filmSec` 2..45, `maxActionChars` 400, `maxLineChars` 300).
- `divide(text: string): Division` = `{kind:'film', plan: ClipPlan}` or `{kind:'one'|'script'|'long-text'|'empty'}`. Never throws.
- `filmOf(plan, {firstFrame: boolean}): ClipPlan` begins with his photo when there is one.
- `totalSeconds(plan, how: 'shots'|'story'): number` is the length to price and to send.
- `changeShot(plan, id, {action?, seconds?, side?, line?}): ClipPlan`; id `'whole'` = the card «Весь ваш текст», seconds only.
- `removeShot(plan, id)`, `showOutside(plan)`, `keepChanges(before, after)`: each returns a new `ClipPlan`.
- `castOf(plan, actors: readonly string[]): {plan, known: string[], withoutPhoto: string[]}`.
- `composeClip(plan, {how, known: readonly string[], sound: boolean}): string` is the text for HappyWan.
- `singleText(text, {noCuts: boolean}): string` for «Одним планом».
- `checkPlan(value: unknown, text: string): string[]`, `[]` = usable. For stored plans and a later text model.
`one-prompt-schema.ts` (zod): `ClipPlanSchema ClipShotSchema ClipLineSchema ClipNoteSchema CameraPlaceSchema`. `minors.ts`: `mentionsMinor(text: string): boolean`.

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
- Block the button when `prompt.length > 4000`, `plan.notes` has `too-long`, or `plan.shots.length > 22` (then store `plan: null`).
- Unsure: show «Весь ваш текст» (`plan.wholeSeconds`), it sends every word of his. Sure: show the cards. Always show them before payment.
- `offerOutside` → the button «Показать снаружи» → `showOutside(plan)`. `changed` → what was replaced. `who-speaks` → ask who speaks.
- Inside or outside on a card: `/\.outside$|^open\./.test(shot.at)`; the function `sideOf` exists in one-prompt.ts, export it instead of copying it.
- Load lazily: `await import('@platform/contracts/dist/one-prompt')`. Minified 343 KB, 132 KB gzip. Do not add it to `index.ts` for that reason.

## Still to wire
- `package.json`, script `test`: add `dist/one-prompt.spec.js dist/minors.spec.js`. Until then `npm test` runs none of the new tests.
- `ai.ts`, `GenerationSettingsSchema`: `onePrompt: z.strictObject({ text: text(1, 4_000), how: z.enum(['shots','story','single']), plan: ClipPlanSchema.nullable() })`
  (the object is `.partial()`, so old settings still parse). Read it back with `checkPlan(plan, text)`; not `[]` → divide again.
- `studio.ts`: `timelineVersion` optional in `CreateRenderRequestSchema`, `film` nullable in `RenderJobSchema`: `docs/design/one-prompt/join.md` section 4.
- `video-studio.ts`: `rejectTagToInstruction` needs other wordings for clips with cuts ("same person from the first to the last frame" is wrong for an
  outside view without people); `HAPPYWAN.durationSec` 2..45 already fits.
- Server: `prompt-safety.service.ts` uses `mentionsMinor(raw text)` instead of `MINOR_TERMS` and `hasRussianMinorAge`, also on `settings.onePrompt.text`.
- `one-prompt.ts` imports `isPromptByRule` from `script-text.ts`: run the tests again when that file changes.

## How far to trust it
Prompts the rules had never seen, first run: `fresh-b` (20) 3 right and sure, 16 unsure, 1 sure and wrong. My 130 others: 64 sure, 11 of them wrong;
the last 26: 16 sure, 2 wrong. So expect about half unsure, and one sure plan in six to eight with a fault. The thresholds in the spec are higher
because they are tuned. 4,000 characters: 20 to 50 ms, up to 140 ms on the very first call; 1,000 quotes in one text: 200 ms.

## Weak spots, one example each
- Story knowledge, sure and wrong: 'Two men argue in front of a restaurant. The cook drops a pan.' → the cook stands in the street.
- Which "he", unsure: «Ему приходит фото: его жена целует его брата. «Разворачивай», — говорит он» → speaker «Брат».
- English inside a Russian text, unsure: «Кухня. She takes the ticket.» → the sentence lands in the style, not in a shot.
- Backstory, unsure: «История такая: Нина работает швеёй десять лет.» → becomes a shot.
- Russian in Latin letters without full stops, unsure and badly cut: 'pyot kofe zahodit muzhchina' → «Кофе заходит мужчина». Send the whole text.
- 'Inside a hospital…' without a word about the outside → no outside view, only the button «Показать снаружи».
- `mentionsMinor` refuses '16-year-old whisky' and the surname «Малышкина»; a child who is only implied is not found.
