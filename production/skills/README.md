# DASTOVIA film production skills

> **2026-12-27 (D-049):** Wan 2.2 I2V A14B, Qwen3-TTS and the text encoder of FLUX.2 klein are deleted from the laptop. Everything here about shooting, stills and voices with them works only after a new download (sources: `production/models/registry.json`).

Version 2, 2026-12-23 (the shooting skills follow Wan 2.2 I2V A14B, the recipe of episode 1 v2). These files carry the production knowledge that until now lived only in the prompts of the Claude workflows `.claude/workflows/dastovia-rang-pepel.js`, `dastovia-rang-pepel-shoot.js` and `dastovia-rank-series.js`, in the lab recipe `C:/project/vyora-lab/results/RECIPE.md` and in the playbook `C:/project/vyora-lab/results/rank-playbook.md`.

Anyone can follow them. That includes Qwen4-Max, a local Qwen model, Claude, or a person at the keyboard. No step needs a particular model. When a step needs a model, its "Task contract" section names the task from the shared list, and `production/models/profiles.json` resolves it to an exact registry key. The router never swaps in another version or family on its own.

**Read [../CONTEXT.md](../CONTEXT.md) first.** It holds the quality bar, the safety rules, and where state and outputs live. Every skill assumes you have read it.

## Placeholders used in every skill

| Placeholder | Value on this machine |
|---|---|
| `{REPO}` | the git checkout (repo root). Repo paths are written relative to it, e.g. `docs/series/rang-pepel/series.json` |
| `{LAB}` | env `DASTOVIA_LAB`, default `C:/project/vyora-lab` (media lab, outside git, big files) |
| `{project}` | series slug, e.g. `rang-pepel` |
| `{BIBLE}` | `docs/series/{project}` in the repo: `series.json`, `README.md`, `CHARACTER_BIBLE.md` |
| `{SERIES}` | `{LAB}/episodes/{project}` |
| `{EP}` | `{SERIES}/e{NN}`, e.g. `{SERIES}/e01`. The new version of episode 1 is `{SERIES}/e01_v2`: its tools are the ones to copy for the next episode ("The next episode, step by step" below). The folders `e02` and `e03` hold the first version (first cast, first video model): the examples of the shooting skills use the new folder `e02_v2` |
| `{N}` | episode number without zero, e.g. `1` |
| `{T}` | `{LAB}/tools-series` (measured scripts of the recipe) |
| `{PYC}` | `{LAB}/comfyui/.venv/Scripts/python.exe` (ComfyUI client scripts and the video model: stills, `shoot14b.py`, `decode14b.py`, `retime.py`, ACE-Step) |
| `{PYL}` | `{LAB}/repos/montage-env/Scripts/python.exe` with `PYTHONUTF8=1` (numpy, scipy, soundfile, OpenCV, MediaPipe, Pillow; **no torch**): the edit script of e01 v2 and other scripts that need no torch. The former `{LAB}/repos/lipsync-env` and the LatentSync weights were **deleted on 2026-12-26** at the founder's request. Until they are installed again, there is no free lip sync (`talk.sh`, `lips.sh`), and every script that imports torch (`syncnet_score.py`, `stt.py`, `up_esr.py`) has no interpreter here. HappyWan films speech with moving lips itself |
| `{PYT}` | `{LAB}/repos/qwen3-tts/.venv/Scripts/python.exe` (Qwen3-TTS, and every audio script that imports librosa: `measure.py`, `qc.py`, `words.py`, `finish_voice.py`, `mixer.py`, `musicqc.py`) |
| `{STATE}` | env `DASTOVIA_PRODUCTION_STATE`, default `{LAB}/state` (journal.jsonl lives here) |
| GPU lock | env `DASTOVIA_GPU_LOCK`, default `{LAB}/GPU_LOCK.txt` |

Write the full path for a placeholder. The commands are for **Git Bash** (`MIN_DISK=2.0 command`, `for ...; do`), not for PowerShell.

## Every skill file has the same sections

