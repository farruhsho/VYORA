# VYORA: Research Report (executive synthesis)

- **Version:** 1, 2026-12-16. Required by FOUNDER_BRIEF §5.2: "Create a RESEARCH_REPORT.md containing recommendations and selected technologies".
- **Inputs (source of truth):** all 7 research agents completed (`competitors`, `oss-a`, `oss-b`, `video-ai`, `audio-llm`, `monetization`, `infra` = ok):
  - `docs/research/competitors.md` = **CI**
  - `oss-repos-a.md` = **OA**
  - `oss-repos-b.md` = **OB**
  - `video-providers.md` = **VP**
  - `audio-lipsync-llm.md` = **AU**
  - `monetization.md` = **MO**
  - `infrastructure.md` = **IN**
- **Citation format:** `[VP S18]` means source `S18` in the list at the end of `video-providers.md`. The URL for every tag cited here is in Appendix A. This report adds **no new external facts**. It only combines, reconciles and does arithmetic on the research files.
- **Labels (carried over from the inputs):**
  - `UNVERIFIED (search snippet)` and `UNVERIFIED (model knowledge)`: not confirmed from an opened official page.
  - `SECONDARY`: read only on a third-party page.
  - `low-rel`: an affiliate or user-review source.
- **Labels added by this report:**
  - **INFERENCE**: arithmetic or judgement by this synthesis on cited numbers.
  - **ASSUMPTION**: a planning parameter, to be replaced by pilot measurements.
- **Caveats:** this is not legal advice. Prices are list prices captured on 2026-12-16. Re-verify them before any contract or budget decision.

---

## 1. Executive summary

1. **Category and wedge.**
   - Short drama is huge but maturing in the US. Downloads were >850M in Q1-2026 (+140% YoY), yet IAP grew only +20% [CI S17].
   - In the US, net IAP fell 7-33% YoY in Q1-Q3 2026, churn is ~60%, and 68% of downloads come from paid ads [CI S18].
   - Growth is moving to SEA, LatAm and India, and to free ad-supported apps [CI S17][CI S19][CI S20].
   - VYORA's wedge:
     - a legible, honest economy;
     - cheaper episodes, thanks to AI production;
     - **uz/kk/ky localization** (no leader lists these languages [CI S1][CI S4]);
     - one wallet across web, Android and iOS.
2. **Recommended economy (needs founder sign-off).**
   - Rules:
     - 10 free episodes.
     - 100 coins = $0.99.
     - **40 coins per episode**, against ~60 at ReelShort [CI S15][CI S16].
     - Weekly $7.99 / **Monthly $19.99 (highlighted)** / Annual $99.99, with no trials.
     - 1 SSV-verified rewarded ad = 1 episode.
     - Paid coins never expire. Earned coins expire after 30 days.
   - Result: finishing a 60-episode series costs **$13.30-$19.99**, against ~$28 at ReelShort [CI §8.10].
3. **Store rules dictate the billing architecture.**
   - The rules:
     - Coins and Premium must use IAP inside the apps, and IAP-bought currency may not expire [MO P1].
     - Web purchases may unlock content in the iOS app only if the same items are also sold as IAP (3.1.3(b)) [MO P1].
     - Link-outs without a special entitlement are allowed only in the US storefront. They carry 0% Apple commission for now, pending the Supreme Court (oral argument 2027-01-11) [MO P1][MO P3][MO P4].
     - Coins bought on Play may be used only "within the app" [MO P7].
   - The design that follows:
     - a server-authoritative coin-lot ledger and provider-independent entitlements;
     - direct Apple, Google, Stripe and AdMob-SSV adapters;
     - **no RevenueCat at launch** (it costs 1% of MTR above $2.5K) [MO R1].
4. **Video providers churned in 2026.**
   - OpenAI's Sora 2 API was retired on 2026-09-24 [VP S42]. The Veo 3.1 preview in the Gemini API was shut down on 2026-10-22 [VP S5][VP S6].
   - Default routing:
     - **Quality:** Seedance 2.5 [VP S15][VP S16];
     - **Economy:** Kling 3.0 Omni [VP S27][VP S30];
     - **Speed:** Seedance 2.5 480p draft, then a final render;
     - **Fallback:** Runway, a single-contract aggregator with markup and a "Powered by Runway" attribution duty [VP S2][VP S4].
   - Raw video cost per finished minute at K = 3 takes per kept shot [VP §11]:
     - **~$7** (MiniMax H3-Lite 768P);
     - **~$20** (Kling 3.0 Omni 720p);
     - **~$102** (Seedance 2.5 1080p).
5. **Localization cost is set by lip-sync and audio stems** (INFERENCE from [AU S16][AU S21]).
   - Per target language, per finished minute:
     - TTS re-synthesis ≈ **$0.064**, against ElevenLabs Dubbing ≈ **$2.20**;
     - lip-sync (sync.so `lipsync-2` on 50% speaking time) ≈ **$1.20**.
   - Across 15 target languages, lip-sync alone costs ≈ **$18/min**.
   - Re-synthesis needs clean dialogue and M&E stems. So production must keep stems, and admins need a per-language lip-sync on/off policy.
6. **Language gaps.**
   - **ky** is the weakest:
     - ElevenLabs is the only TTS found for it;
     - Scribe rates it only "Good" (10-20% WER);
     - Azure TTS, Google TTS and the DeepL API don't support it;
     - Claude has no published benchmark for it [AU §5].
   - **uz** and **kk** come close behind.
   - Seedance native audio covers 11 languages, and **none of ru, de, fr, it, tr, hi, uz, kk or ky** [VP S15]. So dialogue generated by the video model is not a localization path.
   - Mitigations: a native-reviewer QA gate per language, and a subtitles-only fallback for ky.
7. **Open source gives ideas, not platforms.**
   - None of the 11 assigned repos is a platform backend. Three are unlicensed, and one is a dead fork.
   - OpenMontage is AGPL-3.0, so we take ideas only [OB K6].
   - Reusable code:
     - small MIT modules from ai-video-pipeline [OB G10][OB G11][OB G13];
     - openfield's TS graph builders, only if we self-host ComfyUI [OA E5];
     - 4 licence-clean ComfyUI workflows [OB I7];
     - libraries: hls.js (Apache-2.0), `video_player` (BSD-3), shaka-packager (BSD-3) and comfyui-sdk (MIT).
8. **Model weights are the main licence trap** [OA E6][OB I7][OB X26][AU S50].
   - Block: FLUX.2-dev, FLUX.1 Kontext dev, 4x-UltraSharp, Qwen-Image 2.1, MusicGen, Wav2Lip, and InsightFace (and therefore LatentSync).
   - Revenue-capped: LTX-2.x (under $10M revenue) and Krea 2 (under $1M).
   - Geo-restricted: MiniMax H3 weights (SECONDARY source).
   - The model registry must store licence, revenue-cap, geo and duty fields, and routing must refuse a model that fails them.
9. **Infrastructure is cheap; AI production is not.**
   - Self-packaged CMAF HLS on R2, with the Cloudflare CDN and a Worker token gate, costs ≈ **$26/mo at 1M delivered minutes**, against ≈ **$1,050** on Cloudflare Stream [IN §4].
   - Hetzner + Neon + free Sentry/Grafana tiers come to ≈ **$65-95/mo in beta** and ≈ **$130-250/mo at growth** [IN §8.3].
   - One 90-minute series costs **≈ $0.7k-$11k** to produce with AI, depending on the pipeline variant (§8).
   - We need written confirmation from Cloudflare that serving video from R2 through the CDN is permitted [IN S16-S19].
10. **Founder blockers (§9, §10):**
    - **Music licensing:** Eleven Music excludes film/TV except under Enterprise Music [AU S19].
    - **Cloudflare ToS:** written confirmation needed (item 9).
    - **DRM:** whether to launch without it.
    - **Spend authorization:**
      - the BytePlus resource pack for Seedance 2.5 [VP S16];
      - Kling packs;
      - ElevenLabs and sync.so plans;
      - the Claude tier;
      - the R2 subscription before 2027-01-01, to keep $0.015/GB [IN S20].
    - **Price positioning.**
    - **Launch languages:** pt-BR and id are absent, yet SEA + LatAm = 55% of downloads [CI S17].
    - **Content rating.**
    - **Real-actor likeness and voice policy.**

---

## 2. Selected technologies

### 2.1 Selection table

