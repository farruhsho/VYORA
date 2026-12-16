# VYORA research: LLM, voice, STT, translation, music/SFX, lip-sync providers

Status: research for brief §5.3, §11.3, §11.4, §12, §13. Sources were fetched on **2026-12-16**. Source IDs like `[S1]` point to the table at the end.
Legend: ✓ = confirmed in the cited source · ✗ = not in the cited source's list · ✓ᵐ = **UNVERIFIED (model knowledge)** · ? = could not be determined from the source · **UNVERIFIED** = the source could not be opened or read fully.
Nothing in this file was tested against a live API. No keys were used and nothing was signed up for or paid for.

---

## 0. TL;DR: recommended default pipeline

| Stage (brief §12.3 / §13.1) | Default | Fallback / second source | Why |
|---|---|---|---|
| Story, Story Bible, screenplay, scene/shot JSON | **Claude Opus 5.5** (`claude-opus-5-5`), effort `high`, structured outputs, Story Bible as a cached prefix | Claude Sonnet 5.5 for bulk shot prompts; Claude Haiku 5.5 for routing and classification. Adopt only after evals pass. | 1M context, 128K output, JSON-schema-constrained output, cache reads at 0.05x [S1][S2][S4] |
| Dialogue translation and cultural adaptation | **Claude Opus 5.5 via Message Batches** (50% off), cached Bible + glossary, per-line timing budget | Google Cloud Translation (NMT or Translation LLM) as a cross-check for uz/ky/kk | Context-aware (characters, tone, line length). Claude has no published benchmark for uz/kk/ky, so human review is mandatory [S6][S7][S24] |
| Character voice creation | **ElevenLabs Voice Design** (synthetic voices, no real person) | IVC of a consenting actor. PVC only from the actor's own account, shared privately | No consent risk for designed voices. PVC is "own voice only" [S11][S13] |
| Original and localized dialogue TTS | **ElevenLabs Eleven v4** (Text to Dialogue API, multi-speaker, 100K chars) | Eleven v3 (5K-char limit). Azure for uz/kk only (2 voices each) | The only vendor found that covers all 16 launch languages, uz/kk/ky included [S9][S10] |
| Localization of our *own* productions | **Re-synthesize the dialogue stem per language** with the same character voice (TTS), then remix with the M&E stems | ElevenLabs Dubbing v2.5 | About 30x cheaper than dubbing (see §6). We own the script and the stems |
| Localization of *imported* content without stems | **ElevenLabs Dubbing v2.5** (`dubbing_v2.5`) | sync.so `dubParams` (uses ElevenLabs as the provider); HeyGen (UNVERIFIED) | Auto speaker detection (≤32), per-speaker voice cloning, keeps the background audio, supports uz/kk/ky [S14][S15] |
| Transcription, speaker ID, QC re-transcription | **ElevenLabs Scribe v3** (batch, diarization ≤32 speakers, word timestamps) | Google STT `chirp_3`; Deepgram `nova-3` | Covers all 16 languages; uz/ky are in the "Good" tier [S12] |
| Subtitle timing | Scribe word timestamps on the final TTS audio | ElevenLabs Forced Alignment (**29 languages only, no uz/kk/ky**) | [S12][S30] |
| SFX | **ElevenLabs SFX v3** (`eleven_text_to_sound_v3`) | n/a | ≤30 s per generation, seamless loops, $0.12/min [S17][S16] |
| Music | **Blocked pending a licence decision** (Eleven Music excludes film/TV/radio except on *Enterprise Music*) | Licensed stock library or commissioned music | [S18][S19] |
| Audio clean-up | ElevenLabs Voice Isolator | n/a | $0.12/min [S16] |
| Lip-sync | **sync.so `lipsync-2`** on on-screen speaking segments only. `lipsync-2-pro` or `sync-3` for hero close-ups | Self-hosted **LatentSync 1.6** or **MuseTalk 1.5** (licences checked). **Never Wav2Lip** (non-commercial) | Async API with signed webhooks and idempotency keys [S20][S21][S22][S23][S31][S32][S33] |

**Languages with weak coverage: kk, uz, ky** (ky is the weakest). Arabic also needs a dialect decision. Details in §5.

---

## 1. Anthropic Claude API (LLM: screenplay, Story Bible, translation)

