# One prompt, one film: the joining

Design, 2026-12-24. Nothing in the repository was changed. Every ffmpeg command in section 6 was run on this laptop on small clips; section 12 says exactly what was and was not tested. Paths are relative to `C:/project/dastovia-studio`.

## 1. Answer first

1. **Up to 45 seconds nothing is joined.** One HappyWan clip with cuts inside is the film. It needs only a «Скачать» button, which the studio does not have today.
2. **Longer films, and the board of an episode, are joined by the job kind `EPISODE_ASSEMBLY`.** It is already in the database and has no handler yet. Table `render_jobs`, queue `media.render`. **No migration.**
3. **The route exists in the contract:** `POST /studio/episodes/:episodeId/renders`. It needs one field made optional and one field added to the answer.
4. **The first film starts by itself** when the last take of the episode arrives. After that, one press.
5. **It is free and fast enough:** 80 seconds of film take about 1.5 minutes at 720p and about 3 minutes at 1080p (estimated from measured parts), with at most 460 MB of memory.
6. **The film becomes the video of the episode through a path that already works:** `PUT /media/episodes/:episodeId/source`. It takes only films at least 720 pixels wide, so a film from 480p takes is for watching and downloading.
7. **Publishing a studio episode stays blocked** by an existing check that this design does not remove (section 10).

**The most important advice for smoothness:** make few seams. Inside one HappyWan clip the rain and the light run on through the cuts. Between two separate takes the background sound always changes a little. An 80-second episode shot as 2 to 4 clips with cuts inside has 1 to 3 seams; as 16 takes of 5 seconds it has 15. The price is that one bad shot means paying for its whole clip again.

## 2. The two cases

| | (a) Up to 45 s | (b) Longer, or separate takes |
|---|---|---|
| What is shot | one clip, cuts inside | one clip per shot of the board; a "shot" may itself be a clip with several cuts |
| Joining | none | `EPISODE_ASSEMBLY` |
| Where it is seen | the clip in «Снять клип» | card «Фильм» on the board |
| New work | «Скачать» | everything below |

A prompt that needs more than 45 seconds becomes an ordinary project with one episode, scenes and shots. There is no second joining for it. The seam between two clips belongs where place or time changes, not in the middle of a movement; that is a job for whoever divides the prompt.

A board with one shot goes through the same job, so that there is one path to the episode. It gets the common loudness and the exact size.

## 3. What carries it

| Need | Existing part |
|---|---|
| Job, progress, attempts, cancel, dead worker | `render_jobs`, `apps/backend/src/modules/media/render.service.ts` |
| Handler | `RenderHandlers.add()`; its comment already expects one from `studio` |
| ffmpeg without a shell, with stop and position | `media/ffmpeg/media-tools.ts` |
| Loudness in two passes | `media/ffmpeg/loudness.ts` |
| Work folder deleted whatever happens | `media/work-directory.ts` |
| Storing a file with checks | pattern `storePicture` in `media/media-assets.service.ts` |
| Player and download | `media.createAssetAccessUrl` (`INLINE`, `ATTACHMENT`), the local server answers ranges, so seeking works |
| Video of the episode | `EpisodeMediaService.setSource` |

There is **no timeline table**. The contract has timeline schemas, but nothing stores them. So the plan of a film is frozen in `render_jobs.params`:

```ts
interface FilmParams {
  targetId: string;            // episode id
  quality: 'PREVIEW' | 'FINAL';
  pipeline: 1;                 // raise when the graphs change
  fps: 24; width: number; height: number; targetLufs: number;
  takes: { shotId: string; sceneNumber: number; shotNumber: number;
           resultId: string; assetId: string; sha256: string;
           trim: 'MEASURED' | 'RECIPE'; fit: 'COVER' | 'PAD' }[];
  skipped: { shotId: string; sceneNumber: number; shotNumber: number; reason: 'NO_TAKE' | 'NOT_USABLE' }[];
  report?: FilmReport;         // written with the result: frames, trims, gains, notes
}
```

Choosing another take while the film is being joined changes nothing in it.

## 4. Route and contract

New module `apps/backend/src/modules/studio/timeline/`. It binds five routes that are in the contract and bound nowhere: `studio.createRender`, `getRender`, `listRenders`, `cancelRender`, `retryRender`. `streamRender` stays unbound; the web asks `getRender` every 2 seconds.

