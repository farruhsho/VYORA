# Skill: still prompt (the first frame of every clip)

Version 1, 2026-12-17. Sources: `{LAB}/results/RECIPE.md` section 3; `{SERIES}/cast/cast.json` → `how_to_shoot_a_frame` and `known_faults_and_fixes`; `{SERIES}/e01/work/keys.py` and `key_overrides.json` (how the e01 keyframes were really made); `{LAB}/results/rank-methods.md` sections 4a and 5.

## Purpose
Make the first frame of a clip: the right person, the right marks and clothes, in the right place, **caught in the middle of the action**. The video model moves this picture. Whatever is wrong in it stays wrong in the clip, so the keyframe is the cheapest place to fix anything.

## Task contract
- kind `image.t2i`; `needs.task` `image.t2i` (with reference images); profile `local-free` (today FLUX.2 klein 4B fp8 in ComfyUI, Apache-2.0). Local fixes of a chosen still (remove a second crystal, eyes) use `image.edit`.
- **Pin the model for an episode in progress.** Set `needs.model` to the exact registry key of the image model that made the episode's other stills, so the look stays the same. For «РАНГ: ПЕПЕЛ» that is `local-oss.flux2@klein-4b-fp8`. The `qwen-cloud` profile puts Qwen-Image-3.0 first for `image.t2i`, so an unpinned task on that profile would change the look. A different model is a recorded decision, never a silent fallback.
- gpu true; budgetUsd 0.

```json
{"id": "rang-pepel/e01/key/s03a", "project": "rang-pepel", "kind": "image.t2i",
 "skill": "production/skills/still-prompt.md",
 "needs": {"task": "image.t2i", "profile": "local-free", "model": "local-oss.flux2@klein-4b-fp8"},
 "inputs": {"files": {"shots": "C:/project/vyora-lab/episodes/rang-pepel/e01/shots.json", "cast": "C:/project/vyora-lab/episodes/rang-pepel/cast/cast.json",
                      "ref1": "C:/project/vyora-lab/episodes/rang-pepel/cast/mira/front.png", "ref2": "C:/project/vyora-lab/episodes/rang-pepel/cast/mira/anger.png",
                      "ref3": "C:/project/vyora-lab/episodes/rang-pepel/props/hall.png"},
            "params": {"shot": "s03a", "seeds": [1, 2, 3, 4], "width": 1088, "height": 1920}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/keys/"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "same person, marks on the right side, mid-action, lips closed for a talking clip, five fingers, one crystal"}],
 "budgetUsd": 0, "gpu": true, "dependsOn": ["rang-pepel/e01/shotlist/final"]}
```

## Inputs
The shot from `{EP}/shots.json` (`keyframePrompt`, `characters`, `refs`, `framing`, `lipVisible`); `cast.json` (`marks_sentence`, the crystal sentence, known faults); the reference pictures; `{EP}/work/key_overrides.json` if earlier tries needed a framing or wording fix.

## Outputs
`{EP}/keys/<shot>_s<seed>.png` plus `.json` beside it (full prompt, refs, seed, size, generator); a contact sheet `{EP}/work/keys<batch>.jpg`; the chosen key named in the "Keyframes chosen" table of `{EP}/takes.md` with the reason. Repaired or cropped keys are saved as new files (`_fix.png`), never over the original.

## Steps
1. GPU lock, disk check, ComfyUI up (`bash {LAB}/kit-cinematic/scripts/start_comfyui.sh > {LAB}/outputs/comfy.log 2>&1 &`).
2. Build the prompt in this order (cast.json recipe, as `keys.py` does): [framing sentence if needed] → "The {man|woman} is the same person as in images 1 and 2: exactly the same face, hair and clothes." → `marks_sentence` → "The place is the hall in image 3." → the crystal sentence if the Crystal is in frame → the shot's `keyframePrompt`, **word for word** (it already holds the character block word for word).
3. References in this order: **1 = hero `front.png`** (always first), 2 = the view or emotion that fits the shot (`full_body.png` for wide shots), 3 = the place plate (`cast/hall/hall_crystal.png`, `hall_empty.png` or a prop from `props/`).
4. Render **2-4 seeds per shot** in one batch, so the model loads once. Run `{PYC} {EP}/work/keys.py s01a:1,2,3 s01b:1,2` (it writes the prompts from shots.json, cast.json and the overrides). In general, use `stills.batch([...])` or `klein(dest, prompt, refs, 1088, 1920, seed)` from `{LAB}/kit-cinematic/scripts/comfy_client.py`. **Give every still a unique file name**: the uploader names files by parent folder and file name, so equal names overwrite each other.
5. Contact sheet, then **look at every face and every hand at full size**. Check: same person, right marks on the right side, right place, mid-action, right prop state, hands, nobody extra.
6. For a talking clip, the first frame must have the **lips closed**: "lips closed and pressed together in anger, the moment before she speaks". The face should be near-frontal, about 40-45 % of the picture width (a medium close-up). **Eyes open, with their right colour**: the video model invents an iris colour when they are closed in the key. No prop in motion next to the face.
7. Read all chosen keys of the scene in order as a comic. Only then start the video model.