### 1.1 Current models and prices (Claude API, USD per MTok) [S1][S2]
| Model | API ID | Context / max out | Input | Output | Cache write 5m / 1h | Cache read | Batch in / out | Default effort |
|---|---|---|---|---|---|---|---|---|
| Claude Fable 5.2 | `claude-fable-5-2` | 1M / 128K | $8 | $40 | $10 / $16 | $0.20 | $4 / $20 | high |
| **Claude Opus 5.5** | `claude-opus-5-5` | 1M / 128K | $4 | $20 | $5 / $8 | $0.20 (0.05x) | $2 / $10 | **medium** |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | 1M / 128K | $2 | $10 | $2.50 / $4 | $0.10 (0.05x) | $1 / $5 | high |
| Claude Haiku 5.5 | `claude-haiku-5-5` | 1M / 128K | $0.10 (≤100K-token prompt), $0.50 (>100K) | $0.50 / $2.50 | $0.125 / $0.20 | $0.01 | $0.05 / $0.25 | medium |
- Knowledge cutoff: Jun 2026 for all four. Retirement: not before Sep–Nov 2027 [S1].
- Tokenizer (Claude 4.7+): about 30% more tokens for the same text than older models [S2].
- `inference_geo: "us"` costs 1.1x. The default (global) costs 1.0x [S2].
- Fast mode on Opus 5.5 costs $8 / $40 and is not available with Batches [S2].
- No free tier. The minimum credit purchase is $5 [S2].
- The Messages Batch API allows up to 300K output tokens with the `output-300k-2026-03-24` beta header [S1].

### 1.2 Rate-limit tiers (first-party API) [S3]
| Tier | Monthly spend cap | Opus 5.5 RPM / ITPM / OTPM | Sonnet 5.5 and Haiku 5.5 | Batch RPM / queue / per batch |
|---|---|---|---|---|
| Start | **$500** | 4,000 / 2M / 400K | same as Opus 5.5 | 1,000 / 200K / 100K |
| Build | $1,000 | 10,000 / 5M / 1M | same | 2,000 / 300K / 100K |
| Scale | $200,000 | 13,000 / 10M / 2M | same | 4,000 / 500K / 100K |
| Custom | none (arranged with sales) | custom | custom | custom |
- **Cached reads do not count toward ITPM.** Only uncached input and cache writes count. Caching the Story Bible therefore also raises throughput [S3].
- New organizations can start in a lower "Evaluation" tier. Organizations are placed on tiers automatically [S3].
- **Ramp limits** return 429 with `error_code: ramp_limit_exceeded` on sharp traffic increases. Batches are exempt [S3].
- Hitting the spend cap returns 429 `enforced_spend_limit_reached` with no `retry-after`. Requests fail until the next month [S3].
- Rate-limit headers: `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}` and `retry-after` [S3].

### 1.3 Features relevant to VYORA
| Feature | Facts | VYORA use |
|---|---|---|
| Structured outputs | `output_config: {format: {type: "json_schema", schema}}`; `strict: true` on tools. Limits per request: **20 strict tools, 24 optional params, 16 union-type params**, 180 s grammar-compile timeout. Grammar cached 24h. No recursive schemas, no `oneOf`, no numeric/string-length constraints. `additionalProperties: false` is required. **Incompatible with citations and prefill.** Changing the format invalidates the prompt cache [S4] | `Scene`, `Shot`, `CharacterProfile`, `TranslationLine` schemas. Keep most fields required. Validate min/max lengths in our own code (the SDK moves these constraints into field descriptions) |
| Opus 5.5 request rules | Thinking is always on: `thinking:{type:"disabled"}` or `budget_tokens` → **400**. Forced `tool_choice` `any`/`tool` → **400** (use `auto` + strict tools or structured outputs). **Prefill → 400.** Omit `temperature`/`top_p`/`top_k`. `max_tokens` covers thinking plus text. Can return `stop_reason:"refusal"` with `stop_details`. Server-side fallback is in beta [S29] | The gateway adapter must not send these params. Handle `refusal` explicitly (relevant for dark drama themes) |
| Prompt caching | Min cacheable prefix 512 tokens (Opus/Sonnet/Haiku 5.5). ≤4 breakpoints. TTL 5m (1.25x write) or 1h (2x write). Auto-caching via top-level `cache_control`. Caches are isolated per org and workspace. Changes to tools, system, effort or `tool_choice` invalidate the cache [S5] | Prefix order: frozen system → Story Bible → episode history summary → task. Use 1h TTL for batch translation runs |
| Message Batches | ≤100,000 requests or 256 MB per batch. Most finish in under 1h; requests expire after 24h. Results kept 29 days. 50% discount. Stacks with caching. **Not ZDR-eligible** [S6][S2] | Translate all 15 target languages × N episodes overnight |
| Multilingual | Global-MMLU relative to English (Opus 5.5): es 99.3, it 99.2, fr 99.3, de 99.1, ar 99.3, zh 99.3, ko 99.1, ja 99.2, hi 99.2. **ru, tr, uz, kk, ky are not in the published table** [S7] | Treat ru/tr as low risk ✓ᵐ. Treat **uz/kk/ky as unbenchmarked** and require native-reviewer QA |

### 1.4 LLM recommendations
- Default to `claude-opus-5-5` with explicit `effort` (the default is only `medium`). Use `high` for screenplay and Bible work, and `medium`/`low` for mechanical transforms. Re-tune per route with evals [S29].
- Stream any long-output request (screenplays up to 128K tokens).
- Store the Story Bible as structured JSON in the DB. Render it deterministically (sorted keys, no timestamps) so the cached prefix stays byte-stable [S5].
- Translation prompt contract: source line, speaker profile (age, register, relationships), glossary, `max_syllables`/`max_chars` derived from the original line duration (for isochrony and lip-sync), and output `{line_id, text, alt_shorter, notes}`.

