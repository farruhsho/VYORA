# Open-weight video, image and lip-sync models for the RTX 4070 Laptop (8 GB VRAM, 15.6 GB RAM)

Checked 2026-12-20 against the Hugging Face API file listings (exact bytes). Nothing downloaded for this check. Only Wan 2.2 TI2V-5B, FLUX.2 klein 4B and LatentSync 1.5 are measured on this laptop; the other fit verdicts are inferences.

## Ranking for photoreal emotional image-to-video close-ups

VIDEO, best first for photoreal emotional image-to-video close-ups on this laptop (RTX 4070 8 GB, 15.6 GB RAM, 19 GB free disk):

1) Wan 2.2 I2V-A14B GGUF, Q5_K_M as already being downloaded, or Q4_K_M. Add the lightx2v 260412 rank-64 4-step LoRAs (1.26 GB). Apache-2.0, the best open faces and motion, keyframe-locked, half of it already on disk. Run at 480P to 576x1024. One expert runs at a time, so RAM is the limit.
2) InfiniteTalk Single on Wan2.1-I2V-14B-480P Q4_K_M, for SPEAKING close-ups. Apache-2.0. The whole head, eyes and shoulders move with the line, not just the mouth. It needs ComfyUI-WanVideoWrapper and about 13-16 GB of disk, which only fits after other files are cleaned up.
3) HunyuanVideo 1.5 I2V 720p cfg-distilled, Q5_K_M GGUF (6.12 GB, the only strong denoiser that fits fully in VRAM). Quality is close to Wan 14B. Blocked for EU, UK and Korean audiences by its licence.
4) Kandinsky 6.0 Lite distill, MIT. A 3B model that makes video, audio and lip sync together, and fits by size. Untested; its 16.6 GB bf16 text encoder strains RAM.
5) Wan 2.2 TI2V-5B, the current measured fallback. Fast, but faces drift and it looks cheap.
6) SkyReels V2 I2V-14B-720P Q3/Q4. A single file, so easier on RAM than the A14B pair, but older.
7) Wan 2.2 S2V-14B, noxalis q4_k. Speech-driven medium and wide shots; lip accuracy is below InfiniteTalk.
8) LongCat-Video-Avatar 1.6 and SkyReels V3 A2V, for long talking shots. Borderline at 8 GB.
9) HuMo 1.7B: fits by size, low quality ceiling.
10) LTX-2.3 Q2/Q3: tight, slow, Lightricks licence.

Do not use on this laptop: LTX-2.5, MiniMax-H3, SANA-Video 2.5, MOVA, Step-Video, MAGI-1, Kandinsky 6 Pro, Wan-Dancer, FramePack (RAM, and the Hunyuan licence), CogVideoX, Mochi, LTX-Video 0.9.8, and the Remix merges (unclear provenance).

LIP SYNC on existing footage: LatentSync 1.5 (measured) now. LatentSync 1.6 officially needs 18 GB VRAM, so it is risky here. MuseTalk is rejected.

IMAGE keyframes: Z-Image-Turbo (Apache-2.0, 6.5 GB to add) is the first upgrade over FLUX.2 klein 4B. Qwen-Image-Edit-2511 is the one for identity lock, if disk allows. FLUX.2 klein 9B is for internal tests only (non-commercial). FLUX 3 klein is on hold until its licence is read.

## Models