Changes in `packages/contracts/src/studio.ts`, both additive:

```ts
// CreateRenderRequestSchema, EPISODE_ASSEMBLY
timelineVersion: z.int().min(1).optional(),   // left out: the chosen takes in the order of the script

// RenderJobSchema, null for every other kind
film: z.object({
  takes: z.array(z.object({ shotId: IdSchema, resultId: IdSchema })),
  skippedShotIds: z.array(IdSchema),
  width: z.int(), height: z.int(), durationMs: z.int().nullable(),
  /** Whole, at least 720 wide, with sound. */
  canBeEpisodeVideo: z.boolean(),
  notes: z.array(z.object({ code: z.enum(['NO_SOUND', 'QUIET', 'TRIMMED', 'PADDED', 'BLACK', 'LIGHT_JUMP']),
                            shotId: IdSchema })),
}).nullable(),
```

A given `timelineVersion`, another language than the original, or another `kind` in the body answers `INVALID_STATE` until those are built.

**`quality` does not make two files.** Both values give the same film from the same takes. `PREVIEW` skips what is missing and lists it. `FINAL` refuses with `INVALID_STATE` and names the shots. The comment "a fast low-resolution file" in the contract must be corrected: two files would cost the disk twice and save one minute. The person never sees this choice.

### Which takes

1. Scenes of the episode, without those of a replaced script. The server already compares this in `story-scenes.service.ts` (`approvedVersionNo !== version`); take that comparison out into one function and use it in both places.
2. Order: scene number, creation of the scene, shot number (as `ShotsService.list`).
3. For each shot the chosen take. Without a choice, the newest finished one.
4. A take counts when its file is `READY`, it is not `BLOCKED`, and it belongs to this shot.

### Idempotency

- Two clicks: `keyStore: 'staff_operations'`, `StaffOperationsService.once`.
- Same film: `inputHash = contentHash({ pipeline, fps, width, height, targetLufs, takes: [{ shotId, sha256, trim, fit }] })`, `targetId = episodeId`. `RenderService.enqueue` then runs equal work once, and starts a failed or cancelled row again. `quality` is not part of the hash; a `FINAL` request for a film that exists as `PREVIEW` sets `params.quality` and returns it at once.
- **One trap.** When an old film was deleted to save disk and the person goes back to those takes, the row says `SUCCEEDED` and its file is gone. The service checks this first and uses `targetId = "<episodeId>:<n>"`, where n counts such rows.
- Another film of the same episode still waits or runs: the new request cancels it.

### Automatic start

A listener on `ai.job.finished` (as `ShotsJobEvents` has) asks for a `PREVIEW` when all four are true: the job was a successful video of a shot; no other video job of the episode is unfinished; every shot has a take; the episode has no film yet. An event that arrives twice does no harm. Later films need a press, so that retakes do not keep the laptop busy.

### Access and audit

| Route | Who |
|---|---|
| create, retry | `studio.generate` and member of the project (`ShotAccess.episode`; others get 404) |
| get, list | `studio.project.read` in own projects, or `ai.queue.manage` |
| cancel | `studio.generate` in own projects, or `ai.queue.manage` |
| the file itself | project membership, checked by `FileAccessService`; every link is audited as `media.asset.open` |

Audit records: `studio.render.create` (episode, takes, skipped shots), `studio.render.cancel`. Making it the video of the episode is audited already as `media.episode.set_source`.

## 5. The job, step by step

One ffmpeg at a time and one take at a time, so memory and disk do not grow with the number of shots.

| Step | Progress | What |
|---|---|---|
| 0 | 0 | Check free disk and memory, the number of shots and the length |
| 1 | to 20 % | Fetch each take, analyse it, delete it |
| 2 | 20 | Pure calculation: trims, gains, total frames |
| 3 | to 85 % | Fetch each take again, write `v001.mp4` and `a001.wav`, delete it |
| 4 | to 95 % | Join the sound, measure the loudness, write `film.mp4` |
| 5 | 97 | Count packets and compare with the plan, else `FILM_LENGTH_WRONG` |
| 6 | 99 | Store the file, then in one transaction: the asset, the report, removal of older films |

