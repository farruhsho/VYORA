# Models for brief 7: what exists, what fits this laptop, what it costs

Checked on 2026-12-17 on official pages (Qwen GitHub, Hugging Face model cards and API, Qwen Cloud changelog, Alibaba Model Studio docs and price page, Anthropic docs). Rows marked **R16** are copied from [models-video-image-2026-12.md](models-video-image-2026-12.md) (checked 2026-12-16) and were not re-opened today. `INFERENCE` = our arithmetic. Nothing was downloaded, installed, generated or bought; no account was opened.

Machine-readable result: [production/models/registry.json](../../production/models/registry.json) (58 entries) and [production/models/profiles.json](../../production/models/profiles.json).

## 1. Short answers to brief 7

1. **Qwen4-Max** exists, hosted only (`qwen4-max`, listed 2026-11-16). 1,000,000-token context, up to 262,144 output tokens in thinking mode, text + image + video in, text out. $1.50 in / $4.50 out per 1M tokens (Singapore). No open weights, no snapshot id: the alias can change under us, so the router logs what was served.
2. **Qwen4-35B-A3B** exists, open, Apache-2.0 (Qwen/Qwen4-35B-A3B, 2026-12-03 on Hugging Face; changelog 2026-12-04). It is bigger than its name: 35B MoE (3B active) **plus a 20B n-gram "engram" table plus 2B MTP = 57B stored parameters**. Hosted copy `qwen4-35b-a3b` costs $0.06 / $0.36 per 1M tokens.
3. **Does Qwen4-35B-A3B run on this laptop? No.** The smallest published GGUF set is 21.27 GB (Unsloth UD-IQ1_S, 9,752,076,384 + 11,520,258,240 bytes for the engram table; https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main, read 2026-12-17 in the review; the registry entry UD-IQ2_XXS is 11.88 + 11.52 = 23.40 GB); the official llama.cpp Q4_K_M set is 32.90 GB. Free disk on C: was 6.4-16 GB during this session, VRAM is 8 GB, free RAM was 3.4 GB at the check, and no llama.cpp, Ollama or LM Studio is installed. Use the hosted copy, or a bigger machine.
4. **"Qwen3.8" is real**, but not small: hosted `qwen3.8-max`, `qwen3.8-flash`, `qwen3.8-omni-flash`; open Qwen3.8-27B (dense, Apache-2.0), Qwen3.8-2.4T-A95B and Qwen3.8-Flash-Next (180B stored, licence "qwen-community-1.0", not Apache). **None fits 8 GB.** The newest small open Qwen LLMs are **Qwen3.5-9B / 4B / 2B / 0.8B** (2026-02, Apache-2.0). Qwen3.5-9B Q4_K_M is 5.68 GB and is the local text model in the `local-free` profile (not run yet: llama.cpp is not installed).
5. **Qwen-Image-3.0 and 3.0-Pro** exist, hosted only (`qwen-image-3.0`, `qwen-image-3.0-pro`, 2026-08-04). $0.03 per image; Pro $0.04 (1K) / $0.075 (2K). Up to 2048x2048 and 3 reference images (R16). No weights. The open Qwen images are Qwen-Image-2512 (text to image) and Qwen-Image-Edit-2511 (multi-image edit with better character consistency), both Apache-2.0, both 20B: the fp8 file alone is 20.43 GB, so neither fits here today.
6. **Qwen audio.** Open: Qwen3-TTS 12Hz 1.7B VoiceDesign/Base/CustomVoice and 0.6B (Apache-2.0, 10 languages incl. Russian; VoiceDesign is what we use), Qwen3-ASR 1.7B/0.6B + ForcedAligner (Apache-2.0, 30 languages incl. Russian), Qwen3-Omni-30B-A3B (Apache-2.0, speech out in 10 languages incl. Russian, but 78.85 GB GPU memory for a 15-s video: rejected here). Hosted: `qwen-audio-3.1-tts-flash`, `-tts-plus`, `-asr-flash`, `qwen3.8-omni-flash`.
7. **Wan 2.2** open variants (all Apache-2.0): T2V-A14B, I2V-A14B, TI2V-5B, S2V-14B (speech-driven), Animate-14B, and the newer **Animate-2-14B** (2026-07-14). Only **TI2V-5B** runs on this laptop (measured, it is what the series uses). The 14B models need 14-18 GB per fp8/int8 file (two files for T2V and I2V) and the Wan README asks for 80 GB VRAM for its own single-GPU script.
8. **Wan 3.0 and Wan 3.0 Prime** exist, hosted only (`wan3.0-video`, `wan3.0-video-prime`). The changelog settles research's open question: invite-only 2026-08-06, **general availability 2026-08-24**. 2-30 s, 480P-1080P, 30 fps, native audio, t2v/i2v/r2v/extend/edit (R16). $0.10 / $0.20 per second at 720P / 1080P; Prime $0.14 / $0.28. No weights.
9. **HappyWan and HappyWan Prime exist.** A general web search finds little, but the Qwen Cloud changelog lists `happywan` and `happywan-prime` on 2026-12-07 and `happywan-prime-us` on 2026-12-08, and the Model Studio API reference documents them. Hosted only. 2-45 s, 24 fps, 480P/720P/1080P (Prime also 4K and 4K HDR), 9:16, up to 50 reference images + 10 videos + 10 audio clips, first/last frame, extend, edit, audio track on by default. **Speech, dialogue and their languages are not documented**: Russian must be benchmarked. $0.10 / $0.20 per second at 720P / 1080P (Singapore), $0.083 / $0.165 in the global scope; Prime $0.14 / $0.28. Endpoint only on the workspace domain, async, outputs live 24 h.
10. **Names that do not exist:** "Qwen 4.5" and "Qwen 2.2" (Hugging Face search of the Qwen org returns nothing; not in the changelog or the Qwen4 README). No open Wan 3.0, no open Qwen-Image-3.0, no open Qwen4-Max, no small Qwen3.8.
11. **Claude** (for the `claude_cli` and `anthropic_api` providers): `claude-opus-5-5` ($4 / $20), `claude-sonnet-5-5` ($2 / $10), `claude-haiku-5-5` (from $0.10 / $0.50). All 1M context, 128K output, ids are pinned snapshots. Through the CLI the cost is the plan's quota, not per token, which is why brief 7 exists.

