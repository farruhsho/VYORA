# VYORA — Infrastructure & media delivery research

Covers brief §5.3 (Cloudflare Stream / R2), §14 (post-production pipeline), §18 (performance and infrastructure). Researched 2026-12-16.
Cross-refs: PRD NFR-PERF-01..13, NFR-AVAIL-01..04, PLAY-001/006, DECISIONS D-004 (no Redis at launch, pg-boss) and D-008 (R2 + Stream adapters).

Evidence rules: `[Sx]` = official page opened on 2026-12-16 (list at the end). **UNVERIFIED (model knowledge)** = not confirmed from a source I opened. **INFERENCE** = my calculation or judgement from cited numbers.

---

## 0. TL;DR (decisions proposed)

| # | Proposal | Main reason |
|---|---|---|
| 1 | **Primary delivery: self-packaged CMAF HLS (H.264 + AAC, fMP4) on R2, served through the Cloudflare CDN on a custom domain, behind a small Worker that checks tokens.** Keep a `cloudflare-stream` adapter behind the same `VideoDeliveryProvider` interface, but don't use it at launch (refines D-008). | We have to build the FFmpeg pipeline anyway (brief §14). This route gives full control of the 16-language `EXT-X-MEDIA` audio and subtitle groups, lets us add a language without re-encoding video, and has no egress fees. At 1M delivered min/month, R2 is about **$30–60/mo versus about $1,050/mo on Stream** (§4). |
| 2 | The backend (not FFmpeg) generates the multivariant ("master") playlist from DB rows (`AudioTracks`, `SubtitleTracks`, renditions), and can filter it per request (network mode, languages). | One place enforces the NFR-PERF-08 bitrate caps on every client, sets correct `LANGUAGE`/`NAME` values, and keeps `BANDWIDTH` accurate. |
| 3 | Ladder **1080×1920 @4.5 Mbps / 720×1280 @2.5 / 540×960 @1.3 / 360×640 @0.6**, 2 s closed GOP, 4 s segments; audio **AAC-LC 128 kb/s stereo 48 kHz, one rendition per language**; WebVTT per language. | Fits the NFR-PERF-08 caps: 540p + audio ≈ 1.43 Mbps (cellular cap 1.6), 360p + audio ≈ 0.73 Mbps (Data Saver cap 0.8). |
| 4 | Loudness: two-pass `loudnorm` **I = −16 LUFS, TP = −1.5 dBTP, LRA = 11** applied to *every* language mix (admin-configurable; see the AES −18 LUFS note in §5.4). | Volume stays the same when the viewer switches language. Mobile-first. |
| 5 | Players: web = **hls.js 1.7.x** (native HLS on Safari); Flutter = **`video_player` 2.14.x** (audio-track API since 2.11.0) with **sidecar WebVTT**; `media_kit` only as a fallback. | Only first-party, maintained Flutter option with an audio-track selection API (§6). |
| 6 | Hosting at launch: **Hetzner Cloud** (CX43 app VM + CX23 staging + CX53 encoder created on demand) + **Neon** Postgres (PITR) + Cloudflare Free (DNS/WAF/proxy) + Workers Paid ($5). No Redis (D-004). | About **$65–95/mo** in beta and **$130–250/mo** at 1M delivered min (§8). Meets the NFR-AVAIL-02 RPO ≤ 5 min through managed PITR. |
| 7 | Observability: **Sentry Developer (free)** for errors on web, API and mobile; **Grafana Cloud Free** for metrics, logs and traces through OpenTelemetry and Grafana Alloy; our own playback-QoE event endpoint. | $0 at launch. Upgrade only when limits are reached. |

---

## 1. Cloudflare Stream (official docs)

### 1.1 Upload APIs
| Method | Endpoint / mechanism | Limits & notes | Src |
|---|---|---|---|
| Basic upload (server) | `POST /client/v4/accounts/{account_id}/stream`, multipart field `file` | For files **< 200 MB** | [S3a] |
| Direct creator upload (basic POST) | `POST …/stream/direct_upload` → `{uploadURL, uid}`; the client POSTs the file to the one-time `https://upload.videodelivery.net/<uid>` | ≤ 200 MB (larger returns 4xx). `maxDurationSeconds` is **required** and reserves storage minutes until the upload completes or the link expires | [S2] |
| Direct creator upload (tus) | Backend calls `POST …/stream?direct_user=true` and returns the `Location` header to the client | **Required for > 200 MB**. `Upload-Metadata` (base64 values, space-separated key/value, comma-joined): `maxDurationSeconds`, `requiresignedurls`, `expiry` (RFC3339), `encodingmode previewFirst` | [S2] |
| tus (server) | `https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/stream` | Chunk **min 5,242,880 B**, **max 209,715,200 B**, multiple of **256 KiB**, constant size; recommended 52,428,800 B. Metadata keys: `name`, `requiresignedurls`, `scheduleddeletion` (30–1,096 days), `allowedorigins`, `thumbnailtimestamppct`, `watermark`, `encodingmode` | [S3] |
| Upload from URL | `POST /client/v4/accounts/{account_id}/stream/copy` with `{url, meta}` | Don't use Google Drive links. No size limit stated | [S4] |
| Global limits | — | Max file **30 GB**; **120** videos queued or encoding at once by default; 429/413 when over limit; uploads blocked when prepaid storage is exhausted | [S5][S6] |
| Input | MP4, MKV, MOV, AVI, FLV, TS/PS, MXF, LXF, GXF, 3GP, WebM, MPG | Recommended: MP4 + H.264 + AAC, ≤ 60 fps, closed GOP for live only. **More than 2 audio channels are downmixed to stereo.** HDR is delivered as SDR. Portrait Full-HD encoding supported since 2024-08-15 | [S5][S6][S15] |

### 1.2 Webhooks
- `PUT …/stream/webhook {"notificationUrl": …}` returns a `secret`. **One webhook URL per account.** No localhost or private IPs. [S7]
- Events: video `ready` and `error` (with `errorReasonCode`: `ERR_NON_VIDEO`, `ERR_DURATION_EXCEED_CONSTRAINT`, `ERR_FETCH_ORIGIN_ERROR`, `ERR_MALFORMED_VIDEO`, `ERR_DURATION_TOO_SHORT`, `ERR_UNKNOWN`). Caption, download and update events come only through "event subscriptions". Live uses separate webhooks. [S7]
- Signature: header `Webhook-Signature: time=<unix>,sig1=<hex>`, computed as HMAC-SHA256(secret, `time + "." + rawBody`). Reject old timestamps and compare in constant time. **Retry policy is not documented** → store raw payloads and reconcile by polling `GET /stream/{uid}` (matches NFR-AVAIL-04). [S7]