| Area | Choice | Why | Alternatives (rejected or fallback) | License / cost |
|---|---|---|---|---|
| Backend core | NestJS 11 modular monolith, PostgreSQL 17, Prisma 6.19, pg-boss jobs, no Redis at launch | DECISIONS D-002/D-004. Jobs are transactional with ledger writes | BullMQ + Redis once there are several instances (needs `noeviction`, AOF, `maxRetriesPerRequest: null`) [IN S58] | OSS, $0 |
| Clients | One Next.js 16 app (viewer / studio / admin); Flutter for Android and iOS; iOS built on macOS CI | D-005, D-006, D-011 | 3 separate web apps | OSS |
| App hosting | Hetzner CX43 (prod) + CX23 (staging) + CX53 encoder created on demand. **Neon Launch** Postgres with PITR | Cheapest compute; 20 TB traffic included; managed PITR meets RPO ≤ 5 min [IN S47][IN S51] | Fly.io ≈ $75-90 [IN S48]; Render ≈ $115-140 [IN S49]; Railway ≈ $55-80 [IN S50]; Supabase PITR $100/mo [IN S52]; self-hosted PG ≈ €9 (we would own PITR) | €16.49 + €5.99 + ≤ €29.99 cap; Neon $0.106/CU-h, PITR $0.20/GB-mo [IN S47][IN S51] |
| Media storage & delivery | **Self-packaged CMAF HLS on R2** + Cloudflare CDN on a custom domain + **Worker token gate**. Keep a `cloudflare-stream` adapter, unused at launch | We control the 16-language `EXT-X-MEDIA` groups; a language can be added without re-encoding video; no egress fees. ≈ $26 vs ≈ $1,050/mo at 1M delivered min [IN §4] | Cloudflare Stream ($5 per 1k stored min, $1 per 1k delivered) [IN S1]; Mux; Bunny; AWS MediaConvert + CloudFront [IN §3] | R2 $0.0185/GB-mo ($0.015 until 2027-03-15 if subscribed before 2027-01-01) [IN S20]; Workers $5 + $0.30/M requests [IN S25] |
| Encoding ladder | 1080×1920 @ 4.5 Mbps / 720×1280 @ 2.5 / 540×960 @ 1.3 / 360×640 @ 0.6. 2 s closed GOP, 4 s fMP4 segments. AAC-LC 128 kb/s stereo 48 kHz **per language**; WebVTT per language. Master playlist generated by the backend and filterable per request | Meets NFR-PERF-08 caps. Apple HLS rules: `LANGUAGE` MUST be set, stereo AAC MUST be provided [IN S41]. ExoPlayer prefers demuxed audio [IN S42] | Dangtruong-DUT ladder (6 s segments, landscape labels) [OA C12], superseded. FFmpeg-written master via `var_stream_map` for dev only [IN S38] | FFmpeg, spawned with argv arrays |
| QC & assembly | ffprobe/ffmpeg gates: frame count, A/V duration within ±1 frame per language, `blackdetect`, `freezedetect`, `silencedetect`. Two-pass `loudnorm` **I −16 LUFS, TP −1.5, LRA 11**. 0.5-0.6 s `xfade`/`acrossfade`; `+faststart` | Two independent studios converge on these settings [OA D17][OA F9]; filter semantics from [IN S39] | −14 LUFS (ai-video-pipeline [OB G5]); AES TD1008 gives −18 for speech [IN S46]. Keep the target admin-configurable | $0 |
| Content protection | **No DRM at launch.** HMAC token (TTL 10 min, bound to user + episode) checked by the Worker on playlists and segments (PLAY-001) | Short, coin-priced episodes. Stream shows no DRM feature (UNVERIFIED (model knowledge)) [IN §1.7] | shaka-packager (BSD-3; Widevine/PlayReady/FairPlay) once offline or DRM is needed [OB X13][OB X14] | $0; founder decision |
| Web player | **hls.js 1.7.x** (native HLS on Safari) | Apache-2.0; active (1.7.5 released 2026-12-08); full audio and subtitle track API [OB X1][IN S43] | n/a | Apache-2.0 |
| Mobile player | **Flutter `video_player` 2.14.x**, our own controller pool (preload ±1-2 items, dispose outside the window), sidecar WebVTT | First-party, BSD-3. Audio-track API since 2.11.0; HLS video-track API since 2.14.0 [IN S44][OB X6] | `media_kit`: MIT Dart wrapper, but libmpv may be a GPL or LGPL build (unstated) and the last publish was 2025-12 [OB X8][OB X11]. `better_player_plus`: features UNVERIFIED [OB X33] | BSD-3 |
| LLM | **Claude Opus 5.5** (effort `high` for screenplay and Story Bible); Sonnet 5.5 for bulk shot prompts; Haiku 5.5 for routing. Structured outputs; Story Bible as a cached prefix; Message Batches for translation | 1M context, 128K output, JSON-schema outputs, cache reads at 0.05× [AU S1][AU S2][AU S4] | n/a | $4 / $20 per MTok (Opus); Batches 50% off [AU S2] |
| Video generation | AI Gateway plus model registry. **Quality:** Seedance 2.5. **Economy:** Kling 3.0 Omni. **Speed:** Seedance 2.5 draft → final. **Emergency fallback:** Runway | §4.3 | Veo 3.1 (Agent Platform), Gemini Omni Flash, MiniMax H3, Luma Ray 3.2 (no documented audio) | Per second or per token; §4.3 |
| Images / character sheets | Provider-neutral master sheet (Nano Banana 3 2K) stored in R2, plus per-provider bindings: Seedream → Seedance trust chain; Kling Image → Elements | [VP §8], [VP S19] | gpt-image-2 (may need org verification), Ideogram, FLUX 3 Image (preview) [VP S43][VP S56] | ≈ $0.02-0.08 per image [VP S9][VP S18][VP S26] |
| TTS / voices | **ElevenLabs Eleven v4** + Voice Design (synthetic voices, no real person) | The only vendor found covering all 16 launch languages, incl. uz/kk/ky [AU S9] | Azure (uz/kk, standard voices only), Yandex (uz/kk), Google Chirp 3 HD (no uz/kk/ky) [AU S43][AU S47] | $0.08 per 1K chars [AU S16] |
| Localization | **Re-synthesize the dialogue stem per language** and remix with the M&E stems. Use ElevenLabs Dubbing v2.5 only for imported content that has no stems | ~30× cheaper than dubbing [AU §6] | sync.so `dubParams`; HeyGen and Rask (UNVERIFIED) [AU S48][AU S49] | ≈ $0.064 vs $2.20 per min per language (INFERENCE) |
| STT / alignment | **ElevenLabs Scribe v3** (diarization ≤ 32 speakers, word timestamps) | Covers all 16 languages [AU S12] | Google `chirp_3`; Deepgram `nova-3`; OpenAI `gpt-transcribe` [AU S36] | $0.20/h [AU S16] |
| Translation cross-check | Google Cloud Translation for uz/kk/ky back-translation | NMT covers all 16; Translation LLM covers all except kk [AU S24] | DeepL API: its spec lists no hi/uz/kk/ky; conflicting snippet [AU S45] | Not priced in research |
| Lip-sync | **sync.so `lipsync-2`** on speaking segments only (`segments[]`); `lipsync-2-pro` or `sync-3` for hero close-ups. **Kling Advanced Lip-Sync** as a cheaper second source | Signed webhooks; `Idempotency-Key` kept 7 days [AU S22][AU S23] | MuseTalk 1.5 self-hosted after legal review. LatentSync blocked (InsightFace). Wav2Lip forbidden [OB X27][OB X26][AU S50] | $0.04-0.05/s [AU S21]; Kling $0.07 per 5 s [VP S25] |
| SFX / music | ElevenLabs SFX v3. **Music: licensed stock or commissioned** until the licence question is resolved | Eleven Music terms exclude "film, TV, radio" except on Enterprise Music [AU S19] | ACE-Step 3.5B (Apache-2.0, self-host) [OB G5]. MusicGen forbidden (CC-BY-NC) [OB G5] | SFX $0.12/min [AU S16] |
| ComfyUI (optional, deferred) | Unmodified ComfyUI (GPL-3.0) as a separate service on a private GPU network, behind the gateway. Client: `@saintno/comfyui-sdk` (MIT) wrapped in our own `ComfyAdapter`, or a port of ai-video-pipeline's `comfy_client` | openfield keeps an HTTP-only boundary [OA E6]. An internet-exposed ComfyUI "will run whatever anyone ... submits" [OB G14] | Comfy Cloud: paid subscription required for API use [VP S51] | GPU cost not researched |
| Rewarded ads | **Mobile:** `google_mobile_ads` 9.3.0 with **mandatory SSV**. **Web:** GPT `OutOfPageFormat.REWARDED`, unlock-only until the web SSV format is known | ECDSA-signed SSV callback with key server [MO A1][MO A16]; web SSV exists but is undocumented [MO A9] | n/a | Apache-2.0 |
| Mobile billing | `in_app_purchase` 3.3.2 (StoreKit 2; Play Billing Library 9.1.0 via `in_app_purchase_android` 0.5.5). Server verification with **Apple App Store Server Library (Node, MIT)** and the Play Developer API. ASSN V2; RTDN via Pub/Sub push | [MO G13][MO G14][MO AP9][MO G4] | RevenueCat: not at launch (1% of MTR above $2.5K; puts a vendor in the entitlement path) [MO R1] | BSD-3 / MIT; store fees in §5 |
| Web payments | **Stripe Checkout Sessions + Stripe Billing**; Managed Payments (merchant of record) optional | Managed Payments works only with Checkout and Payment Links [MO S9] | Payment Element, if custom UX is needed later | 2.9% + $0.30; Billing 0.7%; Tax 0.5%; MoR 3.5% [MO S8][MO S4] |
| Observability | Sentry Developer for errors; OTel + Grafana Alloy → Grafana Cloud Free; pino JSON logs; our own playback-QoE endpoint | $0 at launch [IN S53][IN S55] | n/a | Sentry Team $29 once a 2nd engineer needs access |
| FFmpeg from Node | `child_process.spawn` with argv arrays. Reject names that start with `-` or contain `..` | `fluent-ffmpeg` was archived on 2025-05-22 [OB X30] | n/a | n/a |
| Subtitle I/O | Our own WebVTT writer; `subtitle` (MIT) optional for SRT import | subtitle.js WebVTT support is only "partial" [OB X20] | n/a | MIT |

### 2.2 Conflicts between research files and how this report resolves them

| Topic | One file says | Another says | Resolution |
|---|---|---|---|
| Loudness target | −16 LUFS / TP −1.5 [IN §5.4][OA §8] | "about −14 LUFS" [OB §9.4] (from [OB G5]) | **−16 LUFS default**, stored as admin key `audio.loudness_target` |
| LatentSync | Self-hosted fallback, "licences checked" [AU §0, §4.2] | InsightFace landmark models are non-commercial, so BORROW IDEAS ONLY [OB §7 row A7][OB X26] | **Blocked** until the InsightFace dependency is replaced or licensed. MuseTalk is the only self-host candidate |
| HLS ladder | Dangtruong ladder + 6 s segments as starting config [OA §8] | 4-rung 9:16 ladder, 4 s segments [IN §5.5] | **IN ladder** |
| Prod delivery | D-008: "Prod = Cloudflare R2 + Stream (adapters)" | R2 self-packaged; Stream adapter dormant [IN §0] | Adopt IN; propose a superseding decision (§2.3) |
| Web rewarded ads | Ad coins in the Rewards center [CI §8.6] | Web: single-episode unlock only, no coins, until web SSV is captured [MO §0 decision D3] | **MO rule** on web; CI rule on mobile |
| `video_player` and HLS | "UNVERIFIED (model knowledge)" [OA §8] | Changelog shows HLS audio- and video-track APIs [IN S44] | Resolved at API level. Device test matrix still required (§10) |
| MiniMax H3 | Economy fallback via the PAYG API [VP §10] | H3 *weights* not licensed in US/EU/UK/KR (SECONDARY, openfield notices) [OA E6] | Whether the restriction also applies to the hosted API is unknown. **Disable H3 in the registry until the API terms are read** |
| Native audio vs localization | Quality profile uses native audio [VP §10] | Localization needs dialogue and M&E stems [AU §0] | Titles to be dubbed use the stem path (§8). Whether any video API returns separate stems is n/d |

### 2.3 Proposed decision-record changes (for the orchestrator to record in DECISIONS.md)

1. Supersede D-008:
   - prod delivery = R2 self-packaged CMAF HLS + Worker token gate;
   - Stream adapter dormant;
   - FFmpeg HLS stays the dev path.
2. No RevenueCat at launch. Direct billing adapters sit behind a `BillingProvider` interface [MO §0 decision D8].
3. Model-registry licence gate (§3.2), plus consent records before any voice clone or lip-sync of a real person.
4. Loudness default −16 LUFS / TP −1.5 / LRA 11.
5. Hetzner + Neon hosting. Pending spend authorization.

---

## 3. Open-source verdicts

### 3.1 Repositories

| Repo | License | Commercial OK? | Verdict | What we take / avoid |
|---|---|---|---|---|
| apivideo/tiktok_clone | **none** [OA A1] | No | **IGNORE** | Anti-patterns only: an unauthenticated mutation proxy [OA A6] and a public upload token [OA A8] |
| alperefesahin/flutter_video_feed | MIT [OA B5] | Yes (keep notice) | **BORROW IDEAS** | Bounded controller window (±1, cap 3); pause on background; paginate 2 items before the end. Controller-lifecycle bugs. Full-file download is incompatible with HLS [OA B6][OA B7] |
| Dangtruong-DUT/Tiktok-Clone | **none**. The composer `MIT` field is inherited from the Laravel skeleton [OA C5][OA C8] | No | **BORROW IDEAS** | Upload-session defaults; unique encode jobs with backoff; FTS and counter CHECK constraints; moderation → appeal-token model; `ai_usage_logs`. Redistributes research-only datasets [OA C15] |
| benjiyaya/Calliope | MIT [OA D5] | Yes | **BORROW IDEAS** (an optional attributed TS port of `roles.py` and the export filter graph) | Role-tag ComfyUI workflow binding [OA D14]; sub-agent tool grants plus a review card before spend. No auth, `CORS *` with credentials [OA D10]; plaintext keys; MiniMax H3 dependency |
| wexloops/openfield | MIT for code only; weights excluded [OA E5] | Code yes; weights vary | **REUSE CODE, selective and deferred** (only if we self-host ComfyUI) | TS graph builders for commercially licensed models; THIRD_PARTY_NOTICES as a registry-field template [OA E6]; Host/Origin allowlist; judge-mode quotas and input clamps [OA E12] |
| afj176/open-cinema-studio | MIT [OA F6] | Yes (LTX gated) | **BORROW IDEAS** | Stage list with VLM continuity QC gates; last-frame continuation; model manifest with SHA-256; blocking dependent jobs. Path traversal and CSRF in its code [OA F8][OA F9] |
| 06pratyush/ai-video-pipeline | MIT [OB G5] | Yes (the optional FLUX.1 Kontext dev model is non-commercial) | **REUSE CODE (selective)** | `comfy_client.py` [OB G10], `ffmpeg_tools.py` (NVENC probe, argv lists) [OB G11], `otio_export.py` [OB G13], `render_spec.py`. Split prompts into composition vs motion; sha256 generation cache keys; OriginGuard |
| BitraAI/ai-film-director | **none** ("All rights reserved") [OB H5] | No | **BORROW IDEAS** | Typed artifact chain and shot-schema fields. Typosquat risk `websockect-client` [OB H6]; its agent has `bash` set to "allow" [OB H8] |
| pjazdzyk/sns-comfy-ui-workflows | MIT [OB I7] | Workflows yes; models vary | **REUSE workflows 03d, 03e, 04, 05 only**, plus its LICENSING.md checklist | Re-export in API format with readable node IDs and pin hashes. Its downloader has no sha256 pin or host allowlist [OB I8] |
| ALE986/openmontage | AGPL-3.0 fork; 0 commits ahead, 507 behind [OB J1][OB J2] | n/a | **IGNORE** | Dead mirror |
| OpenMontageInc/OpenMontage (upstream) | **AGPL-3.0** [OB K6] | Network use of modified code triggers source disclosure, so it is **incompatible** with a proprietary SaaS | **BORROW IDEAS** (re-implement, copy no code; **never vendor**: it ships agent-steering files) | Scored provider routing; budget estimate → reserve → reconcile; decision audit; post-render QA; localization-dub pipeline [OB K9]; network-guard tests [OB K11]. Remotion needs a company licence above 3 people [OB K12] |
| melayyoub/openvideo-studio | MIT; weights excluded [OB L8] | Code yes | **BORROW IDEAS** | Pin custom nodes by commit SHA [OB L9]; a provenance doc. Ships face-swap and voice-clone workflows, and one named after a real person (likeness risk) [OB L4] |
| hls.js | Apache-2.0 [OB X3] | Yes | **REUSE** (npm) | Web player |
| flutter `video_player` | BSD-3 [OB X6] | Yes | **REUSE** | Mobile player |
| media_kit | Dart MIT; libmpv GPLv2+ or LGPL build [OB X8][OB X11] | Conditional | **BORROW IDEAS** (fallback only) | Adopt only after confirming the bundled libmpv is an LGPL build |
| shaka-packager | BSD-3 [OB X14] | Yes | **REUSE** (CLI), only if we need DRM or our own packager | n/a |
| tctien342/comfyui-sdk | MIT [OB X17] | Yes | **REUSE** (pin; wrap behind `ComfyAdapter`) | Idle 8 months; bus factor 1 [OB X19] |
| gsantiago/subtitle.js | MIT [OB X20] | Yes | REUSE (optional) | SRT import only |
| bytedance/LatentSync | Code Apache-2.0; weights OpenRAIL++; **InsightFace non-commercial** [OB X22][OB X24][OB X26] | **No** (InsightFace) | **BORROW IDEAS** | Needs 18 GB VRAM; stale ~18 months |
| TMElyralab/MuseTalk | Code and weights MIT [OB X27] | Yes, after review of HDTF data and dependencies | **REUSE (conditional)** | Self-host lip-sync proof of concept after legal review |
| Wav2Lip | Non-commercial [AU S50] | **No** | **EXCLUDE** from registry | n/a |
| fluent-ffmpeg | Archived [OB X30] | n/a | **IGNORE** | Use `spawn` instead |
| preload_page_view | Apache-2.0, stale since 2023 | n/a | **IGNORE** | Use a stock `PageView` and our own window |
| better_player_plus | Apache-2.0 [OB X33] | Yes | Candidate | Features UNVERIFIED |
| flutter_cache_manager | MIT | Yes | **REUSE** | Posters and thumbnails only, not HLS segments |
| Comfy-Org/ComfyUI | GPL-3.0 [OB X35] | As a separate, unmodified service | **REUSE as a service** over HTTP/WS | Never import its Python. Whether running it server-side triggers GPL obligations is UNVERIFIED; needs legal |

