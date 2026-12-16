# Video and image models: verification refresh, December 2026

Status: research input for the AI Gateway model registry and the benchmark lab (brief 5, model evaluation).
Checked on: 2026-12-16. This file extends [video-providers.md](video-providers.md) and does not repeat it. Where the two disagree, this file is newer.

**Legend** (same as video-providers.md). No label = read on the provider's own page on the date above. `SECONDARY` = third-party page or search snippet. `INFERENCE` = our reading or arithmetic. `n/d` = not documented in the pages we read, which never means "no". `[Mn]` = source list in section 10. `[Sn]` = source list in video-providers.md.

Nothing here was generated, purchased or benchmarked, and no account was opened. Terms were read by an engineer, not a lawyer.

## 1. What matters

1. **Every model named in brief 5 matches a real product, with three catches.** "Gemini Omni 1.2" exists only as `gemini-omni-1.2-flash`; we found no larger version [M18]. `gpt-image-2` works but shuts down on **2027-02-10** [M25]. Imagen 4 is already retired in the Gemini API [M19] and on Vertex [M24].
2. **Several named models have a successor.** Wan 3.0 -> HappyWan. Kling 4.0 -> Kling 4.5 Preview. GPT Image 2 -> 2.6. Imagen -> Nano Banana 3. Recraft V4 -> V4.1. Benchmark both generations, not only the named one.
3. **HappyWan (Alibaba) and PixVerse V7 are the two newcomers to add.** Both have public APIs, 9:16 output, native audio and large reference sets. Their 1080p prices ($0.20/s and $0.142/s) are well under Seedance 2.5 ($0.569/s) [M3][M53][M13].
4. **Data-use terms separate the vendors more than price does.** BytePlus, Alibaba, OpenAI and Kling say they do not train on API content by default [M14][M8][M28][S32]. Black Forest Labs takes a perpetual licence to use inputs and outputs, training included [M38]. MiniMax may use inputs and generated content to improve its services [M34]. Do not send unreleased characters or episodes to those two until legal has settled an opt-out.
5. **Seedance's face filter limits where character art can be made.** It accepts realistic faces only from its asset library, its own recent outputs, or Seedream 5.0 lite/pro/flash *text-to-image* results. Those outputs must come from the same account, unedited, within 30 days. Seedream 5.5 and image-to-image results are not on the list [M12b]. A character sheet made with any other model may be refused.
6. **MiniMax H3's open weights cannot serve an international product.** The licence excludes the EU, UK, South Korea and USA, and forbids showing outputs outside the permitted territory [M35]. The hosted API has separate terms [M34].

## 2. Corrections to existing documents

| Topic | Earlier statement | Now |
|---|---|---|
| Seedance 2.5 activation | Needs a resource pack | Any one of: balance >= $30, AI Savings Plan >= $30, or resource pack >= $30 [M12] |
| Seedream -> Seedance trust | Listed beside Seedream 5.5 | Only Seedream 5.0 lite/pro/flash, text-to-image. 5.5 is not listed [M12b] |
| Kling 4.0 with video input | $0.094 / $0.141 / $0.329 per s | That rate applies to input **plus** output seconds, and input counts as at least the output length. Effective minimum per output second: **$0.188 / $0.282 / $0.658** (INFERENCE from [M15]). Video-character Elements count as video input |
| Kling 3.0 Omni, audio off | n/d | $0.084 (720p), $0.112 (1080p) [M15] |
| Kling 4.5 Preview | Duration and inputs n/d | 3-45 s, 480p or 1080p, first and last frame, **no reference images or Elements** [M16] |
| MiniMax H3 | 9:16, webhook and limits n/d or SECONDARY | All official: 9:16, `callback_url`, 300 RPM, 30 tasks in flight [M31][M33] |
| FLUX 3 Video and Image price | n/d | Video $0.15 / 0.24 / 0.28 / 0.41 per s (hd/fhd/qhd/uhd). Image $0.048 (1K), $0.10 (2K), $0.607 (4K) [M37]. FLUX 3.1 supersedes both |
| Runway output URLs | n/d | Expire in 24-48 h [M45] |
| Imagen 4 | Still priced on Vertex | The price page still lists it [M23], but the version page gives a 2026-06-30 discontinuation date [M24]. Treat as retired |
| Omni 1.1 Flash | Not covered | Deprecated; calls are rerouted to 1.2 since 2026-12-10 [M18] |

`docs/RESEARCH_REPORT.md` repeats the Seedance resource-pack statement and marks the Kling 3.0 Omni audio-off price n/d. It needs the same corrections.

## 3. Video models

### 3.1 Identity and access

"Callable" means documented and priced, with no preview label found.

| Model | Exists? | API model id | Status | Region and access |
|---|---|---|---|---|
| Seedance 2.5 / 2.0 | Yes | `dreamina-seedance-2-5-260628`, `-2-5-flash-261115`, `-2-0-260128`, `-2-0-fast-260128`, `-2-0-mini-260615` | Callable. 2.6 (`-2-6-261215`) is priced, but its API is "coming soon" | BytePlus, Asia-Pacific endpoint [M13][S15] |
| Gemini Omni 1.2 | Only as **1.2 Flash** | `gemini-omni-1.2-flash` | GA 2026-11-05 | Gemini API (paid tier) and Agent Platform [M21][S8] |
| Veo 3.1 | Yes | `veo-3.1-generate-001`, `-fast-generate-001`, `-lite-generate-001` | GA; Lite is Preview. Gemini API version shut down 2026-10-22 | Agent Platform, `us-central1`. The page lists Provisioned Throughput and fixed quota, not pay-as-you-go. Retires 2027-05-04 or later [M22] |
| Wan 3.0 | Yes | `wan3.0-video`, `wan3.0-video-prime` | **Conflict:** the API reference says preview [M2]; an Alibaba blog title says general availability [M9] | Model Studio: Singapore, Tokyo, Frankfurt, Virginia, Hong Kong, Beijing [M1] |
| Kling 4.0 | Yes | A path, not an id: `/omni-video/kling-4.0`, `/omni-video/kling-4.0-flash` | Callable. `kling-4.5-preview` is in preview | Singapore endpoint [M17][M16] |
| Runway Gen-4.5 | Yes | `gen4.5` | Callable. No Gen-5 in docs or changelog | Self-serve credits [M45] |
| MiniMax H3 | Yes | `MiniMax-H3` (also Highspeed, Lite) | Callable since 2026-07-31 | International endpoint [M31] |
| MiniMax H3 Max | Yes, but it is not "H3, only better" | `MiniMax-H3-Max`, `MiniMax-H3-Max-Turbo` | Callable | A **fast variant served by fal** through MiniMax's API. It stops at 1080p; H3 reaches 2K [M32] |
| Grok Imagine Video | Yes | `grok-imagine-video-1.5`, `-1.5-lite`, `grok-imagine-video` | Callable | Docs are now at docs.grok.com [M29] |
| Luma Ray | Yes, 3.2 is current | `ray-3.2` | Callable | Dollar price per credit depends on the account [M47] |
| HappyHorse | Yes (Alibaba) | `happyhorse-1.1-t2v`, `-i2v`, `-r2v`; `happyhorse-1.0-video-edit` | Callable | Model Studio [M5] |
| Adobe Firefly Video | Yes | `x-model-version: video1_standard` (SECONDARY) | API launched 2025-06-19 [M50] | Firefly Services contract (SECONDARY) |
| *New:* HappyWan | - | `happywan`, `happywan-prime` | Callable | Model Studio, whose overview recommends it ahead of Wan 3.0 and HappyHorse [M7] |
| *New:* PixVerse V7 | - | `v7` | Callable | Own platform [M54]; also resold by Runway [M45] |
| *New:* FLUX 3.1 Video | - | `/v1/flux-3.1-video` | GA 2026-12-09 | Self-serve credits [M40] |
| *New:* LTX-2.5 | - | `ltx-2-5-pro`, `ltx-2-5-fast` | Callable | Own API [M58]. Weights are gated on Hugging Face [M60] |

