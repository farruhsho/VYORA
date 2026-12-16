# VYORA - AI Video & Image Generation Provider Research

Status: research input for the AI Gateway / Model Registry (brief sections 5.3, 11.1, 11.2, 11.5, 11.7)
Research date: 2026-12-16. All "VERIFIED" facts were read from the cited official page on this date.
Owner: research agent (video/image providers). Re-verify all prices before any contract or budget decision.

## 0. Method and legend

- Every external fact carries a source tag `[Sn]`; the URL is in section 13. Tags point to pages actually fetched on 2026-12-16 unless marked otherwise.
- `SECONDARY` = read only from a third-party page or a search-result snippet, not from the provider's own page.
- `UNVERIFIED (model knowledge)` = from prior knowledge, no source opened.
- `INFERENCE` = our own calculation or interpretation of a source; not stated by the provider.
- `n/d` = not documented in the official pages we read (it may exist elsewhere; treat as unknown, never as "no").
- No accounts were created, no keys used, no code executed. Latency and quality are therefore **not benchmarked**.

## 1. Key findings (read this first)

1. **The market moved a lot in 2026.** OpenAI **Sora 2 API was shut down 2026-09-24** [S42]. Google **Veo 3.1 preview in the Gemini API was shut down 2026-10-22**; Google points to **Gemini Omni Flash** (`gemini-omni-1.2-flash`) or GA Veo on **Gemini Enterprise Agent Platform** (the renamed Vertex AI) [S5][S6][S14]. Do not build on either retired path.
2. **Seedance (ByteDance) is now the deepest reference-driven model**: Seedance 2.5 does 4-30 s, up to 4K, 9:16, native audio in 11 languages, and up to 30 reference images + 10 reference videos + 10 reference audio clips per request, with `callback_url` webhooks and `return_last_frame` for shot chaining [S15][S16]. **But Seedance 2.x rejects reference images/videos that contain real human faces** unless they come from (a) a preset digital-character library, (b) "trusted" unedited outputs from the same ModelArk account (30-day validity), or (c) a verified, consented real-person asset library [S19]. This shapes our character pipeline (section 10, "Character-consistency pipeline").
3. **Kling (Kuaishou) has the most production-friendly API mechanics**: persistent **Elements** (subject IDs) for character consistency, multi-shot (1-6 shots) in one call, native audio with voice references, a separate **lip-sync** endpoint, `external_task_id` for idempotency, and **signed webhooks (Standard Webhooks HMAC-SHA256)** [S27][S28][S30][S31]. Terms: commercial use "not restricted", no training on customer data [S32].
4. **Runway is now an aggregator**: one key and one task API for Runway Gen-4.5 plus Veo 3.1, Kling 3/4/4.5, Seedance 2/2.5, Hailuo 3, Wan, Gemini Omni Flash, PixVerse, Grok Imagine, etc., at $0.01/credit [S1][S2]. Useful as a single fallback channel, but (a) polling only (no webhook found) [S1], (b) markup vs direct (e.g. Seedance 2.0 720p: $0.30/s on Runway vs ~$0.151/s direct, INFERENCE), (c) **"Powered by Runway" attribution required in our UI** [S4].
5. **9:16 is supported by every current model we checked** (Seedance, Kling 3.0/4.0, Veo 3.1, Omni Flash, Luma Ray 3.2, Runway Gen-4.5, FLUX 3 Video). MiniMax H3's official page does not list ratios explicitly; 9:16 is confirmed only by third-party hosts (SECONDARY).
6. **Output URLs expire fast** (Luma 1 h, FLUX 3 ~2 h, Seedance 24 h / 100 downloads, Gemini-API Veo 2 days) [S35][S56][S16][S6]. The gateway must copy every output to our R2 bucket on completion.
7. **Nobody publishes latency SLAs** except Veo's 11 s - 6 min range [S6]. We must benchmark before fixing "speed" routing.
8. **Economics (INFERENCE, section 11):** raw cost per finished 9:16 minute with audio ranges from ~$2.40 (MiniMax H3-Lite 768P) to ~$36 (Seedance 2.6 1080p) per minute of kept footage *before* retakes; with a 3x shooting ratio, a realistic 720p drama minute is roughly **$13-$27**, a 1080p "quality" minute **$25-$100+**.

## 2. Provider overview (access, auth, job pattern, terms)

| Provider / host | API access & requirements | Auth | Job pattern | Webhook | Regions / endpoint | Commercial use & data terms |
|---|---|---|---|---|---|---|
| **BytePlus ModelArk** (Seedance, Seedream) | Self-serve; recommended balance > USD 30 or AI Savings Plan >= $30 or resource pack; **Seedance 2.5 cannot be activated without a resource pack** [S16][S17] | API key ("long-lived key from API Key Management") [S15] | Async task: `POST /api/v3/contents/generations/tasks`, then `GET .../tasks/{id}` [S15] | Yes: `callback_url`, POST on every status change; 3 retries if no ack within 5 s (terminal states) [S15]. Signature n/d | `ark.ap-southeast.bytepluses.com` [S15]; other regions n/d | n/d in pages read |
| **Volcengine Ark** (Seedance, China) | China-mainland counterpart of ModelArk. Seedance 2.0 API live since Apr 2026 (SECONDARY [S23]) | n/d | n/d | n/d | China mainland (SECONDARY) | n/d |
| **fal.ai** (Seedance 2.0, MiniMax H3-Max, FLUX 3 Max) | Third-party inference host; "Commercial use" tag on model page [S21] | n/d (not fetched) | n/d | n/d | n/d | Tag only [S21] |
| **Replicate** (Seedance 2.0) | Hosted under `bytedance` namespace; 480p/720p only; price not shown [S22] | n/d | n/d | n/d | n/d | n/d |
| **Kling AI** (official) | Prepaid resource packages (Basic/Pro/General/Flagship; models vary by package) + trial package [S24]. Package USD prices n/d (page JS-rendered) | `Authorization: Bearer <API key>` [S24] | Async task; `GET /tasks` by id [S27] | Yes: `options.callback_url`; Standard-Webhooks HMAC-SHA256 signature (`webhook-id/-timestamp/-signature`), +/-5 min replay window [S30]. Retry policy n/d | `api-singapore.klingai.com` (only domain listed) [S24] | Output IP belongs to user; "commercial purposes is not restricted"; no training on customer data; prompts logged 30 days; non-refundable packs [S32] |
| **Runway API** | Self-serve, prepaid credits ($0.01/credit); 5 usage tiers by cumulative spend [S2][S3] | Bearer API key + header `X-Runway-Version: 2024-11-06` [S1] | Async task; poll `GET /v1/tasks/{id}` [S1] | n/d (not found in API reference) [S1][S62] | `api.dev.runwayml.com` [S1]; regions n/d | Must show "Powered by Runway" + link in UI [S4]. Output ownership/training for API: n/d (help-center page 403) |
| **Google Gemini API** (Omni Flash, Nano Banana) | Paid tier only for Omni Flash (free tier "Not supported") [S10] | API key (UNVERIFIED (model knowledge): `x-goog-api-key`) | Omni: sync by default, optional hosted URI to poll [S8]. Veo (when it existed): long-running operation polling [S6] | n/d | "available regions" only [S11] | Google claims no ownership; 18+ only; **if you serve EEA/UK/CH users you must use Paid Services**; paid = no training on prompts [S11] |
| **Google Agent Platform** (ex-Vertex AI; Veo GA) | GCP project; Veo 3.1 consumption listed as Provisioned Throughput + Fixed quota; **"Pay-as-you-go: not supported"** per model page (needs confirmation) [S12] | GCP IAM (UNVERIFIED (model knowledge): OAuth service account) | Long-running operation (UNVERIFIED (model knowledge)) | n/d | **`us-central1` only** for Veo 3.1 [S12] | Data residency, CMEK, VPC-SC; C2PA content credentials [S12] |
| **Luma AI** (Agents API) | Pay-as-you-go in credits; $/credit "depends on your plan or contract", not published [S36][S37]; Provisioned Throughput for video via sales [S36] | `Authorization: Bearer` [S34] | Async: `POST /v1/generations`, poll `GET /v1/generations/{id}` [S34] | Agents API: n/d. Legacy Dream Machine API had `callback_url` (3 retries, 5 s timeout) [S40] | `agents.lumalabs.ai/v1` [S34] | Scale plan: SLA + "No-train guarantee" [S39]; output licence n/d |
| **OpenAI** | **Sora 2 / Videos API retired 2026-09-24** [S42]. Images: GPT Image may require Organization Verification [S43] | Bearer (UNVERIFIED (model knowledge)) | (Sora was async + webhooks [S42]) | Sora had `video.completed/failed` (retired) | n/d | n/d |
| **MiniMax** (Hailuo / H3) | Pay-as-you-go; H3 requires PAYG API [S46]; failed or security-flagged videos not charged (SECONDARY snippet of official pricing page) | `Authorization: Bearer` [S46] | Async: `POST https://api.minimax.io/v2/video_generation`, poll `GET /v2/query/video_generation/{task_id}` every ~10 s [S46] | H3 guide: n/d. Hailuo-2.3 API: `callback_url` with challenge-echo verification within 3 s (SECONDARY, search snippet of official docs [S47]) | `api.minimax.io` (intl) [S46] | n/d in pages read |
| **Black Forest Labs** (FLUX 3 Video/Image) | FLUX 3 is a **preview** model; 1 credit = $0.01 [S56][S57] | `x-key` header [S56] | Async: returns `id` + `polling_url`, poll until `Ready` [S56] | n/d on FLUX 3 page | `api.bfl.ai` [S56]; regional endpoints n/d | n/d |
| **ComfyUI (self-hosted)** | Open-source server we run | None by default (our own auth proxy needed) | `POST /prompt` -> `prompt_id`; `GET /history/{id}`; `GET /view`; WebSocket `/ws` progress [S49][S50] | WebSocket only | Our infra | Per-model licences of the weights we load (out of scope here) |
| **Comfy Cloud** | **Paid subscription required for API** (Free tier excluded) [S51] | `X-API-Key` header; WS uses `token` query param [S51][S52] | `POST /api/prompt`; `GET /api/job/{id}/status`; `GET /api/view` -> 302 signed URL [S52] | n/d (WS events `execution_success/error`) [S52] | `cloud.comfy.org` [S51] | Partner Nodes: prepaid, non-refundable credits, no BYO provider key [S54] |