Purpose · Task contract (kind, `needs.task`, profile, GPU, budget, an example contract) · Inputs · Outputs (exact paths) · Steps · Prompt template (with `{placeholders}`) · Acceptance checks · On failure. Some skills also have "Measured numbers" and "Known limits". A number in a skill is either measured (marked (m), with its source) or a rule taken from a named document. Unknown values are written as unknown, never guessed.

`tools/check_skills.py` checks that every skill keeps this shape and validates every example contract with the runner's own validator against the live registry and profiles (pinned keys exist and declare the task, kind = `needs.task`, step adapters). `tools/lint_shots.py` checks a `shots.json` against the script and shot-list rules. `tools/test_tools.py` tests both. All three are standard-library Python: run them with `python -I`.

## Order of a production

```
            once per series                         per episode                                            per shot (GPU)
 casting ─► character-references ─►  write-episode ─► shot-list ─► still-prompt ─► shoot-shot ─► identity-qc ─┐
                                          │                                                                    │ (reject → regenerate
                                          └─► voice-and-lipsync (voices, lines) ◄───────────────────────────────┘  only that shot)
                                                 └─► score-and-mix ─► edit ─► critic ─► reshoot ─► (edit again) ─► dub
 after the series is finished: model-benchmark
```

| # | Skill | What it makes | GPU | Model task(s) |
|---|---|---|---|---|
| 1 | [write-episode.md](write-episode.md) | `{EP}/script.md` and the story fields of `{EP}/shots.json`: 12 scenes of 5 s, hook rules | no | text.screenplay, text.critic |
| 2 | [shot-list.md](shot-list.md) | the technical fields of every clip in `shots.json`, lint passed | no | text.screenplay |
| 3 | [casting.md](casting.md) | several adult candidates per character, scored, one chosen and locked | yes | image.t2i, vision.review |
| 4 | [character-references.md](character-references.md) | the reference set brief 7 requires, measured against the front | yes | image.edit, vision.review |
| 5 | [still-prompt.md](still-prompt.md) | the first frame of every clip (mid-action, references, marks) | yes | image.t2i, image.edit |
| 6 | [shoot-shot.md](shoot-shot.md) | the video takes with the measured Wan 2.2 I2V A14B recipe, repairs, a chosen select enlarged to 1080x1920 | yes | video.i2v |
| 7 | [identity-qc.md](identity-qc.md) | a verdict on every take for the ten defects of brief 7 | CPU | vision.review |
| 8 | [voice-and-lipsync.md](voice-and-lipsync.md) | locked voices, chosen line takes, lip-synced close-ups | yes | speech.tts, speech.stt, lipsync |
| 9 | [score-and-mix.md](score-and-mix.md) | music cues, effects, the cue sheet, stems and a mix at the loudness target | yes (music) | music |
| 10 | [edit.md](edit.md) | `{EP}/cuts/cut1.mp4`, captions, rank graphics, end card | no | none |
| 11 | [critic.md](critic.md) | three blunt reviews of a cut with must/should fixes | no | text.critic, vision.review |
| 12 | [reshoot.md](reshoot.md) | fixes of valid findings, `cut2.mp4` only if better, `READY.txt` | yes | as in steps 5-9 |
| 13 | [dub.md](dub.md) | adapted dubs in the same voices, subtitles in 15 languages | yes | text.screenplay, speech.tts, lipsync, speech.stt |
| 14 | [model-benchmark.md](model-benchmark.md) | the fair A/B/C/D comparison of brief 7 | yes and hosted | all |

## The next episode, step by step (the tools of `e01_v2`)

This is the real order in which episode 1 v2 was made, with the commands. It was put together from its scripts; nobody has run it for a second episode yet.