The gain of a take depends on all the others, so all are analysed before the first is written. On the laptop storage and work folder are the same disk, so fetching twice costs nothing noticeable.

`work.progress()` is called at least every 5 seconds from `onPosition`. That call is also what notices a cancel.

**Size of the film:** always one of the HappyWan 9:16 sizes. The most frequent take width decides, a tie goes to the larger: from 1040 px `1080x1920`, from 700 px `720x1280`, below `480x854`. A local take of 704x1280 therefore grows by 2 %. Nothing else is enlarged to look like more than it is: a 480p film stays 480p.

**24 frames a second and 48 kHz** give exactly 2000 sound samples per frame. All cuts are counted in frames, so sound and picture cannot drift apart.

## 6. The ffmpeg commands

All run through `MediaTools.ffmpeg` with `cwd` = work folder and relative names (a `C:` inside a filter would need escaping). `MediaTools` adds `-hide_banner -nostdin -nostats -y -progress pipe:1`.

Letters: `I` first kept frame, `T` frame after the last kept one, `N = T − I`, `W`, `H` size of the film, `G` gain in dB, `S` = all frames × 2000.

### 6.1 Analyse one take

```
-v info -threads 2 -filter_threads 1 -protocol_whitelist file,pipe -i source
-filter_complex "
 [0:v:0]fps=24:start_time=0,scale=180:-2:flags=bilinear,format=yuv420p,
  blackdetect=d=0.04:pic_th=0.98:pix_th=0.06,freezedetect=n=0.0005:d=0.12,
  signalstats,metadata=mode=print:key=lavfi.signalstats.YAVG:file=light.txt[v];
 [0:a:0]aresample=48000:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,
  ebur128=peak=true:framelog=quiet,asetnsamples=n=2000:p=1,
  astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=RMS_level,
  ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=sound.txt[a]"
-map [v] -f null - -map [a] -f null -
```

- The log gives `black_start`, `black_end`, `freeze_start`, `freeze_end`, `I:` (loudness) and `Peak:`. A freeze that lasts to the end has no `freeze_end`.
- `light.txt` has one line per frame, so it also gives the exact number of frames. `sound.txt` has the sound level of each frame. They are files because `-progress` uses the standard output.
- Without a sound track, leave out the second chain and its output.

### 6.2 One segment

```
-v error -threads 4 -filter_threads 2 -protocol_whitelist file,pipe -i source
-filter_complex "
 [0:v:0]fps=24:start_time=0,trim=start_frame=I:end_frame=T,setpts=PTS-STARTPTS,
  scale=W:H:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd:out_color_matrix=bt709:out_range=tv,
  crop=W:H,setsar=1,format=yuv420p,
  setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709[v];
 [0:a:0]aresample=48000:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,
  atrim=start_sample=I*2000:end_sample=T*2000,asetpts=PTS-STARTPTS,volume=GdB,
  apad=whole_len=N*2000,atrim=end_sample=N*2000,
  afade=t=in:ss=0:ns=1920:curve=qsin,afade=t=out:ss=N*2000-1920:ns=1920:curve=qsin[a]"
-map [v] -frames:v N -an -c:v libx264 -preset fast -crf 18 -maxrate 12M -bufsize 24M
 -profile:v high -g 48 -bf 2 -flags +cgop -x264-params rc-lookahead=24 -threads 4
 -video_track_timescale 12288 -map_metadata -1 v001.mp4
-map [a] -vn -c:a pcm_s24le -map_metadata -1 a001.wav
```

- Write the products as numbers (`I*2000` and so on); ffmpeg does not calculate them here.
- `-maxrate`: 6M at 480p, 12M at 720p, 25M at 1080p, `-bufsize` twice that. It makes the disk check in section 7 a real limit.
- 1920 samples are 40 ms.
- **No sound in the take:** the second chain becomes `anullsrc=r=48000:cl=stereo,atrim=end_sample=N*2000[a]`.
- **Another shape** (`fit: PAD`): instead of `scale…,crop=W:H` use `scale=W:H:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos+accurate_rnd:out_color_matrix=bt709:out_range=tv,pad=W:H:(ow-iw)/2:(oh-ih)/2:black`.