## 3. Video model capability matrix (current models only)

### 3a. Output format

| Model (ID) | Status | Duration | Resolutions | 9:16 | FPS | Native audio | Source |
|---|---|---|---|---|---|---|---|
| Seedance 2.5 (`dreamina-seedance-2-5-260628`) | Available (resource pack needed) | 4-30 s or `-1` auto | 480p, 720p (8-bit); 1080p, 4K (10-bit) | Yes (also 21:9,16:9,4:3,1:1,3:4, adaptive; first-frame/edit/extend force `adaptive`) | 24 (frames = dur x 24) | Yes, default on; 11 languages (zh, en, es, id, ms, th, ar, pt, vi, ja, ko) | [S15][S16] |
| Seedance 2.5 flash (`dreamina-seedance-2-5-flash-261115`) | Available | 4-30 s | 480p, 720p | Yes | 24 | Yes | [S15][S16] |
| Seedance 2.0 / fast / mini (`dreamina-seedance-2-0-260128`, `-fast-260128`, `-mini-260615`) | Available | 4-15 s | 2.0: 480p-4K; fast/mini: 480p, 720p | Yes | 24 | Yes (`generate_audio`) | [S15][S17] |
| Seedance 2.6 / 2.6 flash (`...-2-6-261215`) | **Priced but "API access coming soon"** | n/d | 720p, 1080p, 4K (pricing rows) | n/d | n/d | n/d | [S16][S18] |
| Kling 4.0 Omni (`/omni-video/kling-4.0`) | Available | 3-30 s (default 10) | 720p, 1080p (default), 4K; SDR/HDR | Yes (21:9,16:9,9:16,1:1,4:3,3:4, adaptive) | n/d | Yes, `native` default | [S28] |
| Kling 4.0 Flash | Available | n/d on official page (Runway: 3-20 s [S1]) | 720p | n/d | n/d | n/d | [S25][S1] |
| Kling 4.5 Preview | Preview, promo pricing | n/d (Runway: 3-45 s [S1]) | 480p, 1080p | n/d | n/d | n/d | [S25][S1] |
| Kling 3.0 / 3.0 Omni (`/omni-video/kling-3.0-omni`) | Available | 3-15 s | 720p (default), 1080p, 4K | Yes (16:9, 9:16, 1:1) | 24 out | Yes, `native`/`original`/`off` (default `off`) | [S27] |
| Runway Gen-4.5 (`gen4.5`) | Available | 2-10 s | 720:1280, 1280:720, 960:960, 1104:832, 832:1104, 1584:672 | Yes (720:1280) | n/d | n/d | [S1] |
| Runway Gen-4 Turbo (`gen4_turbo`) | Available (image-to-video) | 2-10 s | same set as Gen-4.5 | Yes | n/d | n/d | [S1] |
| Veo 3.1 (`veo-3.1-generate-001`, Agent Platform) | GA (2025-11-17); retire >= 2027-05-04 | 4, 6, 8 s (ref-image mode 8 s only) | 720p, 1080p, 4K | Yes (9:16, 16:9 only) | 24 | Yes | [S12] |
| Veo 3.1 Fast (`veo-3.1-fast-generate-001`) | GA | 4, 6, 8 s | 720p, 1080p | Yes | 24 | Yes | [S12] |
| Veo 3.1 Lite (`veo-3.1-lite-generate-001`) | Preview (2026-04-02) | 4, 6, 8 s | 720p, 1080p | Yes | 24 | Yes | [S12] |
| Gemini Omni Flash (`gemini-omni-1.2-flash`, Gemini API) | Stable (Nov 2026) | 3-15 s; extension to 30 s total | 360p, 720p, 1080p*, 4K* (*upsampled) | Yes (9:16, 16:9) | 24 | Yes | [S7][S8] |
| Luma Ray 3.2 (`ray-3.2`) | Available (Agents API) | 5 s or 10 s | 360p (draft), 540p, 720p, 1080p; HDR / EXR | Yes (9:16,3:4,1:1,4:3,16:9,21:9) | n/d | **n/d (not mentioned)** | [S35] |
| MiniMax H3 (`MiniMax-H3`, `-Highspeed`, `-Lite`) | Available (PAYG) | 4-15 s (integers) | 768P, 2K (Highspeed/Lite: 480P, 768P per pricing) | SECONDARY only (official: "common aspect ratios or adaptive") | n/d | Yes, `generate_audio` default true | [S45][S46] |
| MiniMax Hailuo 2.3 / 2.3 Fast | Legacy | 6 or 10 s (SECONDARY snippet) | 768P, 1080P | n/d | n/d | n/d | [S45][S47] |
| FLUX 3 Video (BFL) | **Preview** | t2v/i2v 5-20 s; v2v 5-15 s | hd, fhd, qhd, uhd (to 3840x2176) | Yes (also 9:21, 2:1, 21:9...) | 24 | Yes, multilingual speech, "strong lipsync" | [S56] |
| OpenAI Sora 2 / 2 Pro | **Retired 2026-09-24** | - | - | - | - | - | [S42] |

### 3b. Inputs, references, consistency, lip-sync