### 1.3 Access control (signed URLs / JWT)
- Set `requireSignedURLs: true` per video. Without a valid token, the public player and manifests are blocked. [S8]
- Token options: (a) `POST /stream/{uid}/token`: an API call per token, rate-limited, recommended for under about 1k tokens/day, default TTL 1 h; (b) **signing keys** `POST /stream/keys` → `pem` + `jwk`, then sign **RS256** JWTs locally (up to **1,000 keys**; `DELETE /stream/keys/{id}` revokes every token signed with that key); (c) Workers binding `generateToken()`. [S8]
- Claims: `sub` = video UID, `kid`, `exp` (**≤ 24 h ahead**), `nbf`, `downloadable`, `accessRules` (**≤ 5** rules; types `any`, `ip.src`, `ip.geoip.country`; first match wins; **add a final `any`/`block` rule, otherwise unmatched requests are allowed**). [S8]
- `allowedOrigins` also restricts manifest and segment requests from custom players (`*.example.com` does not cover the apex). [S8]
- Fit with PRD PLAY-001 (TTL 10 min, bound to user + episode): a signing-key JWT with `exp = now + 600` works. The user binding has to live in our API, because the JWT has no user claim. **INFERENCE**

### 1.4 Playback formats
- HLS `https://customer-<CODE>.cloudflarestream.com/<UID>/manifest/video.m3u8`; DASH `…/manifest/video.mpd`. **Don't cache or proxy manifests.** `?clientBandwidthHint=<Mbps>` forces one rendition (last resort). [S9]
- **2026-04-13:** on-demand HLS moved from MPEG-TS to **fMP4 segments**. Stale cached manifests 404 after 2026-05-13. [S15]
- Segment length for uploaded content is **4 s** (delivery billing rounds to it). [S1]

### 1.5 Multiple audio tracks: supported, with gaps
- GA **2023-05-16** ("multilingual audio, dubbing, commentary, audio description"). [S15]
- API: `POST …/stream/<VIDEO_UID>/audio/copy` (from a URL) and `POST …/stream/<VIDEO_UID>/audio` (multipart, **≤ 200 MB**); `GET …/audio` (the list **excludes the audio that came with the original upload**); `PATCH …/audio/<AUDIO_UID>` (label/default); `DELETE …`. Status `queued|ready|error`. [S10][S11]
- `label` is required and unique per video. Setting `default: true` clears the flag on other tracks, and the default track can't be deleted. **Audio longer than the video is truncated; shorter audio is padded with silence.** [S10]
- **Not documented:** a language-code field (only `label` is shown), the maximum number of tracks, how tracks appear in HLS/DASH manifests (`EXT-X-MEDIA LANGUAGE=`?), whether extra tracks count toward stored or delivered minutes, and whether the built-in player has a track switcher. [S10][S11][S1]
- **Risk for VYORA:** without a `LANGUAGE` attribute in the manifest, the default-language logic in AVPlayer, ExoPlayer and hls.js (`audioPreference`) can't auto-select by locale. If Stream is ever chosen, first run a half-day spike: upload one video plus 3 tracks, then inspect `video.m3u8`.

### 1.6 Captions / subtitles
- `PUT …/stream/<UID>/captions/<BCP47>` (WebVTT only, **≤ 10 MB**, one per language; regional tags such as `en-GB` allowed); `GET …/captions`; `GET …/captions/<lang>/vtt`; `DELETE …`. Ready captions appear "automatically in the player and manifest". [S12]
- **AI-generated captions:** `POST …/captions/<lang>/generate`, video must be `ready`, generated in the spoken language only. Languages: **cs, nl, en, fr, de, it, ja, ko, pl, pt, ru, es**. Free for videos stored in Stream (changelog 2025-01-30). [S12][S15]
- VYORA coverage: 9 of 16 launch languages (en-GB, en-US, ru, it, de, es, fr, ja, ko). **No uz, kk, ky, hi, zh, ar, tr.** VYORA already has the exact script text from the localization pipeline, so subtitles should come from our own subtitle track, not from ASR. **INFERENCE**

### 1.7 Thumbnails, clipping, misc
- `…/<UID>/thumbnails/thumbnail.jpg?time=8s&height=…&width=…&fit=crop|clip|scale|fill`; animated `thumbnail.gif?time&duration(default 5s)&fps(default 8)`; default frame via `thumbnailTimestampPct` 0.0–1.0. **Not supported for non-square pixels.** No sprite or storyboard API documented. GIF views are not billed. [S13]
- Clipping: `POST …/stream/clip {clippedFromVideoUID, startTimeSeconds, endTimeSeconds}`. Clips don't inherit scheduled deletion. Whether a clip adds stored minutes is **not stated**. [S14]
- Media Transformations (frames or clips from video URLs): $0.50 per 1k unique ops, 5k free per month. [S1]
- DRM (Widevine/FairPlay): **no DRM feature appears in any Stream page I opened. UNVERIFIED (model knowledge): Stream has no DRM.**
- Lock-in clause: "Videos hosted or encoded by Cloudflare Stream must be served using Cloudflare Stream." [S16]

### 1.8 Pricing [S1]
| Item | Price | Billing detail |
|---|---|---|
| Minutes stored | **$5 per 1,000 min / month, prepaid** | Counts duration of the original upload (rounded up per second, any file size). Also counts reserved `maxDurationSeconds` of pending direct uploads. Doesn't count extra quality levels, MP4 downloads, errored or deleted videos |
| Minutes delivered | **$1 per 1,000 min**, post-paid | Counted per segment request (HLS/DASH/player/MP4/WebRTC since 2026-10-15). **Client preload and buffering are billable**; browser-cache replays are not; rounded to 4 s segments |
| Ingest, encoding, bandwidth | Free / included | No egress fee. Stream storage doesn't incur R2 fees |
| Free tier | None stated | Volume pricing only through sales |
- Feed impact (INFERENCE): NFR-PERF-07 allows preloading one item ahead (≤ 3 s). With a 30 % swipe-away rate, about 3–5 % extra delivered minutes on Stream. With self-hosting this costs only Worker requests.

---

## 2. Cloudflare R2