### 6.3 The film

`v.txt` and `a.txt` hold one line `file 'v001.mp4'` or `file 'a001.wav'` per segment.

```
-v error -f concat -safe 0 -protocol_whitelist file,pipe -i a.txt -c copy film.wav
```

Then `measureLoudness(tools, 'film.wav', target, …)` with the setting `qc.loudness_lufs` (−16), and:

```
-v warning -f concat -safe 0 -protocol_whitelist file,pipe -i v.txt
-protocol_whitelist file,pipe -i film.wav
-map 0:v:0 -map 1:a:0 -c:v copy
-bsf:v setts=pts=round(PTS/512)*512:dts=round(DTS/512)*512:duration=512
-af "<loudnessFilter(measured, target)>,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,
     apad=whole_len=S,atrim=end_sample=S"
-c:a aac -b:a 256k -map_metadata -1 -movflags +faststart film.mp4
```

- The picture is not encoded a second time. This is the method of the lab episode «РАНГ: ПЕПЕЛ» (`cut/edit.py`), which gave exactly 1656 frames. 512 ticks at 12288 are one frame.
- `measureLoudness` returns null for a silent film. Then leave the loudness filter out.

### 6.4 The check

```
ffprobe -count_packets -show_entries stream=codec_type,start_time,duration,nb_read_packets,width,height film.mp4
```

The number of video packets must equal the sum of all `N`, and both streams must start at 0.

## 7. Rules in the calculation

**Empty start and end.** A frame at an edge is empty when it is black or identical to its neighbour, **and** nothing is heard there: its level is at most −50 dBFS, or at least 15 dB below the loudest frame of the take. At most 12 frames (0.5 s) go from each end, at least 24 frames stay. A word is therefore never cut by this rule. Of a still stretch, one frame stays.

**Takes of the local model** (ComfyUI, no sound of their own) lose 8 frames at each end, as «Смотреть подряд» does now (`TRIM_FRAMES`). For HappyWan that blind cut would be wrong, because its takes speak. The strip needs the same distinction.

**The whole take is used.** It is not cut down to the planned length of the shot, because that can cut a sentence.

**Loudness of the takes.** `M` = median loudness of all takes above −45 LUFS. Gain `G = (M − I) / 2`, at most 4 dB up or down, and never so much that the peak passes −1 dBTP. Half the distance, so a whisper stays quieter than a shout. A take below −45 LUFS is left alone and noted. Then the whole film goes to −16 LUFS. These numbers are my choice and need one listen on real HappyWan sound.

**Brightness is only measured, never corrected.** Measuring is free (`light.txt` is there anyway). Correcting is not safe: scenes change light on purpose. Ten real clips of the lab became darker by 6 to 60 steps of 255 within three seconds, so a "matched" cut would drift apart again. When the last and first 6 frames at a cut inside one scene differ by more than 30, a note `LIGHT_JUMP` appears under «Подробнее».

**Cuts are hard cuts.** No dissolves and no iris. (The word "iris" in the lab scripts means repairing the colour of an eye, not a transition.)

**What 40 ms fades can and cannot do.** They remove the click. In steady rain they leave a very short dip at each seam. A bed of rain under the whole film would hide it, but the studio has no sound library yet. Few seams are the better cure.

## 8. When something is not as expected

| Case | `PREVIEW` (what the card does) | `FINAL` |
|---|---|---|
| A shot has no take | skipped and listed | refused, shot named |
| No shot has a take | refused | refused |
| No chosen take, but finished ones | newest is used | refused, shot named |
| Another 9:16 size | fitted to the film size | the same; below 700 px wide refused |
| Slightly another ratio (up to 5 %) | enlarged and cropped | the same |
| Another shape, e.g. 16:9 | black bars, note `PADDED` | refused |
| Another frame rate | converted to 24 by `fps=24` | the same |
| No sound | silence of the exact length, note | the same |
| Sound shorter or longer than the picture | filled up or cut to the picture | the same |
| The whole take is black | stays in, note `BLACK` | refused by the job, `TAKE_BLACK` |
| File missing or damaged | job fails, `TAKE_NOT_READABLE` with the shot | the same |
| Any test take | the film is marked as a test | the same |
| A take whose rights are not `ORIGINAL_AI` | refused, `RIGHTS_DIFFER` | the same |

