# Skill: character references (the set brief 7 requires)

Version 1, 2026-12-17. Sources: founder brief 7 ("Advanced character production"); brief 4 (identity lock, visual reference library); `{SERIES}/cast/cast.json` and `{SERIES}/notes/cast-report.json` (how the set of «РАНГ: ПЕПЕЛ» was made and measured).

**The cast of record changed on 2026-12-22 (D-039).** The faces and names below (`{SERIES}/cast/`, `cast.json`, Aren's scar) belong to the first cast. The second one is `{SERIES}/cast_v2/final/<id>_{front,three_quarter,full}.png`, made by `{SERIES}/cast_v2/{casting,refs,final_set}.py`; the look of each hero in words is in still-prompt.md. The method of this skill still holds.

## Purpose
Give every major character one canonical, measured reference set. Every later still is made from it, and every take is checked against it. The face, the marks and the wardrobe must survive every angle, expression, light, provider and dub. One reference image does not guarantee the same face in every model (brief 4), so the set is measured and checked again in every shot ([identity-qc.md](identity-qc.md)).

## Task contract
- kind `image.edit`; `needs.task` `image.edit` (each view is made from the locked front as image 1); profile `local-free` (FLUX.2 klein 4B with reference images, registry key `local-oss.flux2@klein-4b-fp8`; pin it, the whole set must come from one model). For a brand-new character without a front, casting.md comes first.
- Measuring and choosing: `vision.review` helps, and a human approves (accept `human`).
- gpu true; budgetUsd 0. The jobs for what is missing in this series are written as task contracts in `production/jobs/rang-pepel/character-refs.json` (another engineer's file). They run after the series shoot frees the GPU.

```json
{"id": "rang-pepel/cast/aren/ref-hair", "project": "rang-pepel", "kind": "image.edit",
 "skill": "production/skills/character-references.md",
 "needs": {"task": "image.edit", "profile": "local-free", "model": "local-oss.flux2@klein-4b-fp8"},
 "inputs": {"files": {"front": "C:/project/vyora-lab/episodes/rang-pepel/cast/aren/front.png", "cast": "C:/project/vyora-lab/episodes/rang-pepel/cast/cast.json"},
            "params": {"view": "hair", "candidates": 4, "width": 1088, "height": 1440}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/cast/aren/hair.png", "C:/project/vyora-lab/episodes/rang-pepel/cast/aren/hair.json"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "same person as front.png; streak on the left side of the picture; choose 1 of 4"}],
 "budgetUsd": 0, "gpu": true, "dependsOn": []}
```

## Inputs
`{SERIES}/cast/<id>/front.png` (locked); the `block`, `marks_sentence`, `marks_side` and `wardrobe` of the character in `cast.json`; `{BIBLE}/CHARACTER_BIBLE.md` (lock rules and per-character QC list, when written); `{SERIES}/voices/voices.json` for the voice identity.

## Outputs: the set, file by file
All under `{SERIES}/cast/<id>/`. Each `.png` has a `.json` beside it with prompt, seed, refs, generator, `sha256` and `similarity_to_front`. Each is also listed in `cast.json` → `heroes[].references[]` as `{view, file, use, similarity_to_front, seed, prompt, refs, sha256}`.

| Brief 7 item | File | State in this series on 2026-12-17 |
|---|---|---|
| canonical face reference | `front.png` (always reference 1) | exists: aren, mira, gast, jorn, ida (new cast too: `cast_v2/final/<id>_front.png`) |
| front, side, three-quarter portraits | `front.png`, `profile.png`, `three_quarter.png` | exist: aren, mira, gast |
| full-body reference | `full_body.png` (1088x1920, in wardrobe) | exists: aren, mira, gast |
| expression sheet | `anger.png`, `fear.png`, `contempt.png`, `awe.png` (+ `rage.png` Aren, `tears.png` Mira, `white_light.png` Aren), composed into `expressions_sheet.jpg` with `{T}/sheet.py` | single files exist for the three heroes; no composed sheet yet |
| hair reference | `hair.png` (back three-quarter and top of the head, hair parting and streak visible) | missing |
| wardrobe reference | `wardrobe.png` (full body front and back, plain background, every layer named in `wardrobe`) | missing as its own picture; `full_body.png` shows the front |
| accessories | `acc_<name>.png` (macro: Aren's cracked iron ring on the cord, Mira's silver leaf brooch, Gast's gold chain) and `hand_mark.png` (rank mark) | `hand_mark.png` exists for the three heroes; the other macros are missing |
| skin and fabric details | `detail_skin.png`, `detail_fabric.png` (macro, pores, scar texture, wool, velvet, embroidery) | missing |
| voice identity | `{SERIES}/voices/<id>/anchor.wav` + `voices.json` entry (design prompt, short id, licence) | exists: aren, mira, gast, jorn, ida (Qwen3-TTS VoiceDesign, Apache-2.0) |
| body proportions | `proportions.png`: full body front and side against a plain background, same lens, with the height noted in the bible | missing |
| signature visual characteristics | `marks_sentence` and `marks_side` in `cast.json`, plus the lock list in `CHARACTER_BIBLE.md` | text exists for the heroes |

The live state is in `{BIBLE}/CHARACTER_BIBLE.md` once it exists. Trust that file over this table.

## Steps
1. GPU lock and disk check (README rules 2-3). ComfyUI up.
2. For each missing view, render 4 candidates in one batch (`stills.batch`, `{PYC}`), 1088x1440 (full body 1088x1920). **Reference 1 is always `front.png`**. Add a second reference only when it carries what the view needs, e.g. `full_body.png` for the wardrobe back.
3. Prompt: the view sentence, then `marks_sentence`, then the block **word for word**, then the neutral studio setup (template below).
4. **Left and right mean sides of the PICTURE**, as FLUX draws them. Never mirror a reference. Mirroring swaps scars, hair partings and the hand with the mark.
5. Measure every candidate against the front (SFace, same person above 0.363). `{SERIES}/cast/scripts/qc.py tries` handles `_tries/<hero>_<view>_s<seed>.png`. For other files, use a folder with `f_0000.png` and `{PYL} {SERIES}/e01/work/clipqc.py <id> <folder>`. Reference values measured for this cast: three-quarter 0.73-0.80, full body 0.81-0.86, expressions 0.64-0.84, profile 0.48-0.55. **A profile scores low by nature.** Judge it by eye.
6. Look at every candidate at full size. Check the marks (scar side, streak, mole, brooch shape), hands and fabric. Choose 1 of 4 and record why.
7. Repair, never redraw. Leftover red cuts: `{PYL} {SERIES}/cast/scripts/repair.py ruler frame.png ruler.png`, read the ends of the cut, then `repair.py heal frame.png out.png "x,y x,y" 8` (2 s on the CPU, keeps the emotion). Glowing eyes: a FLUX edit of the eyes, then `repair.py eyes frame.png edit.png out.png`. Editing the whole head brings back the neutral face, so never do it on an emotion.
8. Write the `.json` beside the picture, add the entry to `cast.json`, and add a `sha256`. Update `qc.json` (`qc.py set` measures Aren, Mira, Gast, Jorn and Ida and keeps the keys it does not compute, such as `proof_frames`).
9. Make the composed sheets for people to look at: `{PYL} {T}/sheet.py {SERIES}/cast/<id>/expressions_sheet.jpg 4 360 anger.png fear.png contempt.png awe.png ...`.

## Prompt template
```
The same {man|woman} as in image 1, exactly the same face, bone structure, hair and clothes. {view_sentence}
{marks_sentence} {block_word_for_word} {framing_sentence}, plain pure white seamless background, soft even diffused light,
no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, real fabric, photorealistic, 85mm lens, no text.
```
`view_sentence` examples (the three-quarter one is the one used for Aren): "Three-quarter view: head and shoulders turned about 45 degrees towards the right side of the picture, eyes looking the same way, neutral expression, mouth closed. The cheek with the silver streak and the pale crescent scar on the jaw faces the camera." · "Macro close-up of the right hand resting on dark wool, the {mark} clearly visible on the back of the hand, the fingers relaxed, five fingers." · "Full body, front view, standing relaxed, arms slightly away from the body so the whole {wardrobe_item} is visible, feet on the floor."

`marks_sentence` for Aren (cast.json): "One narrow silver streak runs through his black hair at the temple on the left side of the picture, and one old healed pale crescent scar lies on the jaw on the same side. The skin is otherwise whole: no wounds, no cuts, no blood."

## Acceptance checks
- Every view of brief 7 exists, or is listed as missing in `CHARACTER_BIBLE.md` with a job in `production/jobs/<project>/`.
- Each face view: the own character scores highest of all locked characters, and at least 0.5 outside profiles (the QC rule written into `cast.json`). The human look agrees.
- Marks on the right side of the picture, accessories present, wardrobe matching `wardrobe` text, five fingers on every hand.
- `cast.json` lists every file with `sha256`. A human approved the set (accept `human`).

## On failure
- The scar becomes fresh red cuts, often on the wrong cheek (Aren: 4 of 6 frames in the second proof round): use `three_quarter.png` or `profile.png` as reference 2 whenever the scar cheek is large. That is a lead from 2 frames, not a proof. Then heal with `repair.py`.
- Open hands come out with two thumbs: show a fist, or a hand pressed on a surface.
- Similarity under 0.363 outside profiles: reject. Do not lower the bar for a pretty picture.
- Four candidates all fail: change one thing in the view sentence (light, angle, what is cut off) and render 4 more. Never change the block.