| Topic | Facts | Src |
|---|---|---|
| S3 API | Endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`, region **`auto`** (`us-east-1` and empty are aliases). Implemented: multipart (Create/UploadPart/UploadPartCopy/Complete/Abort/ListParts), CopyObject (STANDARD/STANDARD_IA), ListObjectsV2, lifecycle (`Put/GetBucketLifecycleConfiguration`), SSE-C. **Not implemented: object versioning, ACLs, bucket policies, Object Lock/legal hold, tagging, bucket notifications/replication (via S3 API)** | [S21] |
| Presigned URLs | GET/HEAD/PUT/DELETE; **POST form uploads not supported**; expiry 1 s–**7 days**; **work only on the S3 API domain, not custom domains**; sign `Content-Type` to block mismatched uploads (403); bucket CORS required for browser use | [S22] |
| Public access | Private by default. `r2.dev` is rate-limited, "non-production", with no cache/WAF/Access. **Custom domain** (zone in the same account) supports Cache and WAF. Default caching covers only some extensions, so **add a "Cache Everything" rule for `.m3u8/.m4s/.vtt`**. Disable `r2.dev` when using WAF or Access | [S23] |
| Limits | Object ≤ 4.995 TiB; single PUT ≤ **5 GiB**; ≤ 10,000 parts; **1 write/s to the same key**; Cloudflare REST API 1,200 req per 5 min; 100 custom domains per bucket | [S24] |
| Pricing | Standard **$0.0185/GB-mo** (Class A $4.50/M, Class B $0.36/M); Infrequent Access $0.01/GB-mo (A $9/M, B $0.90/M, **retrieval $0.01/GB**, 30-day minimum). **Egress free.** Free tier (Standard only): 10 GB-mo, 1M Class A, 10M Class B. **Standard price rises from $0.015 → $0.0185; PAYG subscriptions started before 2027-01-01 keep $0.015 until 2027-03-15** | [S20] |
| Video through the CDN (ToS) | Non-Enterprise customers must use "specific Paid Services (e.g., the Developer Platform, Images, and Stream)" to serve video and large files via the CDN (terms updated 2026-12-14) [S17]. Cloudflare's 2023 ToS post: video may be served via the CDN "so long as that content is hosted by a Cloudflare service" such as Stream, Images or **R2** [S18]. R2 is listed among the Developer Platform services [S16]. The policy page names only Stream and Enterprise Stream Delivery [S19] → **get written confirmation from Cloudflare before launch** (open question) | [S16–S19] |
| Workers (token gate) | Paid **$5/mo per account**, includes 10M requests and 30M CPU-ms; **+$0.30 per M requests**; cached responses through a Worker route are billed per request | [S25] |

**NFR-AVAIL-02 conflict:** the PRD wants "media originals in object storage with versioning", but R2 has **no versioning** in its S3 API [S21]. Mitigation: immutable, content-addressed keys (`masters/{sha256}`), never overwrite, application-level delete protection, plus a second copy of masters with another provider (choice open). R2 "bucket locks" may help — **UNVERIFIED (model knowledge)**.

---

## 3. Alternatives (brief)

| | Mux Video | Bunny Stream | AWS MediaConvert + S3 + CloudFront |
|---|---|---|---|
| Pricing model | Per minute: input free on **basic** quality; storage 1080p **$0.003/min-mo** (tiers down to $0.0028); delivery 1080p **$0.001/min**, **first 100k min/mo free**, tiers down to $0.0007. Audio-only billed at 1/10 of 720p rates. PAYG includes a $20/mo credit; no platform fee [S26][S27] | Per GB: encoding free; storage from **$0.01/GB** (+$0.005 per replica region; 3-region bundle $0.025) [S29][S31]; CDN Standard: EU/NA **$0.01**, Asia/Oceania $0.03, S. America $0.045, ME/Africa **$0.06/GB**; Volume network **$0.005/GB** (first 500 TB) [S30]; $1/mo minimum [S29] | MediaConvert per *normalized* minute (Basic, Ohio example): $0.0075 (first 100k) → $0.0053 → $0.0038. HD = 2×, SD = 1×, audio-only = 0.4×; outputs < 10 s billed as 10 s [S33]. CloudFront PAYG: 1 TB + 10M req/mo free, then **$0.085/GB** NA/EU, $0.109 India, $0.120 APAC, $0.110 ME/Africa [S35]. **Flat-rate plans:** Pro $15 (10M req / 50 TB), Business $200 (125M req / 50 TB), no overages, but sustained excess "might be adjusted" [S34][S36] |
| Multi-audio | `POST /video/v1/assets/{id}/tracks` with `type: audio`, **`language_code` (BCP-47) required**; added to HLS automatically; ExoPlayer/AVPlayer/Video.js supported [S28] | Library toggle "Enable Multi Audio Track Support". Tracks come from the source file's audio streams; **MediaCage Basic DRM disables multi-audio** [S32]. Adding a language later without re-uploading isn't documented | Full control (we write the manifests) |
| Captions | Auto-captions free on demand [S26] | Not on the pricing page | DIY (WebVTT) |
| Fit | Good API; costs grow with alt-audio storage | Cheapest managed option; weak per-language workflow | Powerful, but encoding cost is high (below) and it adds a second cloud |

---

## 4. Cost comparison: 1M delivered min/month

**Assumptions (INFERENCE):**
- S1 = **10,000 stored minutes** (≈ 167 h, launch catalogue). S2 = **10,000 stored hours** (600,000 min, mature catalogue).
- Self-packaged size per stored minute: video 4.5 + 2.5 + 1.3 + 0.6 = 8.9 Mbps ≈ 66.8 MB, plus 16 audio tracks × 128 kb/s ≈ 15.4 MB, so **≈ 82 MB/min**. S1 ≈ 820 GB; S2 ≈ 49.2 TB.
- Delivered bitrate averages **1.5 Mbps** (NFR-PERF-08 cellular cap 1.6) ≈ 11.25 MB/min, so **≈ 11.25 TB/month**. At 3 Mbps, double the per-GB delivery lines.
- **≈ 30M requests/month** (4 s segments, demuxed audio: 15 + 15 per minute).

| Provider (USD/month) | S1 storage | S1 delivery | **S1 total** | **S2 total** | One-time encoding | Notes |
|---|---|---|---|---|---|---|
| **Cloudflare Stream** | 10 × $5 = $50 | 1,000 × $1 = $1,000 | **$1,050** | **$4,000** ($3,000 + $1,000) | $0 | Alt-audio billing undocumented. Preload adds delivered minutes [S1] |
| **Mux** (basic, 1080p) | $30 video + ≈ $35 alt-audio¹ | 400k × $0.001 + 500k × $0.00095 = $875 | **≈ $920** (after $20 credit) | **≈ $4,580** ($1,705 video + ≈ $2,018 audio¹ + $875) | $0 (basic) | ¹ Assumes each of 15 alt tracks is billed at audio-only storage rates [S27]. Unconfirmed |
| **Bunny Stream** | $8 (1 region) – $21 (3) | $56 (Volume) – $360 (Standard, blended $0.032/GB²) | **$64 – $381** | **$548 – $1,590** | $0 | ² Assumed 35 % EU/NA, 35 % Asia, 30 % MEA. Mapping Central Asia to a Bunny region is unknown |
| **AWS** MediaConvert + S3 + CloudFront | ≈ $19 (S3 $0.023/GB, **UNVERIFIED**) | Flat-rate Business $200, or PAYG ≈ $885 (NA/EU) to ≈ $1.4k (APAC/ME) | **≈ $220** (flat) / **$905–1,400** (PAYG) | ≈ $1,330 (flat) | S1 **≈ $0.8–0.9k**; S2 **≈ $28–30k**³ | ³ 11.4–12.4 normalized min per source minute (4 rungs + 16 audio × 0.4). How AWS classifies portrait resolutions as SD vs HD is unverified [S33] |
| **R2 + Cloudflare CDN + Worker + own FFmpeg (recommended)** | (820 − 10) × $0.0185 = **$15** | $0 egress; Worker $5 + 20M × $0.30/M = **$11**; Class B on cache misses ≈ $0 (under 10M free) | **≈ $26 + encoder VM (€0–30)** | **≈ $930** (Standard) / **≈ $510** (back catalogue on IA) + $11 | Encoder VM time only | Encoding on a Hetzner CX53 (§8). Under 10M requests/mo, the Worker costs just the $5 minimum |

Takeaways (INFERENCE): delivery dominates managed per-minute pricing, and on R2 it's effectively free. MediaConvert's per-minute encoding is the main AWS cost, and self-encoding with FFmpeg removes it. Stream only makes sense if engineering time is worth more than about $1k/month at 1M minutes, or for UGC uploads, which VYORA doesn't have at launch.

---

## 5. FFmpeg pipeline (brief §14): commands

Layout (immutable per encode version, so segments can be cached forever):
```
media/{episodeId}/{encVer}/v{1080|720|540|360}/{init.mp4,seg_00001.m4s,…,index.m3u8}
media/{episodeId}/{encVer}/a/{lang}/{init.mp4,seg_*.m4s,index.m3u8}
media/{episodeId}/{encVer}/s/{lang}/{index.m3u8,{lang}.vtt}
media/{episodeId}/{encVer}/thumbs/{poster.jpg,poster.webp,sprite_001.jpg,thumbs.vtt,preview.mp4}
masters/{sha256}.{mov|mp4|wav}   (IA storage class, never overwritten)
```
**Adding a language** = encode one audio rendition + one VTT under the same `encVer`, add DB rows, regenerate the master. No video re-encode and no cache purge. (Neither Stream nor Bunny documents an equivalent.)

### 5.1 Input validation (ffprobe / ffmpeg)
```bash
# Stream facts + exact decoded frame count (decodes the whole file)
ffprobe -v error -select_streams v:0 -count_frames \
  -show_entries stream=codec_name,profile,width,height,sample_aspect_ratio,display_aspect_ratio,pix_fmt,r_frame_rate,avg_frame_rate,nb_read_frames,duration \
  -show_entries format=duration,bit_rate -of json master.mov