| Model | First / last frame | Ref images (max) | Ref video | Ref audio | Character-consistency feature | Multi-shot in one call | Lip-sync | Edit / extend |
|---|---|---|---|---|---|---|---|---|
| Seedance 2.5 | Yes (`first_frame`,`last_frame`; mutually exclusive with omni-reference mode) | 30 | <= 10, 2-30 s each, <= 30 s total | <= 10, wav/mp3; audio-only allowed | Omni-reference (images+video+audio, <= 50 assets); `asset://` IDs from asset library; `return_last_frame` for chaining [S15][S16][S19] | Not a named feature; timestamped prompt segments in one 30 s shot [S16] | Native dialogue audio (quotes in prompt); no separate lip-sync endpoint documented | Edit (`omni_reference_task_type=edit`), extend fwd/back [S15][S16] |
| Seedance 2.5 flash | Yes | 10 | <= 5 | <= 5 | as above | - | as above | Yes |
| Seedance 2.0 series | Yes | 9 | <= 3, 2-15 s, <= 15 s total | <= 3 (needs an image or video too) | as above | Prompt-level only | as above | Edit; extend; stitch up to 3 clips [S17] |
| Kling 4.0 Omni | Yes, plus `middle_frame` | 10 | <= 5 (3-30 s), 1 `base_video` | Up to 3 **voice** references | **Elements** (persistent subject IDs): <= 7, incl. <= 3 video-character elements; combined inputs <= 15 [S28] | n/d on 4.0 page | Native audio + separate **Advanced Lip-Sync** API (1 face, 2-60 s audio) [S31] | `base_video` edit; Multi-element editing API [S25] |
| Kling 3.0 Omni | Yes | <= 7 incl. elements (<= 4 with ref video) | 1 (3-15.5 s; `feature_video` or `base_video`) | via element voice refs | Elements (multi-image or video-character) [S27] | **Yes: `multi_shot`, 1-6 shots**, per-shot durations [S27] | as above | `base_video` edit |
| Runway Gen-4.5 / Gen-4 Turbo | Image input (I2V) | n/d for video; `gen4_image` takes 3 tagged refs [S1] | Act-Two `character_performance` (3-30 s driving video) [S1] | n/d | Tagged reference images in Gen-4 Image -> I2V | n/d | `avatar_videos` endpoint exists; details n/d [S1] | `video_to_video` (Aleph 2, <= 30 s input) [S1] |
| Veo 3.1 / Fast | Yes | Asset images (Gemini API doc: up to 3 style/content refs) [S12][S6] | Extension of Veo videos only | No | Reference-image-to-video (asset refs) | No | Native audio; dialogue n/d | Extend +7 s x 20 (to 148 s, 720p) [S6] |
| Veo 3.1 Lite | Yes | **Not supported** | - | No | - | No | - | Extension listed [S12] |
| Gemini Omni Flash 1.2 | Interpolation 3-10 s | **6 (3 per character x 2 characters)** | 1 (<= 3 s) for 11-15 s outputs; <= 3 for 3-10 s outputs | **Not supported** | Reference images keep "likeness, attire, and objects consistent" [S8] | Conversational multi-turn editing/extension | Native audio, dialogue when extending generated video; lip-sync n/d [S8] | Edit by conversation; extend to 30 s [S7][S8] |
| Luma Ray 3.2 | `start_frame`/`end_frame` (not with 10 s) | Up to 64 keyframes pinned to frame indexes [S35] | `video_edit` type (separate guide) | n/d | Keyframes only; no character-ref documented for video | No | n/d | Extend (SDR only), edit, reframe [S35] |
| MiniMax H3 | Yes (0-2 images) | <= 9 | <= 3 clips | <= 3 clips; mixed <= 12 files | Reference-to-video mode [S46] | n/d | n/d | Regeneration (768P->2K) [S45] |
| FLUX 3 Video | Keyframes 1-10, `[seconds,image]` pinning | 10 (keyframes) | `start_video` continuation | n/d | Keyframes | n/d | "strong lipsync" with generated speech [S56] | v2v continuation; separate Video Edit [fast] [S56] |

## 4. Pricing (as published 2026-12-16)