**0. A new folder.** `{SERIES}/e02` holds the first version of episode 2: good for the story, the lines and the delivery, but its `shots.json` has the story format (ids `s01a`), names the deleted video model and points to the first cast. Leave it as it is.
```
cd {SERIES} && mkdir -p e02_v2/{plates,clips,lips,selects,selects_en,selects_up,selects_en_up,_tmp,qc,keys/_try,cut/gfx,audio,deliver}
cp e01_v2/{keys,clips,locked,look,install_fix,lights}.py e01_v2/lips.sh e02_v2/ && cp e01_v2/_tmp/{up,final}.sh e02_v2/_tmp/
cp -r e01_v2/cut/*.py e01_v2/cut/fonts e02_v2/cut/ && cp e01_v2/audio/{build_mix,check_mix,cue_table,make_sounds,voice_chain,qc_lang}.py e02_v2/audio/ && cp e01_v2/deliver/make_cover.py e02_v2/deliver/
cd e02_v2 && sed -i 's/e01_v2/e02_v2/g' {keys,clips,look,install_fix}.py lips.sh _tmp/up.sh _tmp/final.sh && grep -n "e01_v2" *.py *.sh _tmp/*.sh
```
The last command must print nothing: a forgotten path writes into episode 1. `cut/`, `audio/build_mix.py`, `check_mix.py` and `make_cover.py` find their folder by themselves.

These parts are **content of episode 1** and must be written anew: `WHO`, `LOOK`, `MAIN`, `REST` in `clips.py`; `cue_table.py` and the sounds in `make_sounds.py`; the tables `T`, `PLATES`, `RANK` and the film name in `cut/make_edl.py`; the 13 translations in `cut/make_vtt.py`; the three pictures and the title in `make_cover.py`; the end card `cut/gfx/card_ru.mp4` and `card_en.mp4` (`card --episode "Серия 2"` of the motion kit, 1080x1920, 24 fps, 36 frames from its frame 4 are used); `plates/lights60.json` (`cut/place_lights.py`) if the lights of the crowd are seen.

| # | Step | Command or skill | Ready when |
|---|---|---|---|
| 1 | shot list in the tool format | [shot-list.md](shot-list.md), then `lint_shots.py {EP}/shots.json` | 0 errors |
| 2 | plates, then keys, with the new cast | `{PYC} {EP}/keys.py make ...`, `sheet`, `pick` ([still-prompt.md](still-prompt.md)) | `keys/<shot>_key.png` for every shot, seen by a human |
| 3 | voices, Russian and English | [voice-and-lipsync.md](voice-and-lipsync.md); the anchors of Jorn and Ida are new | `audio/voice/<shot>_<who>.wav`, `audio/voice_en/<shot>_<who>.wav`, and `frames` in shots.json set to the real takes |
| 4 | sound | write `audio/cue_table.py`, then `{PYL} {EP}/audio/build_mix.py --lang ru,en` | `audio/mix/lipsync_<lang>/<shot>.wav` (the lip sync needs them) |
| 5 | clips | `{PYC} {EP}/clips.py list <list.json>`, read every prompt in it, then `shoot14b.py` ([shoot-shot.md](shoot-shot.md)) | the log says `DONE n of n` |
| 6 | judge, repair | `clips.py strips`, [identity-qc.md](identity-qc.md), `retime.py` | a decision for every take in `takes.md` |
| 7 | lip sync, both languages | `{PYC} {EP}/locked.py "e02 lips" bash {EP}/lips.sh ru <clips>`, then `en`; beards again with `mode=lips` | no line "lip sync failed" in the output; scores read; low scores watched with sound |
| 8 | selects, 576x1024 | copy the chosen file of every shot to `selects/<shot>.mp4` (silent: `clips/<take>.mp4`; talking: `lips/<take>_ru.mp4`) and the English talking ones to `selects_en/<shot>.mp4` | one file a shot, each at least `frames` long |
| 9 | draft of the cut | `{PYL} {EP}/cut/make_edl.py`, tune `cut/edl.json`, `PYTHONUTF8=1 {PYL} {EP}/cut/edit.py --draft`; critics ([critic.md](critic.md)) now, because repairs are cheap before the enlarging | `cut/work/draft_ru.mp4` |
| 10 | enlarge to 1080x1920 | `cd {EP} && {PYC} locked.py "e02 enlarge" bash _tmp/up.sh > _tmp/up.log 2>&1` | `UP DONE`, and no line with `try 3` (that shot was given up) |
| 11 | last mix, check, film | `build_mix.py`, `{PYL} {EP}/audio/check_mix.py` (exit 0), then `bash {EP}/_tmp/final.sh > {EP}/_tmp/final.log 2>&1` | `FINAL DONE`; `cut/work/e02_v2_ru.mp4` and `_en.mp4`, 1080x1920, as many frames as planned |
| 12 | subtitles, cover, last look | `{PYL} {EP}/cut/make_vtt.py <folder>`, `{PYL} {EP}/deliver/make_cover.py`; the acceptance checks of [edit.md](edit.md); **a human watches it with sound** | the WebVTT files, `poster.jpg`, `cover.jpg` |

