# Aggregators: fal.ai, Syntx, Krea, Freepik (now Magnific), Replicate

What they do well, what they lack for a series with the same heroes, and ten ideas for the DASTOVIA Video Studio.
All pages were read on 2026-12-24 without an account. "No date" means the page shows none.

Marks: **[fact]** the company's own page says it. **[opinion]** a reviewer or a competitor says it. **[ours]** my reading of our code, or my arithmetic. **[not checked]** I could not see it.

## 1. The short answer

1. **The rival to measure against is Krea Drama Studio**, not the catalogues of models. It has been open to everyone since 2026-11-21 and does our job: one sentence or a script, then series bible, locked cast with voices, shots, takes, and a finished vertical episode with music and captions. It has a Russian page too. I found no independent review of it.
2. **Aggregators are quick because one screen does one thing**: text, picture, price, button. They stop there. Syntx, Magnific and Replicate show no script, no list of shots and no "3 of 16 are done" on the pages I could read.
3. **We already have what most of them lack:** script to shots, actors with photos, a board with progress, a price question before every payment, and a real daily and monthly limit. fal keeps its spending limits for enterprise customers.
4. **Our four largest gaps [ours]:**
   - A paid scene or episode cannot be shot in one go. The board refuses anything above $0, so 16 shots need about 48 presses (open, «Создать», confirm, 16 times).
   - Chosen takes do not become a file. «Смотреть подряд» is a playlist, not a cut.
   - The owner writes in Russian and the studio tells him to translate the text himself.
   - A hero has a face but no voice.
5. **Money is what people complain about most** in the reviews I read of Krea and Syntx: unclear prices, tokens gone, surprise renewals. A price in dollars before the start, for the whole episode, is where we can clearly win.

## 2. Table of features

"Presses" counts clicks after the screen is open, without typing and uploading. **(d)** = follows the documented steps. **(e)** = my estimate from the documentation. **?** = behind a sign-in.

### fal.ai

