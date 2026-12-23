# DASTOVIA Video Studio: what is missing and what to build next

24 December 2026. Based on `higgsfield.md`, `aggregators.md` and `story-tools.md` in this folder, the two designs in `../one-prompt/` (`join.md`, `model.md`), and the code of `C:/project/dastovia-studio`, branch `feature/studio-happywan`, including changes that are not committed yet. The repository was only read, nothing was run or paid for. Checked against the code and the linked pages a second time on the same day; the corrections are listed at the end.

## The answer first

1. **The real rivals are Higgsfield Short Drama Studio and Krea Drama Studio**, not fal.ai and not the model catalogues. Both are about one month old. Both go from a script to an episode file, and today both are ahead of us.
2. **Our biggest gap is not a missing effect. The chain is broken in four places:**
   - Shots made from a script do not know their actors, so an episode shot today would show strangers.
   - A paid episode cannot be started as one thing. It takes about 48 presses for 16 shots (estimate in `aggregators.md`).
   - **Takes cannot become one film.** There is a design (`join.md`) and no code. The studio has no «Скачать» button either.
   - No studio episode can be published. `production-check.ts` blocks every one of them, without looking.
3. **This week close the first three, not the fourth.** The platform is not public yet: it waits for a domain, a server, a lawyer and the FreedomPay contract (`PROJECT_STATUS.md`). A publishing button would show the series to nobody. A finished file with sound and subtitles is what he can use now.
4. **What has to happen before any of it, and what it costs:**
   - The branch is not committed and not on his stand. That comes first.
   - fal sells credits **from $10 per purchase**, they expire after 365 days, and sales tax depends on the billing address ([fal credits FAQ](https://fal.ai/credits-faq.md), no date). So the first test costs him $10 at the till, although one take uses only $0.125 of it. The two free HappyWan videos per account ended on 21 December.
   - He enters the key and sets both limits; they are 0 now. Then one 5-second take at 480p, started by himself. HappyWan has only been tested against a fake server (K-043).
   - The laptop had 2.6 GB of free disk at 00:33 on 24 December. Free pictures need room and memory: the lab run for the faces of this very series was stopped at 00:23 for lack of memory and disk, and no face exists yet.
5. **One date matters.** HappyWan at fal is half price until 14 January 2027, 00:00 UTC (06:00 in Bishkek). After that everything below costs double ([fal page](https://fal.ai/models/alibaba/happy-wan/reference-to-video/llms.txt), no date, read again today).

How to read the numbers:
- **Worth**: 1 to 5, only for making a series with the same heroes. My judgement.
- **Hours**: working hours of one coding agent with tests and one walk through the screen, without the owner's waiting time. Rough guesses, not measured.
- **Money**: what it costs the owner to use, before tax. "Free" means it runs on his laptop or our server.
- Competitor facts come from public pages read today without signing in. "No date" means the page shows none. Most are the makers' own claims. Links marked ° were not opened again in the second check.

## 1. The table

### Before shooting

| # | Feature | Best competitor | We | Worth | Hours, risk | Money |
|---|---|---|---|---|---|---|
| 1 | Script file becomes scenes and shots | [Higgsfield Short Drama](https://higgsfield.ai/creator-hub/help-center/tools/how-do-i-use-short-drama) (no date): PDF, Word, Final Draft, text, up to 10 MB. The analysis also [polishes the script and adds details](https://higgsfield.ai/blog/how-to-make-ai-short-drama-series) (17 Nov 2026) | **Have / in work.** Word, text, paste. Never changes the author's words. No PDF | 5 | 0 | Free |
| 2 | Same hero by photos | [Krea Drama Studio](https://www.krea.ai/apps/ai-drama-generator), 6 Nov 2026, open to all since 21 Nov ([changelog](https://www.krea.ai/docs/changelog.md)): a cast with a locked face | **In work**, page «Актёры», up to 30 photos per take. Photos are not locked yet | 5 | 0 | Free |
| 3 | **Actors attached to every shot from the script** | Higgsfield, Krea: the cast is read from the script | **Missing.** By hand in each shot | 5 | 1.5–2.5, low | Free |
| 4 | Several free faces to choose from per role | [Higgsfield](https://higgsfield.ai/creator-hub/help-center/tools/how-do-i-use-short-drama): four free faces | **Partly.** «Актёры» is step 1, but it can only take an upload or a picture drawn earlier in this series («Из кадров»). A picture from «Снять клип» lies in the sandbox and is not offered | 4 | 1.5–2.5, low | Free (laptop, if it has memory) |
| 5 | **Hero with a voice** | [Kling Elements](https://kling.ai/quickstart/klingai-element-library-3-user-guide), 5 Feb 2026; Krea; [Higgsfield](https://higgsfield.ai/short-drama-intro) (no date): each character gets a constant voice | **Missing** in three places: the actor page refuses a sample, the shot drops it, the adapter does not send it. The maker describes a [voice reference](https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-prompt-guide) (11 Dec 2026); fal's page names audio files but no voice | 5 | 2–3, medium: Russian and likeness unknown | Samples free; test ≈ $0.25 |
| 6 | Places and things as saved cards | [Higgsfield Elements](https://higgsfield.ai/creator-hub/changelog/2026-02#elements), 25 Feb 2026 | **Missing.** Tables exist, no server or screen | 4 | 2.5–4, medium | Free |
| 7 | English text for the model from a Russian script | [Syntx](https://syntx.ai/ru/tools/video-generation) takes descriptions in Russian (no date) | **Missing for the board.** Without written prompts the words stay Russian inside an English frame. Episode 1 does not need it: its prompts are written | 4 | 1–2 once the text model is connected, low | Cents per episode |
| 8 | Pictures of the whole episode before paying | [Krea](https://www.krea.ai/apps/ai-drama-generator): a picture per shot before the takes. [Kling Series Mode](https://kling.ai/blog/how-to-make-storyboards), 27 Nov 2026: up to 10 pictures at once, for credits | **Missing.** Single pictures work | 2 | 2–3, low | Free (laptop) |
| 9 | Is everything ready? | Seko 3.0 checks for missing heroes and places (second hand, from search results; [the review](https://ai-bot.cn/sensetime-seko-3-ai-drama-review/)° did not open) | **Partly.** The clip form shows one reason; nobody checks the episode | 4 | in row 10 | Free |

### Shooting and money

| # | Feature | Best competitor | We | Worth | Hours, risk | Money |
|---|---|---|---|---|---|---|
| 10 | **Whole episode in one go** | [Higgsfield «Generate all»](https://higgsfield.ai/blog/higgsfield-short-drama-studio), 15 Nov 2026 | **Partly.** The server already shoots a whole scene under one confirmation; for an episode there is only the contract. The board refuses anything paid | 5 | 4–6 with rows 9 and 13, medium: real money | $4 per 80 s at 720p until 14 Jan, then $8 |
| 11 | Exact price before, hard limits, no double payment | Google Flow [asks before spending](https://support.google.com/labs/answer/17093911?hl=en), and he can switch that off (no date); fal has [limits for companies](https://fal.ai/docs/documentation/organizations/spending-controls.md)° | **Have in code, and stricter than anyone I read about.** No real payment has gone through it yet | 5 | 0 | Free |
| 12 | Several shots in one clip | Kling 3.0, HappyWan itself | **Being designed** for one pasted prompt. Open for scenes of the board | 4 | 2–3 after it, medium | Same price per second |
| 13 | **What this episode has cost** | fal Agent shows a running sum ([docs](https://fal.ai/docs/documentation/agent/spending-caps.md)°, no date); Higgsfield shows used credits per project; Krea has a season calculator | **Partly.** Money on each take, no total | 4 | in row 10 | Free |
| 14 | Cheap draft becomes the same clip in high quality | [Higgsfield, Seedance 2.5](https://higgsfield.ai/creator-hub/changelog#seedance-2-5-draft-quality), 11 Dec 2026: a 480p draft can be upscaled to 1080p | **Not with HappyWan**: it has no seed, so a clean take is a new performance. A separate upscaler was not looked at | 2 | do not promise | – |
| 15 | Repair or continue a take | [Higgsfield Editing Room](https://higgsfield.ai/creator-hub/changelog#editing-room)°, 20 Nov 2026; Flow Extend | **Missing.** HappyWan can do it, but the source seconds are billed too, so a new 5 s take is cheaper | 2 | 2–3, low | About twice a new take |
| 16 | A lost paid take can be found again | fal keeps [a list of requests](https://fal.ai/docs/platform-apis/v1/models/requests/by-endpoint.md) (no date), by default of the last 24 hours | **Missing** (K-044). Looks solvable for fal, not for Alibaba | 3 | 1–1.5, medium: untested key | Free |

### After shooting

| # | Feature | Best competitor | We | Worth | Hours, risk | Money |
|---|---|---|---|---|---|---|
| 17 | **Finished episode file** | [Dreamina](https://dreamina.capcut.com/ai-video/topview-drama-studio), 26 Nov 2026; Higgsfield; Krea | **Missing.** Designed in `join.md`, no code. No «Скачать» for a take either, although the server can give the file | 5 | 6–9, medium | Free |
| 18 | **Subtitles from the script** | [Krea](https://www.krea.ai/micro-drama/teams) (no date): captions, a clean copy and a subtitle file | **Missing.** We accept only an uploaded file | 5 | 2–3, low | Free |
| 19 | **Publish on his own platform** | **None found for a customer's own platform.** Close to it: [StoReel Canvas](https://wwwhatsnew.com/2026/07/28/storeel-canvas-microdramas-ia-crear-monetizar-julio-2026), 28 Jul 2026: script to AI series, then into StoReel's own app if StoReel accepts it | **Partly, and blocked by our own check.** Server parts exist for the film, the subtitle file and the rights list, but no screen calls them. No button approves a face; approving a language is not served | 5 in time, 1 this week | 8–14, high: gates and rights | Free |
| 20 | Free episodes, ads, coins, plans on the episode | StoReel shares income with authors it accepts (same page) | **Built, not live.** Runs only on his stand; payments and ads wait for contracts and accounts. Not joined to the studio | 5 in time, 1 this week | with row 19 | Free |
| 21 | Other languages and dubbing | [Tiangong desk](https://www.qbitai.com/2026/12/516312.html), 10 Dec 2026: 38 languages, from 2 yuan (about $0.28) a minute | **Missing.** Translated tracks cannot even be approved (K-013). Free voices and lip sync ran in the lab, not in the studio | 4 | Subtitles 2–3, low. Voices 6–10, high | Free on the laptop |
| 22 | Music under the episode | Krea, [Google Flow Agent](https://blog.google/innovation-and-ai/models-and-research/google-labs/google-flow-agent-preview/)°, 15 Dec 2026. Higgsfield Short Drama [sends people to a separate editor](https://higgsfield.ai/short-drama-intro) for music and subtitles | **Missing** | 3 | 1.5–2.5, medium: licence of each track | Free with own tracks |
| 23 | Trim and reorder by hand | Google Flow [Scenebuilder](https://support.google.com/labs/answer/16935718?hl=en)° (no date) | **Missing.** Automatic trims are being designed; order comes from the script | 2 | 2–3, low | Free |
| 24 | Own clip as a take; clean-up of disk | None studied for this. Rivals keep files in their cloud | **Missing both.** Rejected takes cannot be deleted. Little to gain today: about 5 MB per 5 s take at 720p (measured on lab clips), so 48 takes are about 0.25 GB | 2 | 2–3, low | Free |

**The count of 24 rows:** ahead in 1, on paper (11: no real payment yet); nearly level in 2 that are being finished now (1 and 2); 1 only designed (12); 1 not possible with HappyWan (14). The other 19 are open, 6 of them partly built (4, 9, 10, 13, 19 and 20). The finished film (17) counts as open: it has a design and no code.

### What the work in progress leaves open

| In work | Still open after it |
|---|---|
| Script from Word | Who plays whom; Russian prompts for the model; PDF |
| «Актёры» | Link from role to shots; drawing a face there; voice; approving a face (rule G2 has no working button) |
| Simple clip form | Only one take at a time; no view of the whole episode |
| Labelled menu, «1 Актёры → 2 Сценарий → 3 Съёмка» | Step 4 «Фильм», later «Публикация»; money; one button for the next step |
| One prompt, several shots | Scenes of the board as one clip. Cuts in 9:16 and Russian speech over cuts are untested |
| Joining takes into a film (design only) | All of its code; then subtitles, music, publishing, trimming by hand. **Shots from a script start at 480p**, and a 480p film cannot become the episode: viewers need 720p |

## 2. Where we can be truly better, for him

**A. From the script to the viewer in one place. A plan, not today's state.** Higgsfield's page sends people to a separate editor for music and subtitles, and Higgsfield, Krea and Dreamina end with a file. StoReel does bring an AI series to viewers, but in its own app and only if it accepts the series. Our free episodes, one ad for one episode, coins and plans are built and run on his stand, but they are not public, payments and ads wait for contracts, and the studio is not joined to them. When all that is done, I know of nobody on this list who offers the same. *(My conclusion. Absence is hard to prove.)*

**B. The script is the source and stays his.** Higgsfield polishes the script while analysing it, and its own guide tells people to check whether lines were changed. Ours keeps every word and names each line it did not understand. The same text then gives the shots, the spoken words **and the subtitles**: we already know what should be said, by whom and in which shot. The model may still say it differently, so he has to watch.

**C. The price before, the truth after, nothing that burns.** Money is the main complaint about Higgsfield and Krea in the reviews read for `higgsfield.md` and `story-tools.md` (opinion of users): renewals, expiring credits, slow "unlimited". We show dollars, ask every time, stop at a limit he set, and book a lost take as spent instead of buying it twice. To be fair: Higgsfield also shows an estimate on every button, and his fal credits expire too.

| Our first episode, 80 s, one take per shot | Price |
|---|---|
| HappyWan at fal, 720p, until 14 Jan 2027 | $4.00 before tax, $8.00 after that date |
| Same at 1080p | $8.00, then $16.00 |
| One 1080p episode in Higgsfield, [outside test](https://note.com/levelma/n/n1708c98f5fda?hl=en), 24 Nov 2026 | about 3,400 credits: $85 on the yearly Plus plan, $167 on the monthly one (arithmetic in `higgsfield.md`) |

This is not a like-for-like comparison: another model, and the test includes a draft and repairs. It also leaves out his smallest purchase at fal, $10. With three takes per shot ours is $12, then $24. One honest point against us: Higgsfield's yearly top plan can be cheaper per second when every prepaid credit is used.

**D. The same heroes for the whole series.** Actors belong to the series, so episode 2 has them from the start. With roles attached by themselves and one voice per hero we would reach Krea, Kling and Higgsfield. We are **not** there today, and the voice may not work.

**E. Free where free is good enough.** Pictures run on his laptop now; joining, subtitles and voices can. Rivals give some of it too: Higgsfield draws faces free, Krea gives 100 free units a day. Two honest limits: no free **video** model is ready on the laptop (K-048), and it is short of disk and memory.

**F. One person, Russian, not technical.** I found no Russian interface at Higgsfield. Krea has one Russian page; I did not see its studio. One road, one bright button, short words: in my opinion that is worth more to him than 90 tools.

**Where we will not be better, and should say so:** choice of models, speed (fal runs 2 takes at once on a new account), camera panels, and one 480p draft turned into the same 1080p clip.

## 3. The next six, in order

Eight became six. Each one had to pass three questions: does it help one person finish an episode this week, is its price said aloud, and does it do more than sound good? All six together: about 17 to 26 agent hours. Without the voice and the faces, which may be skipped: about 13.5 to 20.5.

**Before them, no code (see point 4 above):** branch on the stand, room on the disk, $10 at fal, key, both limits, one take for $0.125.

**In the same hour, the voice test, about $0.25 from those $10.** Two different 5-second shots of one hero at 480p with the same voice sample. fal says [every HappyWan form runs in its playground](https://fal.ai/learn/tools/how-to-use-happy-wan) (no date) and shows the rate before the start; whether the form takes a sound file I could not see without signing in. What he spends there does not pass through the limits of the studio. A free sample can be made with the voice program of the lab. This test decides whether step 2 is built at all.

### 1. «Кто кого играет» (1.5–2.5 h, free)
- **He sees:** after «Утвердить и создать шоты» one short list: «Инга → фото», «Глеб → фото», «Матвей → выберите актёра». One press «Готово» puts the right faces on every shot that shows a hero, and leaves the others alone.
- **Why:** `useScriptRun.ts` creates shots without any actor or photo. Today he would attach them by hand, shot by shot, or pay for strangers.
- **Files:** new `cast.ts` and `RolesDialog.tsx` in `apps/web/src/features/studio-board/`; `useScriptRun.ts`; `ScriptApproval.tsx`; `studio-actors/prompt.ts`. Saved through the existing `studio.setShotPrompt`, no database change.
- **Who is in a shot comes from the prompt** («Inga is a 31-year-old …»), not from the speaker. Shots 08, 15 and 16 show heroes while nobody speaks, in 04 and 07 the voice belongs to somebody else, and in 05 and 06 there is only a voice.
- **Check:** import `docs/series/zavtra-tebya-khoronyat/e01.studio.txt` with three actors. Twelve shots get faces: Inga in 02, 07, 12, 14; Gleb in 03, 04, 11; both in 08, 09, 10, 15; Matvey in 16. Four get none: 01, 05, 06, 13. The photo line uses the name in the prompt («Gleb»), not «Глеб».

*Trap: do not write the people into the scene (`characterIds`) yet. Rule G2 then asks for an approved face, no working button gives one, and all shooting would stop.*

### 2. A voice for every hero (2–3 h, only if the test above was good)
- **He sees:** on the card of an actor «Голос: добавить запись» with a play button. In the shot «Голос Глеба: есть».
- **Why:** without a sample HappyWan has only our words to go by, so a hero may sound different in every shot, and episode 1 has eleven lines. The maker describes a sound file as a reference for the voice only, and says voices work in "dozens of languages". **I did not find Russian named.** fal takes up to 10 samples of 2 to 45 s, 45 s together, at no extra charge.
- **Files:** `character-references.service.ts` (refuses a sample today); `shots-generation.service.ts` (drops it); `adapters/happywan/happywan.adapter.ts` and `fal.adapter.ts` (`reference_audio_urls`); web `ActorDialog.tsx`, `prompt.ts`. fal counts «Audio 1», the maker writes «@Audio1»: the test shows which one works.
- **Check:** is it the same man in both shots, are the Russian words and stresses right? **If not, do not build this.** Plan B is the free voice with lip sync from the lab.

### 3. «Снять серию», with «Готово к съёмке» and the money (4–6 h, spends only after his yes)
- **He sees:** one line above the board: «Можно снимать», or the first thing that is missing with one button. Then a list of shots with ticks, one price, one question: «Сначала 3 шота за 0,75 $». He watches them, then «Снять остальные 13 за 3,25 $». Beside it «Потрачено … · осталось снять ≈ …». «Стоп» keeps the waiting shots from starting; a take already sent is paid for.
- **Why:** about 48 presses become about 4, and a mistake costs 75 cents instead of 4 dollars.
- **Files:** `studio.generateEpisodeShots` (contract ready) in `studio/shots/`, built like `generateScene`, which already starts several paid shots under one confirmation; web `BoardDialogs.tsx` (`classifyEstimate` refuses everything above 0 $), new `ShootEpisodeDialog.tsx` and `readiness.ts`, `hooks.ts` (`useEpisodeJobs`), the existing `CostDialog.tsx`.
- **Check:** with the fake seller: 16 shots, one answer lost, limit reached at shot 9, stop at shot 5, two clicks, never a shot bought twice. The sum equals the takes one by one; above 100 takes it says so.

*Four money traps, all in today's code:*
- *`generateScene` makes **two takes** of a shot when nothing is set, and shots from a script set nothing. Copied as it is, the episode costs $8 instead of $4. Send one take per shot.*
- *Shots from a script start at **480p** ($0.125 each). The prices above are 720p ($0.25 each), which viewers need. Let him choose once for the episode, with both prices.*
- *Without a model named for each shot the server never picks a paid one and refuses.*
- *The seller bills the finished file, for example 5.04 s for 5 s. The bill can be a few cents above the shown sum, never above the reserved one. Say it in the window.*

*And one decision to record: D-045 says every take is confirmed; he must agree that one yes covers a named list. A confirmation dies after 2 hours and 2 takes run at once, so 13 shots stop halfway if a pair takes longer than about 17 minutes. Nobody knows the time per take yet; measure it with the first one.*

### 4. The film: joined, with sound, «Скачать» (6–9 h, free)
- **He sees:** «Собрать серию», then the whole episode playing with sound, and «Скачать». The same button stands on every single take.
- **Why:** the first version of this list counted it as 0 hours because a design exists. There is no code, and subtitles and publishing need it. Without it he has 16 clips and no episode.
- **Do first, in about an hour:** «Скачать» on a take (`media.createAssetAccessUrl` is already served), and sound in «Смотреть подряд», which plays **silently** today and cuts 8 frames at both ends, so it could cut off a word.
- **Files:** the work list in `../one-prompt/join.md`, section 11: `modules/studio/timeline/`, `media-assets.service.ts`, web `FilmCard.tsx`. In the same card «Сделать видео серии» (`media.setEpisodeSource`, served, called by no screen).
- **Check:** as in `join.md`. The first real HappyWan file must pass too, because its sound and edges are only assumed. For 80 s at 720p it wants about 0.9 GB free, and says so instead of failing.

### 5. Subtitles from the script (2–3 h, free; after step 4)
- **He sees:** under the finished film «Субтитры готовы, проверьте»: eleven lines over the playing film. He can fix a word or move a line, then «Готово». Viewers can switch them off. A subtitle file can be downloaded.
- **Why:** publishing requires subtitles in the original language, no screen makes or even uploads them, and many people watch without sound.
- **Files:** new `packages/contracts/src/captions.ts` (pure calculation; the words stand in the «Реплика:» line of each shot, a small reader for it is needed); `modules/studio/timeline/`; `media/tracks.service.ts` and `media/upload/subtitles.ts` (exist); web `CaptionsCard.tsx` beside `FilmCard.tsx`.
- **Check:** a test film from three lab clips: every line stands inside its shot, none overlaps, none is shorter than 1 s, all 67 words of episode 1 are there. A changed film marks the subtitles as old. The model may say other words, so he must watch once.

### 6. «Нарисовать лица» (1.5–2.5 h, free)
- **He sees:** in the window of an actor one line for the look and «Нарисовать 4 лица». He takes one.
- **Why:** «Актёры» is step 1, and a new series has no picture to choose there. It is last because there is a way round it: draw a free picture in any shot of the series and take it «Из кадров», or upload one made in the lab.
- **Files:** `ActorDialog.tsx`, `PictureGroup.tsx`, the existing `ai.createJobs` with the series as project: the pictures then appear in «Из кадров» by themselves.
- **Check:** ComfyUI off, or too little memory: one line says so. That is not rare: the lab run was stopped by it today.

### Thrown out of the eight, and why

| Was | Now | Why |
|---|---|---|
| 2 «Готово к съёмке» and money | Part of step 3 | He needs it at one moment: before the yes |
| 6 «Опубликовать» | Before the public launch | There is no public address, no payment contract and no ad account, so nobody would see the episode. And it is 8–14 h, not 3–5 |
| 7 «Место на диске», own clips | Later | Deleting takes gives about 0.25 GB per 48 takes, not 1.4 GB. The disk is full of other things |
| 8 «Серия в картинках» | Later, before a whole season | A real trial of a shot costs 13 cents and shows movement, face and voice. A picture does not |

### Before the public launch
**Publishing from the studio (8–14 h).** Rule BR-1001 asks for more than the first version said: script (G1), every actor (G2), every scene (G4), automatic quality check (G5), rights (G6), at least the original language (G7) and the final yes (G8). It does not ask for a storyboard. Missing: a real check instead of the blanket block in `production-check.ts`; a button that approves a face; screens for the rights list and its confirmation; an approval of languages (not served, K-013). He works alone, so the existing switch «Разрешить утверждать свою работу» is needed, and only he turns it on. Do not simply delete the block.

### Right after these six
1. **Prompts in English from his Russian script** (1–2 h, cents). Move it up the day the text model is connected, and before the first script that comes without prompts.
2. **Subtitles in other languages and their approval, G7** (2–3 h, free apart from the translation).
3. **Finding a lost fal take** (1–1.5 h): do it as soon as the first take is really lost.
4. **Places and things as cards** (2.5–4 h).
5. **A scene of the board as one clip** (2–3 h), once the single prompt has worked for real.
6. **Own music under the film** (1.5–2.5 h), then **dubbing with the heroes' voices** (6–10 h, high risk: 8 GB of video memory, slow, needs a native listener).

## 4. What not to copy

| Not this | Who has it | Why not |
|---|---|---|
| Boards with nodes and wires | Krea, Magnific, fal Workflows, Higgsfield Canvas | Made for technical people. His order is always the same: script, actors, shooting, film, publishing |
| 90 apps or 100 models | Higgsfield, Syntx, Replicate | One good default beats a shelf. Other models stay behind «Сменить» |
| Credits, "unlimited", subscriptions, balances that expire | Higgsfield, Krea, Syntx | The main source of complaints (opinion). Dollars, and only for what was shot. His own fal balance does expire after 365 days ([FAQ](https://fal.ai/docs/documentation/model-apis/faq.md)): remind him to add small sums; the smallest is $10 |
| Autopilot without a stop | Higgsfield «Auto-generate all» (shows one estimate, then skips the review between steps), fal Agent (spends up to a cap)° | He once said yes to $50 by mistake. A named list and a stop after 3 shots |
| Changing the script during analysis | Higgsfield ("polishing the script, adding details") | The script is his. Show «было / стало» and wait for a yes |
| "Draft now, the same clip in 1080p later" | Seedance; Kling 4.5 and Runway° | HappyWan cannot do it. Say «чистовой дубль будет новым» |
| Professional camera panel on the first screen | Higgsfield Cinema Studio | Behind «Ещё настройки», as now |
| Subtitles burned into the picture | Many free tools | Then other languages and switching off are impossible |
| Example films that are not ours | Most landing pages | Our rule: nothing faked. Examples only from our own takes |
| Code of [Huobao](https://github.com/chatfire-AI/huobao-drama), moyin-creator, OpenMontage | – | Non-commercial or AGPL licence. Ideas only. Toonflow and ViMax are MIT |

## What could not be verified

- **HappyWan itself:** no real answer from fal or Alibaba yet. Unknown: Russian speech, whether a voice sample holds from shot to shot, vertical video with cuts, the time per take (fal publishes none), real file sizes.
- **The rivals' screens:** everything behind sign-in. Press counts come from documentation or are estimates. How well Krea keeps a face over many episodes: no independent review found.
- **Not opened again in the second check:** the links marked °, the reviews behind "main complaint", LTX, TopView and Seko. They stand as the first readers wrote them.
- **StoReel:** from one Spanish article. Its page for authors, its terms and its price were not found.
- **Access from Kyrgyzstan** and payment for each rival.
- **The voice program from the lab:** its script names it Apache-2.0. Check the licence of the exact files before publishing a voice made with it.
- **Our own state:** read from code while others were changing it, so a line marked «missing» may be in work an hour later. Nothing was run.
- **Hours** are guesses. Steps 3 and 4 are the most likely to take longer: one handles money, the other has not met a real file.

## What the second check changed

**Our side**
1. Joining takes into a film was counted as "0 hours here". There is no code. It is now a step of its own, 6–9 h.
2. "Everything around publishing exists" was wrong. No screen gives an episode its film, uploads its subtitles, ticks its rights or approves a face or a language.
3. "He already has ads, coins, plans, apps" is now "built, not live". The count "ahead in 2" is now "ahead in 1, on paper".
4. "Faces on all 16 shots" was wrong: 12 shots show heroes, 4 show nobody. Taking them from the speakers would have left people out in seven shots (04, 07 to 10, 15, 16).
5. "Never one cent above the shown sum" contradicts D-045: the bill follows the finished file.
6. Added what the code would do to his money: two takes by default, 480p by default, no paid model without a name.
7. The scene already shoots several paid shots under one confirmation on the server, so row 10 is "partly", not "missing".
8. The voice is blocked in three places, not two. The rules for publishing are seven, not three. "1.4 GB of spare takes" had no basis.
9. Added: no «Скачать» button, silent «Смотреть подряд», no way to draw a face on the page that comes first.

**The rivals**
1. "May change lines" stands in Higgsfield's series guide, not on the linked help page. Link and wording corrected.
2. "Sends people to another editor" is true, but stands on the product page. Link corrected.
3. "None found" for publishing was too broad: StoReel puts AI series into its own app. Narrowed to "a customer's own platform".
4. Higgsfield has constant voices per character too. Its «Auto-generate all» does show an estimate first; what it skips is the review.
5. Krea has a picture per shot before the takes. Kling's Series Mode makes at most 10 pictures and costs credits.
6. "Free where free is good enough: no rival gives him that" was too strong and is softened.
7. Confirmed as written: fal's prices and the end of the sale, the sound files at fal, 2 takes at once on a new account, 365 days, the 3,400 credits test, Kling voices, Tiangong's 38 languages, Google Flow's question, Krea's captions and subtitle file.

**The plan**
1. Eight steps became six: four were thrown out or merged (table in section 3), and two were added, the film and drawing faces. Worth changed for rows 4 (3 to 4), 8 (3 to 2), 19 and 20 (5 only in time) and 24 (4 to 2).
2. The cost he would meet first, $10 at fal, was not mentioned in this file.
3. The voice test was a part of the voice step. Now it stands before all code and decides whether that step is built.