### 3.2 Model-weight licence gate (must live in the model registry)

| Class | Models | Source |
|---|---|---|
| **Block** (non-commercial, research-only or forbidden) | FLUX.2-dev and its Turbo LoRA; FLUX.1 Kontext dev; 4x-UltraSharp (CC BY-NC-SA); Qwen-Image 2.1 (+PE encoders); MusicGen (CC-BY-NC); Wav2Lip; InsightFace models (which takes LatentSync with them) | [OA E6][OB G5][OB I7][AU S50][OB X26] |
| **Block, pending legal** | MiniMax H3 weights: "not licensed in US/EU/UK/KR", with written authorisation needed above $20M revenue (SECONDARY) | [OA E6] |
| **Disable in hosted use** | YOLO face/hand detectors (Ultralytics AGPL or Enterprise); the Gemma 3 "abliterated" LoRA (conflicts with Gemma policy) | [OB I7] |
| **Revenue-capped** | LTX-2.x: free under **$10M** annual revenue (affiliates counted together); outputs must be disclosed as machine-generated; no deepfakes without consent. Krea 2: under **$1M**, with a **mandatory content filter** | [OA L1][OA L2][OA L3][OB I7] |
| **Use-restricted** | DINOv3 and SAM 3.1 (military/ITAR exclusions); Gemma terms; LatentSync OpenRAIL++ (restrictions pass downstream); MuseTalk HDTF caveat | [OA E6][OB X24][OB X27] |
| **Allowed** (Apache / MIT / BSD per source) | Wan 2.2 family, SeedVR2, RIFE, FLUX.1 schnell, ACE-Step 3.5B, Kokoro 82M, faster-whisper, Real-ESRGAN, Qwen-Image-2512 / Edit-2511, Z-Image Turbo, TRELLIS.2, BiRefNet, MoGe-2, DWPose, YOLOX | [OA E6][OB G5][OB I7] |

- **Registry fields:**
  - licence: `license_id`, `commercial`, `revenue_cap_usd`, `geo_block[]`;
  - duties: `disclosure_duty`, `consent_duty`, `content_filter_duty`;
  - UI and policy: `attribution_ui`, `aup_url`;
  - provenance: primary licence URL + `verifiedAt`.
- **Routing:** refuse any model that is non-commercial or over its revenue cap [OA §8][OB §8][VP §9].
- **Supply chain:** pin every custom node to a commit SHA and every weight to sha256, and download only from allowlisted hosts [OB L9][OB G5].

---

## 4. AI provider shortlist per task

### 4.1 Script, Story Bible, shot JSON, translation (LLM)

| Role | Model | Price per MTok (in / out) | Notes |
|---|---|---|---|
| Default | Claude Opus 5.5 `claude-opus-5-5` | $4 / $20; cache read $0.20; Batch $2 / $10 | 1M context, 128K output; structured outputs [AU S1][AU S2][AU S4] |
| Bulk | Claude Sonnet 5.5 | $2 / $10 | Adopt only after evals pass |
| Routing / classification | Claude Haiku 5.5 | $0.10-0.50 / $0.50-2.50 | n/a |
| Translation | Opus 5.5 via Message Batches, with the Bible and glossary cached | ≈ **$0.05 per 90-s episode per language** (INFERENCE [AU §6]) | Up to 100K requests per batch; results kept 29 days [AU S6] |

- **Gaps:**
  - ru, tr, uz, kk and ky are missing from the published Global-MMLU table. So **uz/kk/ky are unbenchmarked**, and native QA is mandatory [AU S7].
- **Operational constraints:**
  - **Spend cap:** the Start tier caps spend at **$500/month**. When the cap is hit, requests get 429 `enforced_spend_limit_reached` until the next month [AU S3].
  - **Ramp limits:** these return 429, but Batches are exempt [AU S3].
  - **Opus 5.5 rejects:** `temperature`, prefill, `thinking.disabled` and forced `tool_choice` all return 400. Handle `stop_reason: refusal`, which matters for dark drama themes [AU S29].

### 4.2 Image / character sheets

| Model | Price per image | Use |
|---|---|---|
| Nano Banana 3 (`gemini-nano-banana-3`) | $0.0336 (1K) / $0.0504 (2K) / $0.113 (4K); Batch ~50% off [VP S9] | Canonical master sheet |
| Seedream 5.5 (BytePlus) | $0.020-0.079; input image $0.008 [VP S18] | Seedream 5.0 outputs count as **trusted face assets** for Seedance for 30 days [VP S19] |
| Kling Image 4.0 | $0.063 (2K), plus $0.003 per reference [VP S26] | Feeds Kling Elements |
| Ideogram 3.0 (character reference) / gpt-image-2 / FLUX 3 Image | $0.10-0.20 / token-priced / n/d [VP S59][VP S43][VP S57] | Alternatives |

Cost per character (8-12 views) is **< $1**, which is negligible next to video [VP §8].

### 4.3 Video generation (9:16, native audio where offered)

| Profile | Model | USD per output second | $ per finished min, 1 take / 3 takes | Key constraints |
|---|---|---|---|---|
| **Quality** | **Seedance 2.5** 1080p (omni-reference: character sheet + voice ref + previous last frame) | $0.569 | 34.12 / 102.35 | Resource pack required [VP S16]; no direct real-face references [VP S19]; native audio in 11 languages [VP S15]; `callback_url`, but signature n/d |
| Quality fallback 1 | Kling 4.0 Omni 1080p (Elements, 3-30 s) | $0.235 | 14.10 / 42.30 | Signed webhooks; `external_task_id` [VP S28][VP S30] |
| Quality fallback 2 | Veo 3.1 (Agent Platform) 1080p, 8 s shots | $0.40 (unit "/1 count" is ambiguous) | 25.60 / 76.80 | `us-central1` only; "PAYG not supported"; prompts English-only; adults only for reference shots [VP S12][VP S13] |
| **Economy** | **Kling 3.0 Omni** 720p, native audio, `multi_shot` up to 6 shots per call | $0.112 | 6.72 / 20.16 | Native audio is off by default [VP S27][VP S25] |
| Economy fallback | Seedance 2.0 mini 720p / MiniMax H3 768P / Gemini Omni Flash 1.2 720p | $0.076 / $0.08 / ~$0.07 | 4.20-4.80 / 12.60-14.40 | Omni: 2 characters × 3 refs; EEA/UK/CH limits [VP S8]. H3: 9:16 confirmed only by SECONDARY sources; licence check (§2.2) |
| **Speed** | **Seedance 2.5 draft** (480p) → final render only for approved drafts | 480p ≈ $0.103 (INFERENCE, assumes 480×854) | §8.5 | Draft billed as 480p [VP S16] |
| Speed fallback | Kling 4.0 Flash 720p / Veo 3.1 Fast 720p | $0.094 / $0.10 | 5.64-6.40 / 16.92-19.20 | n/a |
| Emergency | Runway (one key for Veo, Kling, Seedance, ...) | e.g. Seedance 2.0 720p **$0.30** vs ~$0.151 direct | 18.00 / 54.00 | Polling only; **"Powered by Runway" attribution required** [VP S1][VP S2][VP S4] |
| Do not route | Sora 2 (retired [VP S42]); Gemini-API Veo 3.1 previews (shut down [VP S6]); Seedance 2.6 (priced but "coming soon" [VP S18]); Luma Ray 3.2 for dialogue (no documented audio [VP S35]) | n/a | n/a | n/a |

Gateway rules (VP §9-10):
- **Copy outputs to R2 immediately.** Output URLs expire: Luma after 1 h, FLUX 3 after ~2 h, Seedance after 24 h or 100 downloads, Veo (Gemini API) after 2 days [VP S35][VP S56][VP S16][VP S6].
- **Retries:**
  - never auto-resubmit after the provider has accepted a task;
  - on 429, `1303` or `THROTTLED`, back off and honour `Retry-After`;
  - on a moderation failure, don't retry;
  - before acceptance, retry at most once, then fall back to another model.
- **Latency:** no SLAs are published. Benchmark 20 shots per model before turning on speed routing.
- **Characters:** a `character_provider_asset` binding (Seedance `asset://` or trusted outputs with 30-day refresh, Kling Element ID, raw references for Veo/Omni). Pass each shot's last frame forward.

### 4.4 TTS

| Provider / model | Languages | Price | Note |
|---|---|---|---|
| **ElevenLabs `eleven_v4`** (Text to Dialogue) | 90+, **incl. uz, kk, ky** | $0.08 per 1K chars | 100K chars per request; multi-speaker [AU S9][AU S16] |
| ElevenLabs `eleven_v3` | 70+, incl. uz/kk/ky | $0.08 per 1K | 5K chars per request |
| ElevenLabs Multilingual v2 / Flash 2.5 | 29 / 32 (**no uz/kk/ky**) | $0.08 / $0.04 | n/a |
| Azure Speech | uz (2 voices), kk (2), **no ky**; standard tier, no visemes | Not fetched | [AU S43] |
| Yandex SpeechKit | uz (3, all female), kk (4), **no ky** | Not fetched | [AU S47] |
| Google Chirp 3 HD | 13 of our 16, **no uz/kk/ky** | $30 per 1M chars | [AU S38][AU S39] |
| OpenAI `gpt-4o-mini-tts` | kk listed; no uz/ky; voices tuned for English; **AI-voice disclosure to users required** | Token-priced | `tts-1*` shuts down 2027-01-06 [AU S35] |

- **Voices:**
  - Default every character to a **Voice Design** voice.
  - Instant Voice Cloning (IVC) requires the user to confirm they have consent.
  - Professional Voice Cloning (PVC) is "own voice only": the actor creates it in their own account and shares it with us [AU S12b][AU S13].
  - Pin character voices to voices we own: Voice Library voices can be removed (`voice_removal_notice`) [AU S28].

### 4.5 Dubbing

| Path | Cost per min per language | Coverage | Notes |
|---|---|---|---|
| **Re-synthesis** (Claude translation + Eleven v4 TTS + remix with M&E stems) | ≈ $0.10 (translation $0.033 + TTS $0.064 + QC $0.003; INFERENCE) | All 16 | Needs our own stems and script |
| ElevenLabs Dubbing v2.5 (`dubbing_v2.5`) | **$2.20** [AU S16] | ~95 languages incl. uz/kk/ky [AU S14] | Auto speakers (≤ 32); keeps background audio; **3 concurrent jobs** on self-serve plans; **no webhook** (poll); output video ~1080p, so remux the audio; no lip-sync [AU S14][AU S15] |
| sync.so `dubParams` / HeyGen / Rask | sync = ElevenLabs + lip-sync; HeyGen and Rask **UNVERIFIED** | n/a | [AU S22][AU S48][AU S49] |

### 4.6 STT (speaker ID, QC back-transcription, subtitle timing)

| Provider | uz / kk / ky | Price | Notes |
|---|---|---|---|
| **ElevenLabs Scribe v3** | uz Good (10-20% WER), kk High (5-10%), ky Good | $0.20/h | Diarization ≤ 32; word timestamps; ≤ 5 GB / 15 h [AU S12][AU S16] |
| ElevenLabs Forced Alignment | **No uz/kk/ky** (29 languages) | Priced like STT | Use Scribe word timestamps instead [AU S30] |
| Google `chirp_3` | Yes / yes / yes, **no diarization** (also none for ru/tr/ar) | Not fetched | [AU S42] |
| Deepgram `nova-3` | Yes, monolingual model only | Not fetched | [AU S44] |
| Azure STT | uz, kk; **no ky** | Not fetched | [AU S43] |
| OpenAI `gpt-transcribe` | uz/ky not mentioned | $0.0045/min | 25 MB limit; `whisper-1` shuts down 2027-02-26 [AU S36] |