| Feature | What it does for the person | Presses | Price | Source |
|---|---|---|---|---|
| Playground | Every model has a page with a ready form, price, average waiting time and result | 1: Run (d) | Price of the model | [Playground](https://fal.ai/docs/documentation/model-apis/playground.md), no date |
| Sandbox | One text goes to several models, results side by side. One form fits all models | 3-5 (d) | Sum of the models | [Sandbox](https://fal.ai/docs/documentation/model-apis/sandbox.md), no date |
| Coloured price before the start | Green under $1, yellow $1-2.50, red above $2.50 | 0 | Free | Same page |
| Price list with an example run | Next to the price per second: what one typical clip costs, and how much $1 buys | 0 | Free | [Pricing](https://fal.ai/pricing), live |
| Price of an exact request | The seller calculates your request before you run it, with your discounts. Any key may ask; nothing runs | 0 (for programs) | Free | [Pricing API](https://fal.ai/docs/documentation/model-apis/pricing.md), example dated 2026-11-25 |
| fal Agent: plan card | A larger job becomes a list of steps that can be renamed, moved, given a model, or marked "pause here for approval" | 1: Run plan (d) | Only the model runs are billed | [Plan cards](https://fal.ai/docs/documentation/agent/plan-cards.md), no date; early access |
| fal Agent: spending cap | Asks before a run when the turn costs more than the cap. Default $5; for video on, for pictures off. A run of unknown price never asks | 1 to approve (d) | Free | [Spending caps](https://fal.ai/docs/documentation/agent/spending-caps.md), no date |
| fal Agent: spend chip | Always visible: how many generations and dollars in this chat, by model | 0 | Free | Same page |
| fal Agent: repair | Shrinks a picture that is too large, rebuilds wrong input, tries again up to 3 times | 0 | Repeated runs are normal runs | [Models and generation](https://fal.ai/docs/documentation/agent/models-and-generation.md), no date |
| fal Agent: queue | Shows why a line waits: for a source, for approval, stopped. Drag to reorder | 1 (d) | Free | [Queue](https://fal.ai/docs/documentation/agent/chats/queue.md), no date |
| fal Agent: sequences | Clips on a timeline: order, trim, music, voice, export to one file. Off until switched on | 1 to export (d) | "Free for now" (sandbox) | [Video sequences](https://fal.ai/docs/documentation/agent/tools/video-sequences.md), no date |
| Assets: smart entities | Character, prop, place, style, scene: 1-20 pictures, a description and an `@name` | about 3 to make, 1 to use (e) | Storage price not found | [Entities](https://fal.ai/docs/documentation/assets/entities.md), no date |
| Assets: history | For each clip: text, model, what it was made from, where it was used later. Search by words or by a picture | 1 (d) | Free | [History](https://fal.ai/docs/documentation/assets/library/history.md), [search](https://fal.ai/docs/documentation/assets/library/search.md), no date |
| Workflows | Chains of models, described as a JSON document | ? | Sum of the steps | [Tutorial](https://fal.ai/docs/examples/integrations/custom-workflow-ui.md), no date; the visual editor needs a sign-in |
| Spending controls | Mail or a stop when a day, week or month exceeds a sum. **Enterprise only**, and the stop comes about a minute late | 4-5 (d) | Enterprise plan | [Spending controls](https://fal.ai/docs/documentation/organizations/spending-controls.md), no date |

### Syntx (Russian-language aggregator)

| Feature | What it does for the person | Presses | Price | Source |
|---|---|---|---|---|
| Menu by result | «Текст», «Изображения», «Видео», «Аудио», «Тренды». The home page asks what to make: create an image, a video, improve quality, record a song | 1-2 (e) | - | [syntx.ai/ru](https://syntx.ai/ru), live |
| Video in three steps | Choose a model, describe the idea in Russian, download | ? | Tokens | [Video page](https://syntx.ai/ru/tools/video-generation), no date |
| Models described by purpose | One line says what each is for: cinema, many scenes, voice and lips, cheap drafts | 0 | - | Same page |
| «Тренды» | More than 300 ready ideas "in a few clicks"; filters: cinema, New Year, for brands, with you | ? | Tokens | [Trends](https://syntx.ai/ru/trends), live |
| «Академия» | Free short lessons, 1-9 minutes. The first course covers where things are, the account, and how to save tokens on takes and fixes | 2 (d) | Free | [First course](https://academy.syntx.ai/ru/courses/syntx-course), no date |
| Cartoon course | Seven lessons: idea, storyboard, voices, animation, upscale. It shows the order of work, but each tool is opened separately | 2 (d) | Free | [Course](https://academy.syntx.ai/ru/courses/course-cartoon), no date |
| Plans | Basic €8.90, Pro €16.90, VIP €39.90, Elite €59.90, Ultra Elite €119 a month. Unused tokens stay, but work only with an active subscription | - | As listed | [Home page](https://syntx.ai/ru), sale until 31 December; [FAQ](https://syntx.ai/ru/faq), no date |
| Price of a video | A reviewer counted 6, 19, 21 tokens and more for a short clip, and advises checking the cost in the settings first **[opinion]** | ? | Not found on public pages | [Review](https://www.sostav.ru/blogs/291391/95086), 2026-07-09; [guide](https://www.sostav.ru/blogs/291391/91919), 2026-06-21 |
| HappyWan | Listed among the models | ? | Not found | [syntx.ai/ru](https://syntx.ai/ru), live |

### Krea

| Feature | What it does for the person | Presses | Price | Source |
|---|---|---|---|---|
| **Drama Studio** | Sentence or script, three ideas to choose from, bible, cast with a locked face and voice, a key frame per shot, takes, then trim, music, captions. Episodes of 30, 60 or 90 s | Five stages; presses ? | Writing is free; cast and takes are paid; good dialogue models need a paid plan | [Drama Studio](https://www.krea.ai/apps/ai-drama-generator), [Russian page](https://www.krea.ai/ru/apps/ai-drama-generator), no date; [changelog](https://www.krea.ai/docs/changelog.md), 2026-11-21 |
| Season calculator | Press a number (episodes, seconds, takes, quality) and see the total | 1 per number (d) | Example: 60 episodes × 90 s × 2 takes at 720p = $2,496.29 | [For studios](https://www.krea.ai/micro-drama/teams), no date |
| What comes out | Episode with captions and titles, a clean copy without captions, a subtitle file | ? | - | Same page |
| «Make one like this» | Ready premises open the studio already filled in | 1 (d) | Free until shooting | [Drama Studio](https://www.krea.ai/apps/ai-drama-generator) |
| Elements | Character, place or object: up to 8 pictures and 400 characters on what must never change, called by `@name`. Warns when pictures do not fit | about 4 to make, 1 to use (d) | No separate price found | [Elements](https://www.krea.ai/docs/user-guide/features/elements.md); changelog 2026-09-09 |
| Draft mode | A 480p trial at the 480p price, then the **same shot** in 1080p or 4K. Only Seedance 2.5; a draft lives 14 days | 3, then 1 (d) | 480p price, then full price | [Video guide](https://www.krea.ai/docs/user-guide/features/video.md); changelog 2026-11-15 and 2026-12-04 |
| Visual choices | Camera, light, style and performance as pictures that move under the mouse. "Auto" is allowed | 1-2 each (d) | Free | [Seedance Studio](https://www.krea.ai/docs/user-guide/features/seedance-studio.md), no date |
| Reuse a result | Returns text, model, pictures and settings to the form | 1 (d) | Free | Same page |
| Compare models | One text on several models | ? | Sum | Changelog, 2026-04-16 |
| Nodes and apps | Boxes with lines on a canvas; a ready chain becomes a simple form. Its assistant shows the cost of each step first | Many (e) | Units | [Nodes](https://www.krea.ai/docs/user-guide/features/nodes.md), list updated 2026-04-13 |
| Video Swap | Replaces a person, costume or object and keeps movement, cuts and sound | ? | Paid plan | Changelog, 2026-11-20 |

### Freepik, now Magnific

Its help pages refused my tools (403). Lines marked * come from search summaries of those pages, not from reading them.

| Feature | What it does for the person | Presses | Price | Source |
|---|---|---|---|---|
| Price list per model | For every model: credits per clip and **how many clips the plan gives** | 0 | HappyWan 720p: 280 credits per 2 s, about €0.37 for 5 s on yearly Premium **[ours]** | [Pricing](https://www.freepik.com/pricing), live |
| Spaces * | A canvas of connected boxes; re-runs only what comes after a change | Many (e) | Credits | [Spaces](https://www.magnific.com/ai/docs/spaces-overview), no date |
| Video Project Editor * | Clips in order, trim by the edge, transitions, one audio track | ? | ? | [Editor](https://www.magnific.com/ai/docs/video-project-editor), no date |
| Clip Editor * | Change a jacket or glasses inside a finished clip; extend it | ? | ? | [Clip Editor](https://www.magnific.com/ai/docs/clip-editor), no date |
| Custom characters * | Trains on photos in the picture tool; the picture then starts a video | ? | 3,000 credits each | [Characters](https://www.magnific.com/ai/custom-characters), no date |
| Relax mode | Slow queue without spending credits on chosen models; HappyWan is not marked | ? | In the plan | [Pricing](https://www.freepik.com/pricing), live |

### Replicate

| Feature | What it does for the person | Presses | Price | Source |
|---|---|---|---|---|
| Page of a model | A form made from the model's inputs, with an estimate of the cost | 1 (d) | By time or by result | [Run a model](https://replicate.com/docs/topics/models/run-a-model), [pricing](https://replicate.com/pricing), no date |
| Playground | Quick trials and comparison. Not for phones | ? | Sum | [Playground](https://replicate.com/playground), live |
| History | Web runs are kept with no end date; runs by API are deleted after an hour | 0 | Free | [Retention](https://replicate.com/docs/topics/predictions/data-retention), no date |
| Spare model | One picture model can hand over to another when it is overloaded; off by default | 0 | Price of the spare one | [Changelog](https://replicate.com/changelog), 2026-03-02 |

ImagineArt also sells an [AI Drama Studio](https://www.imagine.art/ai-drama-studio) (no date): script, cast with voices, editing, dubbing. I did not study it further.

## 3. What makes them quick and clear

- **The menu names results, not models** (Syntx).
- **One form for every model**, so changing the model does not change the screen (fal Sandbox).
- **The price is shown as a result**: "$0.40 for 5 seconds", "$1 buys 12.5 seconds", "857 clips in your plan". People do not multiply.
- **The start is never empty**: an idea or an example is one press away (Krea, Syntx).
- **A result is a starting point**: one press returns everything to the form (Krea, fal).
- **Waiting has a reason** (fal queue).

## 4. What is missing for a series with the same heroes

| Need | fal | Syntx | Krea | Magnific | Replicate | Us today [ours] |
|---|---|---|---|---|---|---|
| Script to shots | Only through the agent's plan | Not found | **Yes** | Not found | No | **Yes** |
| Hero with fixed photos | Yes, `@name` | Taught in lessons | **Yes**, sheet passed to every shot | Trained, pictures first * | No | **Yes**, chosen by a tap |
| Hero's voice | Not found in entities | Separate tool | **Yes** | Separate tool | No | **No** |
| Places and things as cards | **Yes** | Not found | **Yes** | Not found | No | No screen; planned in the contract |
| Board "3 of 16 shot" | No | No | Partly shown | No | No | **Yes** |
| Shoot the whole list | Plan with pauses | No | ? | By a chain * | No | **Free models only, scene by scene** |
| Cut, music, captions | Yes, optional | Separate tools | **Yes** | Yes * | No | **No** |
| Hard limit for one person | Enterprise only | Balance | Balance | Balance | Not checked | **Yes**, day and month |
| Price in real money first | Yes | Tokens | Units; dollars in the calculator | Credits | Yes | **Yes** |

fal itself warns that a saved character is no guarantee of the same face in every result. So the check by eye stays, in our studio too.

## 5. The ten best ideas for us, most useful first

Size: S = small change of screens, M = screens and server, L = a new part. Prices: HappyWan at fal, before tax, half price until 2027-01-14 00:00 UTC ([list price](https://fal.ai/models/alibaba/happy-wan/reference-to-video/llms.txt)).

### 1. «Снять серию»: one plan, one total, one question (M)
- **From:** fal's plan card with pauses, Krea's calculator.
- **Screen:** a list of the shots with a tick on each, «1 дубль», «720p», and one button «Снять 16 шотов · 4,00 $». Under it: «Сегодня в лимите останется …». Changing a number changes the total.
- **Safety:** first «Начать с 3 пробных», then the rest. A stop button. After two failures in a row it pauses. Nothing outside the list can start.
- **Presses:** 2 instead of about 48.
- **Money [ours]:** episode 1 (80 s) costs $4.00 for one take at 720p, $8.00 for two; double after 14 January.
- **Base:** `studio.generateEpisodeShots` is in the contract for up to 50 shots; I found no server code for it.
- **The owner must decide:** D-045 confirms every take separately. One question for a named list with an exact total is a change of that rule, so ask him first.

### 2. A simple cut: from chosen takes to a finished episode (L)
- **From:** Krea stage 5, fal sequences, Magnific editor.
- **Screen:** the strip we already have, plus dragging, trimming by the edge, one music track, captions from the script, and «Собрать серию».
- **Result:** the episode with captions, a clean copy, a subtitle file.
- **Why second:** without it the owner needs another program, and Krea does not require one. No generation is paid for.
- **Base:** timeline and render routes are planned in the contract; I found no server code. The disk has 2 GB left, so check free space before each render.

### 3. Write in Russian (M)
- **From:** Syntx sells video from a description in Russian. Our form says «Модель лучше понимает английский: переведите текст».
- **Screen:** he writes in Russian; below, a closed line «Текст для модели» shows the English version, and he can correct it. Speech in quotation marks stays Russian.
- **Safety:** the translation is shown before the price question, never made silently after it.
- **Open:** a translator needs a text model. A local one does not fit on this disk; a cloud one costs money, so name the price and ask.

### 4. Money of the episode, always in sight (S-M)
- **From:** fal's spend chip and its coloured estimate.
- **Screen:** in the header of the board: «Серия: потрачено 4,20 $ · осталось снять ≈ 2,25 $». A press shows it by shot, with rejected takes on their own line. The button turns yellow and red at sums he sets.
- **Why:** cost is the main complaint about [Krea](https://www.trustpilot.com/review/www.krea.ai) (3.5 of 5, 205 reviews) and [Syntx](https://trustpilot.com/review/syntx.ai) (3.0 of 5, 23 reviews) **[opinion, read through a summary]**.

### 5. A voice for every hero (M)
- **From:** Krea locks a face and a voice together.
- **Screen:** on the actor's card «Голос»: listen, choose, replace. It then goes with every shot the actor speaks in.
- **Why it is cheap:** HappyWan at fal takes up to 10 sound samples (2-45 s each, 45 s in total) at no extra charge. Our adapter does not send them.
- **Test first:** the page does not promise to copy a voice. One 5-second take at 480p costs $0.13.
- **Rule:** invented voices only, as with faces.

### 6. Paid work never gets lost (M)
- **Found:** K-044 says a paid task with a lost answer cannot be found again. **For fal this looks solvable.** Its [request list](https://fal.ai/docs/platform-apis/v1/models/requests/by-endpoint.md) returns the number, time, input and output of past requests, and an ordinary API key may read it. fal keeps this data for [90 days](https://fal.ai/docs/documentation/model-apis/media-expiration.md) by default.
- **What changes:** instead of «Неизвестно, готово ли видео» the studio finds the request by time and input, and collects the video. If two match, it asks. It never sends again.
- **Also:** compare our price with fal's own [estimate](https://fal.ai/docs/documentation/model-apis/pricing.md) before the question. Real charges are in [billing events](https://fal.ai/docs/platform-apis/v1/models/billing-events.md), which need a separate billing key.
- **Privacy:** fal's file links are [open to anyone who has them](https://fal.ai/docs/documentation/model-apis/file-access-controls.md) unless a rule is sent with the request. Worth closing before publication.
- **Not checked** with a real key; nothing about Alibaba.

### 7. Cards for places and things, and «что нельзя менять» (M)
- **From:** Krea elements, fal entities.
- **Screen:** next to «Актёры»: «Места» and «Вещи», with the same form. One extra line on every card: «Это не меняется никогда», for example the red ring on the right hand.
- **Use:** a tap, or `@Инга` in the text. When pictures do not fit, say which are left out before the price.
- **Why:** in a series, the pool, the booth and the stopwatch drift just as faces do.

### 8. Trial first, then the clean take (S)
- **From:** Krea's draft mode.
- **Screen:** two buttons instead of a list of qualities: «Проба · 0,13 $» and «Начисто · 0,25 $». On a trial: «Нравится? Снять начисто».
- **Say it honestly:** with Seedance 2.5 the clean video is the same shot. HappyWan has no seed, so the clean take will be **new**. The trial checks the words, the voice and the staging, not the exact picture.
- **Even cheaper:** a still of each shot from the free model on the laptop, looked at as a photo storyboard before any payment.

### 9. «Исправить» and «Продолжить» on a take (M)
- **From:** Magnific's Clip Editor, Krea's Video Swap and Extend.
- **Screen:** on a good take with one fault: «Исправить: убрать часы с руки». Always next to the price of a new take.
- **Price [ours], 5 s at 720p:** a new take $0.25; a fix or 5 more seconds $0.50, because [the source video is billed too](https://fal.ai/models/alibaba/happy-wan/edit-video/llms.txt). So a fix pays off only when the acting is rare and good. The screen should say that.
- **Base:** fal sells both functions for HappyWan; our adapter does not use them.

### 10. «Сделать так же»: our own proven scenes (S-M)
- **From:** Syntx trends, Krea's ready premises.
- **Screen:** on the clip page and in an empty shot, 10-12 cards with our own finished clips: пощёчина, разоблачение, слёзы крупно, рука из воды, вход героя. A press fills in the text, camera and length; he only chooses his actors.
- **Rule:** only clips we really made, with the model and price they really had. No borrowed previews.
- **Also:** one press on any take of his own: «Снять похожий».

## 6. Small things worth doing at once

- Say why a paid take waits (K-050). fal runs [2 requests at once on a new account](https://fal.ai/docs/documentation/model-apis/concurrency-limits.md): «Ждёт места у продавца: сразу снимаются только 2».
- Shrink a picture that is too large instead of refusing it.
- In «Модели и цены» add «на 1 $ — 20 секунд» next to the price per second.
- Remind him that [credits bought at fal expire after 365 days](https://fal.ai/docs/documentation/model-apis/faq.md), so small top-ups are safer.
- Three videos of one minute inside the studio: first clip, first actor, first series.

## 7. What not to copy

- **A canvas of boxes and lines** (fal, Krea, Magnific). It is strong for a technician and a wall for a beginner. Our board already is the chain.
- **A shelf of 100 models.** Keep one chosen model and «Сменить».
- **Tokens, credits, units.** They hide the price; the complaints are about exactly this.
- **An agent that spends by itself.** fal's agent starts runs below its cap without asking, and runs of unknown price never ask. Ours must always ask.
- **Subscriptions and "unlimited"**: several Syntx reviews complain of renewals and promised volumes **[opinion]**.

## 8. Krea and us in money [ours]

Season from Krea's calculator: 60 episodes × 90 s × 2 takes = 10,800 seconds at 720p.

| | Season | One episode |
|---|---|---|
| Krea, its own estimate with Seedance 2.5 | $2,496 | $41.60 |
| HappyWan at fal until 14 January | $540 | $9.00 |
| HappyWan at fal after 14 January | $1,080 | $18.00 |

These are different models, so this compares price, not quality. Our figures are before tax and without voices, music and extra takes.

## 9. What I could not verify

- Everything behind a sign-in: the real screens and press counts of Drama Studio, Syntx, fal Workflows and Assets, Magnific Spaces.
- How well Krea keeps faces across episodes. Only its own pages speak about it.
- Whether Syntx shows the token price on the start button, and how its history of videos works. One guide mentions that some results are deleted after 60 days.
- Prices of HappyWan at Syntx.
- Krea's step-by-step microdrama guide: the link on its own page gives "not found".
- Our presses and gaps come from reading the code and texts on 2026-12-24. I did not run the studio, and others were changing it at the time.
