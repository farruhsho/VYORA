# studio-actors

«Актёры» of a series: the page `/studio/p/[projectId]/actors`, and three things for the composer and the board.
An actor is a character of the API (`packages/contracts/src/characters.ts`): a fictional adult with a name, a short look and
photos of the face and of the full height.

## For the composer

```tsx
import { ActorPicker } from '@/features/studio-actors/ActorPicker';
import { castOfShot } from '@/features/studio-actors/inPicture';
import { actorPrompt, currentCast, splitActorLines } from '@/features/studio-actors/prompt';
import { pickActors, useActors } from '@/features/studio-actors/useActors';
```

| What                                               | Use                                                                                                                                          |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `useActors(projectId)`                             | `{ actors, isPending, error, refetch }`, in the order in which they were made                                                                |
| `<ActorPicker projectId selected onChange max? />` | round portraits, tap to choose. `selected`: ids in the order of the choice. `onChange(ids, actors)`. Someone without photos cannot be chosen |
| `pickActors(actors, ids)`                          | the chosen people again by their ids; a deleted one is left out                                                                              |
| `actorPrompt(actors, present?)`                    | `{ references, lines, shown, leftOut }`. A pure function                                                                                     |
| `castOfShot({ description, prompt }, actors)`      | `{ inPicture, maybe }`: whom the texts of a shot show, and who is named without that being clear. A pure function                            |

`actorPrompt` gives the face and the full height photo of each actor and the English lines that name them:

```
Image 1 is Лена, face. Image 2 is Лена, full body and costume. Same people as in the images: identical faces,
hairstyles and costumes from the first moment to the last.
```

- Pass the pictures that the form already has as `present`: the numbers go on after them. A picture that is there already
  keeps its number and is not returned again.
- `references` go after `present`, in this order. Any other order breaks the numbers.
- Work the lines out when the take is started (and for its price), and put them before the text of the person. Lines kept in
  the text field become wrong with the next added or removed picture.
- `leftOut` names the actors whose photos did not fit (30 pictures in one take): say it before the start. `shown` names those
  who are really on a picture of the take: the price dialog names them and nobody else.
- A shot and a job keep only the finished text and the pictures. `splitActorLines(prompt, pictures)` takes them apart again
  into the words of the person, the people and the own pictures; `currentCast(chosen, all)` gives these people the photos and
  names that the series has now. The clip form uses both (`features/video-studio/ActorsRow.tsx`, `cloud.ts`).
- Whoever shows or checks a stored prompt uses `withoutActorLines`, so the person sees only own words.
- Photos are references, so they go with «Картинки», not together with a first or last frame.

## Who is in the picture

A chosen face is paid for, so a shot opens only with the people whom its texts show. `inPicture.ts` reads the whole shot,
`sights.ts` one sentence.

- The text for the model comes first: people with looks («Inga is a 31-year-old woman…»), then «Opening state» and «Action».
  «No other people» closes the list. The description of the scene («Начало», «Действие», or plain action lines) is read when
  that text names nobody. A shot of a nameless hand stays without actors.
- Spoken words, the sound, the camera, the cut and the title never count. A voice on the phone or off screen is nobody.
- What is not clear goes to `maybe`. Nobody of them is chosen; the clip form and the price dialog say in one line that the text
  names them. Not clear are a face on a photo or a screen, a call, somebody who has gone, died, did not come or does not
  answer, somebody of whom others only speak, everybody else when a hero is «один», and two people with one first name.
- Somebody who is only looked at does not make a hero: «Смотрит на Ингу» is a shot of him. When no text names him, he and the
  person in the title are a `maybe`.
- `names.ts` finds a name in every Russian case and in both alphabets. It knows the rules of the languages and no heroes. A word
  that is also a name («Слава богу», "Will he come?") is in doubt until the shot names the person somewhere else.
- Short names («Саша» for «Александр») are not found, and «Александру» is either of Александр and Александра: write the name as
  the series has it.

## Drawing faces

«Нарисовать 4 лица» and the full height after it: docs/design/VIDEO_STUDIO_SPEC.md, 9.11.

| File                                            | What                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `packages/contracts/src/casting-faces.ts`       | the words for the model: reads the Russian line, writes the four prompts and the one for full height    |
| `packages/contracts/src/casting-faces-rules.ts` | nobody without clothes, nobody who lives: the dialog and the server ask the same functions              |
| `drawing.ts`                                    | `useDrawing`: is the free model there, the rounds of an actor, order, cancel; `choiceOf`: what is shown |
| `DrawPanel.tsx`                                 | the places, the line that says what happens, the button                                                 |
| `LookQuestions.tsx`                             | the short choices that write the line, one question at a time                                           |
| `ActorDialog.tsx`                               | what is chosen, checked and saved                                                                       |

- The drawn picture belongs to an actor, so the first press makes the actor. The chosen face is saved with «Сохранить».
- Another drawn face takes the full height of the former one out of the form (`follow`), and brings it back with that face.
  Every photo that becomes the main face goes through `follow`, also one that was uploaded or taken from the shots.
- The reader leaves open what it does not understand. A new word goes into a table of `casting-faces.ts` with a line in the spec.
- `casting-faces.ts` is imported as `@platform/contracts/dist/casting-faces`: only this dialog needs its tables.

## Rules

- Adults only: the form asks for an age from 25 (`look.ts`), and the server refuses everybody under 18, words about children,
  names of real people, nudity and a likeness (`PROMPT_BLOCKED`).
- Actors belong to one series. The sandbox of the generator is its own project with its own actors, and the clip form says so.
- A photo comes from a file, from «Нарисовать 4 лица» or from «Из кадров». The server takes only pictures of the same series.
- An actor who is in a shot (one of his photos is a picture of it) cannot be deleted. A shot whose person is gone names him.
- The dialog saves everything with one button. `save.ts` sends only the difference, so pressing again after a lost connection
  adds nothing twice. A new actor whose answer was lost is found again by his name. The dialog asks before it closes with
  something changed in it.