---

## 2. ElevenLabs (TTS, voices, dubbing, STT, SFX, music)

### 2.1 TTS models [S9]
| Model ID | Languages | Char limit / request | Latency | Notes |
|---|---|---|---|---|
| `eleven_v4` | 90+ (**includes uz, kk, ky**) | **100,000** | n/a | Highest quality. Multi-speaker dialogue. Long-form speaker preservation. "Available via the Text to Dialogue API" |
| `eleven_v4_turbo` | 90+ (same list) | not stated | ~100 ms | Audio tags; real-time |
| `eleven_v3` | 70+ (**includes uz, kk, ky**) | 5,000 | n/a | Dramatic delivery, multi-speaker |
| `eleven_v3_conversational` | 70+ (includes uz, kk, ky) | not stated | ~165 ms | Audio tags |
| `eleven_multilingual_v2` | 29 (**no uz/kk/ky**) | 10,000 | n/a | Most stable on long-form |
| `eleven_flash_v2_5` | 32 (**no uz/kk/ky**) | 40,000 | ~100 ms | 50% cheaper per character |
| `eleven_ttv_v3` / Voice Design | v3 language list | n/a | n/a | 3 previews from a 20–1,000-char prompt. v4 is recommended for design [S11] |
| `eleven_voice_changer_v2` | multilingual | n/a | n/a | Speech-to-speech; keeps timing and emotion. Could let a director "perform" lines [S9] |
- Output formats: MP3 22.05–44.1 kHz, PCM 16–44.1 kHz, Opus 48 kHz, μ-law/A-law. Higher-quality formats need a paid tier. Output is non-deterministic; `seed` helps but does not guarantee identical output. `previous_text`/next-text parameters keep prosody continuous across chunks [S26].

### 2.2 Voice cloning and consent (brief §11.3: "voice cloning with appropriate consent")
| Type | Input | Plans | Consent and verification |
|---|---|---|---|
| Instant Voice Cloning (IVC) | 1–2 min recommended (≥10 s total, ≥5 s per file, avoid >3 min) | "most plans" | The user must **confirm "the right and consent to clone the voice."** No voice verification described. Not shareable in the Voice Library. Generations are traceable to the account [S12b][S11] |
| Professional Voice Cloning (PVC) | 30 min minimum, ~2–3 h recommended, spoken voice only (no singing) | Creator+ (1 slot), Scale 3, Business 10, Enterprise custom | **Voice verification by reading lines aloud. "You can only create a PVC of your own voice", even with consent.** The actor creates and verifies the PVC in their own account, then shares it privately with us. Not available for some languages (Amharic, Lao, Zulu, …) [S13] |
| Voice Design | Text prompt | all | No real person involved, so no consent needed [S11] |
| Voice Library voices | Community voices | not via API on the free tier | Commercial terms per voice: **UNVERIFIED** (the page did not cover them) [S11] |
- **Policy implication:** default every AI character to a *designed* voice. For real actors, store a signed consent artifact (scope: cloning, 16-language translation, episodes, term, revocation) in `CharacterReferences` and `CopyrightRecords` before any IVC is created. The PVC flow happens in the actor's own account.

### 2.3 Dubbing API [S14][S15][S25]
- Current API: **dubbing projects** (`dubbing.project.create`, then `project.language.create` per target). `model_id` is `dubbing_v2.5` (also dubs sung vocals), `dubbing_v2`, or `dubbing_v1` (legacy). The model is fixed per project. Poll until project `ready` and language `completed`. Output `outputs.lossless_audio` is a signed FLAC URL that expires after about 1 h. **No dubbing webhook is documented**, so poll [S15][S28].
- The legacy `POST /v1/dubbing` is deprecated. It had `num_speakers` (0 = auto), `disable_voice_cloning` (use library voices instead), `drop_background_audio`, `watermark`, `target_accent` (experimental) and CSV manual mode [S25].
- **Voice preservation: yes.** Each speaker's voice is cloned automatically. Up to **32 speakers** are detected, including overlapping speech. Original background audio is retained (v2.5 accepts a full mix, no stems needed) [S14].
- Languages (v2/v2.5): ~95 codes, **including uz, kk, ky**, plus hi, zh/cmn, ar, tr, ja, ko, ru, it, de, es, fr, en. Dialect tags: `en-GB`, `en-US`, `ar-EG`, `zh-TW`, `es-ES`, `es-MX`, `fr-FR`, … [S14].
- Limits: API source up to **3 GB** (no duration limit stated); app 1 GB / 180 min. Output video is usually 1080p, so treat video output as a preview and **remux the dubbed audio onto our master**. Audio is at most stereo (5.1 is not preserved). Concurrency is **3 jobs** on self-serve plans and 10 on Enterprise (`too_many_concurrent_requests`). Paid-tier output has no watermark. Lip-sync is **not** part of ElevenLabs dubbing [S14].