# Faster (no decode): -count_packets + stream=nb_read_packets
# Broken-file check: any stderr output = fail
ffmpeg -hide_banner -v error -i master.mov -map 0 -f null - 2> decode_errors.log
# Per-language audio facts
ffprobe -v error -select_streams a:0 -show_entries stream=codec_name,sample_rate,channels,duration -of json audio/ru.wav
```
Pass/fail rules (ours): `width:height == 1080:1920` (or 9:16 within ±0.5 %) and SAR 1:1. CFR (`r_frame_rate == avg_frame_rate`). `nb_read_frames == round(duration × fps) ± 1`. **|audio_L − video| ≤ 1 frame for every language** (Stream would silently pad or truncate [S10]; we fail instead). Missing frames: dump `-show_entries packet=pts_time` and flag any PTS delta > 1.5 × frame duration. Option semantics per [S40]; field names `nb_read_frames`/`nb_read_packets` are **UNVERIFIED (model knowledge)**.

### 5.2 Black, frozen and silent content [S39]
```bash
# Black segments (defaults: d=2.0, pic_th=0.98, pix_th=0.10). Use a tighter d for short dramas
ffmpeg -hide_banner -nostats -i master.mov -an \
  -vf "blackdetect=d=0.5:pic_th=0.98:pix_th=0.10,freezedetect=n=-60dB:d=2" -f null - 2>&1 \
  | grep -E "black_start|freeze_start|freeze_end"
# Silence per language (defaults: n=-60dB, d=2s)
ffmpeg -hide_banner -nostats -i audio/ru.wav -af "silencedetect=noise=-50dB:d=1.5" -f null - 2>&1 | grep silence_
```
Policy: black frames > 0.5 s outside intended fades (first and last 0.5 s) = **fail**. Freezes ≥ 2 s = **warn** (AI-generated shots may be static on purpose). Compare silence windows with the dialogue timeline: silence where a line is expected = "missing dialogue" (§13.3 QC). Also available: `blackframe` (amount 98, thresh 32) [S39].

### 5.3 Clipping / noise
- Clipping risk: pass-1 `loudnorm` `input_tp` > −1.0 dBTP on a stem → flag. Optional: `astats` "Peak level dB" / "Flat factor" (**key names UNVERIFIED (model knowledge)**).
- Noise reduction: `afftdn` filter (documented in [S39]); apply to dialogue stems **before** mixing, never to the final mix.

### 5.4 Loudness: two-pass EBU R128 `loudnorm` [S39]
Filter facts [S39]: `I` −70…−5 (default −24); `LRA` 1…50 (default 7); `TP` −9…0 (default −2); `measured_I/LRA/TP/thresh` + `offset` enable `linear=true` (default true; falls back to dynamic mode if its conditions fail); `print_format=json`. **Dynamic mode upsamples to 192 kHz, so always set `aresample=48000` or `-ar`.**
```bash
# Pass 1: measure
ffmpeg -hide_banner -nostats -i audio/ru.mix.wav \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json" -f null - 2> ru.pass1.txt
# parse JSON: input_i, input_tp, input_lra, input_thresh, target_offset
# Pass 2: apply linearly
ffmpeg -hide_banner -y -i audio/ru.mix.wav \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$II:measured_TP=$ITP:measured_LRA=$ILRA:measured_thresh=$ITH:offset=$OFF:linear=true:print_format=json,aresample=48000" \
  -c:a pcm_s24le audio/ru.norm.wav 2> ru.pass2.txt
# assert pass-2 JSON normalization_type == "linear"; else warn (dynamic compression was applied)
```
Target rationale:
- AES TD1008 (2021): speech and "assorted" content at **−18 LUFS**, music at −16 [S46].
- Apple HLS spec: no number, but loudness management "SHOULD" be present unless all content is encoded at the same level [S41].
- EBU R128 broadcast −23 LUFS: **UNVERIFIED (model knowledge)**; too quiet next to mobile ads.
- **Pick −16 LUFS integrated, TP −1.5 dBTP** (headroom for AAC), stored as admin config `audio.loudness_target`. Rewarded ads and social video are louder still: **UNVERIFIED (model knowledge)**.

### 5.5 Video ladder (one decode, four HLS media playlists)
Ladder from NFR-PERF-08. Apple: IDR every 2 s, target duration 6 s "SHOULD", segments ≤ target + 0.5 s, `EXT-X-INDEPENDENT-SEGMENTS`, identical aspect ratio across variants, fMP4 needs `EXT-X-MAP` [S41]. ExoPlayer: precise durations, independent segments, **demuxed audio preferred**, full info in the master (`CODECS` enables chunkless preparation) [S42]. We use **4 s** segments for faster start (Stream uses 4 s too [S1]). The 2 s GOP keeps 2 s re-packaging possible later.
```bash
FPS=30; GOP=$((FPS*2))      # derive FPS from ffprobe (24/25/30); GOP = 2 s
V="-c:v libx264 -preset slow -profile:v high -pix_fmt yuv420p -g $GOP -keyint_min $GOP -sc_threshold 0 -bf 2 -flags +cgop"
H="-f hls -hls_time 4 -hls_playlist_type vod -hls_segment_type fmp4 -hls_flags independent_segments -hls_fmp4_init_filename init.mp4"
ffmpeg -hide_banner -y -i master.mov -filter_complex \
 "[0:v]setsar=1,split=4[s0][s1][s2][s3];\
  [s0]scale=1080:1920:flags=lanczos[v0];[s1]scale=720:1280:flags=lanczos[v1];\
  [s2]scale=540:960:flags=lanczos[v2];[s3]scale=360:640:flags=lanczos[v3]" \
 -map "[v0]" -an $V -b:v 4500k -maxrate 5000k -bufsize 9000k $H -hls_segment_filename v1080/seg_%05d.m4s v1080/index.m3u8 \
 -map "[v1]" -an $V -b:v 2500k -maxrate 2800k -bufsize 5000k $H -hls_segment_filename v720/seg_%05d.m4s  v720/index.m3u8 \
 -map "[v2]" -an $V -b:v 1300k -maxrate 1450k -bufsize 2600k $H -hls_segment_filename v540/seg_%05d.m4s  v540/index.m3u8 \
 -map "[v3]" -an $V -b:v 600k  -maxrate 680k  -bufsize 1200k $H -hls_segment_filename v360/seg_%05d.m4s  v360/index.m3u8