Wan 3.0 weights are not on Hugging Face. The Wan-AI organisation has nothing newer than the Wan 2.2 family and Wan-Dancer [M11], so blogs describing an open-source Wan 3.0 are wrong or premature. We found no Veo 4 in Google's changelogs.

### 3.2 Capability

Every row supports 9:16. "Refs" = maximum images / videos / audio clips. Unless tagged, sources are those given for the model in 3.1, plus [M4] for HappyWan and [M36] for FLUX 3.1.

| Model | Length | Resolution | Native audio | Refs | Frame control | Camera control |
|---|---|---|---|---|---|---|
| Seedance 2.5 | 4-30 s | 480p-4K | Yes | 30 / 10 / 10 | First, last (not with refs) | Prompt, reference video |
| Omni 1.2 Flash | 3-15 s, extend to 30 s | 360p, 720p; 1080p and 4K upscaled | Yes | 6 / 3 / 0 | First + last (3-10 s) | Prompt |
| Veo 3.1 | 4, 6, 8 s (with refs: 8 s only) | 720p-4K | Yes | 3 / 0 / 0 | First, last | Prompt, English only |
| Wan 3.0 | 2-30 s | 480p-1080p, 30 fps | Yes | 10 / 5 / 5 | First, last | Prompt, reference video |
| HappyWan | 2-45 s | 480p-1080p, 24 fps | Yes | 50 / 10 / 10 | First, last (not with refs); returns last frame | Prompt, reference video |
| HappyHorse 1.1 | 3-15 s | 480p-1080p | Yes | 9 images (r2v) | First (i2v) | Prompt |
| Kling 4.0 | 3-30 s | 720p-4K, HDR | Yes | 10 / 5 / 3 voices, 15 in total | First, middle, last | Prompt, camera-motion reference video |
| Kling 4.5 Preview | 3-45 s | 480p draft, 1080p | Yes (SECONDARY) | **None** | First, last | Prompt |
| Runway Gen-4.5 | 2-10 s | 720p | n/d | n/d | First | Prompt |
| MiniMax H3 | 4-15 s | 768p, 2K | Yes | 9 / 3 / 3, 12 in total | First, last (not with refs) | Prompt tags such as `[pan]`, `[zoom]` |
| MiniMax H3 Max | 5-15 s | 480p-1080p | Yes | As H3 (INFERENCE) | As H3 | As H3 |
| Grok Imagine 1.5 | 1-15 s | 1080p; **720p with refs** | Yes | 14 / 0 / 3 preset voices | First, last, 4 keyframes | Prompt |
| Luma Ray 3.2 | 5 or 10 s | 360p-1080p, HDR | n/d | Keyframes only | First, last | Prompt |
| PixVerse V7 | 3-60 s | 480p-2K | Yes | 30 / 5 / 5 | First | Prompt, reference video |
| FLUX 3.1 Video | 5-20 s | 720p-4K | Yes | 8 in total, mixed | First (not with refs) | Prompt, reference video |
| LTX-2.5 Pro / Fast | 6-10 s / 6-20 s | 720p-4K | Yes | Audio-to-video; image refs n/d | First, last | Prompt |
| Firefly Video 1 | n/d | 540p-1080p [M49] | n/d | n/d | n/d | Camera and shot object (SECONDARY) |

Apart from Firefly's object, no model here documents a camera parameter. A shot list has to compile to prompt language or a reference clip, and adherence has to be measured. Multi-shot behaviour is also prompt-driven, except in Kling 3.0 Omni, which takes a structured list of 1-6 shots [S27].

### 3.3 Price, latency, integration

USD per output second with audio. The last column is one 60-second take at the 1080p rate (INFERENCE), before retakes.

| Model | 720p | 1080p | Billing traps | Published latency | Job shape | 60 s at 1080p |
|---|---|---|---|---|---|---|
| Seedance 2.5 | 0.231 | 0.569 | Input video is billed at its own rate | n/d | Async, `callback_url` | $34.14 |
| Omni 1.2 Flash | ~0.070 | ~0.104 | $12 per 1M video tokens; 5,792 tokens/s at 720p [M23] | n/d | Sync, or poll | $6.26 |
| Veo 3.1 / Fast / Lite | 0.40 / 0.10 / 0.05 | 0.40 / 0.12 / 0.08 | Google prints the unit as "1 count" [M23]; per-second is INFERENCE | n/d | Async, poll | $24.00 / 7.20 / 4.80 |
| Wan 3.0 (Prime) | 0.10 (0.14) | 0.20 (0.28) | Input video seconds are billed. Prime may be served and billed as standard; check `served_model` | 1-5 min | Async, poll | $12.00 (16.80) |
| HappyWan (Prime) | 0.10 (0.14) | 0.20 (0.28) | Input video seconds are billed | "A few minutes" | Async, poll | $12.00 (16.80) |
| HappyHorse 1.1 | 0.14 | 0.18 | **Visible watermark on by default**; send `watermark: false` | 1-5 min | Async, poll | $10.80 |
| Kling 4.0 | 0.157 | 0.235 | Video input: see section 2 | n/d | Async, signed webhook | $14.10 |
| Kling 4.5 Preview | - | 0.246 (promo 0.197) | Draft ($0.066/s at 480p) and final are billed separately | n/d | Async, webhook | $14.76 |
| Runway Gen-4.5 | 0.12 | - | Professional formats cost extra | n/d | Async, poll | - |
| MiniMax H3 | 0.08 (768p) | 0.13 (2K) | Input video is billed at the same rate | n/d | Async, `callback_url` | $7.80 (2K) |
| MiniMax H3 Max | 0.08 (768p) | 0.16 | Input video $0.143/s | n/d | As H3 | $9.60 |
| Grok Imagine 1.5 | 0.16 (Runway resale) | 0.25 (SECONDARY [M61]) | xAI's price list gives only $0.080/s, with no resolution [M30] | n/d | Async, poll | $15.00 |
| Luma Ray 3.2 | n/d | n/d | Billed in credits | n/d | Async, poll | n/d |
| PixVerse V7 | 0.071 | 0.142 | Input video seconds are added; image and audio refs are free | n/d | Async, signed webhook [M55] | $8.53 |
| FLUX 3.1 (quality / fast) | 0.12 / 0.10 | 0.22 / 0.20 | List price. 50% off to 2026-12-23, then 25% off to 2027-01-06 [M37] | n/d | Async, webhook with shared secret [M36] | $13.20 / 12.00 |
| LTX-2.5 Pro / Fast | 0.12 / 0.09 | 0.17 / 0.13 | Automatic duration holds credit for the longest clip [M57] | n/d | Async, poll, **`Idempotency-Key`** [M59] | $10.20 / 7.80 |
| Firefly Video 1 | n/d | n/d | 2.5 Operations/s at 720p, 5 at 1080p (SECONDARY [M52]); dollar price not public | n/d | Async | n/d |

Alibaba prices are for Singapore. Its "Global" scope (Frankfurt, Tokyo, Virginia, Hong Kong, Beijing) is about 17% cheaper, for example $0.165/s at 1080p [M1][M3].

**Alibaba adapter.** Wan, HappyWan, HappyHorse and Qwen Image share one key, host pattern and task model, so one adapter covers all four. Submit with `X-DashScope-Async: enable`, then poll `GET /api/v1/tasks/{id}` (20 QPS). Task ids and output URLs last 24 h. Requests have no callback field; push needs EventBridge. No idempotency key is documented. Key, model and endpoint must be in the same region [M6].

### 3.4 Commercial terms and content limits