### 2.4 Speech-to-Text (Scribe) [S12]
- `scribe_v3` (batch): diarization ≤32 speakers, word-level timestamps, `audio_event` tags, ≤1,000 keyterms, entity detection. `scribe_v3_live` (realtime): ≤10,000-term keyterm library. Inputs ≤**5 GB**, ≤**15 h**. Files over 8 min are chunked. Async results go to a webhook configured in settings.
- Accuracy tiers (Scribe v2 WER): **Excellent ≤5%**: en, it, de, es, fr, tr, ru, ja. **High 5–10%**: kk, hi, cmn (Mandarin). **Good 10–20%**: ar, ko, **uz, ky**.
- Forced Alignment covers only the 29 Multilingual v2 languages (**no uz/kk/ky**). Limits: ≤3 GB, ≤10 h, ≤675K chars. Priced like STT [S30].

### 2.5 SFX and Music
| Product | Facts | Licence |
|---|---|---|
| SFX v3 `eleven_text_to_sound_v3` | 0.1–30 s per generation; seamless looping; MP3, or WAV 48 kHz for non-looping effects; "prompt influence" setting. `eleven_text_to_sound_v2` is deprecated and will be removed **2027-03-01** [S17] | Paid plans: commercial use. Free: no commercial use [S27] |
| Music `music_v2_5` | 3 s–5 min. Vocals (multilingual) or instrumental. Composition plans, section inpainting, ~30 s audio reference (copyright-screened), finetunes. MP3 or WAV. API for paid subscribers. `music_v1` will be removed **2027-01-31** [S18] | **Every plan except "Enterprise Music" excludes "film, TV, radio, and Studio Games".** Scale requires <10 employees and Business <50. Free requires attribution and allows no downloads [S19] |
- **Music is a blocker.** A vertical short-drama streaming service plausibly counts as "film/TV". This needs ElevenLabs legal confirmation or an Enterprise Music contract (see Open questions).

### 2.6 Pricing (API list prices, USD) [S16]
| Item | Price |
|---|---|
| TTS per 1K chars | v4 $0.08 · v4 Turbo $0.04 · v3 $0.08 · v3 Conversational $0.04 · Multilingual v2 $0.08 · Flash/Turbo $0.04 |
| Scribe batch / realtime | $0.20/h / $0.22/h (+$0.05/h keyterms, +$0.066/h transcript editing) |
| Dubbing v2.5 / v2 | **$2.20/min** (v1: $0.33/min watermarked, $0.50/min clean) |
| Music | $0.15/min (+$1.50 per finetune) |
| SFX / Voice Changer / Voice Isolator | $0.12/min each |
| Plans (monthly) | Free $0 · Starter $6 · Creator $22 · Pro $99 (1.238M v4 chars) · Scale $299 (3.738M) · Business $990 (12.375M) · Enterprise custom (SSO, SLA, DPA, MSA) |
| Concurrency | 4 / 6 / 10 / 20 / 30 / 40 by plan (mapping by row order: verify) |
- Commercial use: output generated during a paid subscription can be used commercially. Free-plan output cannot [S27].

### 2.7 Webhooks [S28]
- Header `ElevenLabs-Signature` with an HMAC over the shared secret. Validate both the hash and the timestamp. SDK helpers: `constructEvent` / `construct_event`.
- Retries are **off by default**. When enabled: up to 5 retries (immediate, 30 s, 2 m, 8 m, 30 m). Retried on 5xx, 429, 408 and timeouts.
- The webhook is auto-disabled after 10+ consecutive failures.
- Documented events: `post_call_*`, `voice_removal_notice*`, `voice_removed`, `flows_*`. STT async delivery is described on the STT page [S12]. **Dubbing has no webhook**, so use polling.
- `voice_removal_notice` matters if we use shared Voice Library voices: the voice can disappear, so the gateway must pin character voices to voices we own.

---

