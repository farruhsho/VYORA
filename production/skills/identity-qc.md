# Skill: identity and defect QC of a take

Version 2, 2026-12-23 (defects of the present video model added; numbers without a model name were measured on the first cut, Wan 2.2 TI2V-5B at 704x1280). Sources: `{SERIES}/e01_v2/_tmp/critics/plan.txt`; founder brief 7 ("Inspect every important shot for ..."; "Reject bad outputs and regenerate only affected shots"); brief 4 (beauty and cinematic quality control, human review); `{SERIES}/cast/cast.json` (similarity numbers and the QC rule), `{SERIES}/notes/*.json` and `{SERIES}/e01/takes.md` (defects really seen); `{LAB}/results/RECIPE.md` sections 4, 5 and 8; `{LAB}/results/rank-methods.md` section 8.

## Purpose
Check every important take for the ten defects brief 7 lists before it becomes a select, and again on the finished cut. A take with a defect in its usable range is rejected, and **only the affected shot is regenerated**. Numbers find suspects. A person's look decides, because brief 4 forbids relying on an AI score alone.

## Task contract
- kind `vision.review` (`needs.task` `vision.review`) when a model does the visual look. The runner requires the kind of a model task to equal `needs.task`. When a person does the look, use kind `qc` with `needs` null and `inputs.params.adapter` `"none"`: the runner then waits for the QC file made by hand. The measurements are local scripts on the CPU (`clipqc.py`, `judge.py`, `syncnet_score.py`, ffmpeg) and need no model.
- A text-only model cannot do this step. Without a vision model, a person does the look.
- gpu false (OpenCV and MediaPipe on the CPU; `syncnet_score.py` runs in the lip-sync venv). budgetUsd 0.

```json
{"id": "rang-pepel/e02/qc/a07_t1", "project": "rang-pepel", "kind": "vision.review",
 "skill": "production/skills/identity-qc.md",
 "needs": {"task": "vision.review", "profile": "local-free", "model": null},
 "inputs": {"files": {"take": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/a07_t1.mp4",
                      "front": "C:/project/vyora-lab/episodes/rang-pepel/cast_v2/final/mira_front.png",
                      "shots": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/shots.json"},
            "params": {"hero": "mira", "shot": "a07"}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e02_v2/qc/a07_t1.json"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "verdict per defect agrees with the frame strip"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e02/shoot/batch-a"]}
```

## Inputs
The take (`{EP}/clips/<take>.mp4`; for the tools that want frames: `ffmpeg -i <take>.mp4 -start_number 0 <folder>/f_%04d.png`), the character's references (`{SERIES}/cast_v2/final/<id>_front.png` and the view that fits), the look of the character (table in still-prompt.md, "Inputs"), the neighbouring selects, and for a talking take the voice wav.