Normalized "USD / output second, 9:16, with audio where offered" column is INFERENCE from the published units. Seedance token formula is official: `tokens = (input video s + output s) x W x H x fps / 1024` [S18]; fal publishes the same formula [S21] which validates it (fal 720p: 21,600 tok/s x $0.014/1k = $0.3024/s ~ fal's quoted $0.3034/s).

| Model / host | Published unit price | USD / output s (9:16) | Notes | Source |
|---|---|---|---|---|
| Seedance 2.5 (BytePlus) | $10.70 / 1M tok (480p/720p), $11.70 (1080p), $4.70 (4K); with input video $6.40 / $7.00 / $2.90 | 720p $0.231; 1080p $0.569 | Draft step billed as 480p | [S18][S16] |
| Seedance 2.5 flash | $7.00 / 1M tok; with video $4.30 | 720p $0.151 | 480p/720p only | [S18] |
| Seedance 2.0 | $7.00 (480/720p), $7.70 (1080p), $4.00 (4K); with video $4.30 / $4.70 / $2.40 | 720p $0.151; 1080p $0.374 | Min token consumption applies with video input | [S18] |
| Seedance 2.0 fast | $5.60; with video $3.30 | 720p $0.121 | | [S18] |
| Seedance 2.0 mini | $3.50; with video $2.10 | 720p $0.076 | | [S18] |
| Seedance 2.6 | $11.30 (720p), $12.40 (1080p), $5.00 (4K) | 720p $0.244; 1080p $0.603 | API "coming soon" | [S18][S16] |
| Seedance 1.0 pro / pro-fast | $2.50 / $1.00; `flex` offline tier 50% ($1.25 / $0.50) | - | Only 1.0 supports `service_tier=flex` | [S15][S18] |
| Seedance 2.0 via fal | $0.3034/s 720p, $0.2419/s 720p fast, $0.682/s 1080p | 720p $0.303 | ~2x BytePlus direct (INFERENCE) | [S21] |
| Seedance 2.0 via Runway | 14/30/40/150 credits/s (480p/720p/1080p/4K), 56-credit min | 720p $0.30 | | [S2] |
| Seedance 2.0 via Volcengine | CNY 46/1M tok (no video input), CNY 28/1M (with video) | ~CNY 1/s (SECONDARY) | SECONDARY | [S23] |
| Kling 4.0 | $0.157/s 720p, $0.235/s 1080p, $0.549/s 4K; with input video $0.094/$0.141/$0.329; HDR +$0.047 (1080p) | 720p $0.157; 1080p $0.235 | Units vary by pack type | [S25] |
| Kling 4.0 Flash | $0.094/s 720p (input video $0.063) | $0.094 | | [S25] |
| Kling 4.5 Preview | $0.197/s 1080p promo (list $0.246); 480p $0.049 promo | 1080p $0.197-0.246 | "limited-time" | [S25] |
| Kling 3.0 | no audio $0.084/$0.112/$0.42 (720p/1080p/4K); native audio $0.126/$0.168/$0.42 | 720p $0.126 | | [S25] |
| Kling 3.0 Omni | native audio, no ref video: $0.112 (720p) / $0.14 (1080p); with ref video (no audio) $0.126/$0.168 | 720p $0.112 | | [S25] |
| Kling 3.0 Turbo | native audio $0.112 (720p) / $0.14 (1080p) | $0.112 | | [S25] |
| Kling 2.6 / 2.5 Turbo | $0.042/s 720p (no audio); 2.6 native audio 1080p $0.14 | - | | [S25] |
| Kling Lip-Sync | $0.07 per 5 s (720p) + $0.007 face recognition | +$0.014/s | | [S25] |
| Runway Gen-4.5 | 12 credits/s | $0.12 | audio n/d | [S2] |
| Runway Gen-4 Turbo | 5 credits/s | $0.05 | no audio | [S2] |
| Runway Act-Two | 5 credits/s | $0.05 | performance transfer | [S2] |
| Veo 3.1 via Runway | 40 cr/s with audio, 20 without; Fast 15 / 10 | $0.40 / $0.15 | | [S2] |
| Veo 3.1 (Agent Platform) | audio $0.40 (720p/1080p), $0.60 (4K); no audio $0.20 / $0.40 | $0.40 | **Unit printed as "/1 count", undefined**; per-second reading is INFERENCE (matches Runway's $0.40/s resale) | [S13] |
| Veo 3.1 Fast (Agent Platform) | audio $0.10 (720p), $0.12 (1080p), $0.30 (4K) | 720p $0.10 | same unit caveat | [S13] |
| Veo 3.1 Lite (Agent Platform) | audio $0.05 (720p), $0.08 (1080p) | 720p $0.05 | Preview; same unit caveat | [S13] |
| Gemini Omni Flash 1.2 | $12 / 1M output video tokens; $1.50 / 1M input. Google's estimate: ~$0.023/s 360p, ~$0.07/s 720p, ~$0.104/s 1080p, ~$0.209/s 4K | 720p ~$0.07 | No free tier | [S7][S9] |
| Luma Ray 3.2 | Credits: 720p 100 cr / 5 s, 300 cr / 10 s; 1080p 400 / 1,200; 540p 50 / 150; 360p 20 / 60; HDR 2x, HDR+EXR 3x | **$/credit not published** | Page's troubleshooting figures imply $0.001-$0.003/credit (ambiguous, INFERENCE) | [S36][S39] |
| MiniMax H3 | $0.08/s 768P, $0.13/s 2K; input video same rate; input image $0.04 after 5 free | 768P $0.08 | | [S45] |
| MiniMax H3-Highspeed / Lite | $0.06 / $0.04 per s (768P); $0.04 / $0.025 (480P) | $0.04-0.06 | | [S45] |
| MiniMax Hailuo 2.3 / 2.3 Fast | $0.28 / $0.19 per 6 s 768P; $0.49 / $0.33 per 6 s 1080P | 768P $0.047 | Legacy, per video | [S45] |
| FLUX 3 Video | Per second by hd/fhd/qhd/uhd and draft | **n/d (table values not rendered)** | calculator: bfl.ai/pricing | [S57] |
| Sora 2 | - | - | Retired | [S42] |

## 5. Rate limits, latency, retention

| Provider / model | Rate / concurrency limits | Typical latency | Output retention | Idempotency / dedupe | Source |
|---|---|---|---|---|---|
| Seedance 2.x / 2.5 (BytePlus) | Non-4K: 600 RPM / 10 concurrent (Enterprise), 180 RPM / 3 (Individual); 4K: 15 RPM / 1 concurrent; retrieve 20 QPS, list 1 QPS; 429 when exceeded | n/d (samples poll 10 s, 30 min timeout) | `video_url` 24 h, max 100 downloads; task id 7 days (draft 14 days); `execution_expires_after` 1-72 h (default 48 h) | No idempotency key; `priority` 0-9; `safety_identifier` (end-user id) | [S15][S16][S17] |
| Kling | Concurrency per account x model x pack type = highest concurrency among active packs; error `1303` when exceeded; **no QPS limit**; query calls don't count | n/d | Lip-sync outputs deleted after 30 days [S31]; general n/d | **`external_task_id`** (unique per account) | [S29][S27] |
| Runway | Per-tier concurrency (video T1..T5 = 1/3/5/10/20) and daily caps (video 50/500/1k/5k/25k); excess tasks `THROTTLED` (queued), 429 on daily cap; no RPM cap; tier unlocked by spend ($50 -> T2 ... $5,000 -> T5) | n/d | n/d | Model Router `dryRun` (no task, no bill) for cost preview; `estimatedCost.credits` in response | [S3][S1] |
| Veo 3.1 (Agent Platform) | 50 requests/min per base model (regional) | n/d on this page | n/d (GCS output UNVERIFIED (model knowledge)) | operation name | [S12] |
| Veo (Gemini API, now retired) | - | "Min 11 s; Max 6 min (peak)" | 2 days on server | - | [S6] |
| Gemini Omni Flash 1.2 | Tier 1: 8 RPM / 40 RPD; Tier 2: 16 / 200; Tier 3: 40 / 2,000; free: not supported | n/d ("varies with duration, resolution, load") | n/d (`store=true` needed for hosted URI) | - | [S10][S8] |
| Luma Agents API | Plan-dependent RPM + concurrent-job ceiling shared across image+video; 429 with `Retry-After` (60 s for concurrency) | n/d (guide: wait 30 s then poll every 5 s, stop at 10 min) | Presigned MP4 URL expires after 1 h | - | [S38][S35] |
| Luma legacy Build tier | Ray: 10 concurrent, 20 create/min; $5,000/month cap | - | - | - | [S41] |
| MiniMax H3 | n/d on official page; Alibaba Model Studio hosting: 300 RPM (Beijing) - SECONDARY | n/d | Task list covers 7 days | - | [S46][S48] |
| FLUX 3 Video | n/d | FLUX 3 Max: ~12 s for a 10 s video (claim) | Signed URLs ~2 h | - | [S56] |
| Comfy Cloud | Concurrent workflows: Standard 1, Creator 3, Pro 5, Team 25; queue 150; max runtime 30 min (Std/Creator) / 1 h (Pro/Team) | GPU-bound | 302 to signed URL | - | [S53][S52] |
| Ideogram (image) | Default 10 in-flight requests | n/d | "limited period" | - | [S59][S60] |

## 6. Content-policy and legal restrictions that affect a drama product

| Provider | Restriction | Impact on VYORA | Source |
|---|---|---|---|
| Seedance 2.x | No direct reference images/videos with **real human faces**. Allowed: preset digital characters (free, `asset://ID`), trusted outputs (same ModelArk account, unedited, 30 days), authorized real-person assets after real-person verification | AI-character pipeline must keep a ModelArk "trust chain" or register assets; real-actor likeness needs consent + verification flow | [S19] |
| Veo 3.1 | `personGeneration`: EU/UK/CH/MENA -> `allow_adult` only; for 3.1 I2V / interpolation / reference images -> `allow_adult` only; SynthID watermark; prompts English only on Agent Platform | No minors in reference-driven shots; non-English prompts must be translated first | [S6][S12] |
| Gemini Omni Flash | EEA/CH/UK: no uploading/editing images with minors; no editing/extending *uploaded* videos; certain recognizable people blocked; SynthID on all outputs | Region-aware routing required | [S8] |
| Gemini API terms | 18+; Paid Services only when serving EEA/UK/CH users; no training on paid traffic | Use paid tier everywhere | [S11] |
| Runway | `contentModeration.publicFigureThreshold` `auto`/`low`; "Powered by Runway" attribution | Brand decision (open question) | [S1][S4] |
| Kling | Must not infringe portrait/personality rights; consent needed for personal data; minors may not use service; no training on customer data | Consent records for any real-person reference | [S32] |
| Sora (retired) | Under-18-suitable only; no real people; no human faces in input | Historical; not usable | [S42] |
| All | Watermarks: Seedance visible "AI Generated" off by default [S15]; Kling `watermark_info` optional [S27]; Veo/Omni SynthID always [S6][S8]; Veo C2PA [S12] | Our own AI-content labelling must be added in player/metadata regardless | - |

## 7. Provider integration notes (gateway adapter details)

### 7.1 Seedance (BytePlus ModelArk primary; Volcengine for China; fal/Replicate/Runway as alternates)
- Create body: `model`, `content[]` of `text` | `image_url` (role `first_frame`/`last_frame`/`reference_image`; URL, base64 data URI or `asset://`) | `video_url` (role `reference_video`; mp4/mov, 480p-4K, 24-60 fps, < 200 MB) | `audio_url` (`reference_audio`; wav/mp3 < 15 MB) | `draft_task`. Body <= 64 MB. Images 300-6000 px, ratio 0.4-2.5, < 30 MB [S15].
- Options: `resolution`, `ratio`, `duration` (-1 = auto; read actual length from query), `generate_audio` (default true), `watermark` (default false), `output_format` mp4/mov (2.5), `seed`, `return_last_frame`, `draft` (2.5, 480p), `callback_url`, `execution_expires_after`, `priority`, `safety_identifier`, `omni_reference_task_type` (`auto|reference|edit|extend`) [S15].
- Statuses: `queued, running, succeeded, failed, expired` [S15]. Billing truth = `usage.completion_tokens` [S18].
- Prompt flags (`--rs 720p --rt 9:16 --dur 5`) are "weak validation" - never use; always send structured params [S15].

### 7.2 Kling (official, Singapore)
- Endpoints are per model path (`/omni-video/kling-4.0`, `/omni-video/kling-3.0-omni`), plus `GET /tasks`, Elements APIs, `/v1/videos/advanced-lip-sync` (face-identify -> `session_id` -> lip-sync with `sound_file` or TTS `audio_id`) [S27][S28][S31][S33].
- Two callback payload formats: new (`id,status,outputs,billing`; `succeeded`) vs legacy for Kling 3.0 Omni and older (`task_id,task_status`; `succeed`) - adapter must handle both [S30].
- Prompt <= 3,072 chars (3.0 Omni); multi-shot syntax `shot n, m, words;` [S27].

### 7.3 Runway
- Endpoints: `/v1/text_to_video`, `/v1/image_to_video`, `/v1/video_to_video`, `/v1/character_performance`, `/v1/text_to_image`, `/v1/avatar_videos`, `/v1/uploads` (ephemeral), `/v1/generate/video` (Model Router by `configId`), `/v1/tasks/{id}` [S1].
- Third-party models exposed with their own params (e.g. `seedance2`: `references` <= 9 images, `referenceVideos` <= 2 (<= 15 s), `referenceAudio` <= 3; `kling_4`: <= 10 refs, <= 5 ref videos, 3-30 s) [S1].
- Valuable as a **single-contract fallback** for Veo/Kling/Seedance when a direct provider is down, accepting markup and attribution.

### 7.4 Google
- Gemini API: Veo 3.1 previews gone; `veo-3.0-*` deprecated [S6]. Omni Flash is reached through the **Interactions API**, synchronous by default; `background=false, store=false, stream=false` recommended for speed; `store=true` needed for hosted URI and later edits [S8].
- Agent Platform: Veo 3.1 GA models, `us-central1`, up to 4 videos per prompt, 20 MB image input, Provisioned Throughput / Fixed quota [S12].
- Imagen on the Gemini API is shut down (index says "Imagen models are shut down") [S61]; Imagen 4 still priced on Vertex ($0.02-$0.06) [S13].

### 7.5 Luma
- New Agents API (`agents.lumalabs.ai/v1`) replaces Dream Machine API docs; SDKs `luma-agents` (TS/Python/Go) [S34]. Ray 3.2 params: `video.resolution`, `video.duration` (`5s`/`10s`), `loop`, `hdr`, `exr_export`, `start_frame`, `end_frame`, `keyframes` + `keyframe_indexes` (<= 64) [S35].
- `usage.credits_charged` may be `null` after completion; reconcile later [S34].
- Weak fit for dialogue drama (no documented audio); good for HDR/EXR hero inserts and keyframe-controlled motion.

### 7.6 OpenAI
- Sora retired; remove from registry or mark `retired`. GPT Image 2.x remains (section 8).

### 7.7 MiniMax
- H3 family is the current line; Hailuo 2.3/02 and older are "Legacy" [S45]. Extended H3 variants are served via partners (fal, MachGen, Nunchux, RunningHub) at different prices [S45] - data-path implications unknown.

### 7.8 ComfyUI
- Self-hosted: queue via `POST /prompt` (API-format workflow JSON), progress via `/ws` events `status, execution_start, execution_cached, executing, progress {value,max}, executed, execution_error, execution_success, execution_interrupted`; fetch files via `/view`; upload refs via `/upload/image` [S49][S50].
- Comfy Cloud: same shape under `/api/*`, `X-API-Key`; v1 Cloud API marked deprecated in favor of "Comfy API v2" [S52]; billing by GPU time from the plan's monthly credits [S53].
- Partner Nodes (formerly API Nodes) let a workflow call closed models (e.g. Kling, Luma, OpenAI) with prepaid Comfy credits; no bring-your-own provider key [S54]. Credit rate "211 credits = 1 USD" is SECONDARY (search snippet of [S55]).
- Role for VYORA: self-hosted/open-weight models, upscaling, frame interpolation, face-restore, custom LoRA character pipelines. Treat as a `provider=comfyui` adapter whose "model" is a versioned workflow template.

## 8. Image models for character reference sheets

| Model (host) | Price per image (published) | Multi-reference input | Max output | Notes | Source |
|---|---|---|---|---|---|
| Seedream 5.5 `dola-seedream-5-5-261028` (BytePlus) | $0.020 (<= ~2.6 MP), $0.035 (<= ~4.6 MP), $0.079 (<= 8.3 MP); input image $0.008 | n/d | ~8.3 MP | Same account as Seedance: Seedream-5.0 outputs count as **trusted face assets** for 30 days | [S18][S19] |
| Seedream 5.0 pro / flash / lite; 4.5; 4.0 | $0.045-0.09 / $0.018 / $0.035; $0.04; $0.03 | n/d | - | Blocked images not billed | [S18] |
| Gemini Nano Banana 3 `gemini-nano-banana-3` | $0.0336 (1K), $0.0504 (2K), $0.113 (4K), $0.3402 (8K); Batch ~50% | n/d | 8K | Rate T1 100 RPM / 1,000 RPD | [S9][S10] |
| Nano Banana 2.1 / 2 / 2 Lite / Pro | 2.1: $0.0336-0.113; 2 (`gemini-3.1-flash-image`): $0.045-0.151; Pro (`gemini-3-pro-image`): $0.134 (1K/2K), $0.24 (4K) | n/d | 4K | `gemini-2.5-flash-image` shuts down 2027-03-15 | [S9] |
| OpenAI `gpt-image-2`, `-2.5-sunburst/flare`, `-2.6-sunburst/flare` | Tokens: image in $8 / 1M, image out $30 / 1M (Batch half) | Examples combine 4 reference images; max n/d | n/d | May require Organization Verification | [S43][S44] |
| FLUX 3 Image (BFL, preview) | Tiered per image (values n/d); 1 credit = $0.01 | Up to 10 reference images | 4K | FLUX.2 still supported | [S56][S57] |
| Ideogram 4.6 / 4.5 / 4.0 / 3.0 | 4.6: $0.008-0.60; 4.5: $0.008-0.22; 4.0: $0.03/0.06/0.10; 3.0 + character ref $0.10/0.15/0.20 | 3.0: 1 character reference image; style refs | 4K (4.6) | 10 in-flight requests | [S59][S60] |
| Kling Image 4.0 / 3.0 Omni / 2.1 multi-image | 4.0: $0.063 (2K), $0.094 (4K), $0.157 (8K) + $0.003 per ref image/element; 3.0 Omni $0.028; 2.1 multi-image $0.056 | Yes (refs + elements) | 8K | Same account Elements can feed Kling video | [S26] |
| Luma uni-1 / uni-1-max | 14 / 34 credits t2i; +1 credit per extra ref | Up to 9 refs (gen), 8 (edit) | 2K | $/credit not published | [S36] |
| MiniMax H3-Image | ~$0.022 (1K) - $0.069 (4K); edit with 3 refs ~$0.036-0.079 | Example up to 3 refs | 4K | | [S45] |
| Runway Gen-4 Image (`gen4_image`) | 5 cr (720p), 8 cr (1080p); Turbo 2 cr | 3 tagged refs (`@tag`) | 1080p | Turbo requires >= 1 ref | [S1][S2] |

Recommendation: generate character sheets **on the same platform as the target video model** when that platform rewards it (Seedream->Seedance trust chain; Kling Image/Elements->Kling video). Use a provider-neutral master sheet (e.g. Nano Banana 3 2K at ~$0.05/image) as the canonical asset stored in R2. Image cost per character (e.g. 8-12 views) is < $1 and negligible vs video (INFERENCE).

## 9. Proposed CAPABILITY SCHEMA for the model registry

Design rules: (1) a model row is immutable per `version`; price changes create a new `pricing` row with `effectiveFrom`; (2) every factual field stores `sourceUrl` + `verifiedAt`; (3) unknown = `null`, never `false`.

```ts
// packages/shared (proposal only - not written by this agent)
type Modality = 'video' | 'image' | 'audio' | 'lipsync' | 'upscale' | 'workflow';
type LifecycleStatus = 'ga' | 'preview' | 'beta' | 'deprecated' | 'retired' | 'announced';
type AccessModel = 'self_serve_payg' | 'prepaid_credits' | 'resource_pack' | 'subscription' | 'provisioned_throughput' | 'contract' | 'allowlist';
type AuthScheme = 'bearer_api_key' | 'header_api_key' /* x-key, X-API-Key, Api-Key */ | 'gcp_service_account' | 'jwt_ak_sk' | 'none';
type JobPattern = 'sync' | 'async_poll' | 'async_webhook' | 'websocket';
type WebhookSignature = 'standard_webhooks_hmac' | 'challenge_echo' | 'none' | 'unknown';
type TaskMode =
  | 't2v' | 'i2v_first_frame' | 'i2v_first_last' | 'keyframes' | 'reference_to_video'
  | 'video_edit' | 'video_extend' | 'video_to_video' | 'motion_transfer'
  | 'lipsync' | 'avatar' | 't2i' | 'i2i_edit' | 'multi_ref_image';
type Resolution = '360p'|'480p'|'512p'|'540p'|'720p'|'768p'|'1080p'|'1440p'|'2k'|'4k'|'8k';
type AspectRatio = '9:16'|'16:9'|'1:1'|'4:3'|'3:4'|'21:9'|'9:21'|'2:1'|'2:3'|'3:2'|'adaptive'|'auto';
type FacePolicy = 'allowed' | 'consent_asset_required' | 'trusted_outputs_only' | 'blocked' | 'adults_only' | 'unknown';
type PriceUnit = 'per_output_second' | 'per_video' | 'per_image' | 'per_1m_tokens' | 'per_credit' | 'per_gpu_second' | 'per_request';
type BuiltInLipsync = 'none' | 'native_dialogue' | 'separate_endpoint' | 'unknown';

interface ModelCapability {
  id: string;                       // our stable key, e.g. 'bytedance.seedance-2.5@260628'
  provider: string;                 // 'byteplus' | 'volcengine' | 'kling' | 'runway' | 'google_gemini' | 'google_agent_platform' | 'luma' | 'minimax' | 'bfl' | 'comfyui' | 'fal' | ...
  modelFamily: string;              // 'seedance' (lets us route same family via different hosts)
  providerModelId: string;          // 'dreamina-seedance-2-5-260628'
  version: string;
  modality: Modality;
  status: LifecycleStatus; releaseDate?: string; retirementDate?: string;
  access: { model: AccessModel; minimumCommitUsd?: number; notes?: string };
  api: {
    baseUrl: string; auth: AuthScheme; jobPattern: JobPattern[];
    webhook: { supported: boolean | null; signature: WebhookSignature; retries?: string };
    idempotencyField?: string;      // 'options.external_task_id' (Kling) | null
    statusMap: Record<string, 'queued'|'running'|'succeeded'|'failed'|'expired'|'cancelled'|'throttled'>;
    outputUrlTtlSec?: number | null; taskTtlSec?: number | null; maxDownloads?: number | null;
  };
  modes: TaskMode[];
  output: {
    durationSec: { min: number; max: number; allowed?: number[]; auto: boolean } | null;
    resolutions: Resolution[]; aspectRatios: AspectRatio[]; fps?: number[];
    formats: ('mp4'|'mov'|'exr'|'png'|'jpeg'|'webp'|'svg'|'gif')[]; hdr?: boolean; bitDepth?: number[];
    maxOutputsPerRequest?: number;
  };
  audio: { native: boolean | null; defaultOn?: boolean; dialogue: boolean | null; languages?: string[];
           voiceReferenceMax?: number; referenceAudioMax?: number; builtInLipsync: BuiltInLipsync };
  references: {
    imagesMax: number | null; imagesPerCharacterMax?: number; charactersMax?: number;
    videosMax: number | null; videoTotalSecMax?: number; audioMax: number | null; totalAssetsMax?: number;
    firstFrame: boolean; lastFrame: boolean; keyframesMax?: number;
    persistentSubjects: boolean;    // Kling Elements, Seedance asset library
    realFacePolicy: FacePolicy; returnLastFrame: boolean;
  };
  multiShot: { supported: boolean | null; maxShots?: number };
  extendEdit: { extend: boolean | null; extendMaxTotalSec?: number; edit: boolean | null };
  pricing: Array<{
    unit: PriceUnit; amountUsd: number; currency: 'USD'|'CNY';
    conditions: { resolution?: Resolution; audio?: boolean; inputVideo?: boolean; tier?: 'online'|'flex'|'batch'|'draft' };
    tokenFormula?: string;          // '(inS+outS)*W*H*fps/1024'
    minChargeUsd?: number; promoUntil?: string; effectiveFrom: string; sourceUrl: string; verifiedAt: string;
  }>;
  limits: { rpm?: number|null; rpd?: number|null; concurrency?: number|null; monthlySpendCapUsd?: number|null;
            tierLabel?: string; perAccountScope?: 'account'|'project'|'model'|'pack' };
  latency: { documentedMinSec?: number; documentedMaxSec?: number; measuredP50Sec?: number; measuredP95Sec?: number; sampleSize?: number };
  geo: { apiRegions: string[]; dataResidency?: string[]; restrictedUserRegions?: string[];
         personGenerationRules?: Record<string,string>; promptLanguages?: string[] };
  policy: { commercialUse: 'allowed'|'restricted'|'unknown'; attributionRequired?: string;
            trainsOnCustomerData: boolean | null; watermark: { visibleDefault: boolean|null; invisible?: 'synthid'|'c2pa'|'none'|null } };
  enabled: boolean; adminNotes?: string; sources: string[]; verifiedAt: string;
}
```

Example rows (abbreviated):

```yaml
- id: bytedance.seedance-2.5@260628
  provider: byteplus; providerModelId: dreamina-seedance-2-5-260628; status: ga; access: {model: resource_pack}
  api: {jobPattern: [async_webhook, async_poll], webhook: {supported: true, signature: unknown, retries: "3x, 5s ack"}, outputUrlTtlSec: 86400, maxDownloads: 100}
  output: {durationSec: {min: 4, max: 30, auto: true}, resolutions: [480p,720p,1080p,4k], aspectRatios: ['9:16','16:9','1:1','4:3','3:4','21:9',adaptive], fps: [24]}
  audio: {native: true, defaultOn: true, dialogue: true, languages: [zh,en,es,id,ms,th,ar,pt,vi,ja,ko], referenceAudioMax: 10, builtInLipsync: native_dialogue}
  references: {imagesMax: 30, videosMax: 10, videoTotalSecMax: 30, audioMax: 10, totalAssetsMax: 50, firstFrame: true, lastFrame: true, persistentSubjects: true, realFacePolicy: consent_asset_required, returnLastFrame: true}
  pricing: [{unit: per_1m_tokens, amountUsd: 10.70, conditions: {resolution: 720p, inputVideo: false}, tokenFormula: "(inS+outS)*W*H*fps/1024", effectiveFrom: 2026-12-16}]
  limits: {rpm: 180, concurrency: 3, tierLabel: individual}
- id: kling.kling-3.0-omni
  provider: kling; api: {jobPattern: [async_webhook, async_poll], webhook: {supported: true, signature: standard_webhooks_hmac}, idempotencyField: options.external_task_id}
  output: {durationSec: {min: 3, max: 15, auto: false}, resolutions: [720p,1080p,4k], aspectRatios: ['16:9','9:16','1:1']}
  audio: {native: true, defaultOn: false, builtInLipsync: separate_endpoint}
  references: {imagesMax: 7, videosMax: 1, persistentSubjects: true, realFacePolicy: unknown}
  multiShot: {supported: true, maxShots: 6}
  pricing: [{unit: per_output_second, amountUsd: 0.112, conditions: {resolution: 720p, audio: true, inputVideo: false}}]
```

Gateway behaviours driven by this schema:
- **Hard filter** before scoring: required `modes`, `aspectRatios` contains `9:16`, `durationSec` covers shot length (else split shot), `audio.native` if shot has dialogue, `references.*Max` >= assets needed, `realFacePolicy` compatible with asset provenance, `geo.restrictedUserRegions` vs viewer/creator region, `status in (ga, preview-if-allowed)`.
- **Score** by admin profile weights (quality / economy / speed) using price per output second (computed from `pricing`), measured latency, measured success rate.
- **Retry policy** (brief 11.7): never auto-resubmit after the provider accepted a task; on 429/1303/THROTTLED wait (backoff >= 1 s, honor `Retry-After`); on content-moderation failure -> no retry, surface to creator; on provider 5xx before acceptance -> at most 1 retry, then fallback model; use `external_task_id` where available and our own `generationId` dedupe table everywhere.

## 10. Recommended default routing for 9:16 drama shots

Profiles are defaults; the admin can override per series. All routes assume shots split to <= provider max duration and outputs copied to R2 on completion.

| Profile | Primary | Fallback 1 | Fallback 2 | Why |
|---|---|---|---|---|
| **Quality** (hero scenes, trailers, episode 1) | **Seedance 2.5**, 1080p, native audio, omni-reference (character sheet + voice ref + previous shot last frame) | **Kling 4.0 Omni** 1080p (Elements + voice refs, 3-30 s) | **Veo 3.1** (Agent Platform) 1080p, 8 s shots with asset refs (adult characters only) | Deepest reference control + long shots + multilingual native audio; Kling has persistent Elements and signed webhooks; Veo as independent-vendor fallback |
| **Economy** (bulk episodes) | **Kling 3.0 Omni** 720p, native audio, multi-shot (<= 6 shots / call) | **Seedance 2.0 mini** 720p (9 refs, native audio) | **MiniMax H3** 768P or **Gemini Omni Flash 1.2** 720p (6 refs, 2 characters) | Lowest cost per second among models that combine 9:16 + native audio + multi-reference; multi-shot reduces call count |
| **Speed** (previews, storyboard animatics, A/B variants) | **Seedance 2.5 draft** (480p) -> final render only for approved drafts | **Kling 4.0 Flash** 720p | **Veo 3.1 Fast** 720p | Draft-then-final halves wasted spend on rejected takes; true latency unbenchmarked (must measure) |

Additional routing rules:
1. **Dialogue close-ups that need dubbing later**: generate with native audio in the source language, then lip-sync per target language via a dedicated lip-sync provider (Kling Advanced Lip-Sync is the only video-vendor lip-sync API verified here [S31]; Sync Labs etc. are covered by another research file).
2. **Real-actor likeness** -> exclude Seedance unless the actor is enrolled in the ModelArk asset library with verification [S19]; exclude Veo/Omni for minors and for EU/UK/CH uploaded-person edits [S6][S8].
3. **Shot > 15 s** -> Seedance 2.5 (<= 30 s) or Kling 4.0 (<= 30 s); otherwise split.
4. **Runway** is the "single-contract emergency fallback" for Veo/Kling/Seedance families if a direct vendor is down - only if founder accepts attribution (open question).
5. **Do not route to**: Sora (retired), Gemini-API Veo 3.1 previews (shut down), Seedance 2.6 (not yet callable), Luma for dialogue shots (no documented audio).

### Character-consistency pipeline (provider-specific bindings)
- Canonical character = our `Character` record + master sheet images in R2 (front/side/back, expressions, outfits) + voice profile.
- Per-provider binding table `character_provider_asset` (characterId, provider, assetType, providerAssetId, expiresAt):
  - Seedance: `asset://` ID (library) or trusted Seedream/Seedance output (expires after 30 days -> scheduled refresh) [S19].
  - Kling: Element ID (multi-image or video-character) [S27][S28].
  - Veo / Omni Flash: raw reference images (<= 3 for Veo 3.1 per [S6]; <= 3 per character, 2 characters for Omni [S8]).
  - Runway Gen-4 Image: tagged reference images [S1].
- Always pass previous shot's last frame (`return_last_frame` on Seedance) as first frame of the next shot where continuity matters [S15].

## 11. Rough cost per finished minute (9:16, with native audio where offered)

**Formula (INFERENCE, our model):**

```
billed_seconds  B = ceil(60 / L) * L              # L = shot length used; for per-second models with flexible duration L=60 -> B=60
price_per_sec   p = published USD/s  OR  (W*H*fps/1024) * price_per_1M_tokens / 1e6   # Seedance
raw_cost        C1 = B * p  + n_shots * fixed_fees + reference_input_fees
finished_cost   CK = C1 * K                         # K = takes generated per kept shot (shooting ratio)
```

Assumptions: 9:16; 720p = 720x1280 (21,600 Seedance tokens/s); 1080p = 1080x1920 (48,600 tokens/s); 24 fps; no input video; Veo uses 8 s shots (B = 64 s); excludes lip-sync, TTS, upscaling, storage/CDN. **K = 3 is a planning assumption, not provider data** - measure real shooting ratio in the pilot.

| Provider / model | Setting | p (USD/s) | C1 = 1 take (USD/min) | C3 = 3 takes (USD/min) |
|---|---|---|---|---|
| MiniMax H3-Lite | 768P | 0.04 | 2.40 | 7.20 |
| MiniMax Hailuo 2.3 (legacy, audio n/d) | 768P, 6 s clips | 0.047 | 2.80 | 8.40 |
| Runway Gen-4 Turbo (no audio) | 720p | 0.05 | 3.00 | 9.00 |
| Veo 3.1 Lite (preview, no refs) | 720p | 0.05 | 3.20 | 9.60 |
| MiniMax H3-Highspeed | 768P | 0.06 | 3.60 | 10.80 |
| Gemini Omni Flash 1.2 | 720p (Google estimate) | ~0.07 | 4.20 | 12.60 |
| Seedance 2.0 mini | 720p | 0.0756 | 4.54 | 13.61 |
| MiniMax H3 | 768P | 0.08 | 4.80 | 14.40 |
| Veo 3.1 Lite | 1080p | 0.08 | 5.12 | 15.36 |
| Kling 4.0 Flash | 720p | 0.094 | 5.64 | 16.92 |
| Gemini Omni Flash 1.2 | 1080p (upsampled) | ~0.104 | 6.24 | 18.72 |
| Veo 3.1 Fast | 720p | 0.10 | 6.40 | 19.20 |
| **Kling 3.0 Omni** | 720p | 0.112 | **6.72** | **20.16** |
| Runway Gen-4.5 (audio n/d) | 720p | 0.12 | 7.20 | 21.60 |
| Seedance 2.0 fast | 720p | 0.121 | 7.26 | 21.77 |
| Kling 3.0 | 720p | 0.126 | 7.56 | 22.68 |
| Veo 3.1 Fast | 1080p | 0.12 | 7.68 | 23.04 |
| MiniMax H3 | 2K | 0.13 | 7.80 | 23.40 |
| Kling 3.0 Omni | 1080p | 0.14 | 8.40 | 25.20 |
| Seedance 2.0 / 2.5 flash | 720p | 0.151 | 9.07 | 27.22 |
| Kling 4.0 | 720p | 0.157 | 9.42 | 28.26 |
| Kling 4.5 Preview (promo) | 1080p | 0.197 | 11.82 | 35.46 |
| **Seedance 2.5** | 720p | 0.231 | **13.87** | **41.60** |
| Kling 4.0 | 1080p | 0.235 | 14.10 | 42.30 |
| Seedance 2.0 via Runway / via fal | 720p | 0.30 / 0.303 | 18.00 / 18.20 | 54.00 / 54.61 |
| Seedance 2.0 | 1080p | 0.374 | 22.45 | 67.36 |
| Veo 3.1 (Agent Platform or Runway) | 1080p, 8 s shots | 0.40 | 25.60 | 76.80 |
| **Seedance 2.5** | 1080p | 0.569 | **34.12** | **102.35** |
| Seedance 2.6 (not callable yet) | 1080p | 0.603 | 36.16 | 108.48 |
| Luma Ray 3.2 (no audio) | 720p, 5 s clips | credits only | 1,200 credits/min (12 x 100) -> $1.20-$3.60 if $0.001-0.003/credit (UNVERIFIED) | x3 |
| FLUX 3 Video | any | n/d | n/d | n/d |
| ComfyUI self-hosted | any | `GPU $/h / 3600 * render_s_per_output_s` | measure | measure |

Add-ons per finished minute: Kling lip-sync +$0.84 (12 x $0.07) + face-ID fees [S25]; character sheets < $1 per character one-off (section 8). Reference-video inputs on Seedance switch the whole request to the cheaper "with video" rate but add input seconds to tokens (e.g. 2.0 720p, 10 s out + 5 s ref: 15 x 21,600 x $4.30/1M = $1.39 vs $1.51 without ref - INFERENCE).

Reading: a 60-episode x 1.5 min series (90 finished minutes) costs roughly $1.8k (Kling 3.0 Omni 720p, K=3) to $9.2k (Seedance 2.5 1080p, K=3) in video generation alone (INFERENCE).

## 12. Gaps, conflicts and re-verification checklist

| Item | Status | Action |
|---|---|---|
| Veo on Agent Platform: price unit "/1 count" undefined; "Pay-as-you-go: not supported" | Conflicts with normal per-second billing | Confirm with Google sales/console before relying on Veo |
| Kling resource-package USD prices & validity | Page JS-rendered; not captured | Read in console when account exists |
| Luma $/credit | Not published ("plan or contract") | Ask Luma sales |
| BFL FLUX 3 per-image / per-second prices | Table values not rendered | Use bfl.ai/pricing calculator |
| MiniMax H3 9:16 and rate limits; callback for H3 v2 API | Only SECONDARY confirmation | Verify in console |
| Runway webhooks, output URL TTL, latency, API output ownership | Not found | Check go-live checklist / ask Runway |
| Seedance 2.6 availability | Priced but "coming soon" | Re-check monthly |
| Real latency (p50/p95) for every model | Not documented | Paid benchmark: 20 shots x 9:16 x 720p per model |
| Volcengine official pricing | SECONDARY only | Needed only if we serve mainland China |
| Commercial/IP terms for BytePlus, MiniMax, Luma, BFL, Runway API | Not read | Legal review before launch |

## 13. Sources (all accessed 2026-12-16)

| Tag | URL | Note |
|---|---|---|
| S1 | https://docs.dev.runwayml.com/api/ | Runway API reference |
| S2 | https://docs.dev.runwayml.com/guides/pricing/ | Runway pricing |
| S3 | https://docs.dev.runwayml.com/usage/tiers/ | Runway usage tiers |
| S4 | https://docs.dev.runwayml.com/usage/attribution | Runway attribution |
| S5 | https://aistudio.google.com/docs/video (redirect from ai.google.dev/gemini-api/docs/video) | Gemini API video |
| S6 | https://aistudio.google.com/docs/veo.md | Gemini API Veo guide (retired previews) |
| S7 | https://aistudio.google.com/docs/models/gemini-omni-flash.md | Omni Flash model page |
| S8 | https://aistudio.google.com/docs/omni.md | Omni Flash guide |
| S9 | https://aistudio.google.com/docs/pricing (redirect from ai.google.dev/gemini-api/docs/pricing) | Gemini API pricing |
| S10 | https://aistudio.google.com/docs/rate-limits.md | Gemini API rate limits |
| S11 | https://aistudio.google.com/docs/terms | Gemini API additional terms |
| S12 | https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/veo/3-1-generate | Veo 3.1 on Agent Platform |
| S13 | https://cloud.google.com/vertex-ai/generative-ai/pricing | Vertex / Agent Platform pricing |
| S14 | https://docs.cloud.google.com/gemini-enterprise-agent-platform/release-notes | Vertex -> Agent Platform rename (SECONDARY: seen via search snippet) |
| S15 | https://docs.byteplus.com/docs/en/modelark/create-video-generation-task-api.md | ModelArk create video task API |
| S16 | https://docs.byteplus.com/docs/en/modelark/seedance-2-5.md | Seedance 2.5 tutorial (updated 2026-12-16) |
| S17 | https://docs.byteplus.com/docs/en/modelark/seedance-2-0.md | Seedance 2.0 tutorial |
| S18 | https://docs.byteplus.com/docs/en/modelark/model-pricing.md | ModelArk model pricing |
| S19 | https://docs.byteplus.com/docs/en/modelark/seedance-portrait-asset-guide.md | Seedance portrait/face asset rules |
| S20 | https://docs.byteplus.com/docs/en/modelark/video-generation-tutorial.md | Async + webhook overview (SECONDARY: search snippet) |
| S21 | https://fal.ai/models/bytedance/seedance-2.0/text-to-video | fal Seedance 2.0 |
| S22 | https://replicate.com/bytedance/seedance-2.0 | Replicate Seedance 2.0 |
| S23 | https://www.ithome.com/0/925/937.htm ; https://www.ithome.com/0/964/672.htm | Volcengine Seedance pricing (SECONDARY) |
| S24 | https://kling.ai/document-api/guides/get-started/quick-start.md | Kling quick start |
| S25 | https://kling.ai/document-api/pricing/base/video.md | Kling video pricing |
| S26 | https://kling.ai/document-api/pricing/base/image.md | Kling image pricing |
| S27 | https://kling.ai/document-api/api/video/3-0-omni/video-omni.md | Kling 3.0 Omni API |
| S28 | https://kling.ai/document-api/api/video/4-0/video-omni.md | Kling 4.0 Omni API |
| S29 | https://kling.ai/document-api/api/get-started/concurrency-rules.md | Kling concurrency |
| S30 | https://kling.ai/document-api/api/get-started/callbacks.md | Kling callbacks |
| S31 | https://kling.ai/document-api/api/video/lip-sync.md | Kling lip-sync |
| S32 | https://kling.ai/document-api/guides/protocols/paid-service.md | Kling paid service terms |
| S33 | https://kling.ai/document-api/llms.txt | Kling docs index |
| S34 | https://docs.agents.lumalabs.ai/guides/quickstart/ | Luma Agents quickstart |
| S35 | https://docs.agents.lumalabs.ai/guides/videos/generation | Luma Ray 3.2 generation |
| S36 | https://docs.agents.lumalabs.ai/guides/pricing/index.md | Luma pricing |
| S37 | https://docs.agents.lumalabs.ai/guides/usage | Luma usage/credits |
| S38 | https://docs.agents.lumalabs.ai/guides/rate-limits | Luma rate limits |
| S39 | https://lumalabs.ai/api | Luma API page |
| S40 | https://docs.lumalabs.ai/docs/video-generation.md | Luma legacy Dream Machine API |
| S41 | https://docs.lumalabs.ai/docs/rate-limits.md | Luma legacy rate limits |
| S42 | https://developers.openai.com/api/docs/guides/video-generation | OpenAI Sora (retired) |
| S43 | https://developers.openai.com/api/docs/guides/image-generation | OpenAI image generation |
| S44 | https://developers.openai.com/api/docs/pricing | OpenAI pricing |
| S45 | https://platform.minimax.io/docs/guides/pricing-paygo.md | MiniMax PAYG pricing |
| S46 | https://platform.minimax.io/docs/guides/video-generation | MiniMax H3 video guide |
| S47 | https://platform.minimax.io/docs/api-reference/video-generation-v2-create ; https://platform.minimax.io/docs/api-reference/video-generation-i2v | MiniMax API refs (SECONDARY: search snippets) |
| S48 | https://help.aliyun.com/en/model-studio/minimax-h3 | Alibaba-hosted MiniMax H3 (SECONDARY) |
| S49 | https://docs.comfy.org/development/comfyui-server/comms_routes | ComfyUI server routes |
| S50 | https://docs.comfy.org/development/comfyui-server/comms_messages | ComfyUI WS messages |
| S51 | https://docs.comfy.org/development/cloud/overview.md | Comfy Cloud overview |
| S52 | https://docs.comfy.org/development/cloud/api-reference.md | Comfy Cloud API reference |
| S53 | https://docs.comfy.org/development/deploy/cloud-usage.md | Comfy Cloud usage & limits |
| S54 | https://docs.comfy.org/tutorials/partner-nodes/overview.md | Comfy Partner Nodes |
| S55 | https://docs.comfy.org/tutorials/partner-nodes/pricing | Partner Nodes pricing (SECONDARY: search snippet) |
| S56 | https://docs.bfl.ml/flux_3/flux3_overview.md | BFL FLUX 3 overview |
| S57 | https://docs.bfl.ml/quick_start/pricing.md | BFL pricing |
| S58 | https://docs.bfl.ml/llms.txt | BFL docs index |
| S59 | https://ideogram.ai/features/api-pricing | Ideogram API pricing |
| S60 | https://developer.ideogram.ai/api-reference/api-reference/generate-v3 | Ideogram 3.0 generate API |
| S61 | https://aistudio.google.com/llms.txt | Gemini API docs index (Imagen shut down) |
| S62 | https://docs.dev.runwayml.com/llms-full.txt | Runway full docs dump |