```
- The brief's alternative third rung, `480x854 @1100k`, works too (854 is even; 480/854 ≈ 9:16).
- `hls_segment_type fmp4`, `hls_fmp4_init_filename`, `independent_segments`, `hls_time` and `hls_playlist_type` are documented in [S38]. Init file placement in the playlist's directory and the x264 flags are **UNVERIFIED (model knowledge)**, so the pipeline asserts that `EXT-X-MAP` URIs exist.

### 5.6 Audio renditions: one per language (separate `EXT-X-MEDIA TYPE=AUDIO`)
```bash
for L in en-US en-GB ru uz hi zh it de es fr ar tr kk ky ja ko; do
  ffmpeg -hide_banner -y -i audio/$L.norm.wav -map 0:a:0 -c:a aac -b:a 128k -ac 2 -ar 48000 \
    -f hls -hls_time 4 -hls_playlist_type vod -hls_segment_type fmp4 -hls_fmp4_init_filename init.mp4 \
    -hls_segment_filename a/$L/seg_%05d.m4s a/$L/index.m3u8
done
```
Apple: stereo AAC/HE-AAC **MUST** be provided; AAC stereo 32–160 kb/s; no HE-AAC above 64 kb/s; separate audio **MUST** use `EXT-X-MEDIA`; `LANGUAGE` **MUST** be in every non-video `EXT-X-MEDIA`; alternate audio must cover the full duration; audio and video playlists **MUST** use the same target duration [S41].

**FFmpeg-native alternative** (FFmpeg writes the master; syntax documented in [S38]):
```bash
ffmpeg -i master.mov -i en.wav -i ru.wav -filter_complex "[0:v]split=2[a][b];[a]scale=1080:1920[v0];[b]scale=720:1280[v1]" \
 -map "[v0]" -map "[v1]" -map 1:a -map 2:a -c:v libx264 -b:v:0 4500k -b:v:1 2500k -c:a aac -b:a 128k -ac 2 \
 -f hls -hls_time 4 -hls_playlist_type vod -hls_segment_type fmp4 -hls_flags independent_segments -master_pl_name master.m3u8 \
 -var_stream_map "v:0,agroup:aud,name:1080p v:1,agroup:aud,name:720p a:0,agroup:aud,language:en,name:en,default:yes a:1,agroup:aud,language:ru,name:ru" \
 -hls_segment_filename "%v/seg_%05d.m4s" "%v/index.m3u8"
```
Rejected as the primary method: adding a language would re-run the whole job, NAME/`BANDWIDTH` can't be controlled, and per-request filtering isn't possible. Keep it for dev (D-008).

### 5.7 Subtitles (WebVTT per language)
- Apple: WebVTT text files **with `X-TIMESTAMP-MAP`**; the subtitle playlist must cover the full content; `LANGUAGE` required; forced subs `AUTOSELECT=YES` [S41].
- Our approach: one full-length `{lang}.vtt` (header `WEBVTT` + `X-TIMESTAMP-MAP=MPEGTS:<first video PTS × 90000>,LOCAL:00:00:00.000`), wrapped in a one-segment VOD playlist (`#EXT-X-TARGETDURATION:<ceil(dur)>`, `#EXTINF:<dur>`).
  - Get the first PTS with `ffprobe -select_streams v:0 -show_entries packet=pts_time -read_intervals "%+#1" v1080/index.m3u8`.
  - The single-segment VTT approach is **UNVERIFIED (model knowledge)**, so cover it in the player test matrix (§6).
- The same `.vtt` is the Flutter sidecar (§6). FFmpeg's in-muxer route is `-c:s webvtt` + `sgroup:` in `var_stream_map` [S38].
- Arabic (RTL) needs no special VTT handling beyond correct Unicode. Burned-in subtitles (social exports only) use the `subtitles` filter (**UNVERIFIED (model knowledge)**).

### 5.8 Master playlist (generated by the backend; example)
```m3u8
#EXTM3U
#EXT-X-VERSION:7
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English (US)",LANGUAGE="en-US",DEFAULT=YES,AUTOSELECT=YES,CHANNELS="2",URI="a/en-US/index.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Русский",LANGUAGE="ru",DEFAULT=NO,AUTOSELECT=YES,CHANNELS="2",URI="a/ru/index.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Oʻzbekcha",LANGUAGE="uz",DEFAULT=NO,AUTOSELECT=YES,CHANNELS="2",URI="a/uz/index.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="العربية",LANGUAGE="ar",DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,URI="s/ar/index.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=5300000,AVERAGE-BANDWIDTH=4700000,CODECS="avc1.640028,mp4a.40.2",RESOLUTION=1080x1920,FRAME-RATE=30.000,AUDIO="aud",SUBTITLES="subs"
v1080/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1600000,AVERAGE-BANDWIDTH=1450000,CODECS="avc1.64001f,mp4a.40.2",RESOLUTION=540x960,FRAME-RATE=30.000,AUDIO="aud",SUBTITLES="subs"
v540/index.m3u8
```
- `BANDWIDTH`/`AVERAGE-BANDWIDTH` come from real segment sizes (video + audio). Apple requires them within 10 % of measured values [S41].
- `CODECS` comes from ffprobe profile and level.
- Per request, the Worker or API can **drop rungs above the network-mode cap** (Data Saver/cellular, NFR-PERF-08) and drop languages the user didn't select, which keeps manifests small.
- I-frame playlists are a "MUST" for Apple scrubbing UI [S41]. For 1–3 min episodes, sprites are enough at launch (decision gate: add I-frame playlists if Apple review or validators flag it).

### 5.9 Thumbnails, sprites, preview
```bash
ffmpeg -y -ss 3 -i master.mov -vf "thumbnail=n=60,scale=720:1280" -frames:v 1 -q:v 3 poster.jpg        # representative frame
ffmpeg -y -i poster.jpg -c:v libwebp -quality 78 poster.webp                                          # ≤ 60 KB target (NFR-PERF-07)
ffmpeg -y -i master.mov -vf "fps=1/2,scale=144:256,tile=8x8" -q:v 5 sprite_%03d.jpg                   # 64 thumbs/sheet = 128 s/sheet
ffmpeg -y -ss 5 -t 3 -i master.mov -an -vf "fps=15,scale=360:640" -c:v libx264 -crf 28 -movflags +faststart preview.mp4
```
- The backend writes `thumbs.vtt` cues such as `sprite_001.jpg#xywh=0,0,144,256` per 2 s.
- The filters (`thumbnail`, `fps`, `scale`, `tile`) exist in FFmpeg, but **the option syntax above is UNVERIFIED (model knowledge)**. The `libwebp` encoder depends on the build.