**Two casts.** Since episode 1 v2 the cast of record is `cast_v2/final` (D-039). `CHARACTER_BIBLE.md`, `cast.json` and the marks named below (Aren's scar and ring, the four-leaf brooch, the numbers between Aren and Gast) describe the first one: Aren has no scar now, Mira's brooch is one leaf.

## Outputs
`{EP}/qc/<take>.json` (this skill's convention):
```json
{"take": "s03a_k3_w1", "shot": "s03a", "hero": "mira", "usable": [6, 70], "verdict": "keep|trim|fix_in_post|retake|redo",
 "measures": {"sface_own_mean": null, "sface_own_min": null, "nearest_hero_every_sample": null, "flow_pct_per_s": null,
              "brightness_first_last": [null, null], "syncnet": {"offset": null, "confidence": null}},
 "defects": [{"defect": "identity_drift|eye_distortion|skin_artifact|wrong_teeth|broken_hands|clothing_change|missing_accessory|lighting_inconsistency|flicker|motion_defect",
              "frames": [0, 0], "severity": "reject|fixable|note", "evidence": "what was seen and measured", "fix": "what to do"}],
 "checkedBy": "person or model key", "date": "YYYY-MM-DD"}
```
Write `null` for a measure that was not taken. Never fill in a number you did not measure. Add the verdict line to `{EP}/takes.md`.

## Steps
1. **Measure.** `clipqc.py` lies in `{SERIES}/e01/work/` and compares with the fronts of the **first** cast. Copy it to `{EP}/work/` and change two places: `C = ".../rang-pepel/cast_v2/final/"` and `p = C + h + "_front.png"`. Then run `{PYL} {EP}/work/clipqc.py <hero> <take> {EP}/qc/<take>_sheet.jpg` (the folder `qc/` must exist). It prints SFace to every locked front every 12 frames, the face width, which hero is nearest, the brightness Y, and writes a 6-frame strip. Then run `{PYL} {T}/judge.py {SERIES}/cast_v2/final/<hero>_front.png <take>` for movement (flow, % of frame height per second, and camera-compensated), face similarity mean/min/end, the share of frames with a face, and sharpness. Then make a contact sheet at 8 frames a second: `ffmpeg -y -i take.mp4 -vf "fps=8,scale=180:-2,tile=10x4" -frames:v 1 {EP}/qc/<take>_fps8.jpg`.
2. **Look** at the strips at full size, in order, and at each face and hand crop. Never judge a movement from one frame.
3. Go through the ten defects below. Record each one found with frames, evidence and severity.
4. Decide: the usable range in frames and one verdict. A 2 s take with 0.9 perfect seconds is still a shot.
5. **Reject and regenerate only the affected shot.** Keep every accepted select. A new take of one shot gets a new name. After the replacement, check its continuity with the shots before and after it (light, wardrobe, screen side, eye line).

## The ten defects: how to detect each, and what to do
| # | Defect | Detect | Fix |
|---|---|---|---|
| 1 | **Facial identity drift** | SFace (OpenCV Zoo, Apache-2.0) every 12 frames against the front portrait. Same person is above 0.363, but that limit did **not** separate Aren and Gast of the first cast (mean 0.40, max 0.58 between them); for the new cast nothing was measured. Series rule (cast.json): the own hero scores **at least 0.5 in a close-up and is the nearest of all locked characters in every sample**. Profiles and small faces score 0.37-0.55. The score drops when the head turns away. Reference values: the 704x1280 close-up of the recipe scored 0.54 mean / 0.44 min; a melted face scored 0.09 / -0.14 (m). Then look: first and last close-up of the hero side by side | reject the frames after the drift (trim) or retake. If the drift starts when he turns away, cut there to a close-up from a new still |
| 2 | **Eye distortion** | look at an eye crop every 12 frames: glow, uneven pupils, a lazy or melting eye, eyes that do not follow the head. Known: Gast's eyes glow blue when crystal light is written on his face. Wan 2.2 A14B invents an iris colour when the eyes are closed in the key | retake from a key where the light is a rim light "his eyes natural and unlit". On a still, `repair.py eyes`; in a finished clip `iris.py` (shoot-shot.md) |
| 3 | **Skin artifacts** | look at the cheek crops: fresh red cuts instead of the old pale scar, a scar on the wrong cheek (Aren, 4 of 6 proof frames), wax or plastic skin, soft smear. `judge.py` sharpness against the neighbours is a hint only | fix the KEY first (`repair.py heal`, reference 2 = three_quarter or profile), then retake. Never put an AI face restorer on top: none found is clean for commercial use. realesr-general at full strength made plastic lips; the enlarging step mixes it 0.55 with a plain enlargement (`up_esr.py`), so look at the lips again after it |
| 4 | **Wrong teeth** | after lip sync, look at the frames of widest mouth opening (lip gap peaks of MediaPipe in `lips_compose.py` / `synccheck.py`). Known: teeth go yellowish and blurry on wide "а" and "о" (frame 68 of the test) | stage loud wide-mouth words on the back, the crowd or the meter; keep quiet lines in the close-up; try `mode=lips`; another take. A beard that goes soft while he speaks and snaps back: `mode=lips` (voice-and-lipsync.md) |
| 5 | **Broken hands** | look at every hand at 8 fps: count fingers, look for two thumbs, fused or melting fingers, a hand entering from nowhere (top right corner at the end of 89-frame clips) | trim; the key shows a fist or a hand pressed on a surface; an insert of `hand_mark.png` for the mark |
| 6 | **Clothing changes** | compare with `cast_v2/final/<id>_full.png` and the look table: cut, colour, length, layers. Known: Gast's floor-length coat becomes a jacket with trousers when he kneels; rust stains on Aren's tunic drift; suits turn bluer over a clip | frame tighter so the change cannot show; another take; grade colour back (`grade.py`) |
| 7 | **Missing accessories** | checklist per character: Mira's one silver leaf at the collar, Jorn's bronze buckles and shoulder plates, Ida's two lacquer pins, Gast's gold chain. First cast: Aren's cracked iron ring on a brown leather cord, ash-grey mark on the back of the right hand; Mira's silver leaf brooch on the left side of the chest, silver leaf mark; Gast's heavy gold chain, golden eight-pointed star mark. Known: the star floats beside the hand | retake from a key that shows it; or a separate insert; never paint it into a moving clip |
| 8 | **Lighting inconsistency** | brightness Y per sample (`clipqc.py`) from first to last frame and against the neighbours. Known: action shots fall from 66 to 52 in 73 frames and to 44 at 121; walls warmer, suits bluer | `grade.py` pulls every frame back toward the first frame (strength 0.8). A shot-to-shot jump is graded in the edit. Prompting "same exposure" had no effect (rank-methods 9) |
| 9 | **Flickering** | step through the 8 fps sheet and the raw frames for brightness or texture that pulses frame to frame; per-frame mean luma differences (`ffmpeg -i take.mp4 -vf signalstats,metadata=print:key=lavfi.signalstats.YDIF -f null -`). **No threshold has been measured yet**: flag spikes for a human look and record the values, so a threshold can be set later. Wan 2.2 A14B: a dip of brightness at frames 36-48 came from decoding in time pieces of 32; orange sparks flashed for a few frames in cold blue shots | decode with `decode14b.py`; another seed; trim the flickering part. The A14B model is native 16 fps: RIFE makes the 24 fps, so look for doubled edges in fast parts |
| 10 | **Motion defects** | `judge.py` flow: a face that melts (the no-LoRA control), hair that spikes like a cartoon, a jump into a shout (e01 s01a takes 1 and 3), a new person appearing (more faces than the card allows; after about frame 80-100), a body that turns into another, a disguised still, a prop that falls apart (the fan of a24 from frame 13-15), small figures that double (a23). Movement check: the action half-second under 30, and no shot except a deliberate pause above 36 for a full second (provisional, from one clip, rank-methods 8). `ffmpeg -i take.mp4 -vf "freezedetect=n=-50dB:d=0.4,blackdetect=d=0.1" -an -f null -` finds frozen or black parts | trim to the clean range (1.5-2.5 s of each take is normal); stay at 73 frames; another seed; restage via FALLBACK |

For talking takes, also run lip sync QC (voice-and-lipsync.md): SyncNet offset -1..+1, the confidence noted (5 or more is good; most shots of e01 v2 were below it, and no log says that anyone watched them with sound), then watch it with sound.

## Prompt template (for a vision model doing the look)
```
You are the identity and defect checker of a photoreal live-action drama. Character: {name}, locked look: {block}.
Must never change: {lock_list}. Attached: the canonical front reference, the {view} reference, and frames {frame_numbers} of take {take}.
Measured: {clipqc_output} {judge_output}.
For each defect, say whether it is present, in which frames, with the visible evidence: identity drift, eye distortion,
skin artifacts, wrong teeth, broken hands, clothing changes, missing accessories, lighting inconsistency, flicker, motion defects.
Do not guess numbers. Give the usable frame range and one verdict: keep, trim, fix_in_post, retake, redo.
Return the JSON of identity-qc.md.
```

## Acceptance checks
- `{EP}/qc/<take>.json` exists, with every defect checked and every measure either measured or `null`.
- No defect with severity `reject` inside the usable range of a select.
- The hero is the nearest locked face in every sample of a close-up. A human looked at the strip and the first and last close-up of each hero side by side.

## On failure
- The same defect in two takes: stop rolling. Use the shot's FALLBACK, split the shot, hide the defect behind a cut, or move the information to another shot.
- Defect in the key itself: fix the key (still-prompt.md), not the clip.
- The QC tools fail to run (missing venv, no face found): write the defect check by eye, set the measures to `null` with a note, and flag it in `takes.md`. Never pass a take because a tool failed.