| Model | Kind | Params | Best quant for this laptop | Download GB | Full GB | Fits 8 GB | Licence | Commercial | Max res | Clip | Quality |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Wan 2.2 I2V-A14B (MoE, image-to-video from keyframe) - main quality upgrade | video | 2 x 14B experts (27B total, 14B active per step) | Q5_K_M x2 = 2 x 10,792,055,296 B = 21.58 GB (HighNoise already complete on disk, LowNoise downloading) or Q4_K_M x2 = 2 x 9,651,728,896 B = 19.30 GB; Q3_K_M x2 = 2 x 7,176,106,496 B = 14.35 GB. 4-step LoRAs 2 x 630,695,648 B = 1.26 GB. Reuses umt5 fp8 and VAE on disk. | 10.52 | 57.16 | Likely, with ComfyUI offload: one expert runs at a time. RAM (15.6 GB) is the limit and Q5_K_M will use the page file. Not measured. Remaining download is about 10.5 GB of LowNoise Q5_K_M; free disk is 19 GB. | Apache-2.0 | yes | 480P / 720P (720x1280 vertical), 16 fps | about 5 s (81 frames) | Best open photoreal I2V for faces, motion and light. Use 480P to 576x1024 on this laptop, with the 260412 4-step LoRA for speed. |
| InfiniteTalk Single (MeiGen) on Wan 2.1 I2V-14B-480P - speaking close-ups | lipsync-video | 14B base + about 2.7B audio adapter | Base Q4_K_M 11,341,184,384 B + Single_Q4_K_M 1,403,374,240 B = 12.74 GB (Single_Q8 2,646,330,016 B); light option: base Q3_K_M 8,587,033,984 B + adapter Q4 = 9.99 GB; plus clip_vision_h 1.26 GB, wav2vec2 0.19 GB, lightx2v 480p LoRA 0.74 GB | 14.93 | 43.23 | Plausible with the wrapper's block swap; slow (minutes per second of 480p). Not measured. | Apache-2.0 | yes | 480p (720p base exists, too heavy) | unlimited (streams over the audio) | Best open option for emotional dialogue: head, eyes, shoulders and expression follow the speech. Russian accuracy is untested because the wav2vec2 is Chinese-trained. Supersedes MultiTalk. |
| HunyuanVideo 1.5 I2V (720p cfg-distilled GGUF) | video | 8.3B DiT + Qwen2.5-VL-7B encoder + byT5 + SigCLIP | hunyuanvideo1.5_720p_i2v_cfg_distilled-Q5_K_M.gguf 6,121,288,928 B + qwen_2.5_vl_7b_fp8_scaled 9.38 + byt5 0.44 + VAE 2.52 + sigclip 856,505,640 B; alt 480p step-distilled fp8 8,335,127,098 B | 19.32 | 37.05 | Yes with offload: the Q5 denoiser fits fully in VRAM and the encoder sits in RAM. Not measured. | Tencent Hunyuan Community License: commercial use allowed only in the Territory (EU, UK and South Korea excluded); separate licence above 100M MAU | no | 480p / 720p; 1080p via SR model | about 5 s (121 frames) at 24 fps, no audio | Best quality per GB that truly fits. commercialOk is false only because a global web release would reach the excluded territories; a Kyrgyzstan-only launch could use it. |
| Kandinsky 6.0 Video Lite distill 5s (TI2AV) | video | 3B DiT + Qwen2.5-VL-7B + CLIP + audio VAE/vocoder | transformer-Q8_0.gguf 3,391,571,040 B (or bf16 6,381,599,096 B) + text_encoder 5 shards 16.58 GB + text_encoder_2 0.49 + vae 0.99 + audio_vae 1.71 + vocoder 0.49 | 23.65 | 26.68 | Likely for the DiT; the 16.6 GB bf16 text encoder is the RAM pressure point. Not measured. | MIT | yes | 480x864 base; SR pipeline to 1080p | 5 s at 24 fps with synchronized audio and lip sync | The lightest single model that does image to video with speech. Lite quality is below the big models; Russian speech is unverified. |
| Wan 2.2 TI2V-5B (already in use) | video | 5B dense | fp16 9,999,658,848 B (on disk) or Q8_0 5,400,179,040 B; turbo Q8_0 5,404,990,176 B | 0 | 10 | Yes, measured: about 100 s per 3 s 704x1280 shot with LongLive 4-step LoRAs | Apache-2.0 | yes | 720P (704x1280), 24 fps | about 5 s; recipe uses 3 s takes | The weakest model in the family: faces drift and motion is soft. Keep it as the fast fallback. |
| Wan 2.2 I2V-A14B lightx2v 4-step distilled 720p build 260412 (pre-merged GGUF) | video | 2 x 14B (distilled) | Q4_K_M x2 = 2 x 9,661,569,664 B = 19.32 GB; Q3_K_M x2 = 2 x 7,185,947,264 B = 14.37 GB | 19.32 | 57.16 | Same footprint as base I2V-A14B; not measured | Apache-2.0 upstream (lightx2v); the GGUF repo has no licence tag | yes | 720P, 16 fps | about 5 s | Alternative to base plus LoRA; do not download both. Since the base Q5 is already half on disk, the LoRA route is cheaper. |
| SkyReels V2 I2V-14B-720P (film-trained, single file) | video | 14B | Q3_K_M 8,105,999,744 B; Q4_K_M 10,860,150,144 B | 10.86 | 32.8 | Plausible with offload; easier on RAM than the A14B pair. Not measured. | Skywork Community License (commercial use supported under its terms) | yes | 720P, 24 fps | about 4-5 s; the DF variant extends | Older (2025-04); generally behind Wan 2.2 I2V-A14B. A fallback if RAM is exhausted. |
| Wan 2.2 S2V-14B (speech-to-video) | lipsync-video | about 16B incl. audio blocks | noxalis q4_k 9,412,520,288 B + wav2vec2 630,997,322 B = 10.04 GB; QuantStack Q3_K_M 11,386,074,720 B, Q4_K_M 13,861,697,120 B | 10.04 | 32.59 | Plausible with offload; not measured | Apache-2.0 | yes | 480P-720P, 16 fps | follows the audio, chained segments | Better for medium and wide speaking shots with body motion; lip accuracy is below InfiniteTalk. English wav2vec2, so Russian is untested. |
| LongCat-Video-Avatar 1.6 (Meituan) | lipsync-video | about 13.6B + Whisper-large-v3 + umT5 | 1.6 int8_convrot 15,973,977,752 B + umt5 int8 5,690,749,617 + whisper 1,273,994,472 + dmd LoRA 1,261,613,464; v1.5 GGUF Q3_K_S 9,685,509,120 / Q2_K 8,341,103,616 | 24.2 | 48.94 | Borderline: no file under 8 GB; heavy streaming from RAM. Not measured. | MIT | yes | 480p/720p class | long (card claims over 10 minutes) | Strong open talking-person model; too heavy for disk right now. |
| SkyReels V3 A2V-19B (talking avatar) | lipsync-video | 19B | a2v Q3_K_M 9,660,247,616 B; plus Chinese wav2vec2 about 0.38 GB | 10.04 | 37.76 | Uncertain; ComfyUI node support for the GGUF not verified | Skywork Community License (commercial use supported) | yes | 720P (540P/480P low-VRAM) | up to 200 s | Long lip-synced dialogue; Chinese audio encoder, Russian untested. |
| SkyReels V3 R2V-14B (multi-reference identity) | video | 14B | r2v Q3_K_M 7,648,958,784 B; Q4_K_M 10,124,581,184 B | 10.12 | 28.58 | Plausible with offload; ComfyUI support unverified | Skywork Community License | yes | 720P, 24 fps | 5 s | Identity from several reference photos; useful for the Character Bible. |
| HuMo (ByteDance) 1.7B / 17B | lipsync-video | 17B and 1.7B | 1.7B fp16 3,483,511,088 B + whisper 1,693,870,272 B = 5.18 GB; 17B Q4_K_M 11,454,319,232 B | 5.18 | 34.11 | 1.7B yes by size; 17B with offload. Neither measured. | Apache-2.0 | yes | 480P / 720P | about 4 s per pass | Multilingual Whisper encoder may handle Russian better. 1.7B is a cheap experiment. |
| Wan 2.2 Animate-2-14B (performance transfer; supersedes Animate-14B) | video | about 17B | TURBO Q3_K_M 8,584,584,160 B + clip_vision_h 1,264,219,396 B | 9.85 | 32.79 | Likely with offload; not measured | Apache-2.0 | yes | 480P / 720P | follows the driving video | Most believable emotion, but it needs a consented recorded actor performance for every shot. |
| LTX-2.3 (22B audio-video) | video | 22B DiT + Gemma 3 12B | distilled-1.1 Q2_K 7,935,826,976 B or Q3_K_S 9,741,626,400 B + gemma_3_12B_it_fp4_mixed 9,447,702,218 B + connectors 2.31 + VAEs 1.82 | 23.32 | 70.53 | Tight; lowvram streaming, slow. Not measured. | LTX-2 Community License (free commercial use under $10M revenue) | yes | about 1080p with upscaler | about 5-10 s, 24 fps, with audio | Native audio and audio-to-video; too heavy for the current disk. |
| Wan 2.2 T2V-A14B (text-to-video) | video | 2 x 14B MoE | Q4_K_M x2 = 2 x 9,650,090,496 B = 19.30 GB | 19.3 | 57.15 | Like I2V-A14B; not measured | Apache-2.0 | yes | 480P / 720P | about 5 s | No keyframe, so no identity lock. Skip it for close-ups. |
| FantasyTalking (AMAP) | lipsync-video | about 1.7B adapter on Wan2.1-I2V-14B-720P | adapter 1,684,038,568 B + base Q4_K_M 11,341,184,384 B + clip_vision_h + wav2vec2-base | 14.67 | 36.64 | With offload, slow; not measured | Apache-2.0 | yes | 720p base | about 5 s | Behind InfiniteTalk. |
| MultiTalk (MeiGen) | lipsync-video | about 2.7B adapter on Wan2.1-I2V-14B | adapter 2,712,714,720 B + same base as InfiniteTalk | 16.25 | 43.23 | Same as InfiniteTalk; not measured | Apache-2.0 | yes | 480p | about 5-15 s | Superseded by InfiniteTalk Multi. |
| OmniAvatar 14B | lipsync-video | 1.24 GB adapter on Wan2.1-T2V-14B | pytorch_model.pt 1,237,642,762 B + bf16 base | 11.74 | 30.67 | No on this laptop: the bf16 base exceeds 15.6 GB RAM | Apache-2.0 | yes | 480p | about 5 s chunks | No practical path here. |
| LatentSync 1.5 (current pinned) | lipsync-video | about 1.3B UNet + Whisper tiny | fp16 2,536,063,656 B (on disk) | 0 | 5.07 | Yes, measured: 3.3 GB VRAM, 2 min 38 s per 3.7 s | Code Apache-2.0, weights OpenRAIL++ | yes | 256x256 face crop | any | Blurry teeth and lips; only the mouth moves. |
| LatentSync 1.6 | lipsync-video | same architecture at 512x512 | latentsync_unet.pt 5,072,222,488 B (about 2.54 GB as fp16) + whisper/tiny.pt 75,572,083 B | 5.15 | 5.07 | Officially no (README: 18 GB); fp16 with tiling is untested and risky | OpenRAIL++ | yes | 512x512 face crop | any | Sharper mouth than 1.5 if it fits. |
| MuseTalk 1.5 | lipsync-video | about 0.9B | musetalkV15/unet.pth 3,400,074,924 B | 3.4 | 3.4 | Yes (measured earlier) | Code MIT; stock face parser non-commercial | no | 256x256 | any | Rejected 2026-12-17. |
| Community merge: Wan 2.2 Remix I2V v3.0 GGUF | video | 2 x 14B MoE | Q4_K_M x2 = 2 x 9,651,728,896 B = 19.30 GB | 19.3 | 57.16 | Same as I2V-A14B; not measured | Tagged Apache-2.0; merged LoRAs of unknown provenance | no | 720P | about 5 s | A/B test only; not for release. |
| MiniMax-H3 (FL2VA / Ref2VA) | video | 33B DiT (pruned about 20B) + Qwen3-VL-32B encoder | fl2va_pruned-Q2_K 6,724,190,304 B + qwen3vl_32b Q2_K_M 13,102,161,024 B + VAEs 5.81 GB | 25.64 | 123.6 | Borderline, not recommended (Q2, CPU encoder) | MiniMax H3 Community License: outputs may not be used or displayed in the US, EU, UK or KR; attribution required; $20M cap | no | 768p short side | 4-15 s with audio | Strongest open model of 2026, but licence and hardware block it here. |
| LTX-2.5 (22B audio-video) | video | 22B DiT + Gemma 4 12B | distilled UD-Q2_K_XL 9,500,270,976 B + gemma4 int8_convrot 15,372,969,374 B + VAEs 1.84 GB | 26.71 | 70.12 | No in practice | LTX-2.x Community License (free under $10M revenue); gated click-through | yes | 1280x704 + x2 upscaler | about 5 s with audio | Too heavy for this laptop. |
| FramePack / FramePack-F1 | video | 13B HunyuanVideo fine-tune | FramePackI2V_HY_fp8_e4m3fn 16,331,849,976 B + llava_llama3 fp8 9.09 + others | 27.02 | 43.42 | VRAM yes (6 GB per author); RAM no, it overflows 15.6 GB | Code Apache-2.0; weights inherit the Tencent Hunyuan licence; no HF licence tag | no | about 640 px bucket | up to 60 s | Stable but soft; older than HunyuanVideo 1.5. |
| Kandinsky 6.0 Video Pro 5s | video | 29B DiT | none (bf16 transformer 69.7 GB) | 90.04 | 90.04 | No | MIT, gated click-through | yes | SR to 1080p | 5 s with audio | Server GPU only. |
| SANA-Video 2.5 (NVIDIA) | video | 16.9B + text encoder | fewstep 33,879,475,152 B + text encoder 8.88 GB | 42.76 | 42.76 | No | Apache-2.0 | yes | 1344x768 | 5-15 s with audio | Text to audio-video only; too big. |
| MOVA-360p | video | dual video DiT + audio DiT | none | 77.69 | 77.69 | No | Apache-2.0 | yes | 360p | n/d | Resolution too low. |
| Wan-Dancer-14B | video | 2 x 14B | none (2 x 34,490,546,744 B) | 85.67 | 85.67 | No | Apache-2.0 | yes | not read | not read | Dance model; not for drama close-ups. |
| MAGI-1 (Sand AI) | video | 24B / 4.5B | 4.5B_distill_quant fp8 5,140,362,808 B + T5 19.05 + VAE 2.46 | 26.64 | 30.47 | No (README: 24 GB minimum) | Apache-2.0 | yes | 720p class | autoregressive, long | Out of reach. |
| Step-Video-TI2V | video | 30B | none | 104.91 | 104.91 | No | MIT | yes | 544x992 | about 4 s | Out of reach. |
| CogVideoX 1.5 5B I2V | video | 5B + T5-XXL | transformer 11.14 GB + T5 fp8 5.16 + VAE 0.86 | 17.16 | 31.06 | Yes with sequential offload, slow | CogVideoX License (tag 'other'; registration required for commercial use) | no | 1360x768 | 5-10 s, 16 fps | 2024 generation; not worth the disk. commercialOk is false until the licence registration terms are confirmed. |
| Kandinsky 5.0 I2V Lite 5s | video | 2B DiT | kandinsky5lite_i2v_5s 4,573,130,528 B + external encoders (estimate) | 21.9 | 21.9 | Yes for the DiT | MIT | yes | 512-768 px | 5 s, no audio | Superseded by Kandinsky 6 Lite. |
| LTX-Video 0.9.8 (2B / 13B distilled) | video | 2B or 13B + T5-XXL | ltxv-2b-0.9.8-distilled-fp8 4,461,695,684 B + T5 fp8 5.16 GB | 9.62 | 38.37 | Yes (2B) | 'other' (Lightricks 0.9.x); commercial terms not verified | no | about 1216x704 | 5-10 s, no audio | Draft quality only. |
| Mochi 1 preview (legacy mirror) | video | 10B + T5-XXL | fp8_scaled 10,028,084,160 B + t5xxl fp8 5,157,348,688 B + VAE 919,544,702 B | 16.11 | 30.76 | Tight with lowvram | Apache-2.0 as released | yes | 848x480 | about 5.4 s, text-to-video only | No I2V; skip. |
| Z-Image-Turbo 6B | image | 6B + Qwen3-4B encoder | z_image_turbo_int8_convrot 6,201,001,296 B + ae 335,304,388 B (encoder qwen_3_4b_fp8_mixed 5,631,994,051 B is in this repo and already local) | 6.54 | 12.31 | Yes by size; not tested | Apache-2.0 | yes | about 2 MP | n/a | Best commercial-safe photoreal keyframe upgrade that fits. |
| FLUX.2 [klein] 4B (current pinned) | image | 4B + Qwen3-4B | fp8 (local) | 0 | 7.75 | Yes, measured 32-67 s per 1088x1920 | Apache-2.0 | yes | about 4 MP | n/a | Skin can look plastic in close-ups. |
| Z-Image (base) | image | 6B | z_image_int8_convrot 6,201,001,296 B + ae | 6.54 | 12.31 | Yes by size; slower (30-50 steps) | Apache-2.0 | yes | about 2 MP | n/a | Better for training a character LoRA. |
| Qwen-Image-Edit-2511 | image | 20B + Qwen2.5-VL-7B | Q4_K_M 12,842,830,432 B (Q3_K_M 9,920,805,472 B) + encoder 9,384,670,680 B + VAE 253,806,246 B | 22.48 | 40.86 | Tight with offload; not tested | Apache-2.0 | yes | about 1 MP | n/a | Best open identity-lock editor. |
| Qwen-Image-2512 | image | 20B + Qwen2.5-VL-7B | Q4_K_S 12,322,974,240 B / Q4_K_M 13,299,575,328 B / Q3_K_M 9,012,955,680 B + encoder 9.38 + VAE 0.25 | 22.94 | 40.86 | Tight with offload; not tested | Apache-2.0 | yes | about 1.6 MP | n/a | Heavier than Z-Image-Turbo for similar realism. |
| FLUX 3 Image [klein] 5.6B | image | 5.6B + Qwen3-VL-4B | flux3-image-klein-int8-convrot 5,827,874,779 B + qwen3vl_4b_int8_convrot 4,858,559,240 B | 10.69 | 11.1 | Yes by size; not tested | flux-kommunity-license (gated; text not read) | no | not stated | n/a | Hold until the licence is read. |
| FLUX.2 [klein] 9B | image | 9B + Qwen3-8B | fp8 9,433,061,528 B + qwen_3_8b_fp8mixed 8,664,848,742 B (fp4mixed 6,802,593,327 B) | 18.1 | 18.16 | Probably with offload; not tested | FLUX Non-Commercial (gated) | no | about 4 MP | n/a | Internal A/B only. |
| FLUX.2 [dev] 32B | image | 32B + Mistral 24B | Q4_K_M 20,082,414,560 B (Q2_K 12,858,250,208 B) + mistral fp4_mixed 12,275,678,071 B | 32.36 | 64.45 | No | FLUX Non-Commercial (gated) | no | about 4 MP | n/a | Too large and non-commercial. |
| HiDream-O1-Image 8B | image | 8B pixel-level | none (8 shards, 35.25 GB) | 35.25 | 35.25 | No | MIT | yes | 2048x2048 | n/a | Watch list only. |