| Provider | Output rights as read | Trains on your data? | Limits that touch drama |
|---|---|---|---|
| BytePlus | You own the output [M14] | No, unless you agree | Realistic-face inputs blocked outside the trust rules [M12b] |
| Alibaba | Claims no ownership; you may use inputs and outputs, but not to train a competing product [M8] | No, unless you consent | You must label AI output where law requires it. Face rules n/d |
| Kling | Yours; commercial use not restricted [S32] | No | Consent for real people |
| MiniMax API | You keep ownership of generated content [M34] | **May use it to develop and improve services** | Face rules n/d |
| BFL API | You own it; commercial use allowed [M39] | **Yes, under a perpetual licence** [M38] | Documented consent for any identifiable person or voice |
| PixVerse | Commercial use "not restricted" [M56] | n/d | Moderation failures return status 7 |
| LTX-2.5 weights | No claim on output; paid licence needed from $10M annual revenue [M60] | - | AI marking may not be removed. Hosted API terms not read |
| Google | No ownership claim [S11] | No (paid tier) | Minors and recognisable people limited; extra EEA/UK/CH rules [S8] |
| xAI, Luma, Runway API | Not read (blocked, timed out or not found) | n/d | Runway requires "Powered by Runway" in the UI [S4] |
| Adobe Firefly | IP indemnity on eligible plans only, not for partner models (SECONDARY) | n/d | Get written confirmation that Image 5 and Video API output is covered |

No provider publishes its rules on violence, romance or weapons in enough detail to plan a script around. Refusal rate is therefore a benchmark metric (section 6).

## 4. Image models

| Model | Exists? | API id | Status | Max size | References | Price per image |
|---|---|---|---|---|---|---|
| GPT Image 2 | Yes, **deprecated** | `gpt-image-2` | Shuts down 2027-02-10 [M25] | n/d | n/d | Same token rates as 2.6 |
| GPT Image 2.6 (its replacement) | Yes | `gpt-image-2.6-sunburst` (quality), `-flare` (fast) | Callable | 8.3 MP | Docs combine 4; limit n/d | $30 per 1M image tokens out, $8 in [M27]. About $0.21 at maximum quality (SECONDARY [M64]) |
| Imagen | **Retired** | `imagen-4.0-generate-001` | Off since 2026-08-17 (Gemini API) and 2026-06-30 (Vertex) | - | - | - |
| Gemini Image | Yes, as Nano Banana 3 | `gemini-nano-banana-3` | GA 2026-12-08, paid tier | 8K | 14: up to 4 characters and 10 objects [M20] | $0.034 (1K), 0.050 (2K), 0.113 (4K), 0.340 (8K) [S9] |
| FLUX latest | Yes, FLUX 3.1 Image | `/v1/flux-3.1-image` | GA 2026-12-03 [M40] | 16.8 MP | 10 | Quality $0.030 (1 MP), 0.060 (4 MP); fast 0.015, 0.040. Promo to 2026-12-31 [M37] |
| Recraft V4 | Yes; the API default is now **V4.1** | `recraftv4`, `recraftv4_1`, `_pro`, `_vector`, `recraftv4_styles` | Callable | 2K raster, SVG | 1-10 style images (Styles only); **no character reference** | V4 $0.04; V4.1 $0.035, pro $0.21, vector $0.08 [M41] |
| Ideogram | Yes, 4.6 is newest | `ideogram-4-6`, `ideogram-3-character` | Callable | 4K | 5; the 3.0 Character model takes 1 | 4.6 $0.008-0.10 up to 2K; Character $0.10-0.20 [M43] |
| Adobe Firefly | Yes, Image 5 | Endpoint `/v4/images/generate-async` [M49] | Documented as the latest model [M48] | 4 MP | n/d; custom models can be trained on a character | 0.5 Operations (SECONDARY [M52]) |
| Qwen Image | Yes, 3.0 | `qwen-image-3.0-pro`, `qwen-image-3.0`, `qwen-image-2.1-turbo` | Callable | 2048 x 2048 | 3 (3.0), 10 (2.1) | Pro $0.04 (1K), 0.075 (2K); 3.0 $0.03; 2.1-turbo $0.016 [M10] |
| *Also:* Seedream 5.5 | Yes | `dola-seedream-5-5-261028` | Callable | 8.3 MP | n/d | $0.020-0.079 [M13] |
| *Also:* Kling Image 4.0 | Yes | `/image-generation/kling-4.0` | Callable | 8K | 10, Elements included | $0.063 (2K), 0.094 (4K), 0.157 (8K) [S26] |
| *Also:* Grok Imagine Image 2.0 | Yes | `grok-imagine-image-2.0` | Callable | n/d | 5 (edit) | $0.04 listed [M30] |

Integration and limits:

- **Sync:** OpenAI, Gemini, Recraft, Seedream. **Async:** BFL, Kling, Adobe. **Either:** Ideogram, Qwen.
- **OpenAI:** you own the output and it is not used for training by default [M28]. Complex prompts can take up to 2 minutes; Batch is half price. Organization Verification may be required [M26].
- **Ideogram:** signed webhooks (Ed25519) [M44] and a `dry_run` price quote, useful for checking cost before generating.
- **Recraft:** commercial use allowed and you own API images, but they may not be used to train AI models [M42]. A `zdr` flag requests zero retention.
- **Adobe:** default limit is 4 requests/min and 9,000/day per organisation [M49]. Image 5 uses a new request schema that is incompatible with older clients [M51]. Indemnity is its main argument, so weigh the price against that.
- **Published latency:** Recraft V4.1 Flash, about 1.1 s [M41]. Others n/d.
- **Open weights:** Qwen-Image-2512 and Edit-2511 are Apache-2.0. Qwen-Image-2.1 is not, and is already blocked in our licence audit. No 3.0 weights exist. FLUX 3 Image Klein uses the "FLUX Kommunity License", which we have not read.

## 5. Independent evidence, and why it decides nothing

Artificial Analysis runs blind pairwise votes and publishes its method [M65]. Elo scores as read on 2026-12-16:

| Board | Leaders | Others from our list |
|---|---|---|
| Text to video, with audio [M61] | PixVerse V7 1209, HappyWan 1197 (tied within the margin) | Wan 3.0 1169 (5th), H3 1161, Seedance 2.5 1151, Omni 1.2 1148, Kling 4.0 1143 (14th), FLUX 3.1 1095 (22nd), Grok 1.5 1048, HappyHorse 1.1 1044, Veo 3.1 962 (34th of 43) |
| Image to video, with audio [M62] | HappyWan 1186, PixVerse V7 1186 | Seedance 2.5 1158 (3rd), Kling 4.0 1137, H3 1133, Wan 3.0 1107 (19th), Omni 1.2 1083, FLUX 3.1 1063 (25th), Veo 3.1 950 |
| Video editing, with audio [M63] | HappyWan 1245 | Wan 3.0 1217, Omni 1.2 1178, FLUX 3.1 1169 (5th), Seedance 2.5 1168 |
| Text to image [M64] | GPT Image 2.6 Sunburst 1264, Flare 1228 | Nano Banana 3 1212, GPT Image 2 1198, FLUX 3.1 1183-1186, Kling Image 4.0 1177, Seedream 5.5 1133, Qwen 3.0 Pro 1091, Recraft V4.1 Utility 1026, Ideogram 4.6 982 |

Why this cannot pick a model for VYORA:

- It tests **16:9, 10-second, single clips**. We ship 9:16 episodes with the same faces in every shot. None of these boards scores character identity from references.
- Kling 4.5 Preview, Runway Gen-4.5 and Luma Ray 3.2 are absent from the two generation boards.
- Rankings change with the method. BFL says FLUX 3.1 Video debuted first on another arena's reference-to-video board (SECONDARY [M66]); here it is 22nd and 25th for generation.
- A general vote hides specialists. Recraft (vector) and Ideogram (typography) score low, yet they are candidates for jobs the board does not isolate.

What it is good for is deciding who gets a benchmark slot. It supports adding HappyWan and PixVerse V7. It is also a reason to **test** Veo 3.1's place as the third "Quality" route in video-providers.md rather than assume it.

## 6. Questions only our own benchmark can answer

Use the same prompts, the same reference kit (our original adult characters, photoreal), 9:16, and fixed seeds where offered.