### 5.10 Output validation (per encode)
- For each rendition: `ffprobe -count_packets` packets equal the master frame count; duration within 1 frame of the master.
- Every segment starts with a keyframe: `-show_entries packet=pts_time,flags`, with `K` at each segment boundary (Apple: segments MUST start with an IDR [S41]).
- Every audio rendition is within 1 frame of the video duration.
- Every playlist parses; `EXT-X-MAP` and segment URIs exist in R2; target durations are equal across audio and video [S41].
- Record a QC report (STU-017) with each check, its value and pass/warn/fail.
- Optional: Apple `mediastreamvalidator` on the CI macOS job (D-011). Availability is **UNVERIFIED (model knowledge)**.

---

## 6. Player support for alternate audio and subtitles

| Client | Alternate audio (`EXT-X-MEDIA TYPE=AUDIO`) | Subtitles | Status / src |
|---|---|---|---|
| Web (Chrome, Edge, Firefox, Android Chrome): **hls.js v1.7.5** (released 2026-12-08, Apache-2.0) | `allAudioTracks`, `audioTracks` (active group), `audioTrack` get/set, `nextAudioTrack` (seamless), `setAudioOption()`, config `audioPreference` | `subtitleTracks`, `subtitleTrack`, `subtitleDisplay`, `subtitlePreference`, `renderTextTracksNatively` | [S43]. Immediate audio switches flush the whole audio buffer → fits NFR-PERF-12 (≤ 1 s) |
| Safari macOS/iOS (native HLS) | Native; `HTMLMediaElement.audioTracks` | Native `textTracks` | **UNVERIFIED (model knowledge)** |
| **Flutter `video_player` 2.14.1** (2026-10-02; flutter.dev; Android ExoPlayer / iOS AVPlayer) | **`getAudioTracks()` / `selectAudioTrack(id)` since 2.11.0**, `isAudioTrackSupportAvailable()`. `VideoAudioTrack {id, label, language, isSelected, bitrate, sampleRate, channelCount, codec}`. HLS/DASH quality: `getVideoTracks()/selectVideoTrack()` since 2.14.0 | **Sidecar only:** `setClosedCaptionFile()` (WebVTT since 2.2.5), `setCaptionOffset`. No API found for selecting in-manifest subtitle renditions | [S44] |
| Flutter `media_kit` 1.2.6 (MIT; libmpv on native, `<video>` on web) | `player.state.tracks.audio` + `setAudioTrack()`, `AudioTrack.uri` | `setSubtitleTrack()`, `SubtitleTrack.uri` (external) | [S45]. **Last release about 12 months ago → maintenance risk**; libmpv adds app size (NFR-PERF-09) |
| Android Media3 ExoPlayer 1.11.1 (native) | HLS: fMP4/CMAF ✔, demuxed preferred | WebVTT ✔, CEA-608/708 ✔; Widevine ✔ (future DRM) | [S42]. Language preference API (`TrackSelectionParameters`) **UNVERIFIED (model knowledge)** |
| iOS AVPlayer (native) | `AVMediaSelectionGroup` (`.audible`) + `AVPlayerItem.select(_:in:)` | `.legible` group | **UNVERIFIED (model knowledge)**; the Apple doc page had no readable body |

Implications:
1. Flutter feed uses `video_player`. The app calls `selectAudioTrack` by matching `VideoAudioTrack.language` to the user's preference. This **requires correct `LANGUAGE` attributes**, which our generated master guarantees and Stream doesn't document.
2. Flutter subtitles come from the sidecar `.vtt` (same file as the HLS subtitle rendition).
3. **Player test matrix before PLAY-006 is "done":** one 3-language test episode (incl. ar subtitles) on hls.js/Chrome, Safari iOS, video_player Android and iOS. Check default by device locale, switch gap ≤ 1 s, and subtitle sync.

---

## 7. Edge security for self-hosted HLS (PLAY-001: token TTL 10 min, bound to user and episode)

- API (`/v1/playback/{episodeId}`) runs the entitlement resolver and returns `https://media.<domain>/e/{episodeId}/{encVer}/master.m3u8?t=<token>`. The token is HMAC-SHA256 over `{episodeId, encVer, sub, exp=now+600, netMode}` with a key shared with the Worker. Target issuance time ≤ 100 ms (NFR-PERF-05).
- The **Worker** verifies the token and serves the playlist from R2. It **rewrites media playlists to add `?t=` to each segment URI** (cheap text transform), checks `t` on every segment, and serves segments from cache with a cache key that excludes `t`. Cost ≈ $0.30 per M requests [S25]. Free episodes can use the same path, or bypass the Worker to save requests.
- Cache headers: segments, init files and media playlists `public, max-age=31536000, immutable` (paths are versioned); master `private, no-store` (per user).
- Not DRM: a paying user can still extract segments. That's acceptable for coin-priced short episodes at launch (open question). Later options are Widevine/FairPlay through a DRM vendor; PLAY-011 offline needs DRM.
- Creator Studio uploads: R2 **presigned PUT** (≤ 5 GiB; multipart with per-part presigned `UploadPart` above that), expiry ≤ 7 days, `Content-Type` signed, CORS on bucket, S3 endpoint only (no custom domain) [S22][S24].

---

## 8. Hosting: NestJS modular monolith + Postgres + workers

Workload at launch (D-004): API (NestJS), pg-boss workers (AI orchestration, notifications), Next.js (viewer, studio and admin in one app, D-005), FFmpeg render jobs (CPU-bursty), Postgres 17. No Redis.

### 8.1 Options: app tier only (excludes media storage and delivery)
| Option | Composition (prices from sources) | ≈ Monthly | Pros | Cons |
|---|---|---|---|---|
| **A. Hetzner + Neon (recommended)** | Prod VM **CX43** 8 vCPU/16 GB/160 GB, 20 TB traffic, **€16.49** [S47]. Staging **CX23** 2/4/40, **€5.99** [S47]. Encoder **CX53** 16/32/320 **€29.99 cap**, billed hourly while it exists, typical €5–15 [S47]. **Neon Launch** $0.106/CU-h, $0.35/GB-mo, PITR $0.20/GB-mo, no minimum, 500 GB egress included; 1 CU ≈ 4 GB RAM [S51] (0.25–0.5 CU always-on ≈ $19–39) | **≈ $60–85** | Cheapest compute. 20 TB traffic included. Managed PITR meets RPO ≤ 5 min. Free Neon branches/projects for staging and dev | We operate the OS, Docker and deploys. Cost-optimized plans only in NBG1/HEL1 (EU) [S47]. Cross-provider DB latency of a few ms (**UNVERIFIED**) |
| A-lean. Hetzner only | Above, but Postgres on a **CX33** (4/8/80, **€8.99**) [S47] with WAL archiving to R2 (pgBackRest/WAL-G, **UNVERIFIED (model knowledge)**). Hetzner backups add ~20 % of server price (**UNVERIFIED (model knowledge)**) | **≈ $40–50** | Lowest cost | We own PITR, restore drills and failover. Risky for the coin ledger with a small team |
| B. Fly.io | 2× shared-cpu-1x 1 GB $6.70 ea; worker shared-cpu-2x 2 GB $13.39; Managed Postgres **Basic $38 + $0.28/GB**; dedicated IPv4 $2; staging MPG Developer $4 + 256 MB machine $2.19; egress $0.02/GB NA/EU, $0.04 APAC, $0.12 Africa/India [S48] | **≈ $75–90** (+ encoder: performance-2x 4 GB $66/mo if always on; per-second if started on demand) | Global regions, machines start and stop fast, managed PG | Pricier PG. India/Africa egress 6× EU |
| C. Render | Workspace **Pro $25** (Hobby $0, 1 seat); web **1c-2g $25**; worker same plans; Postgres **1c-2g $40** + $0.30/GB; staging $7 web + $6 PG; bandwidth $0.15/GB over quota [S49] | **≈ $115–140** (FFmpeg needs 2c-4g $85) | Simplest PaaS | 2–3× the cost. Fixed instance sizes are a poor fit for bursty FFmpeg |
| D. Railway Pro | $20/workspace incl. $20 usage; **$20/vCPU-mo, $10/GB-RAM-mo** billed per second; volumes $0.15/GB; egress $0.05/GB [S50] | **≈ $55–80** usage | Per-second billing makes FFmpeg bursts cheap (~$2–3 for 80 vCPU-h, INFERENCE) | Bill tracks usage unpredictably. Railway PG backup/PITR features **UNVERIFIED** |
| (Managed PG alt.) Supabase Pro | $25 incl. $10 compute (Micro 1 GB); disk 8 GB then $0.125/GB; egress 250 GB then $0.09/GB; **PITR $100/mo per 7 days**; daily backups 7 days [S52] | $25 (+$100 for PITR) | Bundled auth/storage we don't need | PITR is 5–10× Neon's. Free plan pauses after 1 week idle |