## Corrections made by the verifier

I checked every size against the Hugging Face API file listings (tree/main?recursive=true) on 2026-12-20, about 75 files in all. I downloaded nothing and did not use the GPU. Every byte count I re-checked matched the listing exactly. That includes Wan TI2V-5B fp16 and Q8_0; I2V-A14B Q3_K_M (7,176,106,496 B), Q4_K_M and Q5_K_M; the 260412 rank-64 LoRAs; the jayn7 distill Q3 and Q4 files; T2V Q4; S2V (noxalis q4_k, QuantStack Q3 and Q4); Animate Q3; Animate-2 (Comfy and GGUF); Wan-Dancer; SkyReels V3 a2v and r2v, and V2; InfiniteTalk; city96 Wan2.1 Q3 and Q4; HuMo; Remix; MiniMax-H3; LTX-2.5 and 2.3; HunyuanVideo 1.5; FramePack; Kandinsky 5 and 6; LongCat; SANA; MOVA; Mochi; CogVideoX; MAGI; Step; LTX-Video; LatentSync 1.6; MultiTalk; FantasyTalking; OmniAvatar; MuseTalk; FLUX.2 klein 4B, 9B and dev; FLUX 3 klein; Z-Image; Qwen-Image 2512 and Edit-2511; and HiDream.

