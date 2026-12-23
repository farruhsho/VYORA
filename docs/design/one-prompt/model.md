# One prompt, several shots: the model side

Read on 2026-12-24. Nothing was generated, bought or called with a key. "Read" means the page itself was opened that day; "tested by X" means X published the test, not us. Prices are US dollars before tax.

## 1. Answer first

1. **HappyWan can film several shots with cuts inside one clip, from text alone.** One request, one file, nothing to glue. There is no shot field, no `multi_shots` switch and no prompt expander, at fal or at Alibaba. The division is only the words of the prompt.
2. **Written time ranges are what puts the cuts in place.** Independent tests found cuts within about half a second of the written times. Without times the model picks the cuts itself, or makes none.
3. **So the studio must do the division before it sends the prompt.** A text model does it for **about $0.001 to $0.03**, with the fal key that is already there. A 12-second clip at 480p costs $0.30.
4. **The missing car is a missing shot.** The prompt never asks to see the car from outside, and never says that the camera is inside. "Eyes reflected in the glass" lets the model put the camera behind the window. (My reading of the prompt; the clip itself was not looked at.) Two lines fix both: a first shot of the car, and one sentence that fixes the side of the camera.

## 2. How HappyWan takes several shots

### Fields that exist

| Seller | Fields for text to video | Missing |
|---|---|---|
| fal ([page](https://fal.ai/models/alibaba/happy-wan/text-to-video/llms.txt), [schema](https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/text-to-video)) | `prompt`, `resolution` (default 1080p), `aspect_ratio` (default adaptive), `duration` (default 5; null = the model chooses), `audio` (default true), `enable_safety_checker` | shots, expansion, seed, negative prompt |
| Alibaba ([API reference](https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference), updated 17 Dec 2026) | the same plus `reference_task_type`, `return_last_frame`, `output_format`, `watermark`; `duration` default -1 = the model chooses | the same |

`reference-to-video` at fal adds only the lists of reference pictures, videos and audio.

**Does the seller rewrite our text?** No page says so, there is nothing to switch off, and the answer carries no rewritten prompt (Alibaba returns `orig_prompt`, the text we sent). I could not verify what happens inside the model.

Other models do have such switches. Do not copy them into the HappyWan adapter:

| Model at fal | Parameter | Default |
|---|---|---|
| [Wan 2.6](https://fal.ai/models/wan/v2.6/text-to-video/llms.txt) | `multi_shots`: divides by itself, works only while `enable_prompt_expansion` is on | both true |
| [Wan 3.0](https://fal.ai/learn/tools/how-to-use-wan-3) | `enable_prompt_expansion`: rewrites the prompt, the result is in `actual_prompt` | true |
| [Kling 3.0](https://fal.ai/models/fal-ai/kling-video/v3/pro/text-to-video/llms.txt) | `shot_type`: `intelligent` (the model divides one prompt) or `customize` (list `multi_prompt`, 512 characters per shot, 15 s in all) | `customize` |

### How to write it

From [Runware's multi-shot guide](https://runware.ai/docs/models/alibaba-happywan/guides/multi-shot-sequences) and [Alibaba's own prompt guide](https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-prompt-guide) (updated 11 Dec 2026):

- **Header, once:** kind of film, place with fixed landmarks, side of the camera, each person described once. After that only the name.
- **Shots:** `Shot 2 (2-5s): <size of shot>, <one action>, <one camera move>.` Ranges start at 0 and join without gaps. Alibaba allows tenths of a second.
- **End:** sound by shot number, then a short line of what must not appear.
- **`duration` equals the end of the last shot.** Always send it: with automatic length the price is unknown before the start.
- **Total length and 9:16 belong in the settings,** says Alibaba's prompt skill (below). In the text they do no documented good.
- **Transitions are words too.** The skill lists hard cut, cut on action, reaction cut, eyeline cut, dissolve, fade, match transition, and a transition through something that covers the lens. The new shot names its transition at its start. For "smooth", the safest is a cut on action or on a look, with the same light, rain and sound continuing. No test measured dissolves.

### How many shots

| Source | Length | Shots | Seconds per shot | Result |
|---|---|---|---|---|
| Runware guide | 45 s | 8 | 5 to 6 | its advice: 4 to 6 s, 7 to 9 shots in 45 s |
| [Runware, reference guide](https://runware.ai/docs/models/alibaba-happywan/guides/reference-inputs) | 10 s, 9:16 | 5 | 2 | published example, cuts written at 2, 4, 6, 8 s to a music track |
| [Kapwing](https://www.kapwing.com/resources/how-to-use-happywan-in-kapwing/), 15 Dec 2026 | 19 s and 28 s | 12 and 15 | 1.6 and 1.9 | six storyboard runs, all six in the right order (with a storyboard picture) |
| Kapwing | 8 s | 2 | 5 and 3 | the cut came at the asked second 5 |
| Alibaba guide | 45 s | 32 | from 0.4 | its own showpiece, 15 or more pictures |

**For us: 2 to 6 s per shot, one action each.** A car shot of 2 s is well inside what was shown. Exactly 1 s is possible on paper (Alibaba shows shorter), but I found no independent measurement of it.

### Do the cuts land

- [Martini](https://www.martini.film/models/happy-wan/prompting-guide) (8 Dec 2026, 41 takes, cuts measured): asked 7, 12, 17, 24, 37; got 6.9, 11.8, 16.5, 23.9, 36.9. All times moved later: the cuts moved with them. Prose without times kept the order, but the cuts drifted by seconds.
- [OpenArt](https://openart.ai/blog/happywan-prompt-guide/) (9 Dec 2026, 10 clips, first attempts): ranges from 8, 18, 28, 38; cuts at 8.04, 18.04, 28.04, 38.04.
- OpenArt also sent one line without shots: it came back **cut into three shots** at 1.8 and 5.2 s. [Fliki](https://fliki.ai/blog/happywan-prompting-guide) sent a similar line and got no cut. This is the lottery the founder is in now.

### Does it stay the same over the cuts

| What | Evidence |
|---|---|
| Face, clothes, **with a picture** | Held in Martini's checked takes over two places, and in Kapwing's two-shot test, except small things such as freckles. [Flick](https://flick.art/blog/happywan-character-consistency): held in 4 of 4, but these were separate clips. |
| Face, clothes, **text only** | Runware says they hold. OpenArt's 45 s test says otherwise: the woman's head changed after the first cut, small details were lost. |
| Place and side of the camera | Hold when written once in the header. Without those sentences Runware got another staircase, and the man changed sides. |
| Light | Runware promises it, OpenArt saw the cold light held for 45 s. Nobody measured it. |
| Sound | One track for the whole clip. OpenArt suspected small jumps at the cuts and was not sure. |

### What fails

1. Extra people appear: 6 of 11 Martini takes without an exclusion line. A last line such as `No other people.` worked in 4 of 4.
2. A spoken line is lost although every cut is right: 13 of 15 takes had all lines.
3. Two actions in one 5-second shot: one is finished, the other blurred (Flick).
4. Time ranges make cuts even when the text says "one continuous scene" (OpenArt). For no cuts, write "one continuous shot, no cuts".
5. A picture that already shows a later moment removes the opening: Kapwing's arrival by boat vanished because the storyboard began on the beach. **A first frame or storyboard of Alex inside the car would work against the car shot.**
6. Extending a clip into a new place is unreliable (Martini).
7. One bad shot means paying for the whole clip again.

Not covered by any independent test I found: 9:16 with several cuts (their clips were 21:9 or 16:9; only Runware's own example is vertical), Russian speech over cuts, prompts written in Russian. Alibaba's API reference names **English and Chinese** as prompt languages, so the text sent should be English; the divider translates.

### The tail "Negative prompt: ..."

HappyWan has no such field, so this list is sent as ordinary words. Alibaba documents exclusions inside the prompt for subtitles, music, cuts, camera moves, watermarks, logos and speech. It does not document "extra fingers" or "face morphing". Keep what is documented as one short last line, turn the rest into a positive sentence ("same face and hair in every shot"), drop the remainder.

### His prompt, divided (example, not tested)

12 s, 480p, 9:16: $0.30 until 14 January 2027, then $0.60.

```
A romantic thriller scene in four shots, live-action, photoreal, 35mm film look, shallow depth of field.
Setting: a wide avenue of a grand European city at night in heavy rain; one black luxury sedan stands at the kerb under warm street lamps. From shot 2 on, the camera is always inside the car, on the back seat.
Character: Alex, 27, dark chestnut slightly messy hair, hazel-green eyes, sharp jawline, light stubble, tailored black suit, white shirt. Same face, hair and clothes in every shot.
Shot 1 (0-2s): wide shot from the street of the whole black sedan in the rain, lamps reflected on the wet roof, slow push toward the rear window.
Shot 2 (2-5s): cut to inside the car. Medium close-up of Alex on the back seat, relaxed and confident, a phone in his right hand, rain running down the window behind him.
Shot 3 (5-7s): cut on his glance down. Extreme close-up of the same hand holding the phone; the dark screen lights up with one message, its cold glow falls on his fingers.
Shot 4 (7-12s): reaction cut. Close-up of Alex's face lit by the phone, the camera pushes in slowly to his eyes as the confidence fades into shock and he stops breathing.
Audio: heavy rain on the roof throughout, muffled inside the car from shot 2; one soft phone vibration in shot 3; his breath catches in shot 4. Nobody speaks. No music.
No other people, no subtitles, no watermarks.
```

- If a picture of the actor is attached, the looks go out and `Alex is the man in Image 1` comes in. Repeating the looks competes with the picture (Flick, and our own skill `ai-serial`).
- The words of the message are better added in editing; the model invents letters.
- A well-known footballer is also called Alex Morgan. I suggest sending only "Alex". Whether the full name changes anything is not verified.

### Alibaba's ready instructions for a text model

Alibaba publishes a prompt skill, [happywan-pe-en](https://www.happywan.com/.well-known/agent-skills/happywan-pe-en/SKILL.md) (58 KB): how to turn a brief into a HappyWan prompt. It is the closest thing to an official expander, and it runs on our side. Its rules can be put in our own words into the instruction for the divider. The file states no licence, so do not ship it word for word. It also asks an assistant to run an update command with `npx`; I did not run it, and a server should not.

## 3. Which text model divides the prompt

Rules cannot do this job well: they cannot add the missing car, choose the side of the camera, split "relaxed, then shocked" into two shots, or translate. Rules stay useful as the free fallback and as the check afterwards.

### With the fal key

| | Plain form | OpenAI form |
|---|---|---|
| Address | `POST https://fal.run/openrouter/router` | `POST https://fal.run/openrouter/router/openai/v1/chat/completions` |
| Queue | `https://queue.fal.run/openrouter/router` | the same path on `queue.fal.run` |
| Header | `Authorization: Key <FAL_KEY>` | the same |
| Body | `model`, `prompt`, `system_prompt`, `temperature`, `max_tokens`, `reasoning` | `model`, `messages` and other OpenAI fields |
| Answer | `output` (text), `usage.prompt_tokens`, `usage.completion_tokens`, `usage.cost` | OpenAI form |
| Page | [router](https://fal.ai/models/openrouter/router/llms.txt) | [chat](https://fal.ai/models/openrouter/router/openai/v1/chat/completions/llms.txt) |

```json
{
  "model": "anthropic/claude-haiku-5.5",
  "messages": [
    { "role": "system", "content": "<our rules for dividing>" },
    { "role": "user", "content": "<his prompt, seconds, list of attached pictures>" }
  ],
  "response_format": { "type": "json_schema", "json_schema": { "name": "shots", "strict": true, "schema": {} } },
  "max_tokens": 6000
}
```

- fal advertises structured output, and the chat schema accepts any extra field. That `response_format` really passes through was **not verified by a call**. Our code must check the JSON anyway.
- **Do not use `fal-ai/any-llm`.** It lists $0.001 per request, but [its page](https://fal.ai/models/fal-ai/any-llm) says that it is deprecated and no longer supported. fal's own tutorial still mentions it.
- **Price: fal says only "by tokens" and prints no rates.** The table uses [OpenRouter's public list](https://openrouter.ai/api/v1/models) of 24 Dec 2026. Whether fal adds a margin is not verified; `usage.cost` in the first real answer will show it.

### With the Alibaba key

`POST https://{WorkspaceId}.{region}.maas.aliyuncs.com/compatible-mode/v1/chat/completions`, header `Authorization: Bearer <key>`, the same body ([page](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope)). It is the same host as our HappyWan adapter. The page names Singapore, Tokyo, Hong Kong, Virginia and Beijing. **Frankfurt is not on it**, although it is in the price list, so it is unverified.

[Structured output](https://www.alibabacloud.com/help/en/model-studio/qwen-structured-output) (22 Dec 2026): JSON Schema is supported by `qwen4-max` and the `qwen3.8-flash` series. [Prices](https://www.alibabacloud.com/help/en/model-studio/model-pricing) (23 Dec 2026). In Singapore each of these two has 1 million free tokens for 90 days, about 125 divisions.

### Price of one division

Assumed, not measured: 3,000 tokens in (our rules, his prompt of 916 characters, the pictures) and 1,500 out, or 5,000 out when the model thinks first.

| Model | Seller | In / out per million tokens | One division |
|---|---|---|---|
| `anthropic/claude-haiku-5.5` | fal | $0.10 / $0.50 | **$0.001 to $0.003** |
| `openai/gpt-6-luna` | fal | $0.10 / $0.50 | $0.001 to $0.003 |
| `qwen/qwen3.8-flash` | fal | $0.15 / $0.47 | $0.001 to $0.003 |
| `google/gemini-3.8-flash` | fal | $0.825 / $4.125 | $0.009 to $0.023 |
| `qwen/qwen4-max` | fal | $1.425 / $4.275 | $0.011 to $0.026 |
| `anthropic/claude-sonnet-5.6` | fal | $2 / $10 | $0.021 to $0.056 |
| `qwen3.8-flash` | Alibaba, Singapore | $0.15 / $0.47 | $0.001 to $0.003 |
| `qwen4-max` | Alibaba, Singapore | $1.50 / $4.50 | $0.011 to $0.027 |

Alibaba adds 12% VAT for Kyrgyzstan (our research of 23 December).

**My choice:** start with a cheap one through fal (`claude-haiku-5.5` or `gpt-6-luna`), because the key is there. No model was tried on this task, so the choice rests on price alone. A fair trial, ten divisions each with `claude-haiku-5.5`, `gemini-3.8-flash` and `qwen4-max`, costs at most about $0.52. It needs the owner's yes first.

### What our code already has

Read in the repository, nothing changed: the schema has the modality `TEXT`, the tasks `SCENE_BREAKDOWN` and `SHOT_PROMPTS`, and prices per million tokens. There is **no text adapter**: the results of `adapter.types.ts` are only `VIDEO` and `IMAGE`. `callSeller` already locks each call to one host, so it can serve this one too.

### Checks after the answer, by code

Ranges start at 0 and join; every shot is at least 2 s (our limit); the end equals `duration`, 2 to 45; one action and at most one spoken line per shot; every quoted line of the person is there word for word; every attached picture is used; no "Negative prompt" tail is left. If a check fails, repeat once, then fall back to the rules and say so.

## 4. How others do it

| Product | What the person gives | What the person sees and can change |
|---|---|---|
| [Kling 3.0](https://kling.ai/quickstart/klingai-video-3-model-user-guide) (6 Feb 2026) | one prompt and the switch "Multi-Shot" | Nothing in between: the model plans the shots. "Custom Multi-Shot" opens the number of shots, and the text and seconds of each. |
| [Runway, Multi-Shot Video](https://runway.com/articles/multi-shot-ai-video-generator) (11 Sep 2026) | one prompt, up to five shots | An automatic mode and a shot-by-shot mode. The [help page](https://help.runwayml.com/hc/en-us/articles/51200254894483-Multi-Shot-Video) refused my request (403), so its details come from a search extract. |
| [OpenArt, Smart Shot](https://openart.ai/features/smart-shot/) | one prompt, saved characters | A "Shot Plan" with storyboard pictures, camera and shots, editable before generation. Then one video of 10 to 20 s with 3 to 5 cuts. |
| [Kapwing, Kai](https://www.kapwing.com/ai/multi-scene) | one prompt in a chat; HappyWan is on its list | A plan to approve or change before credits are spent. Later single scenes can be changed. |
| [LTX Studio](https://ltx.io/studio/platform/ai-storyboard-generator) | one sentence or a whole script | People, things and places found in the text, then a list of scenes and shots, before generation. |
| [ViMax](https://github.com/HKUDS/ViMax) (open source, MIT, v1.4.1) | an idea, a script or a novel | Script and storyboard beside the chat; one shot can be edited and made again. It films shots separately and joins them. HappyWan support since 11 Dec 2026. |

All six descriptions are the makers' own; I tried none of them.

**What repeats:** one box; the division is made by the machine; most show a short plan before money is spent; one press then makes everything. For DASTOVIA: paste, see 3 to 5 short lines in Russian ("1. Машина под дождём, 2 с"), one button with the price. Changing a line is possible, never required.

## 5. One clip or several glued clips

| | One clip with cuts | Separate clips, joined by us |
|---|---|---|
| Joins | made by the model, one light and one sound track | ours; light and sound can jump |
| Longest | 45 s | no limit |
| One bad shot | pay for the whole clip again | pay for one shot |
| Price | the same per second | the same per second |

For one pasted prompt up to 45 s: **one clip with cuts**. Joining is needed only above 45 s, or when one shot is filmed again. The skill `ai-serial` allows blocks of several shots only after the founder's decision, so that line should be updated once he confirms it.

## 6. Not verified

- Anything by our own generation, including the example above.
- How exactly the cuts land in 9:16, Russian prompts, Russian speech over cuts, a shot of exactly 1 s.
- Hidden rewriting inside HappyWan.
- fal's margin on text models, its speed, `response_format` through fal, and whether every text model is open to an account from Kyrgyzstan.
- Which text model divides best.
- Qwen in Frankfurt at the address above.