### 4.7 Lip-sync

| Model | Price per second (Hobbyist-Creator / Growth / Scale) | Per min per language at 50% speaking (Scale) | Notes |
|---|---|---|---|
| **sync.so `lipsync-2`** | $0.05 / $0.0475 / **$0.04** | **$1.20** | 512×512 face; occlusion and active-speaker detection [AU S20][AU S21] |
| sync.so `lipsync-2-pro` | $0.08325 / $0.07925 / $0.06675 | $2.00 | Hero close-ups |
| sync.so `sync-3` | $0.13325 / $0.12675 / $0.10675 | $3.20 | 4K native |
| **Kling Advanced Lip-Sync** | $0.07 per 5 s + $0.007 face recognition | **$0.42** + face fees | 1 face; 2-60 s audio; outputs deleted after 30 days [VP S25][VP S31] |
| MuseTalk 1.5 (self-host) | GPU only | Measure | MIT; HDTF caveat [OB X27] |

- **Plans:** sync.so Creator $19 (5 min per generation, 10 concurrent) or Scale $249 (30 min, 50 concurrent) [AU S21].
- **Commercial-rights and likeness terms:** UNVERIFIED (the ToS was not opened) [AU S34].

### 4.8 Music / SFX

| Need | Choice | Price | Licence |
|---|---|---|---|
| SFX | ElevenLabs SFX v3 (0.1-30 s, loops, WAV 48 kHz) | $0.12 per min | Commercial on paid plans [AU S17][AU S16] |
| Music | **BLOCKED.** Eleven Music `music_v2_5` excludes "film, TV, radio, and Studio Games" on every plan except Enterprise Music [AU S19] | $0.15 per min [AU S16] | Options: an Enterprise Music contract, licensed stock, commissioned music, or self-hosted ACE-Step 3.5B (Apache-2.0) [OB G5] |
| Audio clean-up | ElevenLabs Voice Isolator | $0.12 per min [AU S16] | n/a |

### 4.9 Language coverage matrix (16 launch languages, FOUNDER_BRIEF §13)

| Lang | Claude benchmark [AU S7] | Expressive TTS | Alt TTS | Dub v2.5 | Scribe tier | Forced align | Seedance native audio [VP S15] | DeepL API | Risk |
|---|---|---|---|---|---|---|---|---|---|
| en-GB / en-US | 100% | EL | Google, Azure | Yes (tags) | Excellent | Yes | Yes (en) | Yes | Low |
| ru | Not published | EL | Google, Azure, Yandex | Yes | Excellent | Yes | **No** | Yes | Low-Med |
| **uz** | **Not published** | EL only | Azure (2 standard), Yandex (3 female) | Yes | Good | **No** | **No** | **No** | **High** (Latin vs Cyrillic script) |
| hi | 99.2 | EL | Google, Azure | Yes | High | Yes | **No** | **No** | Low-Med |
| zh | 99.3 | EL | Google, Azure | Yes | High (cmn) | Yes | Yes | Yes | Low |
| it / de / fr | 99.1-99.3 | EL | Google, Azure | Yes | Excellent | Yes | **No** | Yes | Low |
| es | 99.3 | EL | Google, Azure | Yes | Excellent | Yes | Yes | Yes | Low |
| ar | 99.3 | EL | Google ar-XA, Azure | Yes (`ar-EG` tag) | Good | Yes | Yes | Yes | Med (dialect decision, RTL) |
| tr | Not published | EL | Google, Azure | Yes | Excellent | Yes | **No** | Yes | Low-Med |
| **kk** | **Not published** | EL | Azure (2), Yandex (4), OpenAI | Yes | High | **No** | **No** | **No** | **High** (Google Translation LLM lacks kk) |
| **ky** | **Not published** | **EL only** | **None** | Yes | Good | **No** | **No** | **No** | **Highest** |
| ja / ko | 99.2 / 99.1 | EL | Google, Azure | Yes | Excellent / Good | Yes | Yes | Yes | Low |

- **Mitigations for uz/kk/ky:**
  - a native reviewer for every episode;
  - a Scribe back-transcription WER gate;
  - Google NMT back-translation;
  - a pronunciation test set;
  - subtitles-only for ky if voice QA fails [AU §5.3].
- **Note (INFERENCE):** Seedance native audio covers id, ms, th, pt and vi [VP S15]. Those are the SEA/LatAm languages the launch list omits [CI S17].

---

## 5. Monetization and store-policy constraints that change our design

| # | Constraint | Source | Design consequence |
|---|---|---|---|
| 1 | Unlocking content, subscriptions or in-app currency must use IAP on iOS. Play billing is required for virtual currency, subscriptions and ad-free | [MO P1][MO P7][MO P8] | Native billing is always offered in-app. Web checkout is additive, never a replacement |
| 2 | "Credits or in-game currencies purchased via in-app purchase may not expire"; a restore path is required | [MO P1] | **Coin lots**: paid lots, including pack bonus coins, have `expires_at = NULL`. Only earned or promo lots expire. Server ledger plus restore |
| 3 | 3.1.3(b): content bought on the web may unlock in iOS "provided those items are also available as in-app purchases" | [MO P1] | Every web SKU has an IAP twin (`catalog_product` maps per-store SKUs). Web Premium and coins unlock on iOS |
| 4 | Outside the US storefront: no buttons or links to non-IAP purchasing without an entitlement. US: link-outs at 0% commission until the court sets a rate. SCOTUS oral argument 2027-01-11. Apple reportedly proposed up to 15% (UNVERIFIED snippet) | [MO P1][MO P3][MO P4][MO P6] | Per-storefront feature flags. **Unit economics must not depend on link-out** |
| 5 | EU DMA terms from 2026-10-01: IAP 26% / 15%; alternative PSP 20% / 10%; link-out 15% / 10%; the choice is locked for 12 months; no out-of-app offers to under-13s | [MO P2] | EU fee scenario in COST_MODEL. Parental gates |
| 6 | Play Sec. 5: currency "must only be used within the app ... for which [it was] purchased". Hybrid apps that honour web purchases: UNVERIFIED | [MO P7][MO P8] | Lots tagged by `origin`, so Play-bought coins can be restricted on web if required |
| 7 | Play: acknowledge within **3 days** or the purchase is auto-refunded | [MO G3] | Ack or consume on the server, **after** the grant commits |
| 8 | Apple subscriptions must be ≥ 7 days. Grace period for weekly plans is capped at 6 days. Weekly base-plan availability on Play is UNVERIFIED | [MO P1][MO AP19][MO G9] | Weekly is the shortest plan. Verify Play weekly before SKU setup |
| 9 | Play: an annual plan shown mainly as a monthly cost is a violation; cost, frequency and cancel path must be disclosed. ROSCA and California AB 2863 (snippets) | [CI S25][CI S24][CI W12][CI W13] | Billed amount as the headline; cancel deep link in Settings; renewal reminders; **no trials at launch** |
| 10 | AdMob: explicit opt-in; disclose the action, the reward and the ad count; skippable; reward must be delivered; **no monetary rewards; items non-transferable** | [MO A12] | Opt-in sheet. Ad coins can't be gifted or cashed out. 1 ad = 1 episode, no hidden extra ads |
| 11 | Rewarded interstitials need an intro screen with skip. Ad Manager app rewards ≤ 30 s | [MO A5][MO A10] | Rewarded interstitials only in ad-first regions, with an intro screen |
| 12 | SSV: ECDSA P-256; `transaction_id` is unique; Google retries 5 times at 1 s intervals; cache keys ≤ 24 h | [MO A1][MO A16] | Grant only on a verified callback that matches a server reward session (`custom_data`). Show "Verifying...", never fake success |
| 13 | Web SSV exists, but its format is not public | [MO A9] | **Web ad = single-episode unlock only**: nonce, ≥ 7 s visible, strict caps (RISKS R-009) |
| 14 | AdMob frequency caps can be "slightly exceeded" and take 24 h to apply | [MO A13] | Server-side caps are authoritative |
| 15 | Apple Consumption Information only with the customer's opt-in consent, within 12 h | [MO AP13] | Consent flag; a refund-evidence pipeline |
| 16 | Apple 3.2.2(x): no rewards for ratings or reviews | [CI S24] | No review tasks in Rewards |
| 17 | DSA preliminary finding against infinite scroll, autoplay and push. TikTok Lite rewards withdrawn in the EU (snippet) | [CI S28][CI W6] | No watch-time rewards; break reminders; quiet hours; opt-in daily limit |
| 18 | EU CPC virtual-currency principles: show the real-money price, don't force over-purchase (snippet) | [CI W11] | Money equivalent everywhere. A $0.99 pack buys 2.5 episodes |
| 19 | AI labelling: EU AI Act Art. 50 (snippet); LTX requires disclosure; OpenAI TTS requires disclosure | [CI W17][OB I7][AU S35] | "AI-generated" badge plus IPTC `trainedAlgorithmicMedia` metadata [OB I5] |
| 20 | UK ASA ruled against a sexual and violent DramaWave ad | [CI S29] | Creative review; age-gated placements |
| 21 | Stripe Managed Payments works only with Checkout and Payment Links | [MO S9] | Checkout Sessions, not Elements |
| 22 | Stripe's $0.30 fixed fee | [MO S8] | Fee as a share of pack price: **33% on $0.99, 8.9% on $4.99, 5.9% on $9.99** (INFERENCE). **The web coin ladder starts at $4.99** |
| 23 | PBL 8 required by 2027-08-31; `in_app_purchase_android` 0.5.5 uses PBL 9.1.0 | [MO G1][MO G14] | Compliant at launch |

**Store fees for COST_MODEL** (verify before pricing):

| Channel | Fee |
|---|---|
| Apple IAP | 15% under the Small Business Program (≤ $1M proceeds) [MO P12]. Standard 30% / 15%: UNVERIFIED |
| Google Play (US/UK/EEA, from 2026-06-30) | 10% service fee on the first $1M per year and on all auto-renewing subscriptions; 20% (new installs) / 25% (existing) on other transactions; **+5%** when Google Play billing is used [MO P11][MO P9]. Effective ≈ 15% for us under $1M (INFERENCE) |
| Stripe | 2.9% + $0.30; Billing +0.7%; Tax 0.5%; Managed Payments 3.5% (whether it stacks with card fees: UNVERIFIED) [MO S8][MO S4][MO S9] |

---

## 6. Recommended default economy

> **Recommendation, not a decision.** These are launch defaults, configurable in Super Admin per series, region and platform. Founder sign-off is required. Source: [CI §8] merged with the [MO] rules. Prices are US anchors.