What changed:
1) I removed 'Wan 2.5 / 2.6 / 2.7 / 3.0 / HappyWan'. None of them has open weights; they are hosted and paid only.
2) Two models were listed twice. I merged them: InfiniteTalk into one entry, and Wan 2.2 S2V into one entry. The smallest S2V route is noxalis q4_k (9.41 GB); QuantStack Q4_K_M is 13.86 GB.
3) Local state has moved on. HighNoise-Q5_K_M.gguf is now COMPLETE (10,792,055,296 B). LowNoise-Q5_K_M is downloading (267 MB so far at 14:53). Free space on C: is 19 GB, not 24.8 GB. When the Q5 pair finishes, about 8.5 GB will be left, which is too little for another 14B model.
4) The qwen_3_4b_fp8_mixed encoder (5,631,994,051 B) is in Comfy-Org/Z-Image-Turbo. It is not in Comfy-Org/Flux-2-Klein-4B, which holds only the bf16 and fp4_flux2 Qwen3-4B files.
5) Kandinsky 6 Lite download is 23.65 GB, not 23.69. Its text encoder is 5 shards totalling 16.58 GB.
6) Licences confirmed from the API tags:
- Apache-2.0: all Wan 2.2 models, InfiniteTalk, MultiTalk, HuMo, FantasyTalking, OmniAvatar, SANA-Video 2.5, MOVA, MAGI-1, lightx2v.
- MIT: Kandinsky 5 and 6, LongCat-Avatar 1.6, Step-Video, HiDream-O1. The MuseTalk tag is MIT too, but its face parser is non-commercial.
- OpenRAIL++: LatentSync-1.6.
- Skywork licence ('license:other'): SkyReels V2 and V3. The model card says outright that commercial use is supported under the Skywork Community License.
- Tencent Hunyuan Community licence: HunyuanVideo 1.5. It does allow commercial use, but the licence text excludes the EU, the UK and South Korea, and needs a separate licence above 100M MAU. I kept commercialOk=false for a global web launch, same as MiniMax-H3 (which also excludes the US). For a Kyrgyzstan-only launch both would be usable with caveats.
- LTX-2.5: gated with click-through terms. LTX-2.3: not gated.
- FLUX.2 klein 9B and dev: FLUX non-commercial, gated. FLUX 3 klein: flux-kommunity-license, gated, terms unread.
- FLUX.2 klein 4B, Z-Image and Qwen-Image: Apache-2.0.
- Tagged 'other' with no readable name: CogVideoX and LTX-Video 0.9.8. Their commercial status is unverified, so they stay false.
- No licence tag at all: FramePack and the jayn7 distill GGUF. The jayn7 files inherit Apache-2.0 from lightx2v/Wan2.2-Distill-Models, which is tagged Apache.
7) genmo/mochi-1-preview still returns 401. The weights survive only on the Comfy-Org mirror, so I kept the entry as legacy.
8) Wan-AI/Wan2.2-Animate-2-14B does exist (82.54 GB in all, Apache-2.0, created 2026-07-14), although the API shows 0 downloads. SANA-Video 2.5 and acvlab/FantasyTalking also show 0 downloads, but their files are present.
9) ComfyUI currently has only ComfyUI-GGUF installed. Every InfiniteTalk, MultiTalk, FantasyTalking and FramePack route also needs ComfyUI-WanVideoWrapper or ComfyUI-FramePackWrapper, which are not installed.
10) No fits-8GB verdict except Wan TI2V-5B, FLUX.2 klein 4B and LatentSync 1.5 was measured. The rest are inferences from file sizes, given 8 GB VRAM, 15.6 GB RAM and ComfyUI offload.

