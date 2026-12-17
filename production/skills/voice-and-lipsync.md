# Skill: voices, line takes and lip sync

Version 1, 2026-12-17. Sources: `{LAB}/results/RECIPE.md` section 5 (measured); `{SERIES}/notes/lipsync-report.json`; `{SERIES}/voices/voices.json` and `{SERIES}/voices/scripts/*.py` (how the series' voices were designed, locked and used); the pre-production prompts of the shoot workflows; `{LAB}/results/rank-methods.md` section 9.

## Purpose
Every character speaks in one recognisable, licensed adult voice for the whole series. Every line has a natural, emotional take, and every close-up where the mouth is seen moves in sync with its words. People must hear them talk: the founder rejected a preview because "they don't talk".

## Task contract
- Voices and lines: kind `speech.tts`; `needs.task` `speech.tts`; profile `local-free` (today Qwen3-TTS 1.7B VoiceDesign, registry key `local-oss.qwen3-tts@1.7b-voicedesign-12hz-resharded`; the Base clone model is `local-oss.qwen3-tts@1.7b-base-12hz`). Pin the voice model for the series: a different TTS model changes the voice.
- Transcript checks: `speech.stt` (Whisper tiny on the CPU, Whisper large-v3-turbo on the GPU, both MIT).
- Lip sync: kind `lipsync`; `needs.task` `lipsync` (today LatentSync 1.5 via `talk.sh`, registry key `local-oss.latentsync@1.5-unet-fp16-local`).
- gpu true (TTS about 4.2 GB VRAM, LatentSync 3.3 GB); budgetUsd 0.

```json
{"id": "rang-pepel/e01/voice/s03a_mira", "project": "rang-pepel", "kind": "speech.tts",
 "skill": "production/skills/voice-and-lipsync.md",
 "needs": {"task": "speech.tts", "profile": "local-free", "model": "local-oss.qwen3-tts@1.7b-voicedesign-12hz-resharded"},
 "inputs": {"files": {"anchor": "C:/project/vyora-lab/episodes/rang-pepel/voices/mira/anchor.wav", "voices": "C:/project/vyora-lab/episodes/rang-pepel/voices/voices.json"},
            "params": {"line": "s03a", "text": "Он имеет право на испытание, как любой из вас!", "delivery": "Furious, fast, in one breath, full chest voice", "takes": 3}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/audio/takes/"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "a native Russian speaker hears every chosen take: words, stress, acting"}],
 "budgetUsd": 0, "gpu": true, "dependsOn": []}
```
```json
{"id": "rang-pepel/e01/lips/s03a", "project": "rang-pepel", "kind": "lipsync",
 "skill": "production/skills/voice-and-lipsync.md",
 "needs": {"task": "lipsync", "profile": "local-free", "model": "local-oss.latentsync@1.5-unet-fp16-local"},
 "inputs": {"files": {"clip": "C:/project/vyora-lab/episodes/rang-pepel/e01/work/s03a_k3_w1_g704.mp4", "voice": "C:/project/vyora-lab/episodes/rang-pepel/e01/audio/voice/s03a_mira.wav"},
            "params": {"mode": "face"}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/finished/s03a_k3_w1_1080.mp4"],
 "accept": [{"check": "exists"}, {"check": "ffprobe", "minDurationSec": 3.0, "width": 1080, "height": 1920},
            {"check": "human", "what": "SyncNet offset -1..+1 and confidence 5 or more, then watched with sound"}],
 "budgetUsd": 0, "gpu": true, "dependsOn": ["rang-pepel/e01/voice/s03a_mira", "rang-pepel/e01/shoot/s03a"]}
```

## Inputs
The locked lines and deliveries (`lineRu`, `delivery`, `voiceText` in shots.json); `{SERIES}/voices/voices.json` (per character: `wav` anchor, `text`, `id`, `design_prompt`, `licence`); the talking clips (704x1280, 24 fps).

## Outputs
- `{SERIES}/voices/<id>/anchor.wav` and an entry in `voices.json` (once per character).
- `{EP}/audio/takes/<shot>_<who>_*.wav` (every take), and the `.log.jsonl` beside each job file.
- `{EP}/audio/voice/<line>.wav` (dry, 48 kHz mono, for lip sync), `<line>_wet.wav` (the room around it, same timing, for the mix), and `voice/report.json` (seconds, LUFS, peak, pauses cut, chosen take), all made by `finish_voice.py picks.json`.
- `{EP}/finished/<take>_1080.mp4` (lip-synced, finished) and `{EP}/lips/<take>_1080_704.mp4` (near lossless, for the edit).

## Steps: voice (once per character)
1. Write a design prompt: adult age, pitch and timbre, tempo, attitude, "Native Russian speaker with a pure standard Russian pronunciation. Natural film acting, not a narrator." Aren's (voices.json): "Male, 29 years old. Soft low baritone with a husky rasp, as if he has barely spoken for years. Quiet, close, breathy, unhurried, short phrases with small pauses. Tired, gentle, guarded, hiding pain. ..."
2. Render 6 or more candidates on a character-typical text with VoiceDesign (`{PYT} {SERIES}/voices/scripts/tts.py jobs.json`, `"model":"design"`). Measure them (`{PYT} {SERIES}/voices/scripts/measure.py files...`: pitch, loudness range, voiced share, pauses) and listen.
3. Choose and lock: `lock.py` copies the chosen take to `voices/<id>/anchor.wav` (trimmed, -3 dB peak) and writes `voices.json`. **Only designed or licensed voices. Never clone a real person's voice.**

## Steps: lines (per episode)
1. Lock the words first. Then voice the line, then measure it, then set the shot length. Shot length = measured line + 0.25 s before + 0.4 s after (rank-methods 9). The same line lasted 4.4 to 6.6 s depending on the seed (m): **choose the take first, then set the clip length.**
2. **3 or more takes a line**, always spoken from the character's anchor: `tts.py` with `"model":"design"` plus `ref` (VoiceDesign continues the anchor's speech codes and follows the new `instruct`), or `"model":"base"` plus `ref` (Base clone). Put all lines of a scene in one job file: one model load (12.5 s), then 10-41 s per line (m).
3. Transcribe and measure every take: `PYTHONUTF8=1 {PYL} {T}/stt.py ru take.wav` (Whisper tiny, rough), or `{PYT} {SERIES}/voices/scripts/qc.py out.json takes/*.wav` (Whisper large-v3-turbo transcript and confidence, Qwen speaker vector, pitch, loudness) and `rank.py` (similarity to each anchor). Keep the most alive take whose words are all present and whose voice is nearest its own anchor.
4. **Wrong stress is not heard by Whisper.** A Russian ear must check, e.g. the model said "подмЕти" and the take was spliced (`splice_podmeti.py`). Word timings and stress: `words.py`.
5. Finish the chosen takes: `finish_voice.py picks.json` → dry and wet files. `picks.json` sets per line the take, the longest pause, tempo, loudness (e.g. `"lufs": -20`), the room level, pan and high-pass.