| Lever | Default | Rationale / source |
|---|---|---|
| Free episodes | **Eps 1-10**. Series under 30 eps: `ceil(25% × n)`, minimum 5. Shown before Ep 1 | Market gives 8-9 of ~48-60 [CI S14] |
| Episode price | **40 coins** (Standard); Catalog 30; Premium / new release 60. Fixed per series per user once they start it | ReelShort charges ~60 coins ≈ $0.60 [CI S15][CI S16]. Users complain about prices rising within a series [CI W27] |
| Full-series bundle | 20% off the remaining locked episodes | Avoids episode-by-episode overspend |
| Auto-unlock | **Off** by default. If enabled: a coin budget and a toast on each spend | Silent spend is anti-pattern AP3 |
| Coin rate | 100 coins = $0.99 tier. The UI always shows the money equivalent | Convergent market rate [CI S6] |
| Coin packs (store) | $0.99 → 100; $4.99 → 550 (+10%); $9.99 → 1,150 (+15%); **$19.99 → 2,400 (+20%, "one series")**; $49.99 → 6,250 (+25%); $99.99 → 13,000 (+30%); first-purchase $1.99 → 400 (once) | [CI §8.3]. Bonus coins count as purchased and never expire [MO P1] |
| Coin packs (web, Stripe) | Same ladder **without the $0.99 pack** | INFERENCE: the $0.30 fee takes 33% of a $0.99 sale (§5 #22) |
| Premium | **Weekly $7.99 / Monthly $19.99 (highlighted) / Annual $99.99**. No trial at launch (optional 7-day Annual trial behind a flag) | Weekly is 88.5% of category recurring revenue, the mode is $9.99, and first-renewal rate is only 31.1% [CI S13]. Netflix Standard is $19.99 (UNVERIFIED snippet) [CI W1] |
| Premium benefits | All episodes, including premium series; **zero ads**; early access (+72 h); 1080p; offline on mobile | "VIP doesn't unlock all" and "ads after paying" are top complaints [CI S30] |
| Rewarded unlock | **1 ad (≤ 30 s) = 1 episode**, chosen from the lock sheet. Cap **10/day** in Tier-1 and **20/day** in ad-first regions | [CI §8.6]; AdMob policy [MO A12] |
| Rewarded coins (mobile only) | 10 coins per ad, 5/day (Tier-1) or 8/day (ad-first). **Web: none** until web SSV is confirmed | [MO §0 decision D3] |
| Hard ad cap per day | 15 (Tier-1) / 28 (ad-first) | n/a |
| Interstitials / native / banners | Tier-1: interstitials off; native ad 1 per 8 feed items; no player banners. Ad-first: max 1 interstitial per 3 free episodes, ≥ 180 s apart, never mid-episode; native 1 per 6 | [CI §8.6] |
| Payers | Premium: zero ads. Coin buyers: no interstitials for 7 days after any purchase | n/a |
| Check-in | 10, 10, 15, 15, 20, 20, 50 = **140 coins/week**. **A missed day pauses the cycle; no reset** | Competitors give ~25-30 coins/day [CI W20] |
| Daily tasks | Watch 3 eps +10; finish an unlocked ep +5; follow +5; share +5. **Daily cap 25** | Content actions only, never raw watch time [CI W6] |
| One-time / referral | Registration bonus 100 (account, not guest); verify email +20; profile +10; first series completed +50. Referral: **+200 to both** after the referee watches 3 eps; cap 10/month | No rewards for permissions or reviews [CI S24] |
| Expiry & spend order | **Paid lots never expire**; earned lots expire after **30 days**. Spend earliest-expiring earned coins first, then paid coins FIFO | [CI §8.8][MO §7.4]. Finance must confirm (revenue recognition) |
| Refunds | Claw back the remaining coins in the lot. Any shortfall becomes `coin_debt`, which blocks spending. Unlocked episodes are kept | [MO §7.4] |
| Regional | Store price tiers. Ad-first markets: Weekly ≈ 40-60% of the US price. Coins per episode stay 40 worldwide | [CI §8.9] |
| Wellbeing | Optional daily limit (60 min for under-18s if allowed); break reminder after 20 consecutive episodes; quiet hours 22:00-08:00 | [CI S28][CI W3] |

- **Worked outcome:** 60 eps with 10 free leaves 50 × 40 = 2,000 coins.
  - $19.99 pack: −29% vs ReelShort's ~$28.
  - Bundle: ≈ $13.30, −52% [CI §8.10].
  - A patient non-payer finishes in ~4-5 days.
- **KPIs:**
  - **North-star:** completed series per WAU.
  - **Benchmarks to beat:** payer conversion by day 35 (5.5%), revenue per install at D14 ($0.83), first-renewal rate (31.1%) [CI S13].
  - **Guardrails:**
    - refunds > 3%;
    - billing tickets > 5%;
    - cancel-flow completion < 95%;
    - ad-unlock share > 70% in Tier-1;
    - push opt-out > 30%.
- **First A/B tests, one at a time:**
  1. 40 vs 50 coins per episode;
  2. Weekly $7.99 vs $9.99;
  3. 10 free episodes vs free up to the end of the first arc;
  4. ad-unlock cap 10 vs 6;
  5. bundle discount 20% vs 30% [CI §8.12].

---

## 7. Launch infrastructure and monthly cost estimate

### 7.1 Topology [IN §8.2]

```
Clients (Next.js web, Flutter) -> Cloudflare Free (DNS, proxy, WAF basics)
  api.<domain>, <domain> -> Hetzner CX43 (Docker Compose: Caddy -> NestJS API x2, pg-boss workers, Next.js standalone)
                              -> Neon Postgres (prod, PITR 7 d); Neon Free = staging/dev
  media.<domain> -> Worker (HMAC token check, playlist rewrite) -> CDN cache -> R2 `vyora-media` (Standard)
  uploads -> R2 S3 endpoint via presigned PUT -> `vyora-masters` (IA, immutable sha256 keys)
Render queue (pg-boss) -> encoder controller creates Hetzner CX53 on demand -> FFmpeg -> R2 -> QC report -> VM deleted
AI Gateway (NestJS) -> provider adapters (BytePlus, Kling, Runway, Google, MiniMax, ElevenLabs, sync.so, Anthropic) -> outputs copied to R2
Observability: OTel + pino -> Grafana Alloy -> Grafana Cloud Free; Sentry SDKs (API, web, mobile)
```

### 7.2 Infrastructure (USD/month, excluding VAT; €1 ≈ $1.15, an UNVERIFIED FX rate) [IN §8.3]

| Component | Beta (2k stored min, 100k delivered min) | Growth (10k stored min, 1M delivered min) |
|---|---|---|
| App VM CX43 (+2nd VM for HA at growth) | $19 | $19-38 |
| Staging CX23 | $7 | $7 |
| Encoder CX53 on demand (€29.99 cap) | $3-10 | $10-35 |
| Neon Launch prod (0.25-1 CU, PITR) | $25-40 | $45-90 |
| R2 Standard, served media (≈ 82 MB per stored min) | $3 | $15 |
| R2 Infrequent Access, masters | $5 | $20 |
| Workers Paid (token gate) | $5 | ≈ $11 |
| Cloudflare Free, CDN egress | $0 | $0 |
| Sentry / Grafana Cloud | $0 | $0-29 / $0-19 |
| **Infrastructure total** | **≈ $65-95** | **≈ $130-250** |
| Same, but on Cloudflare Stream | +$110 | **+≈ $1,000-1,050** |

### 7.3 Provider plans and minimums (fixed or prepaid; usage is counted in §8)

| Provider | Plan / minimum | Notes |
|---|---|---|
| Anthropic | No free tier; $5 minimum credit; Start tier with **$500/month cap** [AU S2][AU S3] | Raise the tier before batch-translating the catalog |
| ElevenLabs | Creator $22 · **Pro $99 (1.238M v4 chars)** · **Scale $299 (3.738M)** · Business $990 (12.375M) [AU S16] | At 800 chars per min per language (ASSUMPTION): Pro ≈ 1,548, Scale ≈ 4,672, Business ≈ 15,469 dialogue-minutes per month (INFERENCE). The plan price equals its included chars at list rate, so **don't add plan cost on top of TTS usage up to the quota**. Commercial use needs a paid plan [AU S27] |
| sync.so | Creator $19 ($0.05/s) · Growth $49 · **Scale $249 ($0.04/s)** [AU S21] | Scale beats Creator above ≈ **383 lip-synced min/month** (INFERENCE) |
| BytePlus ModelArk | Balance > $30 recommended; **Seedance 2.5 needs a resource pack** (price n/d) [VP S16][VP S17] | Rate limits: Individual 180 RPM / 3 concurrent; Enterprise 600 / 10 [VP S15] |
| Kling | Prepaid resource packs; **USD prices not captured**; non-refundable [VP S24][VP S32] | Read in the console |
| Runway | Prepaid credits at $0.01; tiers unlock with spend ($50 → T2 ... $5,000 → T5) [VP S3] | Fallback only |
| Google Gemini API | Paid tier required for Omni Flash; must use Paid Services when serving EEA/UK/CH users [VP S10][VP S11] | n/a |
| Stripe / Apple / Google | Per-transaction fees only (§5) | n/a |
| RevenueCat | Not used | $0 (1% of MTR above $2.5K if ever adopted) [MO R1] |

### 7.4 Monthly totals (INFERENCE)

| Scenario | Fixed (infrastructure + plans) | Variable AI production | Example total |
|---|---|---|---|
| **Beta** (pre-launch; first series) | Infrastructure $65-95 + ElevenLabs Creator/Pro $22-99 + sync.so Creator $19 + Sentry/Grafana $0 = **≈ $106-213** | 1 × 90-min series per month: V1 ≈ $1.9k, V2b ≈ $2.1k, V4 ≈ $6.6k (§8.5) | **≈ $2.0k-6.9k** |
| **Growth** (1M delivered min/month) | Infrastructure $130-250 + ElevenLabs Scale/Business $299-990 + sync.so Scale $249 + Sentry Team $29 + Grafana $0-19 = **≈ $707-1,537** | 4 series per month at V2b ≈ $8.4k; at V2 ≈ $14.9k | **≈ $9k-16.5k** |

- **Excluded:**
  - payment and store fees (these are a % of revenue);
  - marketing and user acquisition (68-82% of category downloads are paid [CI S18]);
  - human native-language QA;
  - music licensing;
  - legal, domains, email/SMS;
  - Apple and Google developer fees (not researched).

---

## 8. Cost model inputs for COST_MODEL.md

> FOUNDER_BRIEF §16 requires production analytics, including "Cost per finished minute", "based on actual recorded events". Treat the numbers below as **pre-launch planning inputs**. Each one must be replaced by measured `GenerationJobs` cost.

### 8.1 Parameters

| Symbol | Meaning | Planning default | Status |
|---|---|---|---|
| `K` | Takes generated per kept shot (shooting ratio) | **3** | ASSUMPTION [VP §11]; measure in pilot |
| `L` | Shot length used (s); `B = ceil(60/L)·L` = billed seconds per finished minute | 60 for per-second models; Veo 8 s shots → B = 64 | [VP §11] |
| `p_v` | Video price per output second (9:16) | §4.3 | [VP §4] |
| `T` | Target languages besides the original | **15** | Brief §13 (16 incl. original) |
| `c` | Dialogue characters per finished minute | **800** (= 1,200 per 90-s episode) | ASSUMPTION [AU §6] |
| `f` | Share of runtime with an on-screen speaking face | **0.5** | ASSUMPTION [AU §6] |
| `s` | Generated SFX minutes per finished minute | **0.5** | ASSUMPTION (this report) |
| `p_tts` | TTS price per 1K chars | $0.08 (Eleven v4) | [AU S16] |
| `p_ls` | Lip-sync price per second | $0.04 (`lipsync-2` Scale); $0.05 Creator; $0.06675 `-pro`; $0.10675 `sync-3`; $0.014 Kling (+$0.007 per face recognition) | [AU S21][VP S25] |
| `p_tr` | Translation per finished minute per language | $0.033 (Opus 5.5 Batch; $0.05 per 90 s) | INFERENCE [AU §6] |
| `p_qc` | Scribe QC per finished minute per language | $0.0033 ($0.20/h) | [AU S16] |
| `p_dub` | ElevenLabs Dubbing v2.5 per minute | $2.20 | [AU S16] |
| `C_script` | LLM screenplay + Story Bible + shot JSON per finished minute | **≈ $0.30** (50K cached + 10K fresh input + 20K output tokens per 90-s episode on Opus 5.5 = $0.45 per episode); ≈ half via Batch | ASSUMPTION on [AU S2] prices |
| `C_sheets` | Character sheets amortized | **≈ $0.07/min** (6 characters × 12 views × 2 platforms ≈ $6 per 90-min series) | INFERENCE [VP S9][VP S18] |
| `r`, `g`, `u` | Self-hosted: GPU-seconds per output second; GPU $/h; utilization | r ≈ 11.25 (LTX 2.5, ~1280×704 on a 24 GB GPU); r ≈ 67.5 (1080p master); r ≈ 121 (full laptop pipeline) [OA F6][OB G5]. **g not researched**. u ≤ 1 | UNVERIFIED for server GPUs |

### 8.2 Formulas

```
# Video (per finished minute, one master)
C_video     = K · (B · p_v + n_shots · fixed_fee + ref_input_fees)                  [VP §11]
p_v(Seedance) = (W·H·24/1024) · price_per_1M_tokens / 1e6                           [VP S18] (720p 9:16 = 21,600 tok/s; 1080p = 48,600 tok/s)
C_video(draft→final) = K_d · B · p_v(480p) + K_f · B · p_v(final)                   (INFERENCE; draft billed as 480p [VP S16])
C_video(self-host)   = K · 60 · r · g / (3600 · u) = K · r · g / (60 · u)

# Original-language audio
C_orig(native)      = 0                                     (included in an audio-on p_v)
C_orig(stem-clean)  = c/1000 · p_tts + 60 · f · p_ls + s · $0.12 + music

# Per target language (LOC bundles)
LOC_S  (subtitles)            = p_tr                                         ≈ $0.033
LOC_D  (TTS dub, no lip-sync) = p_tr + c/1000 · p_tts + p_qc                 ≈ $0.100
LOC_DL (TTS dub + lip-sync)   = LOC_D + 60 · f · p_ls                        ≈ $1.300 (lipsync-2 Scale)
LOC_DK (TTS dub + Kling LS)   = LOC_D + 60 · f · $0.014 (+ face fees)        ≈ $0.520
LOC_ED (EL Dubbing + LS)      = p_dub + 60 · f · p_ls                        ≈ $3.400

# Totals
C_min    = C_video + C_orig + C_script + C_sheets + Σ_lang LOC_x(lang) + C_QA_human
C_series = C_min · finished_minutes          (60 eps × 1.5 min = 90 min reference series)
C_add_language(later) = LOC_x · finished_minutes   (no video re-encode: one audio rendition + one VTT [IN §5])
```

### 8.3 Unit prices to load as COST_MODEL constants (2026-12-16)

| Item | Value | Source |
|---|---|---|
| Kling 3.0 Omni 720p, native audio | $0.112/s (the audio-off price is n/d) | [VP S25] |
| Kling 3.0 720p, no audio / native audio | $0.084 / $0.126 per s (no Elements on non-Omni) | [VP S25] |
| Kling 4.0 720p / 1080p | $0.157 / $0.235 per s | [VP S25] |
| Seedance 2.5 480p/720p / 1080p | $10.70 / $11.70 per 1M tokens (no audio dimension in the table, so turning audio off saves nothing; INFERENCE) | [VP S18] |
| Seedance 2.0 mini 720p | $3.50 per 1M tokens ≈ $0.076/s | [VP S18] |
| MiniMax H3 / H3-Lite 768P | $0.08 / $0.04 per s | [VP S45] |
| Veo 3.1 / Fast / Lite (Agent Platform) | $0.40 / $0.10-0.12 / $0.05-0.08 ("/1 count" unit ambiguous) | [VP S13] |
| Gemini Omni Flash 1.2 720p | ~$0.07/s (Google's estimate) | [VP S9] |
| Eleven v4 TTS | $0.08 per 1K chars | [AU S16] |
| Dubbing v2.5 | $2.20/min | [AU S16] |
| Scribe v3 | $0.20/h | [AU S16] |
| SFX v3 / Voice Isolator / Music | $0.12 / $0.12 / $0.15 per min | [AU S16] |
| sync.so `lipsync-2` | $0.05 / $0.0475 / $0.04 per s (by plan) | [AU S21] |
| Kling lip-sync | $0.07 per 5 s + $0.007 face recognition | [VP S25] |
| Claude Opus 5.5 | $4 / $20 per MTok; Batch $2 / $10; cache read $0.20 | [AU S2] |
| Nano Banana 3 2K | $0.0504 per image | [VP S9] |
| R2 Standard / IA | $0.0185 / $0.01 per GB-mo; egress $0 | [IN S20] |
| Workers | $5/mo incl. 10M requests; +$0.30/M | [IN S25] |
| Stream (alternative) | $5 per 1k stored min; $1 per 1k delivered min | [IN S1] |

### 8.4 Delivery and storage per minute (INFERENCE from [IN §4])

| Item | R2 + Worker (recommended) | Cloudflare Stream |
|---|---|---|
| Stored, per finished minute per month (4 video rungs + 16 audio tracks ≈ 82 MB) | ≈ **$0.0015** | $0.005 (original upload only; extra audio billing undocumented) |
| Delivered, per minute viewed (~30 requests/min) | ≈ **$0.000009** beyond the included 10M requests; egress $0 | $0.001 |
| Adding a language (128 kb/s ≈ 0.96 MB/min) | negligible | n/d |

### 8.5 Pipeline variants: cost per finished minute (original + 15 languages, K = 3; INFERENCE)

| ID | Variant | Video | Orig. audio | Script + sheets | Localization × 15 | **$ / finished min** | **90-min series** |
|---|---|---|---|---|---|---|---|
| V5 | **Budget, subtitles**: MiniMax H3-Lite 768P with native audio | 7.20 | 0 | 0.37 | LOC_S 0.50 | **8.07** | **$726** |
| V1 | **Economy, subtitles**: Kling 3.0 Omni 720p with native audio | 20.16 | 0 | 0.37 | LOC_S 0.50 | **21.03** | **$1,893** |
| V2b | **Economy, dubbed**: Kling 3.0 Omni 720p (stems), EL TTS, lip-sync on the original only | 20.16 | 1.32 | 0.37 | LOC_D 1.51 | **23.36** | **$2,103** |
| V6 | **Economy, dubbed + Kling lip-sync** in every language | 20.16 | 0.54 | 0.37 | LOC_DK 7.81 | **28.88** | **$2,600** |
| V2 | **Economy, dubbed + sync.so `lipsync-2`** in every language | 20.16 | 1.32 | 0.37 | LOC_DL 19.51 | **41.36** | **$3,723** |
| V3 | **Economy, no stems**: native audio, then EL Dubbing v2.5 + `lipsync-2` | 20.16 | 0 | 0.37 | LOC_ED 51.00 | **71.53** | **$6,438** |
| V4 | **Quality, draft → final**: Seedance 2.5, 3 drafts at 480p + 1 final at 1080p; stems; `lipsync-2` | 52.62 | 1.32 | 0.37 | LOC_DL 19.51 | **73.83** | **$6,644** |
| V4b | **Quality, full**: Seedance 2.5 1080p with K = 3; stems; `lipsync-2` | 102.35 | 1.32 | 0.37 | LOC_DL 19.51 | **123.55** | **$11,120** |
| V7 | **Self-hosted ComfyUI** (Wan 2.2 Apache, or LTX under the $10M cap) | K·r·g/(60·u): **$0.56·g** (r = 11.25) to **$3.38·g** (r = 67.5) per finished min at u = 1 | + stems path | 0.37 | any LOC | n/a | Needs a GPU price `g` + ops time |

- **How to read the table:**
  - **Lip-sync and the video model are the two levers.** In V2, lip-sync (original + 15 languages = $19.20) is ≈ 46% of the per-minute cost.
  - **Stems save about 40%:** V2 vs V3.
  - **The draft → final workflow cuts Quality cost by ≈ 40%** (video alone by ≈ 49%): V4 vs V4b.
  - **Replacing Kling 3.0 Omni with Kling 3.0 non-Omni** ($0.084/s, no audio, no Elements) cuts $5.04/min from V2/V2b/V6.
- **Not included:**
  - human native-language QA (not researched; founder input);
  - music;
  - moderation-rejected generations (MiniMax and Seedream don't bill blocked outputs [VP S45][VP S18]);
  - retries beyond K;
  - storage and delivery (negligible, §8.4).

### 8.6 Revenue-side inputs and break-even (INFERENCE)

- **Gross revenue per unlock:**
  - 40 coins at $0.77-$0.99 per 100 coins (pack ladder) = **$0.31-$0.40**;
  - net = gross × (1 − store fee: 15% Apple Small Business / ≈ 15% Google under $1M / 26% Apple EU) − Stripe fixed-fee share on the web.
- **Net revenue per full-series paying viewer:** gross $13.30 (bundle) to $19.99 (pack) × (1 − 0.15 to 0.30) = **≈ $9.30-$17.00**.
- **Break-even paid completions per 90-min series** = C_series / net per completion:

| Variant | Series cost | Break-even completions |
|---|---|---|
| V5 | $726 | 43-78 |
| V1 | $1,893 | 111-203 |
| V2b | $2,103 | 124-226 |
| V6 | $2,600 | 153-279 |
| V2 | $3,723 | 219-400 |
| V4 | $6,644 | 391-714 |
| V4b | $11,120 | 654-1,194 |

- **Ad-unlock value** = `ads_per_unlock × eCPM / 1000`. Profitable when it is ≥ marginal delivery cost + cannibalized coin revenue × P(the user would have paid) [CI §8.6]. **Rewarded eCPM is UNVERIFIED** (>10× spread across countries, model knowledge). Measure it per region.
- **Premium:** monthly net = price × (1 − fee). Model content cost per subscriber as series watched per month × C_series ÷ audience. Needs pilot data.
- **Benchmarks** [CI S13]:
  - payer conversion 5.5% within 35 days;
  - revenue per install at D14 $0.83;
  - first-month revenue per payer $23.85;
  - first renewal 31.1%;
  - Android = 76% of category downloads, iOS = 58% of store revenue.

### 8.7 What COST_MODEL.md must record (so planning numbers become measured)

1. Per generation job:
   - provider, model, mode, resolution and seconds billed;
   - provider-reported usage (Seedance `usage.completion_tokens` [VP S18], Runway `estimatedCost`, Luma `credits_charged`);
   - kept or rejected → **measured K**.
2. Per localization job:
   - chars synthesized, lip-synced seconds and dubbing minutes;
   - reviewer time.
3. Per episode:
   - finished seconds and speaking-face seconds → **measured f**;
   - dialogue chars → **measured c**.
4. Price-table versioning: each pricing row carries `effectiveFrom`, `sourceUrl` and `verifiedAt` [VP §9].

---

## 9. Risks and mitigations

Existing IDs refer to `docs/RISKS.md`. "New" rows are proposals for the orchestrator to add.

| ID | Type | Risk | Evidence | Mitigation |
|---|---|---|---|---|
| R-002 | Policy | Store billing and steering rules; link-out commission may change after SCOTUS (argument 2027-01-11); the EU has a separate fee regime | [MO P1][MO P2][MO P3][MO P4][MO P7] | Native billing always available; per-storefront flags; IAP twin for every web SKU; economics don't depend on link-out |
| R-003 | Provider | Character consistency isn't guaranteed. Seedance blocks real-face references | [VP S19] | Character sheet → keyframe → image-to-video chain; Elements and asset IDs; last-frame chaining; human QC gate |
| R-004 | Provider / economics | AI cost per finished minute can exceed revenue: lip-sync across 15 languages ≈ $18/min; Quality video ≈ $100/min | §8 | Default to Economy plus draft → final; per-language lip-sync policy; stems; per-project budget with estimate → reserve → reconcile, $ approval threshold and cap [OB K5]; no auto-resubmit after acceptance |
| R-005 | Legal | Voice cloning and likeness. PVC is own-voice only. Kling requires consent for portrait rights. One OSS repo ships face-swap workflows | [AU S13][VP S32][OB L4] | Designed voices by default; signed consent artifact before any IVC or lip-sync of a real person; **no face-swap feature** |
| R-006 | Provider / quality | uz/kk/ky coverage; ky depends on one vendor (ElevenLabs) | [AU §5] | Native reviewer gate; back-transcription WER gate; ky subtitles-only fallback |
| R-007 | Legal / brand | "VYORA" is not cleared | RISKS.md | Brand in config/tokens |
| R-009 | Policy / fraud | Web rewarded ads lack a documented SSV | [MO A9] | Web = single-episode unlock only; nonce; ≥ 7 s; caps; risk scoring |
| New | Legal | **Music licence**: Eleven Music excludes film/TV except Enterprise Music | [AU S19] | Founder: Enterprise Music, licensed stock, commissioned work, or ACE-Step (Apache) |
| New | Legal / infra | **Cloudflare ToS**: the policy page names only Stream for video. Serving video from R2 via the CDN needs written confirmation | [IN S16][IN S17][IN S18][IN S19] | Ask Cloudflare before launch. Keep the Stream adapter as a fallback (≈ +$1k/mo at 1M min) |
| New | Licensing | AGPL (OpenMontage), unlicensed repos, GPL ComfyUI | [OB K6][OA A1][OB X35] | Ideas only; ComfyUI kept as a separate unmodified service; legal check on GPL server-side use |
| New | Licensing | Non-commercial or revenue-capped weights (FLUX.2-dev, Kontext dev, UltraSharp, Qwen-Image 2.1, MusicGen, Wav2Lip, InsightFace; LTX < $10M; Krea < $1M; MiniMax H3 geo) | §3.2 | Registry licence gate; primary licence URL required before a model is enabled; routing refuses |
| New | Licensing | Runway requires "Powered by Runway" attribution in our UI | [VP S4] | Use only as an emergency fallback; founder decides on brand impact |
| New | Supply chain | Agent-instruction files in vendored repos; typosquat `websockect-client`; unpinned downloads; ComfyUI has no auth | [OB K4][OB H6][OB I8][OB G14] | Never vendor repos that contain AGENTS.md or CLAUDE.md; pin SHAs and hashes plus a host allowlist; ComfyUI only on a private network |
| New | Provider | Fast churn and retirements: Sora 2, Veo previews, OpenAI `tts-1*` (2027-01-06), `whisper-1` (2027-02-26), EL `music_v1` (2027-01-31), SFX v2 (2027-03-01) | [VP S42][VP S6][AU §7] | Registry `status` and `retiresAt` fields with alerts; adapter per provider; fallbacks per profile |
| New | Provider | Unknown or ambiguous pricing: Veo unit "/1 count" and "PAYG not supported"; Kling pack prices; Luma $/credit; FLUX 3; Seedance 2.5 resource pack | [VP §12] | Read in the console after spend authorization; Economy profile doesn't depend on them |
| New | Provider | Short-lived output URLs (1 h to 2 days); ElevenLabs dubbing has no webhook; Seedance callback signature n/d | [VP §1][AU S28][VP S15] | Copy to R2 on completion; poll fallback; verify callbacks by re-fetching the task |
| New | Provider | Claude spend cap ($500/mo on Start) hard-fails until next month; ramp limits | [AU S3] | Monitor the tier; move to Build before catalog batch runs; Batches are exempt from ramp limits |
| New | Provider | Single-maintainer dependencies: comfyui-sdk (idle 8 months); media_kit (last publish 2025-12) | [OB X19][OB X8] | Pin, wrap behind our interfaces, be ready to fork |
| New | Provider / content | Veo: prompts English-only; adults only for reference shots; `us-central1`. Omni Flash: EEA/UK/CH limits. Gemini API: users 18+ | [VP S12][VP S8][VP S11] | Region-aware routing; translate prompts; no minors in reference shots |
| New | Policy | DSA addictive-design scrutiny; rewards for watch time | [CI S28][CI W6] | No watch-time rewards; limits; quiet hours; non-personalized feed option |
| New | Policy / legal | Subscription law (ROSCA, CA AB 2863); billing complaints are 23% of negative reviews | [CI W12][CI W13][CI S30] | Honest paywall (§5 #9); reminders; easy cancel; guardrail metrics |
| New | Legal | EU AI Act Art. 50 labelling (snippet); LTX disclosure duty | [CI W17][OB I7] | Visible badge plus IPTC/C2PA metadata on every AI asset |
| New | Legal | Data residency for RU/KZ/UZ users on EU hosting (UNVERIFIED (model knowledge)) | [IN §10] | Counsel review before marketing in those countries |
| New | Infra | R2 has no object versioning, which conflicts with NFR-AVAIL-02 | [IN S21] | Content-addressed immutable keys; app-level delete protection; a second copy of masters with another provider |
| New | Content / ads | Ad creatives: the ASA ruling against DramaWave | [CI S29] | Creative review; age-gated placements |
| New | Market | US short-drama IAP is declining; growth is in ad-first regions; pt-BR and id are not in the launch list | [CI S17][CI S18] | Ad-first regional mode; founder decides on languages |

---

## 10. Items that remain UNVERIFIED, and how to verify them

| # | Item | From | How to verify | Blocks |
|---|---|---|---|---|
| **A. Console spike after spend authorization** | | | | |
| A1 | Kling resource-pack USD prices and validity | [VP §12] | Read in the Kling console | Economy budget |
| A2 | Seedance 2.5 resource-pack price; callback signature | [VP S16][VP S15] | ModelArk console; capture a test callback | Quality profile |
| A3 | Veo price unit ("/1 count") and "PAYG not supported" | [VP S13][VP S12] | GCP console or Google sales | Veo fallback |
| A4 | MiniMax H3: 9:16 support, rate limits, H3 v2 callback | [VP §12] | Console test | Budget profile |
| A5 | Luma $/credit; FLUX 3 prices | [VP S36][VP S57] | Luma sales; bfl.ai calculator | n/a (not on default routes) |
| A6 | p50/p95 latency for every model | [VP §5] | Paid benchmark: 20 shots × 9:16 × 720p per model | Speed routing |
| A7 | Whether any video API returns separate dialogue / M&E stems | This report §2.2 | Test Seedance and Kling outputs | Choice between V1/V3 and V2 |
| A8 | Ad Manager **web SSV** callback format and user binding | [MO A9] | Capture a real callback in a test network | Web ad coins |
| A9 | Real rewarded eCPM per region | [CI §8.6] | AdMob reports after a soft launch | Ad caps, ad-first economics |
| A10 | ElevenLabs concurrency mapping by plan | [AU §2.6] | Plan page or console | Dubbing throughput |
| **B. Engineering spike (no spend)** | | | | |
| B1 | Flutter `in_app_purchase` mapping `applicationUserName` → SK2 `appAccountToken` / Play `obfuscatedAccountId` | [MO §10] | Sandbox purchase test | Billing identity |
| B2 | Apple Get All Subscription Statuses path; JWT claims; Google `voidedSource`/`voidedReason` enums | [MO §10] | Sandbox plus the official library | Reconciliation |
| B3 | Play weekly base-plan availability | [MO G9] | Play Console test product | Weekly SKU |
| B4 | Player test matrix: 3-language episode (incl. ar subtitles) on hls.js/Chrome, Safari iOS, `video_player` Android/iOS; single-segment WebVTT with `X-TIMESTAMP-MAP`; Safari `audioTracks`; AVPlayer and ExoPlayer language selection | [IN §6][IN §5.7] | Device lab (iOS via macOS CI or TestFlight) | PLAY-006 |
| B5 | ffprobe field names, thumbnail/sprite syntax, `astats` keys, `mediastreamvalidator` on CI | [IN §5] | Run on dev FFmpeg (already installed) | QC gates |
| B6 | Cloudflare Stream multi-audio `LANGUAGE` attribute in manifests (only if Stream is ever chosen) | [IN S10][IN S11] | Half-day spike | Stream fallback |
| B7 | uz script (Latin vs Cyrillic) expected by each TTS; Kazakh script policy | [AU §5.3] | Pronunciation test set with native reviewers | uz/kk launch |
| **C. Vendor written confirmation** | | | | |
| C1 | Cloudflare: video from R2 via the CDN permitted on our plan | [IN S16-S19] | Ticket or sales email | Delivery architecture |
| C2 | ElevenLabs: does Eleven Music's film/TV exclusion cover short-drama streaming? | [AU S19] | Legal contact or Enterprise Music quote | Music |
| C3 | sync.so: commercial rights and likeness terms | [AU S34] | Read the ToS; written answer | Lip-sync launch |
| C4 | Runway: webhooks, output TTL, API output ownership | [VP §12] | Runway support | Fallback |
| C5 | Stripe Managed Payments fee stacking; dispute fee | [MO S8] | Stripe pricing support | Web margin |
| **D. Legal counsel** | | | | |
| D1 | Commercial and IP terms of BytePlus, MiniMax (incl. H3 geo restriction for the API), Luma, BFL, Runway | [VP §12][OA E6] | Counsel review of ToS | Production use |
| D2 | GPL-3.0 obligations when running ComfyUI server-side without distribution | [OA §8] | Counsel | Self-host option |
| D3 | LTX-2 licence (seen only via search excerpts); MiniMax H3 primary licence; Krea 2 pricing; the [OB I7] licensing table (not re-verified) | [OA L1-L3][OB I7] | Open the primary licence texts | Self-host models |
| D4 | MuseTalk: HDTF commercial use; each dependency's licence | [OB X27] | Counsel plus the dataset owner | Self-host lip-sync |
| D5 | EU AI Act Art. 50 timing; CPC virtual-currency guidance; ROSCA / AB 2863 specifics | [CI W17][CI W11][CI W12][CI W13] | Read primary texts | Paywall and labels |
| D6 | Data-localization laws for RU/KZ/UZ | [IN §10] | Local counsel | Markets |
| D7 | Play acceptance of hybrid apps honouring web purchases; Play Sec. 5 for web-spent Play coins | [MO P8][MO P7] | Google policy support | Cross-platform wallet |
| **E. Desk re-check of primary sources** | | | | |
| E1 | Apple standard 30% / 15% rates; Apple's proposed link-out rate | [MO P12][MO P6] | Apple developer pages; court docket | Fee model |
| E2 | Google US external-content-links deadline (2027-02-01, snippet) | [MO P10] | Open the Play help page | US link-out |
| E3 | DeepL API kk/uz support (conflicting) | [AU S45] | `GET /v3/languages` | Translation cross-check |
| E4 | HeyGen and Rask pricing and language claims | [AU S48][AU S49] | Docs pages | Alternative dubbing |
| E5 | Competitor prices seen only in snippets (ReelShort $9.99 → 1,150 coins and $5.99 weekly; DramaWave $199.99 yearly; Netflix and YouTube prices) | [CI W1][CI W2][CI W22][CI W23] | Store listings per storefront | Price anchoring |
| E6 | Hetzner backup and load-balancer prices; FX rate; Neon-to-Hetzner latency | [IN §8] | Pricing pages; ping test | HA step |
| E7 | Central Asia store-billing availability and local payment methods (uz/kk/ky) | [CI §8.9, §9 question 9] | Payments research (not done) | Central Asia launch |
| **F. Not covered by these research inputs** | | | | |
| F1 | Repos in `FOUNDER_BRIEF_2_VIDEO_TOOLS.md` (MakeMyClip/editor, AutoShorts, CapRocket, FFMontage, video-use, video-editing, vikado, ai-video-production-editor) | Brief 2 | Separate OSS audit (same method as OA/OB) | Video-tools workstream |
| F2 | Server GPU $/h (`g`) for the self-host variant V7 | §8.1 | GPU host pricing research | V7 |
| F3 | Human native-reviewer cost per language-minute | §8.5 | Founder / vendor quotes | Localization budget |

---

## Appendix A. Source index (tags used in this report; all accessed 2026-12-16 by the research agents unless the research file says otherwise)

**CI: competitors.md**
- S1 https://apps.apple.com/us/app/reelshort-short-movie-tv/id1636235979
- S4 https://apps.apple.com/us/app/id6445905219
- S6 https://apps.apple.com/us/app/id6448176203
- S13 https://www.revenuecat.com/blog/growth/short-drama-mobile-acquisition-monetization
- S14 https://gasptv.com/vertical-dramas/
- S15 https://gasptv.com/prices/
- S16 https://geekvibesnation.com/cost-to-finish-short-drama/
- S17 https://sensortower.com/blog/state-of-short-drama-apps-2026-report
- S18 https://ppc.land/ads-drive-68-of-us-short-drama-app-downloads-sensor-tower-finds/
- S19 https://technode.com/2026/10/23/bytedances-pinedrama-targets-overseas-growth-with-an-ecosystem-behind-its-free-model/
- S20 https://technode.com/2026/10/20/china-ai-microdrama-boom-global-mobile-viewing/
- S24 https://developer.apple.com/app-store/review/guidelines/
- S25 https://support.google.com/googleplay/android-developer/answer/9900533?hl=en
- S28 https://digital-strategy.ec.europa.eu/en/news/commission-preliminarily-finds-tiktoks-addictive-design-breach-digital-services-act
- S29 https://www.asa.org.uk/rulings/skywork-ai-pte-a25-1319425-skywork-ai-pte.html
- S30 (low-rel) https://unstar.app/blog/reelshort-dramabox-shortmax-goodshort-flextv-short-drama-apps-ranked-2026
- W1 (UNVERIFIED snippet) https://www.cbsnews.com/amp/news/netflix-price-increase-2026-subscription-fees
- W2 (UNVERIFIED snippet) https://9to5google.com/2026/04/10/youtube-premium-us-price-hike/
- W3 (UNVERIFIED snippet) https://techcrunch.com/2025/10/22/youtube-adds-at-timer-for-you-to-stop-scrolling-shorts
- W6 (UNVERIFIED snippet) https://digital-strategy.ec.europa.eu/en/news/tiktok-commits-permanently-withdraw-tiktok-lite-rewards-programme-eu-comply-digital-services-act
- W11 (UNVERIFIED snippet) https://commission.europa.eu/news-and-media/news/european-commission-hosts-stakeholders-talks-application-cpc-networks-key-principles-games-virtual-2025-06-03_en
- W12 (UNVERIFIED snippet) https://gibsondunn.com/ftc-restarts-negative-option-rulemaking-after-eighth-circuit-vacatur-enforcement-under-rosca-continues/
- W13 (UNVERIFIED snippet) https://fenwick.com/insights/publications/california-tightens-requirements-for-automatically-renewing-subscriptions
- W17 (UNVERIFIED snippet) https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force
- W20 (UNVERIFIED snippet, low-rel) https://www.qwe.edu.pl/tutorial/shortmax-guide-coin-trap/
- W22 (UNVERIFIED snippet) https://apps.apple.com/app/6670430706
- W23 (UNVERIFIED, 404 when opened) https://lootbar.gg/blog/en/reelshort-subscription-price-explained.html
- W27 (UNVERIFIED snippet) https://www.sikayetvar.com/en/flextv-us

**OA: oss-repos-a.md**
- A1 https://api.github.com/repos/apivideo/tiktok_clone
- A6 https://raw.githubusercontent.com/apivideo/tiktok_clone/main/src/pages/api/videos/index.ts
- A8 https://raw.githubusercontent.com/apivideo/tiktok_clone/main/src/components/upload/index.tsx
- B5 https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/LICENSE
- B6 https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/lib/features/video_feed/presentation/view/video_feed_view.dart
- B7 https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/lib/features/video_feed/presentation/bloc/video_feed_cubit.dart
- C5 https://api.github.com/repos/Dangtruong-DUT/Tiktok-Clone/license
- C8 https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/backend/composer.json
- C12 https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/backend/config/video.php
- C15 https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/ai/data/raw/vihsd/README.md
- D5 https://raw.githubusercontent.com/benjiyaya/Calliope/main/LICENSE
- D10 https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/main.py
- D14 https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/comfyui/roles.py
- D17 https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/export/runner.py
- E5 https://raw.githubusercontent.com/wexloops/openfield/main/LICENSE
- E6 (secondary source for model licences) https://raw.githubusercontent.com/wexloops/openfield/main/THIRD_PARTY_NOTICES.md
- E12 https://raw.githubusercontent.com/wexloops/openfield/main/server/judge.ts
- F6 https://raw.githubusercontent.com/afj176/open-cinema-studio/master/README.md
- F8 https://raw.githubusercontent.com/afj176/open-cinema-studio/master/app/server.py
- F9 https://raw.githubusercontent.com/afj176/open-cinema-studio/master/app/studio.py
- L1 (search excerpts only) https://huggingface.co/Lightricks/LTX-2.3/blob/main/LICENSE
- L2 (search excerpts only) https://ltx.io/model/license
- L3 (search excerpts only) https://scancode-licensedb.aboutcode.org/ltx-2-cla-2026.html

**OB: oss-repos-b.md**
- G5 https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/README.md
- G10 https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/pipeline/comfy_client.py
- G11 https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/pipeline/ffmpeg_tools.py
- G13 https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/pipeline/otio_export.py
- G14 https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/config/remote.example.json
- H5 https://raw.githubusercontent.com/BitraAI/ai-film-director/main/README.md
- H6 https://raw.githubusercontent.com/BitraAI/ai-film-director/main/requirements.txt
- H8 https://raw.githubusercontent.com/BitraAI/ai-film-director/main/opencode.json
- I5 https://raw.githubusercontent.com/pjazdzyk/sns-comfy-ui-workflows/main/README.md
- I7 (third-party summary, not re-verified) https://raw.githubusercontent.com/pjazdzyk/sns-comfy-ui-workflows/main/LICENSING.md
- I8 https://raw.githubusercontent.com/pjazdzyk/sns-comfy-ui-workflows/main/scripts/download_models.py
- J1 https://api.github.com/repos/ALE986/openmontage
- J2 https://api.github.com/repos/OpenMontageInc/OpenMontage/compare/OpenMontageInc:main...ALE986:main
- K4 https://api.github.com/repos/OpenMontageInc/OpenMontage/git/trees/main?recursive=1
- K5 https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/README.md
- K6 https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/LICENSE
- K9 https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/pipeline_defs/localization-dub.yaml
- K11 https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/tests/test_network_guard.py
- K12 https://www.remotion.dev/license
- L4 https://api.github.com/repos/melayyoub/openvideo-studio/git/trees/main?recursive=1
- L8 https://raw.githubusercontent.com/melayyoub/openvideo-studio/main/docs/model-provenance.md
- L9 https://raw.githubusercontent.com/melayyoub/openvideo-studio/main/config/nodes.json
- X1 https://registry.npmjs.org/hls.js
- X3 https://raw.githubusercontent.com/video-dev/hls.js/master/LICENSE
- X6 https://pub.dev/api/packages/video_player/score
- X8 https://pub.dev/api/packages/media_kit
- X11 https://raw.githubusercontent.com/mpv-player/mpv/master/Copyright
- X13 https://github.com/shaka-project/shaka-packager
- X14 https://raw.githubusercontent.com/shaka-project/shaka-packager/main/LICENSE
- X17 https://raw.githubusercontent.com/tctien342/comfyui-sdk/main/README.md
- X19 https://github.com/tctien342/comfyui-sdk/commits.atom
- X20 https://github.com/gsantiago/subtitle.js
- X22 https://github.com/bytedance/LatentSync
- X24 https://huggingface.co/api/models/ByteDance/LatentSync-1.6
- X26 https://raw.githubusercontent.com/deepinsight/insightface/master/README.md
- X27 https://github.com/TMElyralab/MuseTalk
- X30 https://github.com/fluent-ffmpeg/node-fluent-ffmpeg
- X33 https://pub.dev/api/packages/better_player_plus
- X35 https://raw.githubusercontent.com/Comfy-Org/ComfyUI/master/LICENSE

**VP: video-providers.md**
- S1 https://docs.dev.runwayml.com/api/
- S2 https://docs.dev.runwayml.com/guides/pricing/
- S3 https://docs.dev.runwayml.com/usage/tiers/
- S4 https://docs.dev.runwayml.com/usage/attribution
- S5 https://aistudio.google.com/docs/video
- S6 https://aistudio.google.com/docs/veo.md
- S8 https://aistudio.google.com/docs/omni.md
- S9 https://aistudio.google.com/docs/pricing
- S10 https://aistudio.google.com/docs/rate-limits.md
- S11 https://aistudio.google.com/docs/terms
- S12 https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/veo/3-1-generate
- S13 https://cloud.google.com/vertex-ai/generative-ai/pricing
- S15 https://docs.byteplus.com/docs/en/modelark/create-video-generation-task-api.md
- S16 https://docs.byteplus.com/docs/en/modelark/seedance-2-5.md
- S17 https://docs.byteplus.com/docs/en/modelark/seedance-2-0.md
- S18 https://docs.byteplus.com/docs/en/modelark/model-pricing.md
- S19 https://docs.byteplus.com/docs/en/modelark/seedance-portrait-asset-guide.md
- S24 https://kling.ai/document-api/guides/get-started/quick-start.md
- S25 https://kling.ai/document-api/pricing/base/video.md
- S26 https://kling.ai/document-api/pricing/base/image.md
- S27 https://kling.ai/document-api/api/video/3-0-omni/video-omni.md
- S28 https://kling.ai/document-api/api/video/4-0/video-omni.md
- S30 https://kling.ai/document-api/api/get-started/callbacks.md
- S31 https://kling.ai/document-api/api/video/lip-sync.md
- S32 https://kling.ai/document-api/guides/protocols/paid-service.md
- S35 https://docs.agents.lumalabs.ai/guides/videos/generation
- S36 https://docs.agents.lumalabs.ai/guides/pricing/index.md
- S42 https://developers.openai.com/api/docs/guides/video-generation
- S43 https://developers.openai.com/api/docs/guides/image-generation
- S45 https://platform.minimax.io/docs/guides/pricing-paygo.md
- S51 https://docs.comfy.org/development/cloud/overview.md
- S56 https://docs.bfl.ml/flux_3/flux3_overview.md
- S57 https://docs.bfl.ml/quick_start/pricing.md
- S59 https://ideogram.ai/features/api-pricing

**AU: audio-lipsync-llm.md**
- S1 https://platform.claude.com/docs/en/about-claude/models/overview.md
- S2 https://platform.claude.com/docs/en/about-claude/pricing.md
- S3 https://platform.claude.com/docs/en/api/rate-limits.md
- S4 https://platform.claude.com/docs/en/build-with-claude/structured-outputs.md
- S6 https://platform.claude.com/docs/en/build-with-claude/batch-processing.md
- S7 https://platform.claude.com/docs/en/build-with-claude/multilingual-support.md
- S9 https://elevenlabs.io/docs/models
- S12 https://elevenlabs.io/docs/capabilities/speech-to-text
- S12b https://elevenlabs.io/docs/product-guides/voices/voice-cloning/instant-voice-cloning
- S13 https://elevenlabs.io/docs/product-guides/voices/voice-cloning/professional-voice-cloning
- S14 https://elevenlabs.io/docs/capabilities/dubbing
- S15 https://elevenlabs.io/docs/eleven-api/guides/cookbooks/dubbing
- S16 https://elevenlabs.io/pricing/api
- S17 https://elevenlabs.io/docs/capabilities/sound-effects
- S19 https://elevenlabs.io/music-terms
- S20 https://sync.so/docs/models/lipsync
- S21 https://sync.so/pricing
- S22 https://sync.so/docs/api-reference/api/generate-api/create.md
- S23 https://sync.so/docs/api-reference/guides/webhooks
- S24 https://docs.cloud.google.com/translate/docs/languages
- S27 (via search summary) https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform
- S28 https://elevenlabs.io/docs/eleven-api/resources/webhooks.md
- S29 https://platform.claude.com/docs/en/models/opus-5-5/migration-guide
- S30 https://elevenlabs.io/docs/capabilities/forced-alignment
- S34 (search result only, UNVERIFIED) https://support.sync.so/articles/2618163041-commercial-usage-rights-across-sync-so-subscription-plans
- S35 https://developers.openai.com/api/docs/guides/text-to-speech
- S36 https://developers.openai.com/api/docs/guides/speech-to-text
- S38 https://cloud.google.com/text-to-speech/pricing
- S39 https://docs.cloud.google.com/text-to-speech/docs/chirp3-hd
- S42 https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages
- S43 https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=tts
- S44 https://developers.deepgram.com/docs/models-languages-overview
- S45 https://www.deepl.com/en/pro-service-specifications
- S47 https://aistudio.yandex.ru/docs/en/speechkit/tts/voices
- S48 (UNVERIFIED) https://developers.heygen.com
- S49 (search result only) https://docs.api.rask.ai/api-reference/lipsync/run_lipsync
- S50 https://raw.githubusercontent.com/Rudrabha/Wav2Lip/master/README.md

**MO: monetization.md**
- A1 https://developers.google.com/admob/android/ssv
- A5 https://developers.google.com/admob/flutter/rewarded-interstitial
- A9 https://support.google.com/admanager/answer/9116812
- A10 https://support.google.com/admanager/answer/7386053
- A12 https://support.google.com/admob/answer/7313578
- A13 https://support.google.com/admob/answer/6244508
- A16 https://gstatic.com/admob/reward/verifier-keys.json
- G1 https://developer.android.com/google/play/billing/deprecation-faq
- G3 https://developer.android.com/google/play/billing/integrate
- G4 https://developer.android.com/google/play/billing/rtdn-reference
- G9 https://developer.android.com/google/play/billing/subscriptions
- G13 https://pub.dev/packages/in_app_purchase
- G14 https://pub.dev/packages/in_app_purchase_android/changelog
- AP9 https://github.com/apple/app-store-server-library-node
- AP13 https://developer.apple.com/documentation/appstoreserverapi/send-consumption-information
- AP19 https://developer.apple.com/help/app-store-connect/manage-subscriptions/enable-billing-grace-period-for-auto-renewable-subscriptions/
- P1 https://developer.apple.com/app-store/review/guidelines/
- P2 https://developer.apple.com/support/dma-and-apps-in-the-eu/
- P3 https://www.ashurstperkinscoie.com/en/insights/epic-v-apple-the-ninth-circuit-weighs-in/
- P4 https://www.supremecourt.gov/docket/docketfiles/html/public/25-1311.html
- P6 (UNVERIFIED snippet) https://www.macobserver.com/news/apple-epic-link-out-commission-proposal-15-percent/
- P7 https://support.google.com/googleplay/android-developer/answer/9858738
- P8 https://support.google.com/googleplay/android-developer/answer/10281818
- P9 https://support.google.com/googleplay/android-developer/answer/16497028
- P10 (UNVERIFIED snippet) https://support.google.com/googleplay/android-developer/answer/16470497
- P11 https://android-developers.googleblog.com/2026/06/play-expanded-billing.html
- P12 https://developer.apple.com/app-store/small-business-program/
- R1 https://www.revenuecat.com/pricing/
- S4 https://stripe.com/tax/pricing
- S8 https://stripe.com/pricing
- S9 https://docs.stripe.com/payments/managed-payments

**IN: infrastructure.md**
- S1 https://developers.cloudflare.com/stream/pricing/
- S10 https://developers.cloudflare.com/stream/edit-videos/adding-additional-audio-tracks/
- S11 https://developers.cloudflare.com/api/resources/stream/subresources/audio_tracks/
- S16 https://www.cloudflare.com/service-specific-terms-developer-platform/
- S17 https://www.cloudflare.com/service-specific-terms-application-services/
- S18 https://blog.cloudflare.com/updated-tos/
- S19 https://developers.cloudflare.com/fundamentals/reference/policies-compliances/delivering-videos-with-cloudflare/
- S20 https://developers.cloudflare.com/r2/pricing/
- S21 https://developers.cloudflare.com/r2/api/s3/api/
- S25 https://developers.cloudflare.com/workers/platform/pricing/
- S38 https://ffmpeg.org/ffmpeg-formats.html
- S39 https://ffmpeg.org/ffmpeg-filters.html
- S41 https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices
- S42 https://developer.android.com/media/media3/exoplayer/hls
- S43 https://raw.githubusercontent.com/video-dev/hls.js/master/docs/API.md
- S44 https://pub.dev/packages/video_player/changelog
- S46 https://productionadvice.co.uk/td1008/
- S47 https://www.hetzner.com/cloud/
- S48 https://docs.fly.io/about/pricing
- S49 https://render.com/pricing
- S50 https://railway.com/pricing
- S51 https://neon.com/pricing
- S52 https://supabase.com/pricing
- S53 https://sentry.io/pricing/
- S55 https://grafana.com/pricing/
- S58 https://docs.bullmq.io/guide/going-to-production