## Prompt template
```
{framing_sentence} The {noun} is the same person as in images 1 and 2: exactly the same face, hair and clothes. {marks_sentence}
The place is the hall in image 3. {crystal_sentence_if_in_frame} {keyframePrompt_word_for_word}
```
- `framing_sentence`: close-ups come out too wide, so size is set by what is cut off, never by numbers. Example from e01: "Tight close-up: his face fills the upper half of the picture, seen from just below, the frame ends at the collarbones." For a close-up, leave the place plate out and describe the background as blur. With the plate, the wanted framing came in about 3 of 9 tries; without it, 5 of 9 (m, rank-methods 4a).
- `crystal_sentence` (cast.json): "The crystal is one single huge rough pillar, taller than the man, rising out of the top of the frame; nobody holds any other crystal. He stands beside it, his right arm stretched out, the palm flat on its surface."
- Mid-action wording that worked on the first seed (RECIPE 3): "Action frame, frozen in the middle of a violent shove ... torso pitched forward, one foot off the ground, both arms flung out ... coat tails flying ... slight motion blur on hands and coat".
- To change one thing in a chosen still (klein edit): "Change only {X}. Everything else stays identical." Never redraw a picture as a whole twice, because faces decay.

## Acceptance checks
- The face of every hero in frame: own hero nearest of all locked characters, at least 0.5 SFace in a close-up (`cast.json` QC rule; run `{PYL} {SERIES}/e01/work/clipqc.py <hero> <folder with f_0000.png>`). Profiles and small faces score 0.37-0.55: judge them by eye.
- Marks: Aren's streak and crescent scar on the LEFT side of the picture in a front view, old and pale, with no red cuts. Mira's mole under the right eye, her brooch. Gast's eyebrow scar thin and old, eyes **not** glowing.
- Mid-action (weight shifted, hand already touching), never posing. The posed frame stands still for about the first 15-20 of 49 frames (m).
- One crystal only. Five fingers. No readable text.
- Human approval of the chosen key, recorded in `takes.md`.

## On failure (known faults, cast.json, with their fixes)
| Fault | Fix |
|---|---|
| Aren's scar turns into fresh red cuts, often on the wrong cheek | reference 2 = `three_quarter.png` or `profile.png` when the scar cheek is large; then `repair.py ruler` and `repair.py heal` (2 s, CPU) |
| Gast's eyes glow blue when crystal light falls on his face | reword the light: "a cool blue rim light along one cheek, his eyes natural and unlit" (used for e01 s04a); otherwise edit the eyes and `repair.py eyes` |
| The star mark floats beside the hand | a separate insert from `gast/hand_mark.png`; keep the hand out of the face shot |
| A second, smaller crystal appears | `hall_empty.png` as reference 3 and let the prompt draw the Crystal (not tested); or a klein edit that removes it (done for e01 s06b, s07a) |
| Open hands get two thumbs | a fist, or a hand pressed on the Crystal; look at every hand |
| Gast's floor-length coat becomes a jacket with trousers when he kneels | frame closer, show the coat hem in a separate shot |
| Close-up comes out as a medium shot | framing sentence first; leave the plate out; render more seeds |
| Same fault in 2 rounds | change the staging, not the adjectives (rank-methods rule 9) |

Never mirror a frame (it swaps the scar, the parting and the hand with the mark).

## Measured numbers
FLUX.2 klein 4B, 4 steps (m, cast-report.json): about 7 s per still with no reference at 1088x1440, 13 s with one reference, 19 s with two at 1088x1920, 32 s with three at 1088x1920 (the recommended recipe). RECIPE.md section 3 measured 32-67 s each. Plan about 1-2 min per scene for 2-4 seeds, plus model loading (cast-report.json). The e01 keys were rendered at 960x1696 (`keys.py`). RECIPE.md's helper uses 1088x1920. The keys of e01 v2 are 864x1536, exactly the 9:16 of the 576x1024 clip. All are about 9:16; the shoot script scales the key and cuts the middle out. Keep one size within an episode.