### 8.2 Recommended launch architecture
```
Clients (Next.js web, Flutter) ──► Cloudflare (Free plan: DNS, proxy, WAF basics)
   ├─ api.<domain>, <domain>  ──► Hetzner CX43 (Docker Compose): Caddy → NestJS API ×2 procs, pg-boss workers, Next.js (standalone)
   │                                 └─► Neon Postgres (prod, PITR 7d) ; Neon Free project = staging/dev data
   ├─ media.<domain> ─► Worker (token check, playlist rewrite) ─► CDN cache ─► R2 bucket `vyora-media` (Standard)
   └─ uploads ────────► R2 S3 endpoint via presigned PUT ─► `vyora-masters` (IA, lifecycle)
Render queue (pg-boss) ─► encoder controller creates Hetzner CX53 via API on demand ─► FFmpeg ─► R2 ─► QC report ─► deletes VM
Observability: OTel SDK (traces/metrics) + pino JSON logs ─► Grafana Alloy (on CX43) ─► Grafana Cloud Free ; Sentry SDKs (API, web, mobile)
Environments: dev = local (embedded-postgres, D-003; R2 `-dev` bucket within free tier) ; staging = CX23 + Neon Free ; prod = above
```
Scale steps (only when metrics demand them):
- A 2nd app VM + load balancer, for NFR-AVAIL-01 99.9 %. A single VM can't credibly meet 43.8 min/month. Hetzner LB price is **UNVERIFIED**.
- Redis (BullMQ) when there are several instances (D-004). BullMQ requires `maxmemory-policy noeviction`, AOF, and `maxRetriesPerRequest: null` [S58].
- Neon autoscale up to 16 CU [S51].

### 8.3 Launch cost table (USD; €1 ≈ $1.15 assumed, **UNVERIFIED FX**; Hetzner prices exclude VAT [S47])
| Component | Choice | Beta (2k stored min, 100k delivered min/mo) | Growth (10k stored min, 1M delivered min/mo) |
|---|---|---|---|
| App VM | Hetzner CX43 | €16.49 ≈ $19 | €16.49 (+€16.49 for a 2nd VM for HA) ≈ $19–38 |
| Staging VM | Hetzner CX23 | €5.99 ≈ $7 | $7 |
| Encoder | CX53 on demand | ≈ $3–10 | ≈ $10–35 |
| Postgres prod | Neon Launch (0.25–1 CU, ~10 GB, PITR) | ≈ $25–40 | ≈ $45–90 |
| Postgres staging/dev | Neon Free | $0 | $0 |
| Media (served) | R2 Standard, 82 MB/stored min | 164 GB ≈ $3 | 820 GB ≈ $15 |
| Masters/intermediates | R2 IA $0.01/GB | 0.5 TB ≈ $5 | 2 TB ≈ $20 (+ retrieval when re-rendering) |
| Video egress | Cloudflare CDN | $0 | $0 |
| Token gate | Workers Paid | $5 (3M req, inside the included 10M) | ≈ $11 (30M req) |
| DNS/WAF/proxy | Cloudflare Free | $0 | $0 |
| Errors | Sentry Developer → Team | $0 | $0–29 |
| Metrics/logs/traces/uptime | Grafana Cloud Free | $0 | $0 (Pro $19 + usage if limits are exceeded) |
| **Total** | | **≈ $65–95** | **≈ $130–250** |
| Same, with Cloudflare Stream instead of R2/Worker | | +$10 storage + $100 delivery | **+≈ $1,000–1,050** |

Excluded: AI generation, email/SMS, payments, app store fees, domains (other research files).

---

## 9. Observability

| Need (brief §18) | Tool | Free-tier fit | Src |
|---|---|---|---|
| Errors (API, web, Flutter) | Sentry Developer: **1 user, 5k errors, 5M spans, 50 replays, 5 GB logs, 1 cron monitor, 30-day lookback**. Team **$29/mo** ($26 annual): unlimited users, 50k errors, 90-day lookback. Overage: errors from $0.000363, logs $0.50/GB | Enough for beta. Move to Team when a 2nd engineer needs access | [S53] |
| NestJS integration | `@sentry/nestjs`: `instrument.ts` imported first, `SentryModule.forRoot()`, `SentryGlobalFilter` as `APP_FILTER` (registered first) | — | [S54] |
| Sentry and OTel together | The Sentry JS SDK "creates and sends spans without an OpenTelemetry pipeline" by default. Options exist to capture OTel spans or connect your own OTel pipeline. **Don't run two tracing stacks:** Sentry for errors (+ low-sample traces), OTel → Grafana for traces and metrics | — | [S54] |
| Metrics, logs, traces | **Grafana Cloud Free:** 10k active series, 50 GB logs, 50 GB traces, 50 GB profiles, **14-day retention**, 3 users, 100k synthetic API checks, 50k frontend sessions. Pro **$19/mo** + $6.50 per 1k series, logs/traces $0.05 process + $0.40 write + $0.10 retain per GB | Fits launch. **Keep label cardinality low (no user/episode IDs in labels)** | [S55] |
| Collection | **Grafana Alloy**: "vendor-neutral distribution of the OTel Collector"; Prometheus, OTLP, Loki, Pyroscope pipelines | — | [S56] |
| Instrumentation | `@opentelemetry/sdk-node` + `@opentelemetry/auto-instrumentations-node`, loaded with `node --import ./instrumentation.mjs` (Node ≥ 20 for the tsx example). **OTel JS logs are "still under development"** → ship pino JSON logs through Alloy instead | — | [S57] |