## Steps: lip sync (per talking close-up)
1. The clip: near-frontal face, 280-320 px wide in the 704-wide frame, **lips CLOSED in the first frame**, a prompt that lets the person talk, and at least as long as the voice (shoot-shot.md).
2. **Stop ComfyUI first** (`bash {LAB}/kit-cinematic/scripts/stop_comfyui.sh`). RAM is the real limit: with ComfyUI up, the laptop swapped and lost about 10 minutes (m).
3. One command: `bash {T}/talk.sh clip_704.mp4 voice.wav out_1080.mp4` for smooth faces (Mira), and `... mode=lips` for a beard or stubble (Aren, Gast, Jorn). It runs LatentSync 1.5, puts only the lower face back into the sharp original (`lips_compose.py`), closes the lips in every pause of 0.2 s or more with the nearest closed mouth of the same clip (`pause=2`), finishes to 1080, prints a SyncNet score, and keeps `out_1080_704.mp4` for the edit. In e01 this is wrapped by `select.sh <shot> <take> <in> <grade> lip|beard`.
4. **Keep a take at offset -1..+1 and confidence 5 or more, then look at it.** Real synced film speech scores about 6-8 confidence (syncnet_score.py note).

## Prompt template
Voice design `instruct`: `{gender}, {age} years old. {timbre and pitch}. {tempo and breath}. {attitude, what he hides}. Native Russian speaker with a pure standard Russian pronunciation. Natural film acting, not a narrator.`
Line `instruct` (from the shot's `delivery`): `{emotion}, {loudness}, {tempo}, {to whom and how close}. {where the stress or pause falls}.` Example (s05a, Aren): "Very quiet, only to her, close to the ear, husky and breathy. Tired old habit, gentle, no self-pity. A small pause after her name."

## Acceptance checks
- Every word present in the transcript, with nothing swallowed at the start or end (Whisper invents a short phrase in silence at the end; ignore it if the audio is silent). Agreement of the Whisper transcript with the locked line: 0.9 or more is good, 0.75-0.9 listen yourself, below that redo (rank-methods 9).
- The voice is nearest its own anchor (`rank.py`).
- Lip sync: SyncNet offset -1..+1, confidence 5 or more; lips touch on "м", "п", "б"; lips closed in pauses.
- Human: a native Russian speaker hears every line once with the picture. **On 2026-12-17 nobody had listened yet**: `outputs/lips/mira_final_1080.mp4` waits for a Russian speaker.

## On failure
- VoiceDesign fails to load with "os error 1455" (page file too small): the model is resharded into 6 files of about 640 MB (`reshard.py`, checked by `reshard_check.py`: 0 of 404 tensors differ). One run still crashed (exit 139) under memory pressure, and the next went through: retry once when RAM is free.
- A line will not come out right in 8 takes: rewrite the line (shorter, a different first word), not the instruct.
- Sync bad: check that the first frame had closed lips and the face is frontal and 280-320 px wide; then re-shoot the clip. MuseTalk 1.5 was rejected (small, pale mouth that barely opens; its face parser is non-commercial).

## Known limits (measured, RECIPE 5)
| Variant, "talking" source | Offset | Confidence | Gap in pauses mean / max | Detail |
|---|---|---|---|---|
| raw Wan clip (control) | +2 | 2.08 | 5.7 / 9.5 | 1.00 |
| LatentSync as it is | 0 | 8.77 | 3.7 / 6.4 | 0.26 |
| **LatentSync + lower face, lips shut in pauses (winner)** | 0 | **8.10** | **0.9 / 1.6** | **0.66** |
| MuseTalk 1.5 | 0 | 5.20 | 2.6 / 5.4 | 0.31 |
- The mouth keeps about two thirds of the face's detail: visible when a face wider than about 350 px fills the screen.
- 2 min 38 s for 3.7 s of speech, 3.3 GB VRAM (m). Only two near-frontal faces were tested: no profile, no hand at the mouth, no two faces. The three bearded heroes themselves were not tested.

### Staging that hides the weak spots
1. Medium close-up: face 280-320 px wide in the 704 frame. The extreme close-up is for silent eyes and reactions.
2. Show the speaker for 1.5-2.5 s, then put the rest of the line over the listener's face. Enter on "п", "б" or "м".
3. Cut on the pause, at the first silent frame.
4. Let the head, hair and light move. Warm side light with shadow under the lip hides soft skin.
5. Loud words with a wide-open mouth go on the back, the crowd or the meter.
6. A voice that starts 0.1-0.2 s after the cut looks natural.