The last case cannot happen today, since every take comes from `importGenerated`. The film gets one rights record, so a mixture must not be guessed.

## 9. Limits of the laptop

Measured on this machine (i7-13650HX, 16 GB) with 5 seconds of the finished lab episode, 4 threads:

| Size | Time for 5 s of film | Peak memory | File |
|---|---|---|---|
| 720x1280, `fast` | 3.0 s | 265 MB | 4.8 MB |
| 1080x1920, `fast` | 6.7 s | 446 MB | 13 MB |
| 720x1280, `medium` | 4.3 s | 270 MB | 4.8 MB |
| 1080x1920, `medium` | 9.2 s | 459 MB | 12.8 MB |

`fast` gives the same size in less time, so it is chosen. The analysis read 45 seconds of 1080p in 13 seconds.

- **Disk.** Highest use in the work folder: `2 × seconds × maxrate / 8 + seconds × 0.6 MB`, plus the largest take; in the storage: `seconds × maxrate / 8`. For 80 seconds at 720p that is at most 288 + 120 MB, at 1080p at most 548 + 250 MB, plus one take. The measured clips needed two thirds of this limit at 720p and four fifths at 1080p. Before the start, `fs.statfs` must show this much **plus 500 MB that stay free**, because the database lives on the same disk. Both folders on one disk: add them. Otherwise `PermanentJobError('DISK_FULL')`, which is not repeated by itself.
- **Memory.** Before each encode at least 900 MB free (`os.freemem()`), the limit that worked in the lab. If not, wait up to 5 minutes, then `MEMORY_LOW`, which is tried again.
- **Processor.** ffmpeg runs below normal priority, so the laptop stays usable: `os.setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL)` as a new option `isBackground` of `MediaTools`.
- **One at a time.** The queue `media.render` has concurrency 1. A film can wait behind the packaging of another episode; the card then says «В очереди».
- **Size of a job.** At most 60 shots and 10 minutes. Each ffmpeg call may take 60 seconds plus 20 times the length of its take. Queue limit 60 minutes, 2 attempts.
- **Old films.** An episode keeps its newest film and every film that is the source of its video (`video_assets.source_asset_id`) or a file of an episode. Older ones are removed with `MediaAssetsService.remove`. **Never call it for a source: it marks the video of the episode as failed.** A removed film can be made again for free from the same takes.

**Cancel.** A waiting job ends at once. A running one stops within 5 to 10 seconds: the next progress call notices it, ffmpeg is killed, the work folder is deleted. The film is stored last, so nothing remains. One gap: a cancel between storing and the transaction would leave a file without a row. `RenderResult` therefore gets an optional `discard()`, which `RenderService.run` calls when the transaction fails.

## 10. Where the owner sees it, and the way to the episode

New component `FilmCard.tsx` in `apps/web/src/features/studio-board`, one line in `BoardPage.tsx`. It stands above the scenes, because it is the next step, and appears with the first take.

| State | Text | Buttons |
|---|---|---|
| Some takes missing | «Снято 14 из 16» | «Склеить что есть» |
| All there, no film | «Всё снято» | «Собрать фильм» with «Бесплатно · около 2 минут» |
| Waiting | «В очереди» | «Отменить» |
| Running | «Собираю фильм · 40 %» with a bar | «Отменить» |
| Ready | player 9:16 with sound, length | «Скачать», «Сделать видео серии» |
| Ready, takes changed since | «Вы выбрали другие дубли» | «Собрать заново» |
| Shots skipped | «Без кадров 2.3 и 4.1» | «Открыть кадр 2.3» |
| Failed | one line from the table below | «Повторить» |

Everything else (what was trimmed, quiet takes, jumps of light) is under «Подробнее». The card finds the film with `listRenders?episodeId=…&kind=EPISODE_ASSEMBLY&limit=1`. The web compares `film.takes` with the takes on the board to know whether the film is out of date. «Смотреть подряд» stays for boards without a film.