## 3. sync.so (Sync Labs): lip-sync API [S20][S21][S22][S23]
| Model | Face resolution | Options | $/s Hobbyist–Creator | Growth | Scale |
|---|---|---|---|---|---|
| `lipsync-1.9.0-beta` (legacy) | n/a | n/a | $0.025 | $0.02375 | $0.02 |
| **`lipsync-2`** | 512×512 | temperature (0–1), occlusion detection, active speaker detection | $0.05 | $0.0475 | $0.04 |
| `lipsync-2-pro` | 512×512 | + `reasoning_enabled` | $0.08325 | $0.07925 | $0.06675 |
| `sync-3` | **4K native**; image input allowed | automatic expressiveness and occlusion handling | $0.13325 | $0.12675 | $0.10675 |
| `react-1` | n/a | `model_mode` lips / face / head | $0.16675 | $0.15825 | $0.13325 |
- Plans: Hobbyist $5 (≤1 min per generation, 3 concurrent) · Creator $19 (5 min, 10) · Growth $49 (10 min, 20, −5%) · Scale $249 (30 min, 50, −20%) · Enterprise (contact sales). Usage is billed per frame at 25 fps [S21][S20].
- API: `POST https://api.sync.so/v2/generate` (`x-api-key`).
  - `input[]` takes up to 102 video/audio/image/**text** items. Text input does TTS through the ElevenLabs provider (`voiceId`, `script`).
  - `segments[]` (≤100) lip-syncs only chosen time ranges, each with its own audio `refId`.
  - `sync_mode` sets the behaviour when audio and video lengths differ: `bounce`, `loop`, `trim`, `cut_off`, `silence`, `remap`.
  - `active_speaker_detection` modes include bounding boxes and face image.
  - `dubParams` does one-shot dubbing (ElevenLabs provider, `cloningStrength` 1–10) plus lip-sync.
  - The `Idempotency-Key` header is kept for 7 days.
  - Status values: `PENDING`, `PROCESSING`, `COMPLETED`, `NO_OP`, `FAILED`, `REJECTED` [S22].
- Webhooks: `webhookUrl` per request. Header `Sync-Signature: t=…,v1=<HMAC-SHA256 of "t." + raw body>`; the secret comes from `GET /v2/organizations/webhook/secret`. Up to 6 attempts over ~2h. 10 s timeout per attempt. Deduplicate on `Sync-Delivery-Id`. After the final failure, poll `GET /v2/generate/{id}` [S23].
- Commercial rights: a sync.so help article (search result only) says all plans include full commercial usage rights. The ToS were not opened, so this is **UNVERIFIED** [S34].
- Face and likeness consent terms: **UNVERIFIED**. Our own consent records must cover lip-syncing a real actor's likeness.

---

## 4. Alternatives

### 4.1 Hosted speech and translation services
| Provider | Product | Key facts | uz / kk / ky |
|---|---|---|---|
| OpenAI TTS [S35] | `gpt-4o-mini-tts` (13 voices; `tts-1`/`-hd` **shut down 2027-01-06**) | Voices optimized for English. MP3/Opus/AAC/FLAC/WAV/PCM. Custom voices need a consent recording. **Usage policy requires telling end users the voice is AI-generated.** Text input $0.60/MTok, audio output $12/MTok [S37] | Language list = Whisper's: kk ✓, **uz ✗, ky ✗** |
| OpenAI STT [S36] | `gpt-transcribe` (recommended, $0.0045/min). `whisper-1`, `gpt-4o-*-transcribe` and the diarize model **shut down 2027-02-26** | 25 MB file limit. Diarization only on the deprecated model. Word timestamps only on `whisper-1` | uz/ky not mentioned (?) |
| Google Cloud TTS [S38][S39][S40][S41] | Chirp 3 HD ($30/1M chars), Neural2 ($16), WaveNet/Standard ($4), Studio ($160), Instant Custom Voice ($60), Gemini-TTS (token-priced) | Chirp 3 HD: 13 of our 16 languages (ar-XA). Gemini-TTS: GA in 24 languages | **uz ✗ kk ✗ ky ✗** (in neither Chirp 3 HD nor Gemini-TTS) |
| Google Cloud STT [S42] | `chirp_3` (eu/us), `chirp_2` | uz-UZ, kk-KZ, ky-KG on chirp_3/chirp_2, **without diarization** (ru, tr and ar also lack diarization on chirp_3) | ✓ ✓ ✓ (no diarization) |
| Google Cloud Translation [S24] | NMT + Translation LLM (Adaptive) | NMT covers all 16. Translation LLM covers everything **except kk** | ✓ ✓(NMT only) ✓ |
| Azure Speech TTS [S43] | Neural voices, DragonHD, MAI-Voice | uz-UZ: Madina (F), Sardor (M). kk-KZ: Aigul (F), Daulet (M). Standard tier only, no phonemes/lexicon/**visemes**. Personal voice: not for kk/ky | uz ✓ kk ✓ **ky ✗** |
| Azure Speech STT [S43] | Real-time and fast transcription, custom speech | uz-UZ and kk-KZ listed. ky-KG absent | uz ✓ kk ✓ ky ✗ |
| Deepgram [S44] | `nova-3` | All 16 languages. uz/kk/ky are in the **monolingual** model only (no code-switching). Pricing not fetched | ✓ ✓ ✓ |
| DeepL API [S45][S46] | Text translation | Pro Service Spec: API target list (36 languages) **does not include HI, UZ, KK, KY**. Translator Pro (the UI product) does. A search snippet said the next-gen model added kk/uz, so this is **conflicting**: confirm with `GET /v3/languages` | ✗ ✗ ✗ (API) |
| Yandex SpeechKit TTS [S47] | v3 + Realtime | kk: amira, madi, saule, zhanar. uz: nigora, zamira, yulduz (all female). Also ru, en, de, he | uz ✓ kk ✓ **ky ✗** |
| HeyGen video translation [S48] | Speed / precision / audio-only modes | **UNVERIFIED**: the API reference URL returned 404. A search snippet showed ~$0.0333/s speed, $0.0667/s precision, $0.0167/s audio-only. Language-count claims conflict (30+, 40+, 175+) | ? |
| Rask AI [S49] | Projects API, lip-sync `PUT /v2/projects/{id}/lipsync` | **UNVERIFIED**: docs returned only fragments. "90+ languages" is a partner claim. Pricing shares minutes with the web app | ? |

### 4.2 Open-source lip-sync (self-hosted; we would not clone or run them now)
| Project | Code licence | Weights licence | Commercial use? | Specs | Caveats |
|---|---|---|---|---|---|
| **LatentSync 1.6** (ByteDance) [S31][S33] | Apache-2.0 | **OpenRAIL++** (HF `ByteDance/LatentSync-1.6`) | Yes, subject to OpenRAIL use restrictions | 512×512 training; **≥18 GB VRAM** (1.5: 8 GB). Whisper-tiny audio encoder (Apache-2.0) | Audit the attached use-restriction clauses. Demo footage comes from contracted models |
| **MuseTalk 1.5** (Tencent Music Lyra Lab) [S32][S33] | MIT | MIT (HF) | Yes per README, "any purpose, even commercially" | 256×256 face region; 30 fps+ on V100 | Trained on **HDTF + a private dataset**: the README tells users to contact the HDTF owner about commercial use. Dependencies (sd-vae-ft-mse MIT, whisper-tiny Apache-2.0, DWPose, S3FD, face-parsing) need a licence audit. Jitter and lost facial detail |
| **Wav2Lip** [S50] | README: "personal/research/non-commercial purposes" only | Trained on LRS2, so "any form of commercial use is strictly prohibited" | **NO** | n/a | Exclude from the gateway registry |
- Recommendation: start with hosted sync.so. Keep a `LipSyncProvider` adapter so a self-hosted LatentSync or MuseTalk worker (ComfyUI or GPU queue) can be added after a legal licence review.
- Lip-sync is audio-driven and language-agnostic. MuseTalk explicitly says it accepts various languages [S32].

---

## 5. Language coverage matrix: 16 launch languages

### 5.1 TTS and dubbing
| Lang | EL v4 / v3 [S9] | EL Multiling v2 / Flash 2.5 [S9] | EL Dubbing v2.5 [S14] | Google Chirp 3 HD [S39] | Azure TTS [S43] | OpenAI TTS [S35] | Yandex [S47] |
|---|---|---|---|---|---|---|---|
| en-GB | ✓ (accent via voice) | ✓ | ✓ `en-GB` tag | ✓ | ✓ | ✓ᵐ | ? ("English", variant not stated) |
| en-US | ✓ | ✓ | ✓ `en-US` tag | ✓ | ✓ | ✓ᵐ | ? ("English") |
| ru | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✓ |
| **uz** | ✓ | ✗ | ✓ | ✗ | ✓ (2 voices, standard) | ✗ | ✓ (3 female) |
| hi | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✗ |
| zh (Mandarin) | ✓ | ✓ | ✓ | ✓ cmn-CN | ✓ zh-CN | ✓ᵐ | ✗ |
| it | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✗ |
| de | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✓ |
| es | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✗ |
| fr | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✗ |
| ar | ✓ | ✓ | ✓ (`ar-EG` tag) | ✓ ar-XA | ✓ ar-SA/ar-EG | ✓ᵐ | ✗ |
| tr | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✗ |
| **kk** | ✓ | ✗ | ✓ | ✗ | ✓ (2 voices, standard) | ✓ (listed) | ✓ (4) |
| **ky** | ✓ | ✗ | ✓ | ✗ | **✗** | ✗ | ✗ |
| ja | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✗ |
| ko | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ᵐ | ✗ |

### 5.2 STT, alignment and translation
| Lang | EL Scribe tier [S12] | Google chirp_3 [S42] | Deepgram nova-3 [S44] | Azure STT [S43] | EL Forced Align [S30] (= Multilingual v2 list [S9]) | Claude (Global-MMLU, Opus 5.5) [S7] | Google NMT / LLM [S24] | DeepL API [S45] |
|---|---|---|---|---|---|---|---|---|
| en-GB/US | Excellent | ✓ (diarization) | ✓ | ✓ | ✓ | 100% | ✓ / ✓ᵐ | ✓ EN-GB / EN-US |
| ru | Excellent | ✓ (no diarization) | ✓ | ✓ | ✓ | not published ✓ᵐ | ✓ / ✓ | ✓ |
| **uz** | Good (10–20%) | ✓ (no diarization) | ✓ mono | ✓ | **✗** | **not published** | ✓ / ✓ | **✗** |
| hi | High | ✓ | ✓ | ✓ | ✓ | 99.2% | ✓ / ✓ | ✗ |
| zh | High (cmn) | ✓ cmn-Hans-CN | ✓ | ✓ | ✓ | 99.3% | ✓ / ✓ | ✓ (Simplified) |
| it / de / es / fr | Excellent | ✓ | ✓ | ✓ | ✓ | 99.1–99.3% | ✓ / ✓ᵐ | ✓ |
| ar | Good | ✓ (no diarization) | ✓ | ✓ | ✓ | 99.3% | ✓ / ✓ | ✓ |
| tr | Excellent | ✓ (no diarization) | ✓ | ✓ | ✓ | not published ✓ᵐ | ✓ / ✓ | ✓ |
| **kk** | High (5–10%) | ✓ (no diarization) | ✓ mono | ✓ | **✗** | **not published** | ✓ / **✗** | **✗** |
| **ky** | Good (10–20%) | ✓ (no diarization) | ✓ mono | **✗** | **✗** | **not published** | ✓ / ✓ | **✗** |
| ja | Excellent | ✓ | ✓ | ✓ | ✓ | 99.2% | ✓ / ✓ | ✓ |
| ko | Good | ✓ | ✓ | ✓ | ✓ | 99.1% | ✓ / ✓ | ✓ |

### 5.3 Weak-coverage flags
| Lang | Risk | Mitigation |
|---|---|---|
| **ky (Kyrgyz)** | **Highest.** ElevenLabs v3/v4 is the only TTS found (single-vendor risk). Scribe is only "Good". Azure, Google TTS, Yandex and DeepL API all lack it. No Claude benchmark. No forced alignment | Native reviewer for every episode. Scribe back-transcription WER gate. Back-translation check with Google NMT/LLM. Consider subtitles-only at launch if voice QA fails |
| **uz (Uzbek)** | TTS from ElevenLabs only at expressive quality (Azure and Yandex have a few standard voices). Scribe "Good". No DeepL API. No Claude benchmark. Script choice (Latin vs Cyrillic) affects TTS and subtitles: **UNVERIFIED which script each TTS expects** | Latin script default ✓ᵐ. Native reviewer. Google Translation LLM cross-check. Run a pronunciation test set before launch |
| **kk (Kazakh)** | ElevenLabs is the main expressive option. Google has NMT only (no Translation LLM). No DeepL API. Kazakhstan's Cyrillic-to-Latin transition is UNVERIFIED (model knowledge) | Same review gates. Decide the script |
| ar | Which dialect? MSA vs Egyptian (`ar-EG` dub tag) vs Gulf. Scribe "Good". RTL subtitles | Founder decision. Default MSA for drama ✓ᵐ |
| hi | No DeepL API | Claude + Google |
| en-GB vs en-US | Same TTS models; differences are accent (voice choice) and spelling/idiom localisation | Dubbing dialect tags. Separate voice per accent per character |
| zh | Mandarin Simplified assumed. Traditional (`zh-TW`) is out of scope | Confirm the market |

---

## 6. Cost sketch per 90-second episode, per target language (derived arithmetic on cited list prices; real usage will vary)
Assumptions: ~1,200 dialogue characters per language; 50% of runtime has an on-screen speaking face; 15 target languages.
| Step | Unit price | Per language | × 15 languages |
|---|---|---|---|
| Claude Opus 5.5 translation (batch, ~3K in / ~4K out incl. thinking) | $2 / $10 per MTok [S2] | ≈ $0.05 | ≈ $0.75 |
| **TTS re-synthesis**, Eleven v4 | $0.08 / 1K chars [S16] | ≈ $0.10 | **≈ $1.44** |
| *vs* ElevenLabs Dubbing v2.5 | $2.20 / min [S16] | $3.30 | ≈ $49.50 |
| Scribe QC back-transcription | $0.20 / h [S16] | ≈ $0.005 | ≈ $0.08 |
| Lip-sync, `lipsync-2` on Scale (45 s) | $0.04 / s [S21] | $1.80 | **≈ $27** |
| Lip-sync, `sync-3` on Scale (45 s) | $0.10675 / s [S21] | ≈ $4.80 | ≈ $72 |
- **Lip-sync dominates localization cost.** Pass only the speaking segments (`segments[]`) and give admins a per-language "lip-sync on/off" policy.

---

## 7. AI Gateway implications (for §11.5 model registry)
- Adapter interfaces: `LlmProvider`, `TtsProvider` (returns audio + alignment), `SttProvider`, `TranslationProvider`, `DubbingProvider`, `LipSyncProvider`, `MusicProvider`, `SfxProvider`, `VoiceCloneProvider` (requires `consentRecordId`).
- Store §5 as data (`AIModels.languages`, `capabilities.diarization`, `maxChars`, `maxDurationSec`, `pricing`), not as code. The router picks a provider per (stage, language) and records cost on `GenerationJobs`.
- Async pattern: idempotency key per job (sync.so supports `Idempotency-Key`), webhook receiver with HMAC verification (ElevenLabs `ElevenLabs-Signature`, sync.so `Sync-Signature`), and a polling fallback (ElevenLabs dubbing has no webhook). Signed output URLs expire (EL dubbing ~1h), so copy outputs to R2 immediately.
- Deprecation watch (registry `retiresAt`): OpenAI `tts-1*` 2027-01-06; `whisper-1`/`gpt-4o-*-transcribe` 2027-02-26; EL `music_v1` 2027-01-31; EL `eleven_text_to_sound_v2` 2027-03-01 [S35][S36][S18][S17].
- Claude adapter: never send `temperature`, prefill, `thinking.disabled` or forced `tool_choice` to Opus 5.5. Always set `effort`. Handle `stop_reason` values `refusal` and `max_tokens` [S29].

---

## 8. Sources (all fetched 2026-12-16 unless marked)
| ID | URL |
|---|---|
| S1 | https://platform.claude.com/docs/en/about-claude/models/overview.md |
| S2 | https://platform.claude.com/docs/en/about-claude/pricing.md |
| S3 | https://platform.claude.com/docs/en/api/rate-limits.md |
| S4 | https://platform.claude.com/docs/en/build-with-claude/structured-outputs.md |
| S5 | https://platform.claude.com/docs/en/build-with-claude/prompt-caching.md |
| S6 | https://platform.claude.com/docs/en/build-with-claude/batch-processing.md |
| S7 | https://platform.claude.com/docs/en/build-with-claude/multilingual-support.md |
| S9 | https://elevenlabs.io/docs/models |
| S11 | https://elevenlabs.io/docs/capabilities/voices |
| S12 | https://elevenlabs.io/docs/capabilities/speech-to-text |
| S12b | https://elevenlabs.io/docs/product-guides/voices/voice-cloning/instant-voice-cloning |
| S13 | https://elevenlabs.io/docs/product-guides/voices/voice-cloning/professional-voice-cloning |
| S14 | https://elevenlabs.io/docs/capabilities/dubbing |
| S15 | https://elevenlabs.io/docs/eleven-api/guides/cookbooks/dubbing |
| S16 | https://elevenlabs.io/pricing/api |
| S17 | https://elevenlabs.io/docs/capabilities/sound-effects |
| S18 | https://elevenlabs.io/docs/capabilities/music |
| S19 | https://elevenlabs.io/music-terms |
| S20 | https://sync.so/docs/models/lipsync |
| S21 | https://sync.so/pricing |
| S22 | https://sync.so/docs/api-reference/api/generate-api/create.md |
| S23 | https://sync.so/docs/api-reference/guides/webhooks |
| S24 | https://docs.cloud.google.com/translate/docs/languages |
| S25 | https://elevenlabs.io/docs/api-reference/dubbing/create (deprecated endpoint) |
| S26 | https://elevenlabs.io/docs/capabilities/text-to-speech |
| S27 | https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform (via search summary) |
| S28 | https://elevenlabs.io/docs/eleven-api/resources/webhooks.md |
| S29 | https://platform.claude.com/docs/en/models/opus-5-5/migration-guide |
| S30 | https://elevenlabs.io/docs/capabilities/forced-alignment |
| S31 | https://raw.githubusercontent.com/bytedance/LatentSync/main/LICENSE · https://raw.githubusercontent.com/bytedance/LatentSync/main/README.md |
| S32 | https://raw.githubusercontent.com/TMElyralab/MuseTalk/main/LICENSE · https://raw.githubusercontent.com/TMElyralab/MuseTalk/main/README.md |
| S33 | https://huggingface.co/api/models/ByteDance/LatentSync-1.6 · https://huggingface.co/api/models/TMElyralab/MuseTalk · https://huggingface.co/api/models/openai/whisper-tiny · https://huggingface.co/api/models/stabilityai/sd-vae-ft-mse |
| S34 | https://support.sync.so/articles/2618163041-commercial-usage-rights-across-sync-so-subscription-plans (search result only, not opened) |
| S35 | https://developers.openai.com/api/docs/guides/text-to-speech |
| S36 | https://developers.openai.com/api/docs/guides/speech-to-text |
| S37 | https://developers.openai.com/api/docs/pricing |
| S38 | https://cloud.google.com/text-to-speech/pricing |
| S39 | https://docs.cloud.google.com/text-to-speech/docs/chirp3-hd |
| S40 | https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types |
| S41 | https://docs.cloud.google.com/text-to-speech/docs/gemini-tts |
| S42 | https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages |
| S43 | https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=tts |
| S44 | https://developers.deepgram.com/docs/models-languages-overview |
| S45 | https://www.deepl.com/en/pro-service-specifications |
| S46 | https://developers.deepl.com/docs/getting-started/supported-languages (table is JS-rendered and was not readable) |
| S47 | https://aistudio.yandex.ru/docs/en/speechkit/tts/voices |
| S48 | https://developers.heygen.com (pricing not on page); https://docs.heygen.com/changelog/3-api-updates-cheaper-video-agent-starfish-tts-goes-api-and-video-translation-opens-up (search result only) |
| S49 | https://docs.api.rask.ai/api-reference/lipsync/run_lipsync (search result only) |
| S50 | https://raw.githubusercontent.com/Rudrabha/Wav2Lip/master/README.md |
Not fetched (prices or details left out on purpose): Azure Speech pricing, Deepgram pricing, Google STT pricing, ElevenLabs data-residency options. GitHub REST API returned 403, so licences were read from raw files and the HF API instead.