VYORA-specific signals (metric names are ours):
- `playback_start_failures_total{platform,error_class}` (PLAY-007 classes: network/token/decode/not_found)
- `playback_startup_seconds` histogram
- `rebuffer_ratio`, `audio_switch_gap_seconds`
- `ai_provider_errors_total{provider,model,code}`, `payment_errors_total{store,code}`, `pgboss_queue_depth{queue}`, `pgboss_job_failures_total{queue}`, `render_qc_failures_total{check}`, plus DB pool and slow-query metrics

Clients send QoE events in batches to `/v1/telemetry/playback`. The API aggregates them into these metrics and stores raw events in a partitioned table (short retention).

---

## 10. Open questions (founder)
1. **Delivery strategy:** approve self-packaged HLS on R2 (low cost, full multi-language control, more engineering) over Cloudflare Stream (≈ +$1k/mo at 1M min, undocumented multi-audio language handling)?
2. **Cloudflare ToS:** OK to ask Cloudflare (sales/support) for written confirmation that R2 + custom-domain CDN video delivery at scale is permitted on our plan? Video is the core workload. [S16–S19]
3. **Spend authorization (brief §2.5):** Hetzner ≈ €25–55/mo, Neon ≈ $25–90/mo, Workers Paid $5/mo, R2 pay-as-you-go. Creating the R2 subscription **before 2027-01-01** keeps $0.015/GB until 2027-03-15 [S20].
4. **No DRM at launch:** accept token-gated, non-DRM HLS for paid episodes (segments are extractable by a paying user)?
5. **Data residency (legal):** EU hosting (Germany/Finland) for users in RU/KZ/UZ and other launch markets. Local personal-data localization laws may apply (**UNVERIFIED (model knowledge)**; needs counsel).
6. **Neon (~$25–90) vs self-hosted Postgres (~€9)** for the coin and payment ledger. Recommendation: Neon.
7. **Second copy of masters** (R2 has no versioning, NFR-AVAIL-02): which provider and budget (about 2 TB at growth)?

## 11. Blockers
None. All web sources opened except: the Apple AVFoundation page (empty body), the Hetzner backup and S3 storage price pages (prices didn't render), and the full FFmpeg `tile`/`thumbnail`/`scale` docs (page too long). Claims depending on those are marked UNVERIFIED.

---

## Sources (opened 2026-12-16 unless noted)
- [S1] https://developers.cloudflare.com/stream/pricing/
- [S2] https://developers.cloudflare.com/stream/uploading-videos/direct-creator-uploads/
- [S3] https://developers.cloudflare.com/stream/uploading-videos/resumable-uploads/
- [S3a] https://developers.cloudflare.com/stream/uploading-videos/upload-video-file/
- [S4] https://developers.cloudflare.com/stream/uploading-videos/upload-via-link/
- [S5] https://developers.cloudflare.com/stream/uploading-videos/
- [S6] https://developers.cloudflare.com/stream/faq/
- [S7] https://developers.cloudflare.com/stream/manage-video-library/using-webhooks/
- [S8] https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/
- [S9] https://developers.cloudflare.com/stream/viewing-videos/using-own-player/
- [S10] https://developers.cloudflare.com/stream/edit-videos/adding-additional-audio-tracks/
- [S11] https://developers.cloudflare.com/api/resources/stream/subresources/audio_tracks/
- [S12] https://developers.cloudflare.com/stream/edit-videos/adding-captions/
- [S13] https://developers.cloudflare.com/stream/viewing-videos/displaying-thumbnails/
- [S14] https://developers.cloudflare.com/stream/edit-videos/video-clipping/
- [S15] https://developers.cloudflare.com/stream/changelog/
- [S16] https://www.cloudflare.com/service-specific-terms-developer-platform/ (updated 2026-12-14)
- [S17] https://www.cloudflare.com/service-specific-terms-application-services/ (updated 2026-12-14)
- [S18] https://blog.cloudflare.com/updated-tos/ (2023-05-16)
- [S19] https://developers.cloudflare.com/fundamentals/reference/policies-compliances/delivering-videos-with-cloudflare/
- [S20] https://developers.cloudflare.com/r2/pricing/
- [S21] https://developers.cloudflare.com/r2/api/s3/api/
- [S22] https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- [S23] https://developers.cloudflare.com/r2/buckets/public-buckets/
- [S24] https://developers.cloudflare.com/r2/platform/limits/
- [S25] https://developers.cloudflare.com/workers/platform/pricing/
- [S26] https://www.mux.com/pricing
- [S27] https://www.mux.com/docs/pricing/video
- [S28] https://www.mux.com/docs/guides/add-alternate-audio-tracks-to-your-videos
- [S29] https://bunny.net/pricing/stream/
- [S30] https://bunny.net/pricing/
- [S31] https://bunny.net/pricing/storage/
- [S32] https://bunny.net/docs/stream/multi-audio
- [S33] https://aws.amazon.com/mediaconvert/pricing/
- [S34] https://aws.amazon.com/cloudfront/pricing/
- [S35] https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/
- [S36] https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html
- [S37] https://aws.amazon.com/s3/pricing/ (GET $0.0004/1k only; storage table didn't render)
- [S38] https://ffmpeg.org/ffmpeg-formats.html (hls muxer: `var_stream_map`, `agroup`, `language`, `default`, `sgroup`, `master_pl_name`, `hls_segment_type`, `hls_fmp4_init_filename`, `hls_time`, `independent_segments`)
- [S39] https://ffmpeg.org/ffmpeg-filters.html (loudnorm, silencedetect, blackdetect, blackframe, freezedetect, afftdn)
- [S40] https://ffmpeg.org/ffprobe.html
- [S41] https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices
- [S42] https://developer.android.com/media/media3/exoplayer/hls
- [S43] https://raw.githubusercontent.com/video-dev/hls.js/master/docs/API.md ; https://api.github.com/repos/video-dev/hls.js/releases/latest ; https://raw.githubusercontent.com/video-dev/hls.js/master/LICENSE
- [S44] https://pub.dev/packages/video_player/changelog ; https://pub.dev/api/packages/video_player ; https://pub.dev/documentation/video_player/latest/video_player/VideoPlayerController-class.html ; https://pub.dev/documentation/video_player_platform_interface/latest/video_player_platform_interface/VideoAudioTrack-class.html
- [S45] https://pub.dev/packages/media_kit
- [S46] https://productionadvice.co.uk/td1008/ (2021-10-01, summary of AES TD1008)
- [S47] https://www.hetzner.com/cloud/ ; https://www.hetzner.com/cloud/cost-optimized ; https://www.hetzner.com/cloud/regular-performance
- [S48] https://docs.fly.io/about/pricing
- [S49] https://render.com/pricing
- [S50] https://railway.com/pricing
- [S51] https://neon.com/pricing ; https://neon.com/docs/introduction/plans
- [S52] https://supabase.com/pricing
- [S53] https://sentry.io/pricing/
- [S54] https://docs.sentry.io/platforms/javascript/guides/nestjs/ ; https://docs.sentry.io/platforms/javascript/guides/node/opentelemetry/
- [S55] https://grafana.com/pricing/
- [S56] https://grafana.com/docs/alloy/latest/
- [S57] https://opentelemetry.io/docs/languages/js/getting-started/nodejs/
- [S58] https://docs.bullmq.io/guide/going-to-production