## Sources

- https://huggingface.co/api/models/QuantStack/Wan2.2-I2V-A14B-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/Kijai/WanVideo_comfy/tree/main?recursive=true
- https://huggingface.co/api/models/Wan-AI/Wan2.2-I2V-A14B
- https://huggingface.co/api/models/Kijai/WanVideo_comfy_GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/city96/Wan2.1-I2V-14B-480P-gguf/tree/main?recursive=true
- https://huggingface.co/api/models/MeiGen-AI/InfiniteTalk
- https://huggingface.co/api/models/jayn7/HunyuanVideo-1.5_I2V_720p-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/Comfy-Org/Hunyuan-Video-1.5/tree/main?recursive=true
- https://huggingface.co/tencent/HunyuanVideo-1.5/raw/main/LICENSE
- https://huggingface.co/api/models/kandinskylab/Kandinsky-6.0-Lite-distill-5s-Diffusers/tree/main?recursive=true
- https://huggingface.co/api/models/Teriks/Kandinsky-6.0-Lite-distill-5s-quants/tree/main?recursive=true
- https://huggingface.co/api/models/Comfy-Org/Wan-2.2/tree/main?recursive=true
- https://huggingface.co/api/models/QuantStack/Wan2.2-TI2V-5B-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/hum-ma/Wan2.2-TI2V-5B-Turbo-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/jayn7/WAN2.2-I2V_A14B-DISTILL-LIGHTX2V-4STEP-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/lightx2v/Wan2.2-Distill-Models
- https://huggingface.co/api/models/ThePun1sher/SkyReels-V2-I2V-14B-720P-GGUF/tree/main?recursive=true
- https://huggingface.co/Skywork/SkyReels-V3-A2V-19B/raw/main/LICENSE
- https://huggingface.co/api/models/noxalis/Wan2.2-S2V-14B-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/QuantStack/Wan2.2-S2V-14B-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/Wan-AI/Wan2.2-S2V-14B
- https://huggingface.co/api/models/Comfy-Org/LongCat-Video-Avatar/tree/main?recursive=true
- https://huggingface.co/api/models/vantagewithai/LongCat-Video-Avatar-1.5-GGUF-ComfyUI/tree/main?recursive=true
- https://huggingface.co/api/models/meituan-longcat/LongCat-Video-Avatar-1.6
- https://huggingface.co/api/models/vantagewithai/SkyReels-V3-14B-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/Skywork/SkyReels-V3-A2V-19B
- https://huggingface.co/api/models/Comfy-Org/HuMo/tree/main?recursive=true
- https://huggingface.co/api/models/Alissonerdx/Wan2.1-HuMo-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/bytedance-research/HuMo
- https://huggingface.co/api/models/Comfy-Org/Wan-Animate-2/tree/main?recursive=true
- https://huggingface.co/api/models/realrebelai/Wan-Animate-2_GGUFs/tree/main?recursive=true
- https://huggingface.co/api/models/Wan-AI/Wan2.2-Animate-2-14B
- https://huggingface.co/api/models/unsloth/LTX-2.3-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/Comfy-Org/ltx-2/tree/main?recursive=true
- https://huggingface.co/api/models/Lightricks/LTX-2.3
- https://huggingface.co/api/models/QuantStack/Wan2.2-T2V-A14B-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/acvlab/FantasyTalking
- https://huggingface.co/api/models/OmniAvatar/OmniAvatar-14B/tree/main?recursive=true
- https://github.com/bytedance/LatentSync
- https://huggingface.co/api/models/ByteDance/LatentSync-1.6/tree/main?recursive=true
- https://huggingface.co/api/models/TMElyralab/MuseTalk/tree/main?recursive=true
- https://huggingface.co/api/models/BigDannyPt/Wan-2.2-Remix-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/unsloth/MiniMax-H3-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/MiniMaxAI/MiniMax-H3
- https://huggingface.co/api/models/Lightricks/LTX-2.5/tree/main?recursive=true
- https://huggingface.co/api/models/unsloth/LTX-2.5-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/Kijai/HunyuanVideo_comfy/tree/main?recursive=true
- https://huggingface.co/api/models/lllyasviel/FramePackI2V_HY
- https://huggingface.co/api/models/kandinskylab/Kandinsky-6.0-Pro-5s-Diffusers
- https://huggingface.co/api/models/Efficient-Large-Model/SANA-Video_2.5/tree/main?recursive=true
- https://huggingface.co/api/models/OpenMOSS-Team/MOVA-360p/tree/main?recursive=true
- https://huggingface.co/api/models/Wan-AI/Wan-Dancer-14B/tree/main?recursive=true
- https://huggingface.co/api/models/sand-ai/MAGI-1/tree/main?recursive=true
- https://huggingface.co/api/models/stepfun-ai/stepvideo-ti2v/tree/main?recursive=true
- https://huggingface.co/api/models/zai-org/CogVideoX1.5-5B-I2V/tree/main?recursive=true
- https://huggingface.co/api/models/kandinskylab/Kandinsky-5.0-I2V-Lite-5s/tree/main?recursive=true
- https://huggingface.co/api/models/Lightricks/LTX-Video/tree/main?recursive=true
- https://huggingface.co/api/models/Comfy-Org/Mochi-Preview/tree/main?recursive=true
- https://huggingface.co/api/models/Comfy-Org/Z-Image-Turbo/tree/main?recursive=true
- https://huggingface.co/api/models/Tongyi-MAI/Z-Image-Turbo
- https://huggingface.co/api/models/Comfy-Org/Flux-2-Klein-4B/tree/main?recursive=true
- https://huggingface.co/api/models/black-forest-labs/FLUX.2-klein-4B
- https://huggingface.co/api/models/Comfy-Org/Z-Image/tree/main?recursive=true
- https://huggingface.co/api/models/unsloth/Qwen-Image-Edit-2511-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/Comfy-Org/Qwen-Image/tree/main?recursive=true
- https://huggingface.co/api/models/unsloth/Qwen-Image-2512-GGUF/tree/main?recursive=true
- https://huggingface.co/api/models/black-forest-labs/flux-3-image-klein-comfy/tree/main?recursive=true
- https://huggingface.co/api/models/black-forest-labs/flux-3-image-klein
- https://huggingface.co/api/models/black-forest-labs/FLUX.2-klein-9b-fp8/tree/main?recursive=true
- https://huggingface.co/api/models/Comfy-Org/Flux-2-Klein-9B/tree/main?recursive=true
- https://huggingface.co/api/models/city96/FLUX.2-dev-gguf/tree/main?recursive=true
- https://huggingface.co/api/models/HiDream-ai/HiDream-O1-Image/tree/main?recursive=true