| Code | Text |
|---|---|
| `DISK_FULL` | «Мало места на диске. Освободите 1 ГБ» (the real number) |
| `MEMORY_LOW` | «Не хватает памяти. Закройте лишние программы» |
| `TAKE_NOT_READABLE` | «Не открывается кадр 2.3. Снимите его снова» |
| `TAKE_BLACK` | «Кадр 2.3 чёрный. Снимите его снова» |
| others | «Не получилось собрать. Попробуйте ещё раз» |

**«Скачать»** asks `media.createAssetAccessUrl` with `ATTACHMENT`. The film needs `originalFilename`, for example «Завтра тебя хоронят, серия 1.mp4»; without it the file is named after its id. The same button belongs on a finished single clip (case a).

**«Сделать видео серии»**

1. If some takes in the film were not chosen: «Взять показанные дубли?» → «Взять». The web calls the existing `studio.selectTake` for each.
2. `media.setEpisodeSource({ episodeId, assetId })`, permission `content.edit`. The film is not made again.
3. The existing chain does the rest: HLS, original sound, thumbnails, preview clip, quality check.

The button appears only when `film.canBeEpisodeVideo`. Otherwise one line says why: «Снято в 480p. Для зрителей нужно 720p», «Не хватает кадров 2.3 и 4.1», «Нет звука» (the sound packaging refuses a silent track).

**What stays closed after that.** `modules/studio/publication/production-check.ts` blocks the publishing of every episode that belongs to a project with `PRODUCTION_NOT_CHECKED`, until the studio can check its gates G1 to G4. Captions in the original language are required too. So this work ends at "the episode has its video", not at "viewers can see it". The card should not promise more.

## 11. Work list

| Part | Files |
|---|---|
| Contract | `packages/contracts/src/studio.ts` (section 4) |
| Media, small additions | `media-assets.service.ts`: `storeVideo`, `addFilm(tx, takes, file)` with file name, project, rights and test mark, one `discard` for any stored file. `media-tools.ts`: `isBackground`. `media.types.ts` and `render.service.ts`: `discard()`. `media-views.ts`: `film` |
| Studio, new | `modules/studio/timeline/`: `film-plan.ts` (takes, size, trims, gains; pure), `film-graphs.ts` (arguments of ffmpeg; pure), `films.service.ts`, `films.controller.ts`, `assembly.handler.ts`, `film-events.ts`, `studio-timeline.module.ts` |
| Story | one shared function "scene of a replaced script" |
| Wiring | `app.module.ts`, by the orchestrator only |
| Web | `FilmCard.tsx`, a hook, messages, one line in `BoardPage.tsx` after its present edits are committed; trim by kind of take in `usableWindow` |

Tests that matter:

- `film-plan`: order, replaced script, missing takes, sizes, trim never over sound, gains and their limits, the 45 s and one-shot cases.
- Handler with clips from `clips.fixture-spec.ts`: 25 and 30 frames, other width, no sound, short sound, black start. Expect the exact number of frames, start 0 for both streams, −16 LUFS ±1.
- The same request twice makes one film. A removed old film can be made again.
- Cancel stops within 10 seconds and leaves no file and no row.
- Too little disk: no ffmpeg starts.
- Another person's project gives 404; without `studio.generate` 403.
- A 480p film offers no «Сделать видео серии»; a 720p film becomes the source and passes the quality check.

## 12. What was checked and what was not

**Run here, ffmpeg N-122158 of 2025-12-15:**

- Analysis, segments, joining and final sound with four synthetic clips (24, 25 and 30 frames; one 352 wide; one without sound; one with short sound; one with a black start): 247 of 247 planned frames, no gap between packets, both streams start at 0, −16.3 LUFS. The black start was found to the frame.
- Three real clips of the lab at 720x1280 with the settings above: 171 of 171 frames, cuts exactly at frames 57 and 114, decodes without a warning.
- Black bars for a 16:9 clip, and a silent film (the loudness is `-inf`, so the null case is real).
- Time and memory as in section 9. All test files are deleted.

**Not checked:**

- A real HappyWan file. I found none in the local storage or in the lab. Its size, sound level, empty edges and colour marks are assumed.
- The code: there is none yet, so progress, cancel and storage are read from the existing classes, not tried.
- `-maxrate` at 480p and 1080p, and a full film of 16 shots. The total time is added up from the parts.
- How the 40 ms dips sound in rain. That needs an ear and two real takes.
