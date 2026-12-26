# Skill: voices, line takes and lip sync

Version 2, 2026-12-23. Sources: `{SERIES}/e01_v2/{lips.sh,lips/scores_ru.txt,lips/scores_en.txt,audio/build_mix.py}`, `{T}/lips_compose.py` and the logs of episode 1 v2 (24 lip syncs in two languages); `{LAB}/results/RECIPE.md` section 5 (measured on the first cut); `{SERIES}/notes/lipsync-report.json`; `{SERIES}/voices/voices.json` and `{SERIES}/voices/scripts/*.py` (how the series' voices were designed, locked and used); the pre-production prompts of the shoot workflows; `{LAB}/results/rank-methods.md` section 9.

## Purpose
Every character speaks in one recognisable, licensed adult voice for the whole series. Every line has a natural, emotional take, and every close-up where the mouth is seen moves in sync with its words. People must hear them talk: the founder rejected a preview because "they don't talk".

## Task contract
- Voices and lines: kind `speech.tts`; `needs.task` `speech.tts`; profile `local-free` (today Qwen3-TTS 1.7B VoiceDesign, registry key `local-oss.qwen3-tts@1.7b-voicedesign-12hz-resharded`; the Base clone model is `local-oss.qwen3-tts@1.7b-base-12hz`). Pin the voice model for the series: a different TTS model changes the voice.
- Transcript checks: `speech.stt` (Whisper tiny on the CPU, Whisper large-v3-turbo on the GPU, both MIT).
- Lip sync: kind `lipsync`; `needs.task` `lipsync` (today LatentSync 1.5 plus `lips_compose.py`, through `{EP}/lips.sh`, registry key `local-oss.latentsync@1.5-unet-fp16-local`). `"gpu": true`: `lips.sh` does not take the GPU lock itself, the runner holds it. By hand it goes through `{EP}/locked.py`; never both.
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
{"id": "rang-pepel/e02/lips/a07-ru", "project": "rang-pepel", "kind": "lipsync",
 "skill": "production/skills/voice-and-lipsync.md",
 "needs": {"task": "lipsync", "profile": "local-free", "model": "local-oss.latentsync@1.5-unet-fp16-local"},
 "inputs": {"files": {"clip": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/a07_t1.mp4", "voice": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/audio/mix/lipsync_ru/a07.wav"},
            "params": {"labScript": {"script": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/lips.sh", "args": ["ru", "a07_t1"]}}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e02_v2/lips/a07_t1_ru.mp4"],
 "accept": [{"check": "exists"}, {"check": "ffprobe", "minDurationSec": 3.0, "width": 576, "height": 1024},
            {"check": "human", "what": "SyncNet offset -1..+1, the confidence noted, then watched with sound: lips open on the words, closed in the pauses, beard and skin sharp"}],
 "budgetUsd": 0, "gpu": true, "dependsOn": ["rang-pepel/e02/voice/a07_mira", "rang-pepel/e02/shoot/batch-a"]}
```

## Inputs
The locked lines and deliveries (`lineRu`, `delivery`, `voiceText` in shots.json); `{SERIES}/voices/voices.json` (per character: `wav` anchor, `text`, `id`, `design_prompt`, `licence`); the talking clips (576x1024, 24 fps, 73 frames, **before** the enlarging).

**Voices since episode 1 v2.** Aren, Mira and Gast keep their anchors in `voices.json`. **Jorn and Ida have new ones**, because the actors are younger now (32 and 36); `voices.json` still holds the old giant and the old woman (45 and 65 years by their prompts), so do not take them from there:
- Jorn: `{SERIES}/e01_v2/audio/design/jornM_s41_3.wav`; Ida: `{SERIES}/e01_v2/audio/design/idaN_s41_5.wav`. The spoken text of each (`ref_text`) is in `{SERIES}/e01_v2/audio/v1.json` (jobs `jornM`, `idaN`). `{SERIES}/e01_v2/audio/v2.json` and `v3.json` are finished job files with these anchors, Russian and English.
- Their lines in `{SERIES}/e02/audio` were spoken with the old anchors: voice them again.

## Outputs
- `{SERIES}/voices/<id>/anchor.wav` and an entry in `voices.json` (once per character).
- `{EP}/audio/takes/<shot>_<who>_*.wav` (every take), and the `.log.jsonl` beside each job file.
- `{EP}/audio/voice/<line>.wav` (dry, 48 kHz mono, for lip sync), `<line>_wet.wav` (the room around it, same timing, for the mix), and `voice/report.json` (seconds, LUFS, peak, pauses cut, chosen take), all made by `finish_voice.py picks.json`.
- With the tools of `e01_v2`: `{EP}/audio/voice/<shot>_<who>.wav` (Russian) and `{EP}/audio/voice_en/<shot>_<who>.wav` (English), made from the chosen take by `{PYL} {EP}/audio/voice_chain.py <shot>_<who> <take.wav> [--lang en]`. The mix puts the hall on them, so there is no wet file.
- `{EP}/audio/mix/lipsync_<lang>/<shot>.wav`: the dry voice exactly as long as the shot, placed as in the mix (made by `audio/build_mix.py`). **Drive the lip sync with this file**, then the lips fit the film sound.
- `{EP}/lips/<take>_<lang>.mp4` (576x1024, near lossless), `<take>_<lang>_ls.mp4` (the raw LatentSync result: keep it, another mouth mask can be made from it without the graphics card) and `{EP}/lips/scores_<lang>.txt`.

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
1. The clip: near-frontal face, about 40-45 % of the picture width, **lips CLOSED in the first frame**, a prompt that lets the person talk, and at least as long as the voice (shoot-shot.md). Lip sync the 576x1024 clip and enlarge afterwards. A clip that will be slowed or reversed is changed first.
2. **Stop your own ComfyUI first.** RAM is the real limit: with ComfyUI up, the laptop swapped and lost about 10 minutes (m).
3. All talking clips of one language in one go: `{PYC} {EP}/locked.py "<what>" bash {EP}/lips.sh ru a07_t1 a27_t1 ...` (`en` for English). For every clip it runs LatentSync 1.5 (`lipsync_ls15.py`), puts the mouth back into the sharp original (`lips_compose.py`), and writes the SyncNet score. Finished clips are skipped. The episode folder is written inside `lips.sh`: use the copy of the episode (README.md). **It ends with exit 0 and "LIPS DONE" even when a clip failed**: look for "lip sync failed" in the output and start the same command again. It always uses `mode=face pause=2` and does not read `lipMode`, so every beard needs step 4.
4. **`lips_compose.py <clip> <raw lip sync> <voice> <out> mode= pause= sharp=`** (CPU) decides what of the new mouth is seen:
   | Option | Meaning | Use |
   |---|---|---|
   | `mode=face` | lower face from under the nose to the chin | smooth faces (Mira, Ida); Aren's shots went through with it too, and the critics had nothing against them |
   | `mode=lips` | the lips and a narrow rim | **every beard**: with `mode=face` the beards of Jorn and Gast went soft while they spoke and snapped back to sharp |
   | `pause=2` | in pauses the mouth comes from the nearest frame of the same clip with closed lips | default (`lips.sh`): between 14 and 57 of the 73 frames keep a real mouth of the clip (m) |
   | `pause=1` | in pauses it fades back to the original mouth | a mouth that is open in the pause on purpose: Jorn's laugh in a16, which `pause=2` closed |
   | `sharp=0..1` | how much of the missing detail is put back inside the mask | 0 for a25 and a05, 1.0 for a28 and a16: look at both |
   A beard, after `lips.sh` (then copy the result to the selects instead of the first one):
   ```
   PYTHONUTF8=1 {PYL} {T}/lips_compose.py {EP}/clips/a25_t1.mp4 {EP}/lips/a25_t1_ru_ls.mp4 {EP}/audio/mix/lipsync_ru/a25.wav {EP}/lips/a25_t1_ru_lips.mp4 mode=lips sharp=0 pause=2
   ```
   A pause is a voice below -34 dB for 5 frames or more; the mouth opens 2 frames before the sound, as real lips do.
5. **Read the score, then look.** Offset outside -1..+1 = redo: Russian a16 (a laugh) scored +15 with confidence 1.08. It was made again from `clips/a16_t2.mp4`, 36 frames made from take 1 (`_tmp/a16/grid.py` searched for a slower speed that fits the voice; the values and the new score are in no log). Confidence 5 or more is good (real synced film speech scores about 6-8), but it is not a gate that this model passes every time: in e01 v2 **3 of 12 Russian and 6 of 12 English shots reached 5** (2.88-5.76 and 2.11-8.03); all others except a16 had offset 0 and are in the film. The critics compared them in enlarged stills; **no log says that anyone watched them with sound.** Below 5, a person watches the shot with sound before it goes into the cut, and writes it down.
6. Lips that open too little (English a05 and a19) start in the clip: use the take whose prompt says "speaks", not the one with closed lips.

The first cut used `bash {T}/talk.sh clip_704.mp4 voice.wav out_1080.mp4 [mode=lips]`, one command for a 704x1280 clip that also finishes it to 1080 with a plain enlargement. It still works for such clips; for 576x1024 it was not used.

## Prompt template
Voice design `instruct`: `{gender}, {age} years old. {timbre and pitch}. {tempo and breath}. {attitude, what he hides}. Native Russian speaker with a pure standard Russian pronunciation. Natural film acting, not a narrator.`
Line `instruct` (from the shot's `delivery`): `{emotion}, {loudness}, {tempo}, {to whom and how close}. {where the stress or pause falls}.` Example (s05a, Aren): "Very quiet, only to her, close to the ear, husky and breathy. Tired old habit, gentle, no self-pity. A small pause after her name."

## Acceptance checks
- Every word present in the transcript, with nothing swallowed at the start or end (Whisper invents a short phrase in silence at the end; ignore it if the audio is silent). Agreement of the Whisper transcript with the locked line: 0.9 or more is good, 0.75-0.9 listen yourself, below that redo (rank-methods 9).
- The voice is nearest its own anchor (`rank.py`).
- Lip sync: SyncNet offset -1..+1; confidence 5 or more, or a note in `takes.md` who watched the shot with sound; lips touch on "м", "п", "б"; lips closed in pauses.
- Human: a native Russian speaker hears every line once with the picture. **On 2026-12-17 nobody had listened yet**: `outputs/lips/mira_final_1080.mp4` waits for a Russian speaker.

## On failure
- VoiceDesign fails to load with "os error 1455" (page file too small): the model is resharded into 6 files of about 640 MB (`reshard.py`, checked by `reshard_check.py`: 0 of 404 tensors differ). One run still crashed (exit 139) under memory pressure, and the next went through: retry once when RAM is free.
- A line will not come out right in 8 takes: rewrite the line (shorter, a different first word), not the instruct.
- `need at least one array to stack`: the clip file did not exist yet. `CUDA out of memory` although 4.4 GB of VRAM were free: the memory of the machine was used up; run it again when other programs are closed (m).
- Sync bad: check that the first frame had closed lips and the face is frontal and 40-45 % of the picture wide; then re-shoot the clip. MuseTalk 1.5 was rejected (small, pale mouth that barely opens; its face parser is non-commercial).

## Known limits (measured on a 704x1280 clip of the first cut, RECIPE 5)
| Variant, "talking" source | Offset | Confidence | Gap in pauses mean / max | Detail |
|---|---|---|---|---|
| raw Wan clip (control) | +2 | 2.08 | 5.7 / 9.5 | 1.00 |
| LatentSync as it is | 0 | 8.77 | 3.7 / 6.4 | 0.26 |
| **LatentSync + lower face, lips shut in pauses (winner)** | 0 | **8.10** | **0.9 / 1.6** | **0.66** |
| MuseTalk 1.5 | 0 | 5.20 | 2.6 / 5.4 | 0.31 |
- The mouth keeps about two thirds of the face's detail: visible when a face wider than about 350 px fills the screen.
- 2 min 38 s for 3.7 s of speech at 704x1280 with `talk.sh`; **30-57 s for a 576x1024 clip of 73 frames** in e01 v2, 3.3 GB VRAM (m). Tested on near-frontal faces of Mira, Aren, Jorn and Gast: no profile, no hand at the mouth, no two faces.

### Staging that hides the weak spots
1. Medium close-up: face about 40-45 % of the picture width. The extreme close-up is for silent eyes and reactions.
2. Show the speaker for 1.5-2.5 s, then put the rest of the line over the listener's face. Enter on "п", "б" or "м".
3. Cut on the pause, at the first silent frame.
4. Let the head, hair and light move. Warm side light with shadow under the lip hides soft skin.
5. Loud words with a wide-open mouth go on the back, the crowd or the meter.
6. A voice that starts 0.1-0.2 s after the cut looks natural.