## 2. Names in brief 7: real or not

| Name in brief 7 | Real? | Exact id | Weights | Status in registry |
|---|---|---|---|---|
| Qwen4-Max | Yes | `qwen4-max` | Hosted only | candidate (qwen-cloud, claude-first) |
| Qwen4-35B-A3B | Yes | Qwen/Qwen4-35B-A3B, hosted `qwen4-35b-a3b` | Open, Apache-2.0 | candidate; local GGUF: does not fit |
| "Qwen3.8 models" | Yes, large only | `qwen3.8-max`, `qwen3.8-flash`, `qwen3.8-omni-flash` (hosted); Qwen3.8-27B, -2.4T-A95B, -Flash-Next (open) | Mixed | candidate / unverified |
| Small replacement for 8 GB | - | Qwen/Qwen3.5-9B, Qwen3.5-4B (GGUF by Unsloth) | Open, Apache-2.0 | candidate, in local-free |
| Qwen-Image-3.0 / -Pro | Yes | `qwen-image-3.0`, `qwen-image-3.0-pro` | Hosted only | candidate |
| Qwen audio and speech | Yes | Qwen3-TTS, Qwen3-ASR, Qwen3-Omni (open); `qwen-audio-3.1-*`, `qwen3.8-omni-flash` (hosted) | Mixed | VoiceDesign pinned; rest candidate; Omni local rejected |
| Wan 2.2 | Yes | T2V-A14B, I2V-A14B, TI2V-5B, S2V-14B, Animate-14B, Animate-2-14B | Open, Apache-2.0 | TI2V-5B pinned; others candidate (do not fit disk) |
| Wan 3.0 / Prime | Yes | `wan3.0-video`, `wan3.0-video-prime` | Hosted only | candidate |
| HappyWan / Prime | Yes | `happywan`, `happywan-prime`, `happywan-prime-us` | Hosted only | candidate |
| Qwen 4.5 | **No** | - | - | rejected, `not_found` |
| Qwen 2.2 | **No** (likely Wan 2.2) | - | - | rejected, `not_found` |

Also real and newer than research knew: hosted `wan2.7-t2v-2026-06-12` / `wan2.7-r2v-2026-06-12` (changelog 2026-07-01) and open Wan-Dancer-14B. Not added to the registry (not asked for, not read).