- `final.sh` renames: `selects` becomes `selects_576`, and the enlarged `selects_up` becomes `selects` (the same for `_en`). It must not run while `up.sh` is working. **After that, never start `up.sh` again**: it would enlarge the enlarged files. A clip changed later goes to `selects_576/`, and by hand through `up_esr.py` into `selects/`; `edit.py` then renders only that shot again.
- `edit.py` ends with an error when the frame count is wrong, but `final.sh` goes on: read its last lines, not only `FINAL DONE`.
- Disk: `keys.py` waits until 6 GB are free on C, the video model wants about 18 GB.

## Rules that hold for every step

1. **Order of urgency.** If time or the GPU is short, finish the hook, the reversal and the cliffhanger first. Episode 1 matters most. A finished English and Spanish dub is worth more than nine half-done ones.
2. **One GPU job at a time.** Before any GPU step, read `{LAB}/GPU_LOCK.txt`. If it exists and is not yours, wait or ask, and never stop a process you did not start. Exactly one party holds the lock: `shoot14b.py` and `decode14b.py` take it themselves (runner task with `"gpu": false`), everything else gets it from the runner (`"gpu": true`) or from `locked.py` by hand. Leave no server or job running when you finish.
3. **Disk.** Check free space before every batch. Under 6 GB, stop and free your own files first. Delete raw frames after a take is judged. The page file grows by several GB while klein or Wan runs; the video model wants about 18 GB free at the start (shoot-shot.md).
4. **Save every finished take at once** under a new name. Another interruption must cost nothing, and an accepted output is never overwritten.
5. **Journal every model call.** The runner writes `{STATE}/journal.jsonl`, which records the task, provider, model key, tokens, seconds, cost and error class. A person working by hand writes the same events. [../CONTEXT.md](../CONTEXT.md) gives the event shapes.
6. **Look, then measure, then say what is weak.** A rendered shot is not a good shot. Numbers support the eye; they do not replace it.
7. **Paid work needs a grant** in `production/authorizations.json`. With no grant, the runner refuses any call whose price is above 0.

## How a model is told to follow a skill

The router puts `production/CONTEXT.md`, then the skill file named in the task contract (`"skill": "production/skills/<file>.md"`), then the task's inputs in front of the model. The model returns the outputs the skill names and nothing else. A person reads the same three things.

## Where the knowledge came from (read these when a skill is not enough)

- `{LAB}/results/RECIPE.md`: measured stills, voice and lip sync recipe (2026-12-17). Its video and finish sections describe the deleted Wan 2.2 TI2V-5B: history. The video recipe is shoot-shot.md.
- `{LAB}/results/rank-playbook.md`: what hooks viewers, the timing, the reaction ladder, the sound, the kill list.
- `{LAB}/results/rank-methods.md`: shot card, prompt templates, the lint table, chaining, take choice.
- `{LAB}/toolkit/motion-kit/EDITING.md`: the editing checklist and the motion kit commands.
- `{SERIES}/cast/cast.json`, `{SERIES}/notes/*.json`: the cast lock, the frame recipe and every known weakness.
- `docs/FOUNDER_BRIEF_4_CHARACTER_IDENTITY.md` and `docs/FOUNDER_BRIEF_7_MODELS_INDEPENDENCE.md`.
