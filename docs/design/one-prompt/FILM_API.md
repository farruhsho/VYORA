# The film of an episode: what the card «Фильм» needs (backend is ready, nothing here costs money)

Types: `RenderJob`, `RenderFilm`, `FilmNote`, `CreateRenderRequest` from `@platform/contracts`; routes are `api.studio.*`.

| Route | Who | Body → answer |
|---|---|---|
| `createRender` POST `/studio/episodes/:episodeId/renders` | `studio.generate` | `{ kind: 'EPISODE_ASSEMBLY', quality: 'PREVIEW' }` + Idempotency-Key → 202 `RenderJob` |
| `listRenders` GET `/studio/renders?episodeId=…&kind=EPISODE_ASSEMBLY&limit=1` | read, or `ai.queue.manage` | newest film of the episode: `items[0]`, or none |
| `getRender` GET `/studio/renders/:renderId` | same | `RenderJob`; ask every 2 s while QUEUED or RUNNING |
| `cancelRender` POST `…/:renderId/cancel` | `studio.generate`, or `ai.queue.manage` | → `RenderJob` |
| `retryRender` POST `…/:renderId/retry` | `studio.generate` | same takes, same job → 202 `RenderJob`. Only after FAILED or CANCELLED |

`quality: 'FINAL'` makes the same file, but refuses anything missing, not chosen or under 720 lines. The card sends PREVIEW.
Pressing twice, or asking for the same takes again, gives the same film. Asking for other takes stops the film that waits or runs.

## States
- no item: no film yet → «Собрать серию». `status` QUEUED: «Ждёт очереди»; RUNNING: `progressPct` (0–99) + «Отменить».
  `cancelRequestedAt` set while RUNNING: «Останавливаю…», it takes some seconds.
- SUCCEEDED: `outputs[0].assetId` is the MP4 → `api.media.createAssetAccessUrl` (`INLINE` to play, `ATTACHMENT` to download; the
  file is called «Название, серия 1.mp4»). `outputs: []`: the file was removed because a newer film exists → «Собрать заново».
- CANCELLED: «Отменено» + «Собрать серию» (or retry). FAILED: text by `errorCode` + «Повторить» (`retryRender`).
- `film.isOutdated`: other takes or shots stand on the board now → «Вы выбрали другие дубли» + «Собрать заново» (`createRender`).
- `film.canBeEpisodeVideo` → offer «Сделать видео серии»: `api.media.setEpisodeSource({ params: { episodeId }, body: { assetId } })`.
  False when something is missing, under 720 lines, without any sound, or without a file.
- `film.skippedShotIds`: shots on the board without a usable take. `film.missing`: what is not on the board at all:
  `{ sceneNumber: 2, shotNumber: null }` «Нет сцены 2», `{ sceneNumber: 2, shotNumber: 3 }` «Нет кадра 2.3». Show both: the film is not whole.
- `film.notes` (`code` + `shotId`): NO_SOUND, QUIET, TRIMMED (empty edges cut), PADDED (black bars), BLACK (nothing to see in the
  take), LIGHT_JUMP (light changes at the cut before it). Hints, not errors.

## `errorCode` of a FAILED film (numbers and shots are only in the English `errorMessage`)
- DISK_FULL «Not enough disk space. Free 2 GB»; MEMORY_LOW «Not enough memory. Close other programs»
- TAKE_NOT_READABLE «Shot 2.3 does not open. Film it again»: the file is lost or damaged
- TAKE_BLACK «Shot 2.3 is black. Film it again»: only for FINAL
- anything else (WORKER_LOST, FILM_LENGTH_WRONG, NO_EPISODE, MediaToolError, …): «Не получилось. Повторите»

## Refused requests: 409 `INVALID_STATE`, `details.currentState` = `CODE` or `CODE:argument`
- create: NO_TAKES, RIGHTS_DIFFER:1.3, TOO_MANY_SHOTS:60, FILM_TOO_LONG:10 (minutes), SANDBOX, LANGUAGE_NOT_AVAILABLE,
  TIMELINE_NOT_AVAILABLE, `<KIND>_NOT_AVAILABLE`; only for FINAL: SCENES_NOT_READY:2,5 then SHOTS_NOT_READY:1.1,2.3, and TAKE_BLACK:1.2
- retry: SHOTS_NOT_READY:1.1 (its take was blocked or deleted since: choose another take and use `createRender`), NO_PLAN, or the
  present status. cancel: the present status, when the film has just ended → ask `getRender` again.
- 403 without the right, 404 for projects of other people and deleted episodes.

## The first film starts by itself: no line has to be added anywhere
`timeline/film-events.ts` listens to `ai.job.finished`, and `StudioTimelineModule` is already in `app.module.ts`. It starts once per
episode, when every scene of the approved script is on the board, every shot has a take and no video job is open. After any earlier
film (also failed or cancelled) only a person starts one. The web shows it by asking `listRenders` again when a video job ends.
For the owner of `story-scenes.service.ts`: use `isOfReplacedScript(version)` from `../timeline/replaced-script` in `staleReasons`.