## 3. Hardware: this machine and each model

**This machine, measured 2026-12-17:** RTX 4070 Laptop GPU 8 GB, i7-13650HX, 15.6 GB RAM (3.4 GB free at 2026-12-17 during the shoot), C: free 16 GB by `df` and 6.4 GB by `Get-PSDrive` a few minutes later (the shoot and the page file move it), D: 2.1 GB. No Ollama, llama.cpp or LM Studio. The GPU is held by the series shoot (GPU_LOCK.txt).

| Model | Files (upstream sizes, read today) | Fits here? | Runtime |
|---|---|---|---|
| FLUX.2 klein 4B fp8 + Qwen3-4B fp8 encoder + VAE | 4.07 + 5.63 + 0.34 GB | **Yes, measured**: 32-67 s per 1088x1920 still | ComfyUI 0.49 |
| Wan 2.2 TI2V-5B fp16 + umt5 fp8 + VAE + LongLive LoRAs | 10.00 + 6.74 + 1.41 + 1.93 GB | **Yes, measured**: ~100 s per 3-s 704x1280 shot | ComfyUI 0.49 |
| Qwen3-TTS 1.7B VoiceDesign | 8.35 GB folder (resharded) | **Yes, measured**: 4.0-4.5 GB VRAM, 10-41 s per line | Python |
| LatentSync 1.5 (fp16) + sd-vae | 2.54 + 0.33 GB | **Yes, measured**: 3.3 GB VRAM, 2 min 38 s per 3.7 s of speech | Python |
| Whisper large-v3-turbo | 1.62 GB | Yes (in use) | Python / whisper.cpp |
| ACE-Step 1.5 turbo | 10.03 GB, **deleted** to free disk | Yes when re-downloaded (sha256 pinned) | ComfyUI |
| Qwen3.5-9B Q4_K_M + vision projector | 5.68 + 0.92 GB | Yes by size, **not run** (no llama.cpp; GPU busy) | llama.cpp |
| Qwen3.5-4B Q4_K_M | 2.74 GB | Yes by size, not run; CPU-only possible | llama.cpp |
| Qwen4-35B-A3B, smallest GGUF (UD-IQ1_S; the registry lists UD-IQ2_XXS at 23.40 GB) | 9.75 + 11.52 (engram) = 21.27 GB | **No**: disk; the engram table sits in system RAM with the documented `-ot per_layer_token_embd=CPU` | llama.cpp (Qwen4 support, PR #33626) |
| Qwen4-35B-A3B Q4_K_M (ggml-org) | 32.90 GB + 0.61 GB mmproj | **No** | llama.cpp |
| Qwen3.8-27B | not read; 27B dense ≈ 13.5 GB at 4 bits (INFERENCE) | No | Python / llama.cpp |
| Qwen-Image-2512 fp8 | 20.43 GB + text encoder | No (disk) | ComfyUI |
| Wan 2.2 T2V-A14B or I2V-A14B fp8 | 2 x 14.29 GB | No (disk); lab measured ~41 GB free needed for its w4a8 route | ComfyUI |
| Wan 2.2 S2V-14B fp8 | 16.39 GB | No (disk) | ComfyUI |
| Wan 2.2 Animate-14B int8 | 18.41 GB | No (disk) | ComfyUI |
| Qwen3-Omni-30B-A3B | card: 78.85 GB GPU for 15 s of video | No | Python |

What it would take to run Qwen4-35B-A3B locally (not done, needs the founder): about 25-35 GB of free disk, llama.cpp with Qwen4 support installed, the shoot's RAM back, and an offload test. Unsloth says a 3-bit run works on 18 GB RAM through its Desktop app with SSD offload; we did not test it and the laptop has 15.6 GB.

## 4. Licences

| Model | Licence | Commercial use for a worldwide product |
|---|---|---|
| FLUX.2 klein **4B** | Apache-2.0 | Yes. The **9B is non-commercial**: never swap it in |
| Wan 2.2 (all open variants, incl. Animate-2), LongLive-Plug LoRAs | Apache-2.0 | Yes |
| Qwen4-35B-A3B, Qwen3.5, Qwen3.8-27B, Qwen-Image-2512, Qwen-Image-Edit-2511, Qwen3-TTS, Qwen3-ASR, Qwen3-Omni | Apache-2.0 (cards) | Yes |
| Qwen3.8-Flash-Next | qwen-community-1.0 | Unknown: text not read |
| Qwen-Image-2.1 | not Apache-2.0 | Blocked by our earlier licence audit |
| LatentSync 1.5 | code Apache-2.0, weights OpenRAIL++ | Yes with use restrictions that must be passed on |
| Whisper large-v3-turbo | MIT | Yes |
| ACE-Step 1.5 | MIT (repack tagged Apache-2.0) | Yes; training data cannot be audited from outside |
| MuseTalk 1.5 | code MIT; stock face parser non-commercial | Rejected |
| Alibaba hosted (Qwen4-Max, Qwen-Image-3.0, Wan 3.0, HappyWan, HappyHorse) | Alibaba product terms, section 4.48 (R16) | Conditional: no ownership claim, no training on our data without consent, outputs may not train a competing model, label AI output where law requires |
| Claude | Anthropic commercial terms | Conditional; not re-read today |
| LTX-2.5 weights | LTX-2 licence (R16) | Paid licence from $10M annual revenue; AI marking must stay |

An engineer read these, not a lawyer.

## 5. Prices (list, USD, Singapore international unless noted) and cost per clip

| Model | Unit | Price |
|---|---|---|
| qwen4-max | 1M tokens in / out | 1.50 / 4.50 (global scope 1.413 / 4.24); free 1M tokens for 90 days |
| qwen4-35b-a3b | 1M tokens in / out | 0.06 / 0.36 |
| qwen3.8-flash | 1M tokens in / out | 0.15 / 0.47 |
| qwen-image-3.0 | image | 0.03 out; 0.003 per 1K input image; free 10 images |
| qwen-image-3.0-pro | image | 0.04 (1K), 0.075 (2K) |
| wan3.0-video | second | 0.05 / 0.10 / 0.20 (480P / 720P / 1080P); free 30 s |
| wan3.0-video-prime | second | 0.068 / 0.14 / 0.28 |
| happywan | second, input video too | 0.05 / 0.10 / 0.20; global scope 0.041 / 0.083 / 0.165 |
| happywan-prime | second out (in) | 0.068 (0.041) / 0.14 (0.084) / 0.28 (0.168) / 4K 0.51 (0.31) / 4K HDR 0.59 |
| wan2.2-i2v-flash / -plus (hosted open Wan) | second | 0.015 (480P), 0.036 (720P) / 0.02 (480P), 0.10 (1080P) |
| qwen-audio-3.1-tts-flash / -plus | 1M tokens / 10K chars | 0.23 in, 1.87 out / 0.30 |
| qwen-audio-3.1-asr-flash | 1M tokens in / out | 0.15 / 0.47 |
| claude-opus-5-5 / sonnet-5-5 / haiku-5-5 | 1M tokens in / out | 4 / 20; 2 / 10; 0.10 / 0.50 (prompts ≤100K) |
| Seedance 2.5, Kling 4.0, Veo 3.1, PixVerse V7, LTX-2.5, HappyHorse 1.1 | second | see registry (R16) |

**Cost per usable clip (INFERENCE from list prices, before tax and retakes beyond those stated):**

- One kept 5-s shot at 720P with 3 takes: Wan 3.0 or HappyWan 3 x 5 x 0.10 = **$1.50**; Prime **$2.10**. At 1080P: $3.00 / $4.20.
- The same shot locally (Wan 2.2 TI2V-5B): **$0 of money**. A 5-s take (704x1280x121) measured 249 s, so 3 takes take about 12.5 minutes of GPU plus 30-60 s for the still. RECIPE.md advises 3-s takes instead (73 frames, about 100 s each), because new people appear after about frame 80.
- One Qwen4-Max planning call of 20K tokens in and 10K out: 0.02 x 1.50 + 0.01 x 4.50 = **$0.075**.
- One Qwen-Image-3.0 still with 2 reference images: 0.03 + 2 x 0.003 = **$0.036**.
- The fair benchmark (brief 7: identical scenes in pipelines A-D) cannot be priced until the shot list exists; at 720P and 3 takes it is $0.30 per kept second for Wan 3.0 or HappyWan. Every paid run needs an entry in `production/authorizations.json` first.

## 6. Profiles

| Task | local-free (default, $0) | qwen-cloud | claude-first |
|---|---|---|---|
| text.reasoning / screenplay / critic | Qwen3.5-9B → 4B (local, not installed yet) | qwen4-max → qwen4-35b-a3b (hosted) → Qwen3.5-9B → 4B | Claude Opus 5.5 CLI → Opus 5.5 API → qwen4-max → Qwen3.5-9B → 4B |
| vision.review | Qwen3.5-9B + vision projector | qwen4-max → qwen4-35b-a3b → qwen3.8-omni-flash → Qwen3.5-9B | Opus CLI → API → qwen4-max → Qwen3.5-9B |
| image.t2i / edit | FLUX.2 klein 4B (pinned) | qwen-image-3.0 → 3.0-pro → klein 4B | as local-free |
| video.t2v / i2v | Wan 2.2 TI2V-5B (pinned) | wan3.0-video → happywan → TI2V-5B | as local-free |
| video.r2v / extend / edit | - | happywan → wan3.0-video | - |
| speech.tts | Qwen3-TTS VoiceDesign (pinned) | same (voices are locked to their anchors) | same |
| speech.stt | Whisper large-v3-turbo | Whisper → qwen-audio-3.1-asr-flash | same as local-free |
| lipsync, music | LatentSync 1.5, ACE-Step 1.5 (pinned) | same | same |

A chain is an explicit fallback list of exact keys. The router never swaps in another version or family on its own. Paid keys need a grant in `production/authorizations.json`; without one the runner refuses any call priced above 0. Keys without credentials report "awaiting configuration". The `local-free` text chain also waits for llama.cpp, which must not be installed today.

## 7. Registry conventions

- **Key** = `provider.family@version`, exactly, like `AiModel.key` (the router in `production/dastovia_production/registry.py` refuses anything else). `family` is the short family (`qwen4`, `wan`, `happywan`, `claude`); `version` carries the variant plus the snapshot: the provider's snapshot when one exists (`seedance@2.5-260628`, `claude@opus-5-5`), else the date the id first appeared in the Qwen Cloud changelog (`qwen4@max-2026-11-16`, `wan@3.0-video-2026-08-24`), else `listed-2026-12-17`. Local models name the exact file set (`flux2@klein-4b-fp8`, `qwen3.5@9b-gguf-q4_k_m-unsloth`). Claude through the CLI ends in `-cli` (`claude@opus-5-5-cli`). The exact API id is in `providerModelId`. A different file or a provider update is a new key.
- **pinned** (9): only what production uses today: FLUX.2 klein 4B, Wan 2.2 TI2V-5B + LongLive, Qwen3-TTS VoiceDesign, LatentSync 1.5, Whisper large-v3-turbo (HF and whisper.cpp), Whisper tiny, ACE-Step 1.5 (weights deleted, sha256 kept), Claude Opus 5.5 through the CLI. **rejected** (4): MuseTalk 1.5, Qwen3-Omni local, "Qwen 4.5", "Qwen 2.2". **unverified** (2): Qwen3.8-Flash-Next (licence unread), Wan 2.2 Animate-2 (not tried). Everything else **candidate**.
- **sha256**: upstream Hugging Face LFS hashes where read today; local byte counts of the pinned ComfyUI files equal the upstream sizes. Local files were not re-hashed: hashing 30 GB would compete with the shoot, whose ComfyUI streams weights from disk.
- `benchmark.runs` holds only our own measurements from `vyora-lab/results/RECIPE.md` and `kit-cinematic/STACK.md`. No pipeline A-D comparison has been run.

## 8. Not verified, open

- HappyWan speech: whether `audio: true` yields lip-synced dialogue, and in which languages. Only a paid test answers it.
- Wan 3.0 details (duration, 30 fps, reference counts, native audio) are R16; prices and GA status were re-read today.
- Qwen-Image-3.0 reference count and size limits are R16.
- Qwen4-Max quality in Russian, and whether `qwen4-max` changes silently (no snapshot id).
- Qwen3.5-9B for Russian screenplay work: never run. Context limit for the 4B not read.
- The Qwen3.8-Flash-Next licence text; Qwen3.8-27B GGUF sizes; hosted `qwen3.8-27b` price.
- Endpoints of the competitive hosted models are left null; adapters must read each API reference.

## 9. Sources (opened 2026-12-17 unless marked)

| Source | URL |
|---|---|
| Qwen4 README | https://github.com/QwenLM/Qwen4 |
| Qwen Cloud model changelog | https://docs.qwencloud.com/changelog/models |
| Model Studio price page | https://www.alibabacloud.com/help/en/model-studio/model-pricing |
| qwen4-max page | https://www.alibabacloud.com/help/en/model-studio/qwen4-max.md |
| Model Studio base URLs | https://www.alibabacloud.com/help/en/model-studio/base-url |
| HappyWan model page | https://www.alibabacloud.com/help/en/model-studio/happywan |
| HappyWan API reference | https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference |
| Qwen org on Hugging Face (API list) | https://huggingface.co/api/models?author=Qwen&sort=createdAt&direction=-1&limit=120 |
| Qwen4-35B-A3B card | https://huggingface.co/Qwen/Qwen4-35B-A3B |
| Qwen4-35B-A3B quantizations (search) | https://huggingface.co/api/models?search=Qwen4-35B-A3B&sort=downloads&direction=-1&limit=60 |
| ggml-org GGUF file list | https://huggingface.co/api/models/ggml-org/Qwen4-35B-A3B-GGUF/tree/main |
| Unsloth GGUF, README and engram README | https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF , .../raw/main/engram/README.md |
| Qwen3.5-9B card; Unsloth GGUF lists 9B and 4B | https://huggingface.co/Qwen/Qwen3.5-9B , https://huggingface.co/api/models/unsloth/Qwen3.5-9B-GGUF/tree/main , https://huggingface.co/api/models/unsloth/Qwen3.5-4B-GGUF/tree/main |
| Qwen3.8-27B, Qwen3.8-Flash-Next cards | https://huggingface.co/Qwen/Qwen3.8-27B , https://huggingface.co/Qwen/Qwen3.8-Flash-Next |
| Qwen-Image-2512, Edit-2511 cards; Comfy repack sizes | https://huggingface.co/Qwen/Qwen-Image-2512 , https://huggingface.co/Qwen/Qwen-Image-Edit-2511 , https://huggingface.co/api/models/Comfy-Org/Qwen-Image_ComfyUI/tree/main/split_files/diffusion_models |
| Qwen3-TTS VoiceDesign, Qwen3-ASR, Qwen3-Omni cards | https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign , https://huggingface.co/Qwen/Qwen3-ASR-1.7B , https://huggingface.co/Qwen/Qwen3-Omni-30B-A3B-Instruct |
| Wan 2.2 README | https://github.com/Wan-Video/Wan2.2 |
| Wan-AI on Hugging Face (API list); Animate-2 card | https://huggingface.co/api/models?author=Wan-AI&sort=createdAt&direction=-1&limit=60 , https://huggingface.co/Wan-AI/Wan2.2-Animate-2-14B |
| Comfy-Org Wan 2.2 repack (sizes, sha256) | https://huggingface.co/api/models/Comfy-Org/Wan-2.2/tree/main/split_files/diffusion_models (also /text_encoders, /vae) |
| FLUX.2 klein 4B card and fp8 file list; klein VAE; Qwen3-4B encoder | https://huggingface.co/black-forest-labs/FLUX.2-klein-4B , https://huggingface.co/api/models/black-forest-labs/FLUX.2-klein-4b-fp8/tree/main , https://huggingface.co/api/models/Comfy-Org/Flux-2-Klein-4B/tree/main/split_files/vae , https://huggingface.co/api/models/Comfy-Org/Z-Image-Turbo/tree/main/split_files/text_encoders |
| Claude models overview | https://platform.claude.com/docs/en/about-claude/models/overview.md |
| Lab measurements and licences (2026-12-17) | `C:/project/vyora-lab/results/RECIPE.md`, `kit-cinematic/STACK.md`, `episodes/rang-pepel/LICENSES.md`, `toolkit/LICENSES.md` |
| R16 rows | [models-video-image-2026-12.md](models-video-image-2026-12.md), [models-voice-music-2026-12.md](models-voice-music-2026-12.md), [audio-lipsync-llm.md](audio-lipsync-llm.md) (2026-12-16) |