1. **Identity.** Do face, hair and wardrobe hold across 20 separate shots, and inside one 30-45 s generation? Score by face-embedding distance plus blind human review.
2. **Two people talking.** Does the right mouth move, and does each voice stay with its character?
3. **Languages.** How good are lip sync and pronunciation in Russian, Uzbek and the other launch languages? Seedance's published list of 11 includes neither [S15].
4. **Photoreal skin in vertical close-up**, the founder's main quality bar. Is upscaled 1080p (Omni, Grok Lite) visibly worse on a phone?
5. **Face filter.** Do Seedance, Omni and Kling treat our AI-generated characters as real people, and does that depend on the image model that made them?
6. **Refusal rate** on legitimate drama: a slap, a kiss, a gun in frame, blood, crying.
7. **Camera adherence.** Requested versus delivered move, by prompt and by reference clip.
8. **Cost per kept second**, not per generated second. At $0.10/s with five takes, a kept second costs $0.50; at $0.23/s with two takes, $0.46.
9. **Latency p50/p95, queue time and failure rate** from our region. Almost nobody publishes them.
10. **Continuity.** Does last-frame chaining beat one long multi-shot generation?
11. **Native audio or our own dub?** Compare the model's voice with the same shot re-voiced and lip-synced.
12. **Dearer tiers.** Are Prime, "quality" mode and 1080p visibly better than their cheaper siblings on our shots?

## 7. Task -> current best candidates to benchmark

These are candidates, not choices, and order within a cell means nothing. The control is a comparison model kept in every round.

| Task | Candidates | Control | Why these |
|---|---|---|---|
| Dialogue close-up, one or two characters | Seedance 2.5, HappyWan, Kling 4.0, PixVerse V7 | MiniMax H3 | Native audio plus image and voice or audio references |
| Continuous multi-shot scene, 20-45 s | HappyWan, Kling 4.0, Seedance 2.5, PixVerse V7 | Kling 3.0 Omni (explicit shot list, 15 s) | Long duration with references |
| Long scene from a first frame only | Kling 4.5 Preview, HappyWan | LTX-2.5 Fast | 4.5 takes no references, so identity must come from the frame |
| Action and physical contact | Seedance 2.5, Wan 3.0, Kling 4.0 | FLUX 3.1 Video | Reference-video motion input |
| Copying a camera move from a clip | Kling 4.0, Seedance 2.5, HappyWan | FLUX 3.1 Video | Accept reference video; Kling and FLUX document camera transfer |
| Establishing shots and inserts, no characters | Wan 3.0, Omni 1.2 Flash, LTX-2.5 Pro | Veo 3.1 Fast | Cost matters more than references |
| Repairing or editing an existing take | HappyWan, Wan 3.0, Omni 1.2 Flash | Runway Aleph 2 | Edit modes. Omni cannot edit uploaded video for EEA/UK/CH users |
| Drafts and animatics | Seedance 2.5 draft, HappyWan 480p, PixVerse V7 480p | Grok Imagine 1.5 Lite | About $0.02-0.10/s |
| Performance transfer from an actor | Kling 3.0 Motion Control, Runway Act-Two | `wan2.2-animate-move` | Built for it; needs consent records |
| Canonical character sheet | Nano Banana 3, GPT Image 2.6 Sunburst, FLUX 3.1 Image, Kling Image 4.0 | Seedream 5.0 Pro | Multi-image input. Seedream 5.0 is the Seedance-trusted path |
| Scene stills and first frames | Nano Banana 3, Seedream 5.5, Kling Image 4.0 | Qwen-Image-3.0-Pro | $0.02-0.08 at about 2K |
| Bulk storyboard frames | Qwen-Image-2.1-Turbo, FLUX 3.1 Image fast, Seedream 5.5 | Qwen-Image-2512 (self-hosted) | $0.015-0.020 each |
| Posters and covers with title text | GPT Image 2.6 Sunburst, Ideogram 4.6, Nano Banana 3 | Recraft V4.1 Pro | Text rendering, Cyrillic included, must be tested |
| Icons, logo drafts, vector graphics | Recraft V4.1 Vector, GPT Image 2.6 (SVG) | Nano Banana 3 (SVG) | Editable vector output |
| Cut-outs and layered assets | Nano Banana 3, GPT Image 2.6 | Ideogram 4.6 | Native transparency; Nano Banana 3 also splits layers |

Use only disposable test characters with BFL and MiniMax until the data-use question in section 1 is settled.

**Suggested first paid round (needs founder authorisation; not started):** Seedance 2.5, HappyWan, Kling 4.0, PixVerse V7 and MiniMax H3 on the first two rows. One 60-second set per model at the 720p/768p rate costs about $38 in total, without video input or retakes (INFERENCE from section 3.3).

## 8. Registry notes

- Seed every row with `is_enabled = false`. An adapter without credentials reports "awaiting configuration" (D-007).
- `commercialUse: true` means the terms we read give you the output or allow its use, with no non-commercial limit. `null` means unread or silent. Neither is legal clearance, so keep `commercial_use_allowed = false` until a review sets `terms_checked_at`.
- `status: GA` means the provider says GA, or sells the model with no preview label ("Callable" above).
- `AiModelPrice.conditions` documents `resolution, audio, inputVideo, tier`. These rows also need **`region`** (Alibaba) and **`mode`, `quality` or `reference`** (BFL, Ideogram). `unitUnconfirmed`, `derived`, `kind` and `basis` are hints for the importer, not match keys.
- Kling rows with `inputVideo: true` are minimums. The cost estimator must apply the rule in section 2.
- Kling ids are paths and PixVerse's is a bare `v7`. Build a stable `key`, for example `kling.omni-4.0` and `pixverse.v7`.
- Set `retirement_date`: `gpt-image-2` 2027-02-10; `veo-3.1-generate-001` and `-fast-` 2027-05-04 at the earliest.

## 9. Seed rows

USD. Video prices are per output second at list price, promotions excluded. `null` = not verified.

