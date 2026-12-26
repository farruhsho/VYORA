# Skill: still prompt (the first frame of every clip)

Version 2, 2026-12-23 (the keys of episode 1 v2: new cast, `keys.py` of `e01_v2`; what is marked "first cast" is older). Sources: `{SERIES}/e01_v2/{keys.py,shots.json,picks.json,overrides.json}`; `{LAB}/results/RECIPE.md` section 3; `{SERIES}/cast/cast.json` → `how_to_shoot_a_frame` and `known_faults_and_fixes`; `{SERIES}/e01/work/keys.py` and `key_overrides.json` (how the e01 keyframes were really made); `{LAB}/results/rank-methods.md` sections 4a and 5.

## Purpose
Make the first frame of a clip: the right person, the right marks and clothes, in the right place, **caught in the middle of the action**. The video model moves this picture. Whatever is wrong in it stays wrong in the clip, so the keyframe is the cheapest place to fix anything.

## Task contract
- kind `image.t2i`; `needs.task` `image.t2i` (with reference images); profile `local-free` (today FLUX.2 klein 4B fp8 in ComfyUI, Apache-2.0). Local fixes of a chosen still (remove a second crystal, eyes) use `image.edit`.
- **Pin the model for an episode in progress.** Set `needs.model` to the exact registry key of the image model that made the episode's other stills, so the look stays the same. For «РАНГ: ПЕПЕЛ» that is `local-oss.flux2@klein-4b-fp8`. The `qwen-cloud` profile puts Qwen-Image-3.0 first for `image.t2i`, so an unpinned task on that profile would change the look. A different model is a recorded decision, never a silent fallback.
- budgetUsd 0. **`"gpu": false`, although it uses the GPU**: `keys.py` of `e01_v2` takes `GPU_LOCK.txt` itself and starts and stops its own ComfyUI. With `"gpu": true` it would wait for its own runner (up to 12 hours). The validator cannot check this one, because the old `e01/work/keys.py`, which takes no lock, has the same name.

```json
{"id": "rang-pepel/e02/key/a07", "project": "rang-pepel", "kind": "image.t2i",
 "skill": "production/skills/still-prompt.md",
 "needs": {"task": "image.t2i", "profile": "local-free", "model": "local-oss.flux2@klein-4b-fp8"},
 "inputs": {"files": {"shots": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/shots.json",
                      "ref1": "C:/project/vyora-lab/episodes/rang-pepel/cast_v2/final/mira_front.png"},
            "params": {"labScript": {"script": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/keys.py", "args": ["make", "a07"]}}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e02_v2/keys/_try/a07_s11.png", "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/keys/_try/a07_s12.png", "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/keys/_try/a07_s13.png"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "same person as the portrait, marks on the right side, lips closed for a talking clip, eyes open, five fingers; then keys.py pick a07=<seed>"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e02/shotlist/final"]}
```
The contract is checked by the validator, but it has not been run yet.

## Inputs
The shot from `{EP}/shots.json` in the tool format (`keyPrompt`, `refFiles`, `keyFile`, `keyVariants`; shot-list.md); the portraits of the cast of record; the plates of the episode (`{EP}/plates/`); `{EP}/overrides.json` with corrections found while shooting (`{"a07": {"prompt": ..., "refs": [...], "seeds": [...]}}`, wins over shots.json).

**The cast of record is the second one (D-039): `{SERIES}/cast_v2/final/<id>_front.png`, `_three_quarter.png`, `_full.png`.** Episode 1 v2 was shot with it. The first cast (`{SERIES}/cast/<id>/`, `cast.json`, the blocks in `{BIBLE}/series.json` and `CHARACTER_BIBLE.md`, the prompts of `e02` and `e03`) has other faces: **do not use its pictures or its blocks for a new episode.** Profiles, emotions and hand pictures of the new cast do not exist. The descriptions that worked, from the key prompts of e01 v2; use them word for word after "with exactly the face of image 1:":

