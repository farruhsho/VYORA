# DASTOVIA film production skills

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
| `{EP}` | `{SERIES}/e{NN}`, e.g. `{SERIES}/e01`. The new version of episode 1 is `{SERIES}/e01_v2`: its tools (`clips.py`, `lips.sh`, `locked.py`, `cut/`, `audio/`) are the ones to copy for the next episode |
| `{N}` | episode number without zero, e.g. `1` |
| `{T}` | `{LAB}/tools-series` (measured scripts of the recipe) |
| `{PYC}` | `{LAB}/comfyui/.venv/Scripts/python.exe` (ComfyUI client scripts and the video model: stills, `shoot14b.py`, `decode14b.py`, `retime.py`, ACE-Step) |
| `{PYL}` | `{LAB}/repos/lipsync-env/.venv/Scripts/python.exe` (LatentSync, OpenCV, MediaPipe: `lips.sh`, `lips_compose.py`, `iris.py`, `up_esr.py`, the edit script of e01 v2, `stt.py`, `judge.py`, `clipqc.py`, `repair.py`, `sheet.py`, `syncnet_score.py`) |
| `{PYT}` | `{LAB}/repos/qwen3-tts/.venv/Scripts/python.exe` (Qwen3-TTS, and every audio script that imports librosa: `measure.py`, `qc.py`, `words.py`, `finish_voice.py`, `mixer.py`, `musicqc.py`) |
| `{STATE}` | env `DASTOVIA_PRODUCTION_STATE`, default `{LAB}/state` (journal.jsonl lives here) |
| GPU lock | env `DASTOVIA_GPU_LOCK`, default `{LAB}/GPU_LOCK.txt` |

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