```json
[
  {"provider": "byteplus", "modelId": "dreamina-seedance-2-5-260628", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 4, "max": 30}, "resolutions": ["480p", "720p", "1080p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 30, "videosMax": 10, "audioMax": 10, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "callback_url"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.103, "conditions": {"resolution": "480p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.231, "conditions": {"resolution": "720p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.569, "conditions": {"resolution": "1080p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.914, "conditions": {"resolution": "4k", "inputVideo": false}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://docs.byteplus.com/docs/en/modelark/seedance-2-5.md", "verifiedAt": "2026-12-16"},
  {"provider": "byteplus", "modelId": "dreamina-seedance-2-5-flash-261115", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 4, "max": 30}, "resolutions": ["480p", "720p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 10, "videosMax": 5, "audioMax": 5, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt", "api": {"job": "async", "webhook": "callback_url"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.151, "conditions": {"resolution": "720p", "inputVideo": false}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://docs.byteplus.com/docs/en/modelark/model-pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "byteplus", "modelId": "dreamina-seedance-2-0-260128", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 4, "max": 15}, "resolutions": ["480p", "720p", "1080p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 9, "videosMax": 3, "audioMax": 3, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "callback_url"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.151, "conditions": {"resolution": "720p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.374, "conditions": {"resolution": "1080p", "inputVideo": false}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://docs.byteplus.com/docs/en/modelark/seedance-2-0.md", "verifiedAt": "2026-12-16"},
  {"provider": "byteplus", "modelId": "dreamina-seedance-2-0-mini-260615", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 4, "max": 15}, "resolutions": ["480p", "720p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 9, "videosMax": 3, "audioMax": 3, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt", "api": {"job": "async", "webhook": "callback_url"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.076, "conditions": {"resolution": "720p", "inputVideo": false}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://docs.byteplus.com/docs/en/modelark/model-pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "byteplus", "modelId": "dreamina-seedance-2-6-261215", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": null, "resolutions": ["720p", "1080p", "4k"], "supports9x16": null, "nativeAudio": null, "references": {"imagesMax": null, "videosMax": null, "audioMax": null, "firstFrame": null, "lastFrame": null}, "edit": null, "extend": null, "cameraControl": null, "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.244, "conditions": {"resolution": "720p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.603, "conditions": {"resolution": "1080p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.972, "conditions": {"resolution": "4k", "inputVideo": false}}], "commercialUse": true, "status": "ANNOUNCED", "sourceUrl": "https://docs.byteplus.com/docs/en/modelark/model-pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "wan3.0-video", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 2, "max": 30}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 10, "videosMax": 5, "audioMax": 5, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "eventbridge_only"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.05, "conditions": {"resolution": "480p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.1, "conditions": {"resolution": "720p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.2, "conditions": {"resolution": "1080p", "region": "intl-singapore"}}], "commercialUse": true, "status": "PREVIEW", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "wan3.0-video-prime", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 2, "max": 30}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 10, "videosMax": 5, "audioMax": 5, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "eventbridge_only"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.068, "conditions": {"resolution": "480p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.14, "conditions": {"resolution": "720p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.28, "conditions": {"resolution": "1080p", "region": "intl-singapore"}}], "commercialUse": true, "status": "PREVIEW", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/wan3-0-video-prime", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "happywan", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 2, "max": 45}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 50, "videosMax": 10, "audioMax": 10, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "eventbridge_only"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.05, "conditions": {"resolution": "480p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.1, "conditions": {"resolution": "720p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.2, "conditions": {"resolution": "1080p", "region": "intl-singapore"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "happywan-prime", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 2, "max": 45}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 50, "videosMax": 10, "audioMax": 10, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "eventbridge_only"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.068, "conditions": {"resolution": "480p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.14, "conditions": {"resolution": "720p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.28, "conditions": {"resolution": "1080p", "region": "intl-singapore"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "happyhorse-1.1-t2v", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 15}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 0, "videosMax": 0, "audioMax": null, "firstFrame": false, "lastFrame": null}, "edit": false, "extend": false, "cameraControl": "prompt", "api": {"job": "async", "webhook": "eventbridge_only"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.07, "conditions": {"resolution": "480p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.14, "conditions": {"resolution": "720p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.18, "conditions": {"resolution": "1080p", "region": "intl-singapore"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/happyhorse-text-to-video-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "happyhorse-1.1-i2v", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 15}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": null, "videosMax": null, "audioMax": null, "firstFrame": true, "lastFrame": null}, "edit": false, "extend": false, "cameraControl": "prompt", "api": {"job": "async", "webhook": "eventbridge_only"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.07, "conditions": {"resolution": "480p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.14, "conditions": {"resolution": "720p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.18, "conditions": {"resolution": "1080p", "region": "intl-singapore"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/happyhorse-image-to-video-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "happyhorse-1.1-r2v", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 15}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 9, "videosMax": 0, "audioMax": null, "firstFrame": null, "lastFrame": null}, "edit": false, "extend": false, "cameraControl": "prompt", "api": {"job": "async", "webhook": "eventbridge_only"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.07, "conditions": {"resolution": "480p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.14, "conditions": {"resolution": "720p", "region": "intl-singapore"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.18, "conditions": {"resolution": "1080p", "region": "intl-singapore"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/happyhorse-reference-to-video-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "kling", "modelId": "/omni-video/kling-4.0", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 30}, "resolutions": ["720p", "1080p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 10, "videosMax": 5, "audioMax": 3, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": null, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "signed_hmac"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.157, "conditions": {"resolution": "720p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.235, "conditions": {"resolution": "1080p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.549, "conditions": {"resolution": "4k", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.188, "conditions": {"resolution": "720p", "inputVideo": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.282, "conditions": {"resolution": "1080p", "inputVideo": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.658, "conditions": {"resolution": "4k", "inputVideo": true}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://kling.ai/document-api/api/video/4-0/video-omni.md", "verifiedAt": "2026-12-16"},
  {"provider": "kling", "modelId": "/omni-video/kling-4.0-flash", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 20}, "resolutions": ["720p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 15, "videosMax": null, "audioMax": null, "firstFrame": true, "lastFrame": false}, "edit": true, "extend": null, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "signed_hmac"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.094, "conditions": {"resolution": "720p", "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.126, "conditions": {"resolution": "720p", "inputVideo": true}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://kling.ai/document-api/api/video/4-0-flash/video-omni.md", "verifiedAt": "2026-12-16"},
  {"provider": "kling", "modelId": "/text-to-video/kling-4.5-preview", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 45}, "resolutions": ["480p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 0, "videosMax": 0, "audioMax": 0, "firstFrame": false, "lastFrame": false}, "edit": false, "extend": false, "cameraControl": "prompt", "api": {"job": "async", "webhook": "signed_hmac"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.066, "conditions": {"resolution": "480p", "tier": "draft"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.246, "conditions": {"resolution": "1080p"}}], "commercialUse": true, "status": "PREVIEW", "sourceUrl": "https://kling.ai/document-api/api/video/4-5-preview/text-to-video.md", "verifiedAt": "2026-12-16"},
  {"provider": "kling", "modelId": "/image-to-video/kling-4.5-preview", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 45}, "resolutions": ["480p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 0, "videosMax": 0, "audioMax": 0, "firstFrame": true, "lastFrame": true}, "edit": false, "extend": false, "cameraControl": "prompt", "api": {"job": "async", "webhook": "signed_hmac"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.066, "conditions": {"resolution": "480p", "tier": "draft"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.246, "conditions": {"resolution": "1080p"}}], "commercialUse": true, "status": "PREVIEW", "sourceUrl": "https://kling.ai/document-api/api/video/4-5-preview/image-to-video.md", "verifiedAt": "2026-12-16"},
  {"provider": "kling", "modelId": "/omni-video/kling-3.0-omni", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 15}, "resolutions": ["720p", "1080p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 7, "videosMax": 1, "audioMax": null, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": null, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "signed_hmac"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.084, "conditions": {"resolution": "720p", "audio": false, "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.112, "conditions": {"resolution": "1080p", "audio": false, "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.112, "conditions": {"resolution": "720p", "audio": true, "inputVideo": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.14, "conditions": {"resolution": "1080p", "audio": true, "inputVideo": false}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://kling.ai/document-api/api/video/3-0-omni/video-omni.md", "verifiedAt": "2026-12-16"},
  {"provider": "google_gemini", "modelId": "gemini-omni-1.2-flash", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 15}, "resolutions": ["360p", "720p", "1080p_upscaled", "4k_upscaled"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 6, "videosMax": 3, "audioMax": 0, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt", "api": {"job": "sync_or_poll", "webhook": null}}, "price": [{"unit": "PER_1M_OUTPUT_TOKENS", "amountUsd": 12.0, "conditions": {"kind": "video"}}, {"unit": "PER_1M_INPUT_TOKENS", "amountUsd": 1.5, "conditions": {}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.0695, "conditions": {"resolution": "720p", "derived": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.1043, "conditions": {"resolution": "1080p", "derived": true}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://aistudio.google.com/docs/omni.md", "verifiedAt": "2026-12-16"},
  {"provider": "google_agent_platform", "modelId": "veo-3.1-generate-001", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 4, "max": 8}, "resolutions": ["720p", "1080p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 3, "videosMax": 0, "audioMax": 0, "firstFrame": true, "lastFrame": true}, "edit": null, "extend": true, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.4, "conditions": {"resolution": "1080p", "audio": true, "unitUnconfirmed": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.6, "conditions": {"resolution": "4k", "audio": true, "unitUnconfirmed": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.2, "conditions": {"resolution": "1080p", "audio": false, "unitUnconfirmed": true}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/veo/3-1-generate", "verifiedAt": "2026-12-16"},
  {"provider": "google_agent_platform", "modelId": "veo-3.1-fast-generate-001", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 4, "max": 8}, "resolutions": ["720p", "1080p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": null, "videosMax": 0, "audioMax": 0, "firstFrame": true, "lastFrame": true}, "edit": null, "extend": true, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.1, "conditions": {"resolution": "720p", "audio": true, "unitUnconfirmed": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.12, "conditions": {"resolution": "1080p", "audio": true, "unitUnconfirmed": true}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/veo/3-1-generate", "verifiedAt": "2026-12-16"},
  {"provider": "google_agent_platform", "modelId": "veo-3.1-lite-generate-001", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 4, "max": 8}, "resolutions": ["720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": null, "videosMax": 0, "audioMax": 0, "firstFrame": null, "lastFrame": null}, "edit": null, "extend": null, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.05, "conditions": {"resolution": "720p", "audio": true, "unitUnconfirmed": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.08, "conditions": {"resolution": "1080p", "audio": true, "unitUnconfirmed": true}}], "commercialUse": null, "status": "PREVIEW", "sourceUrl": "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/veo/3-1-generate", "verifiedAt": "2026-12-16"},
  {"provider": "runway", "modelId": "gen4.5", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 2, "max": 10}, "resolutions": ["720p"], "supports9x16": true, "nativeAudio": null, "references": {"imagesMax": null, "videosMax": null, "audioMax": null, "firstFrame": true, "lastFrame": null}, "edit": null, "extend": null, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.12, "conditions": {"resolution": "720p"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.dev.runwayml.com/guides/pricing/", "verifiedAt": "2026-12-16"},
  {"provider": "minimax", "modelId": "MiniMax-H3", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 4, "max": 15}, "resolutions": ["768p", "2k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 9, "videosMax": 3, "audioMax": 3, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": null, "cameraControl": "prompt_tags+reference_video", "api": {"job": "async", "webhook": "callback_url"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.08, "conditions": {"resolution": "768p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.13, "conditions": {"resolution": "2k"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://platform.minimax.io/docs/api-reference/video-generation-v2-create.md", "verifiedAt": "2026-12-16"},
  {"provider": "minimax", "modelId": "MiniMax-H3-Max", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 5, "max": 15}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 9, "videosMax": 3, "audioMax": 3, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": null, "cameraControl": "prompt_tags+reference_video", "api": {"job": "async", "webhook": "callback_url"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.05, "conditions": {"resolution": "480p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.08, "conditions": {"resolution": "768p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.16, "conditions": {"resolution": "1080p"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://platform.minimax.io/docs/guides/pricing-paygo.md", "verifiedAt": "2026-12-16"},
  {"provider": "xai", "modelId": "grok-imagine-video-1.5", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 1, "max": 15}, "resolutions": ["480p", "720p", "1080p"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 14, "videosMax": 0, "audioMax": 3, "firstFrame": true, "lastFrame": true}, "edit": false, "extend": false, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.08, "conditions": {"resolution": "480p", "basis": "lowest listed rate"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.grok.com/developers/model-capabilities/video/overview.md", "verifiedAt": "2026-12-16"},
  {"provider": "xai", "modelId": "grok-imagine-video-1.5-lite", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 1, "max": 15}, "resolutions": ["480p", "720p", "1080p_upscaled"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 0, "videosMax": 0, "audioMax": 0, "firstFrame": true, "lastFrame": null}, "edit": false, "extend": false, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.02, "conditions": {"resolution": "480p", "basis": "lowest listed rate"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.grok.com/developers/model-capabilities/video/overview.md", "verifiedAt": "2026-12-16"},
  {"provider": "luma", "modelId": "ray-3.2", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 5, "max": 10}, "resolutions": ["360p", "540p", "720p", "1080p"], "supports9x16": true, "nativeAudio": null, "references": {"imagesMax": null, "videosMax": null, "audioMax": null, "firstFrame": true, "lastFrame": true}, "edit": true, "extend": true, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": null, "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.agents.lumalabs.ai/guides/pricing/index.md", "verifiedAt": "2026-12-16"},
  {"provider": "bfl", "modelId": "flux-3.1-video", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 5, "max": 20}, "resolutions": ["720p", "1080p", "1440p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 8, "videosMax": 8, "audioMax": 8, "firstFrame": true, "lastFrame": false}, "edit": true, "extend": null, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "shared_secret"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.12, "conditions": {"resolution": "720p", "mode": "quality", "reference": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.22, "conditions": {"resolution": "1080p", "mode": "quality", "reference": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.13, "conditions": {"resolution": "720p", "mode": "quality", "reference": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.23, "conditions": {"resolution": "1080p", "mode": "quality", "reference": true}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.1, "conditions": {"resolution": "720p", "mode": "fast", "reference": false}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.2, "conditions": {"resolution": "1080p", "mode": "fast", "reference": false}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://docs.bfl.ml/flux_3_1/flux31_video_overview.md", "verifiedAt": "2026-12-16"},
  {"provider": "pixverse", "modelId": "v7", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 3, "max": 60}, "resolutions": ["480p", "720p", "1080p", "2k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": 30, "videosMax": 5, "audioMax": 5, "firstFrame": true, "lastFrame": null}, "edit": null, "extend": null, "cameraControl": "prompt+reference_video", "api": {"job": "async", "webhook": "signed_hmac"}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.0356, "conditions": {"resolution": "480p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.0711, "conditions": {"resolution": "720p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.1422, "conditions": {"resolution": "1080p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.2667, "conditions": {"resolution": "2k"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://docs.platform.pixverse.ai/pixverse-api-pricing-2394995m0.md", "verifiedAt": "2026-12-16"},
  {"provider": "ltx", "modelId": "ltx-2-5-pro", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 6, "max": 10}, "resolutions": ["720p", "1080p", "1440p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": null, "videosMax": null, "audioMax": 1, "firstFrame": true, "lastFrame": true}, "edit": null, "extend": null, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.12, "conditions": {"resolution": "720p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.17, "conditions": {"resolution": "1080p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.25, "conditions": {"resolution": "1440p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.39, "conditions": {"resolution": "4k"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.ltx.io/models/ltx-2-5.md", "verifiedAt": "2026-12-16"},
  {"provider": "ltx", "modelId": "ltx-2-5-fast", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": {"min": 6, "max": 20}, "resolutions": ["720p", "1080p", "1440p", "4k"], "supports9x16": true, "nativeAudio": true, "references": {"imagesMax": null, "videosMax": null, "audioMax": 1, "firstFrame": true, "lastFrame": true}, "edit": null, "extend": null, "cameraControl": "prompt", "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.09, "conditions": {"resolution": "720p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.13, "conditions": {"resolution": "1080p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.19, "conditions": {"resolution": "1440p"}}, {"unit": "PER_OUTPUT_SECOND", "amountUsd": 0.3, "conditions": {"resolution": "4k"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.ltx.io/models/ltx-2-5.md", "verifiedAt": "2026-12-16"},
  {"provider": "adobe_firefly", "modelId": "video1_standard", "modality": "VIDEO", "taskTypes": ["VIDEO_GENERATION"], "capabilities": {"durationSec": null, "resolutions": ["540p", "720p", "1080p"], "supports9x16": true, "nativeAudio": null, "references": {"imagesMax": null, "videosMax": null, "audioMax": null, "firstFrame": null, "lastFrame": null}, "edit": null, "extend": null, "cameraControl": "parameter_unconfirmed", "api": {"job": "async", "webhook": null}}, "price": null, "commercialUse": null, "status": "GA", "sourceUrl": "https://developer.adobe.com/firefly-services/docs/firefly-api/getting-started/usage-notes/", "verifiedAt": "2026-12-16"},
  {"provider": "openai", "modelId": "gpt-image-2", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": null, "references": {"imagesMax": null}, "transparentBackground": null, "vectorSvg": null, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_1M_OUTPUT_TOKENS", "amountUsd": 30.0, "conditions": {"kind": "image"}}, {"unit": "PER_1M_INPUT_TOKENS", "amountUsd": 8.0, "conditions": {"kind": "image"}}, {"unit": "PER_1M_INPUT_TOKENS", "amountUsd": 5.0, "conditions": {"kind": "text"}}], "commercialUse": true, "status": "DEPRECATED", "sourceUrl": "https://developers.openai.com/api/docs/deprecations.md", "verifiedAt": "2026-12-16"},
  {"provider": "openai", "modelId": "gpt-image-2.6-sunburst", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION", "CHARACTER_SHEET"], "capabilities": {"maxResolution": "8.3MP", "references": {"imagesMax": null}, "transparentBackground": true, "vectorSvg": true, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_1M_OUTPUT_TOKENS", "amountUsd": 30.0, "conditions": {"kind": "image"}}, {"unit": "PER_1M_INPUT_TOKENS", "amountUsd": 8.0, "conditions": {"kind": "image"}}, {"unit": "PER_1M_INPUT_TOKENS", "amountUsd": 5.0, "conditions": {"kind": "text"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://developers.openai.com/api/docs/guides/image-generation.md", "verifiedAt": "2026-12-16"},
  {"provider": "openai", "modelId": "gpt-image-2.6-flare", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "8.3MP", "references": {"imagesMax": null}, "transparentBackground": true, "vectorSvg": true, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_1M_OUTPUT_TOKENS", "amountUsd": 30.0, "conditions": {"kind": "image"}}, {"unit": "PER_1M_INPUT_TOKENS", "amountUsd": 8.0, "conditions": {"kind": "image"}}, {"unit": "PER_1M_INPUT_TOKENS", "amountUsd": 5.0, "conditions": {"kind": "text"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://developers.openai.com/api/docs/guides/image-generation.md", "verifiedAt": "2026-12-16"},
  {"provider": "google_gemini", "modelId": "gemini-nano-banana-3", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION", "CHARACTER_SHEET"], "capabilities": {"maxResolution": "8k", "references": {"imagesMax": 14}, "transparentBackground": true, "vectorSvg": true, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.0336, "conditions": {"resolution": "1k"}}, {"unit": "PER_IMAGE", "amountUsd": 0.0504, "conditions": {"resolution": "2k"}}, {"unit": "PER_IMAGE", "amountUsd": 0.113, "conditions": {"resolution": "4k"}}, {"unit": "PER_IMAGE", "amountUsd": 0.3402, "conditions": {"resolution": "8k"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://aistudio.google.com/docs/pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "google_agent_platform", "modelId": "imagen-4.0-generate-001", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": null, "references": {"imagesMax": null}, "transparentBackground": null, "vectorSvg": null, "edit": null, "api": {"job": "sync", "webhook": null}}, "price": null, "commercialUse": null, "status": "RETIRED", "sourceUrl": "https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions", "verifiedAt": "2026-12-16"},
  {"provider": "bfl", "modelId": "flux-3.1-image", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION", "CHARACTER_SHEET"], "capabilities": {"maxResolution": "16.8MP", "references": {"imagesMax": 10}, "transparentBackground": null, "vectorSvg": null, "edit": true, "api": {"job": "async", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.03, "conditions": {"resolution": "1mp", "mode": "quality"}}, {"unit": "PER_IMAGE", "amountUsd": 0.06, "conditions": {"resolution": "4mp", "mode": "quality"}}, {"unit": "PER_IMAGE", "amountUsd": 0.015, "conditions": {"resolution": "1mp", "mode": "fast"}}, {"unit": "PER_IMAGE", "amountUsd": 0.04, "conditions": {"resolution": "4mp", "mode": "fast"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://bfl.ai/pricing", "verifiedAt": "2026-12-16"},
  {"provider": "recraft", "modelId": "recraftv4", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "1k", "references": {"imagesMax": 0}, "transparentBackground": null, "vectorSvg": false, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.04, "conditions": {}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.recraft.ai/docs/api-reference/pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "recraft", "modelId": "recraftv4_1", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "1k", "references": {"imagesMax": 0}, "transparentBackground": null, "vectorSvg": false, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.035, "conditions": {}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.recraft.ai/docs/api-reference/pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "recraft", "modelId": "recraftv4_1_pro", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "2k", "references": {"imagesMax": 0}, "transparentBackground": null, "vectorSvg": false, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.21, "conditions": {}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.recraft.ai/docs/api-reference/pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "recraft", "modelId": "recraftv4_1_vector", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "vector", "references": {"imagesMax": 0}, "transparentBackground": null, "vectorSvg": true, "edit": null, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.08, "conditions": {}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.recraft.ai/docs/api-reference/pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "recraft", "modelId": "recraftv4_styles", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "1k", "references": {"imagesMax": 10}, "transparentBackground": null, "vectorSvg": false, "edit": null, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.035, "conditions": {}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.recraft.ai/docs/api-reference/pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "ideogram", "modelId": "ideogram-4-6", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "4k", "references": {"imagesMax": 5}, "transparentBackground": true, "vectorSvg": false, "edit": true, "api": {"job": "sync_or_async", "webhook": "signed_ed25519"}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.008, "conditions": {"quality": "very_low"}}, {"unit": "PER_IMAGE", "amountUsd": 0.03, "conditions": {"quality": "low"}}, {"unit": "PER_IMAGE", "amountUsd": 0.06, "conditions": {"quality": "medium"}}, {"unit": "PER_IMAGE", "amountUsd": 0.1, "conditions": {"quality": "high"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://developer.ideogram.ai/v2/ideogram-api/models.md", "verifiedAt": "2026-12-16"},
  {"provider": "ideogram", "modelId": "ideogram-3-character", "modality": "IMAGE", "taskTypes": ["CHARACTER_SHEET"], "capabilities": {"maxResolution": null, "references": {"imagesMax": 1}, "transparentBackground": null, "vectorSvg": false, "edit": null, "api": {"job": "sync_or_async", "webhook": "signed_ed25519"}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.1, "conditions": {"mode": "turbo"}}, {"unit": "PER_IMAGE", "amountUsd": 0.15, "conditions": {"mode": "default"}}, {"unit": "PER_IMAGE", "amountUsd": 0.2, "conditions": {"mode": "quality"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://developer.ideogram.ai/v2/ideogram-api/models.md", "verifiedAt": "2026-12-16"},
  {"provider": "adobe_firefly", "modelId": "image5", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "4MP", "references": {"imagesMax": null}, "transparentBackground": null, "vectorSvg": false, "edit": true, "api": {"job": "async", "webhook": null}}, "price": null, "commercialUse": null, "status": "GA", "sourceUrl": "https://developer.adobe.com/firefly-services/docs/firefly-api", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "qwen-image-3.0-pro", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION", "CHARACTER_SHEET"], "capabilities": {"maxResolution": "2048x2048", "references": {"imagesMax": 3}, "transparentBackground": false, "vectorSvg": false, "edit": true, "api": {"job": "sync_or_async", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.04, "conditions": {"resolution": "1k", "region": "intl-singapore"}}, {"unit": "PER_IMAGE", "amountUsd": 0.075, "conditions": {"resolution": "2k", "region": "intl-singapore"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "qwen-image-3.0", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "2048x2048", "references": {"imagesMax": 3}, "transparentBackground": false, "vectorSvg": false, "edit": true, "api": {"job": "sync_or_async", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.03, "conditions": {"region": "intl-singapore"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "alibaba_model_studio", "modelId": "qwen-image-2.1-turbo", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": "2048x2048", "references": {"imagesMax": 10}, "transparentBackground": true, "vectorSvg": false, "edit": true, "api": {"job": "sync_or_async", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.016, "conditions": {"region": "intl-singapore"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference", "verifiedAt": "2026-12-16"},
  {"provider": "byteplus", "modelId": "dola-seedream-5-5-261028", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION", "CHARACTER_SHEET"], "capabilities": {"maxResolution": "8.3MP", "references": {"imagesMax": null}, "transparentBackground": null, "vectorSvg": null, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.02, "conditions": {"resolution": "<=2.6mp"}}, {"unit": "PER_IMAGE", "amountUsd": 0.035, "conditions": {"resolution": "<=4.6mp"}}, {"unit": "PER_IMAGE", "amountUsd": 0.079, "conditions": {"resolution": "<=8.3mp"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://docs.byteplus.com/docs/en/modelark/model-pricing.md", "verifiedAt": "2026-12-16"},
  {"provider": "kling", "modelId": "/image-generation/kling-4.0", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION", "CHARACTER_SHEET"], "capabilities": {"maxResolution": "8k", "references": {"imagesMax": 10}, "transparentBackground": null, "vectorSvg": null, "edit": true, "api": {"job": "async", "webhook": "signed_hmac"}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.063, "conditions": {"resolution": "2k"}}, {"unit": "PER_IMAGE", "amountUsd": 0.094, "conditions": {"resolution": "4k"}}, {"unit": "PER_IMAGE", "amountUsd": 0.157, "conditions": {"resolution": "8k"}}], "commercialUse": true, "status": "GA", "sourceUrl": "https://kling.ai/document-api/api/image/4-0/image-generation.md", "verifiedAt": "2026-12-16"},
  {"provider": "xai", "modelId": "grok-imagine-image-2.0", "modality": "IMAGE", "taskTypes": ["IMAGE_GENERATION"], "capabilities": {"maxResolution": null, "references": {"imagesMax": 5}, "transparentBackground": null, "vectorSvg": null, "edit": true, "api": {"job": "sync", "webhook": null}}, "price": [{"unit": "PER_IMAGE", "amountUsd": 0.04, "conditions": {"basis": "lowest listed rate"}}], "commercialUse": null, "status": "GA", "sourceUrl": "https://docs.grok.com/developers/pricing.md", "verifiedAt": "2026-12-16"}
]
```