| Hero | Words in the prompt |
|---|---|
| Aren, 29 | "A strikingly handsome man in his late twenties ...: sharp jawline, high cheekbones, straight nose, clear storm-grey eyes under straight dark brows, a light shadow of stubble, thick black hair, wearing a fitted plain dark charcoal linen tunic with an open collar". Silver streak at the parting. **No scar.** His sign is on the right hand |
| Mira, 28 | "A breathtakingly beautiful woman in her late twenties ...: high cheekbones, large amber eyes with long lashes, full lips, softly arched brows, warm brown skin, one tiny beauty mark under the eye at the right side of the picture, long glossy dark curls falling over one shoulder, wearing a tailored emerald velvet coat with a high collar and one silver leaf brooch at the collar". **One** leaf, in every episode |
| Jorn, 32 | "A ruggedly gorgeous, powerfully built man in his early thirties ...: strong square jaw, pale green eyes, long copper-red hair tied back, a short well-trimmed copper beard, wearing a fitted crimson leather coat with a high open collar, closed down the chest by bronze buckles on leather straps, and bronze shoulder plates" |
| Ida, 36 | "A stunningly beautiful, haughty East Asian noblewoman in her late thirties ...: porcelain skin, high cheekbones, narrow dark eyes with elegant winged liner, deep berry lips, jet-black hair in a high sculpted bun with two black lacquer pins, wearing a plum silk robe with a crossed collar and a narrow white inner edge" |
| Gast, 48 | "An extremely handsome silver-haired man in his late forties ...: chiselled jaw, high cheekbones, smooth clear forehead, piercing ice-blue eyes, thick swept-back silver hair, a short perfectly trimmed silver beard, wearing an immaculate ivory coat with gold embroidery, a stiff high collar and a heavy gold chain" |

## Outputs
- `{EP}/keys/_try/<name>_s<seed>.png` (864x1536): every variant. `{EP}/keys/<shot>_key.png` or `{EP}/plates/<name>.png`: the chosen one. `{EP}/picks.json`: which seed was chosen.
- The reason of the choice in `{EP}/takes.md`. A repaired or cropped key is a new file (`keys/_fix/<shot>_key.png`; `install_fix.py <shot>` puts it in place as seed 92 and keeps the old one in `keys/_before_fix/`).

## Steps
1. Stop your own ComfyUI: `keys.py` starts one of its own, on port 8188. It waits until 6 GB are free on C, and it lets other GPU jobs in between two batches.
2. Write `keyPrompt`: framing (what is cut off, never a number) → the person as in the table above → pose, hands, eyes, "lips closed" → light → what is behind → the look sentence. The look sentence of e01 v2: "Dry, velvety matte skin with an even tone and fine natural texture, a relaxed smooth brow, a sharp catchlight in both eyes; the lit side of the face is the brightest area of the picture. Photorealistic film still from a high-budget fantasy drama, natural colour, subtle film grain, vertical 9:16."
3. `refFiles` in the order of the prompt: image 1 = the portrait of the hero in the view of the shot; image 2 = a second view, a plate, or an approved key of the same camera.
4. Plates first, then the keys that decide the episode, then the rest; a shot that repeats a camera is made from the approved first key, never from text alone (`prep` in e01_v2/shots.json).
   ```
   {PYC} {EP}/keys.py make hall_night a07 a11        variants, seeds 11, 12, 13 ... (keyVariants of them; plates 3)
   {PYC} {EP}/keys.py sheet {EP}/keys/_try/sheet1.jpg a07 a11
   {PYC} {EP}/keys.py pick a07=12 a11=11
   ```
   Finished variants are skipped, so a stopped run continues with the same command. More tries: `"seeds": [21, 22, 23]` in `overrides.json`.
5. **Look at every face and every hand at full size.** Check: same person as the portrait, right marks on the right side, right place, right prop state, hands, nobody extra, no hard cyan patch on a cheek (a blue key light did that in the pilot).
6. For a talking clip, the first frame must have the **lips closed**. The face should be near-frontal, about 40-45 % of the picture width (a medium close-up). **Eyes open, with their right colour**: the video model invents an iris colour when they are closed in the key. No prop in motion next to the face.
7. Read all chosen keys of the scene in order as a comic. Only then start the video model.

### First cast (episodes 1 to 3 of 2026-12-17)
Sections "Prompt template" and "On failure" below were measured with the first cast through `{SERIES}/e01/work/keys.py s01a:1,2,3` (it reads the story format and `cast/cast.json`, needs a running ComfyUI and the lock by hand). The scar, the four-leaf brooch and the marks sentences belong to that cast; the rest (framing, lips, hands, crystal, glowing eyes) is still good advice.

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
- The face of every hero in frame: the same person as `cast_v2/final/<id>_front.png`, side by side. Numbers: identity-qc.md step 1 (`clipqc.py` compares with the **first** cast until its path is changed). Profiles and small faces score low: judge them by eye.
- Marks: Aren's silver streak at the parting, no scar. Mira's beauty mark at the right side of the picture, one silver leaf on the collar. Gast's eyes **not** glowing. Signs on the right hand.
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