## 10. Sources

All opened 2026-12-16 unless marked.

| Tag | Source |
|---|---|
| M1 | https://www.alibabacloud.com/help/en/model-studio/wan3-0-video , /wan3-0-video-prime |
| M2 | https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference |
| M3 | https://www.alibabacloud.com/help/en/model-studio/happywan |
| M4 | https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference |
| M5 | https://www.alibabacloud.com/help/en/model-studio/happyhorse-text-to-video-api-reference , /happyhorse-image-to-video-api-reference , /happyhorse-reference-to-video-api-reference , /happyhorse-video-edit-api-reference |
| M6 | https://www.alibabacloud.com/help/en/model-studio/async-task-api |
| M7 | https://www.alibabacloud.com/help/en/model-studio/use-video-generation |
| M8 | https://www.alibabacloud.com/help/en/legal/latest/alibaba-cloud-international-website-product-terms-of-service (section 4.48) |
| M9 | Alibaba Cloud blog, post 603505 (title only, seen in search results) |
| M10 | https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference |
| M11 | https://huggingface.co/api/models?author=Wan-AI |
| M12 | https://docs.byteplus.com/docs/en/modelark/seedance-model-activation-usage-and-refund.md |
| M12b | https://docs.byteplus.com/docs/en/modelark/seedance-portrait-asset-guide.md |
| M13 | https://docs.byteplus.com/docs/en/modelark/model-pricing.md |
| M14 | https://docs.byteplus.com/en/docs/legal/AI-Services-terms |
| M15 | https://kling.ai/document-api/pricing/base/video.md |
| M16 | https://kling.ai/document-api/api/video/4-5-preview/text-to-video.md , /image-to-video.md |
| M17 | https://kling.ai/document-api/api/video/4-0/video-omni.md , https://kling.ai/document-api/api/video/4-0-flash/video-omni.md |
| M18 | https://aistudio.google.com/docs/changelog.md |
| M19 | https://aistudio.google.com/docs/deprecations.md |
| M20 | https://aistudio.google.com/docs/image-generation.md |
| M21 | https://docs.cloud.google.com/gemini-enterprise-agent-platform/release-notes |
| M22 | https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/veo/3-1-generate |
| M23 | https://cloud.google.com/vertex-ai/generative-ai/pricing |
| M24 | https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions |
| M25 | https://developers.openai.com/api/docs/deprecations.md |
| M26 | https://developers.openai.com/api/docs/guides/image-generation.md |
| M27 | https://developers.openai.com/api/docs/pricing.md |
| M28 | https://openai.com/policies/services-agreement/ |
| M29 | https://docs.grok.com/developers/model-capabilities/video/overview.md |
| M30 | https://docs.grok.com/developers/pricing.md |
| M31 | https://platform.minimax.io/docs/api-reference/video-generation-v2-create.md |
| M32 | https://platform.minimax.io/docs/guides/pricing-paygo.md |
| M33 | https://platform.minimax.io/docs/guides/rate-limits.md |
| M34 | https://platform.minimax.io/docs/guides/terms-of-service.md |
| M35 | https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE |
| M36 | https://docs.bfl.ml/flux_3_1/flux31_video_overview.md |
| M37 | https://bfl.ai/pricing |
| M38 | https://bfl.ai/legal/flux-api-service-terms (section 2b) |
| M39 | https://bfl.ai/legal/developer-terms-of-service |
| M40 | https://docs.bfl.ml/release-notes.md |
| M41 | https://www.recraft.ai/docs/api-reference/pricing.md |
| M42 | https://www.recraft.ai/docs/trust-and-security/ownership.md |
| M43 | https://developer.ideogram.ai/v2/ideogram-api/models.md |
| M44 | https://developer.ideogram.ai/v2/ideogram-api/webhooks.md |
| M45 | https://docs.dev.runwayml.com (models, changelog and outputs pages) |
| M47 | https://docs.agents.lumalabs.ai/guides/pricing/index.md |
| M48 | https://developer.adobe.com/firefly-services/docs/firefly-api |
| M49 | https://developer.adobe.com/firefly-services/docs/firefly-api/getting-started/usage-notes/ |
| M50 | https://developer.adobe.com/firefly-services/docs/firefly-api/getting-started/changelog/ |
| M51 | https://developer.adobe.com/firefly-services/docs/firefly-api/guides/how-tos/cm-generate-image/breaking-changes |
| M52 | https://helpx.adobe.com/business/enterprise/kb/fireflyservices-ratecard-ver-a.html (SECONDARY: search snippet only, the page returned 403) |
| M53 | https://docs.platform.pixverse.ai/pixverse-api-pricing-2394995m0.md |
| M54 | https://docs.platform.pixverse.ai/reference-to-video-fusion-43051214e0.md |
| M55 | https://docs.platform.pixverse.ai/webhook-callbacks-2394994m0.md |
| M56 | https://pixverse.ai/en/pixverse-platform-terms-of-service |
| M57 | https://docs.ltx.io/pricing.md |
| M58 | https://docs.ltx.io/models/ltx-2-5.md |
| M59 | https://docs.ltx.io/async-jobs.md |
| M60 | https://github.com/Lightricks/LTX-2/blob/main/LICENSE-2_x |
| M61 | https://artificialanalysis.ai/video/leaderboard/text-to-video |
| M62 | https://artificialanalysis.ai/video/leaderboard/image-to-video |
| M63 | https://artificialanalysis.ai/video/leaderboard/video-editing |
| M64 | https://artificialanalysis.ai/image/leaderboard/text-to-image |
| M65 | https://artificialanalysis.ai/methodology/video |
| M66 | https://thursdai.news/releases/2026-12 (SECONDARY) |

**Still open:** Wan 3.0 preview or GA; Luma's price per credit; xAI's price by resolution and its terms; Runway, Luma and Ideogram terms; LTX hosted-API terms; Adobe contract price and indemnity scope; face rules at Alibaba, MiniMax and PixVerse; the unit on Google's Veo price list.

**Seen on leaderboards or in news, not checked at the source:** Vidu Q4 Preview, MAGI-2, Bach 1.0 Pro, HeyGen Video 1, Utopai X, MAI-Image-2.7, Krea 3, Midjourney V9.
