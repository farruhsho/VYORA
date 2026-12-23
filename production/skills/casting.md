# Skill: casting (several adult candidates, scoring, selection, lock)

Version 1, 2026-12-17. Sources: `{SERIES}/notes/cast-report.json` and `{SERIES}/cast/cast.json` (the cast of «РАНГ: ПЕПЕЛ» was locked this way on 2026-12-17); founder brief 4 (character generation workflow, adult safety, identity lock); brief 7 (professional adult casting).

**The cast of record changed on 2026-12-22 (D-039).** The faces and names below (`{SERIES}/cast/`, `cast.json`, Aren's scar) belong to the first cast. The second one is `{SERIES}/cast_v2/final/<id>_{front,three_quarter,full}.png`, made by `{SERIES}/cast_v2/{casting,refs,final_set}.py`; the look of each hero in words is in still-prompt.md. The method of this skill still holds.

**Changed on 2026-12-23 by the founder.** Heroines have a harmonious model face, smooth skin without lines, finished make-up and a named hairstyle, and no scar or bent nose: for them the lines "real asymmetry", "skin with pores" and "no catalogue beauty" below no longer count, but wax and plastic are still rejected. Men may keep one mark. Vary the written passport (shape of the face, eyes, hair), not only the seed: three passports x two seeds per lead, because eight seeds of one text gave nearly the same person. The words are in the founder's skill `ai-serial`, stage 2.

## Purpose
Find, for every major character, the most charismatic face that matches the character block and looks like a real film actor. Score the candidates, choose one with a human, and **lock** the choice. A locked face never changes silently. Guest characters get the same treatment, with fewer candidates.

## Task contract
- Candidates: kind `image.t2i`, `needs.task` `image.t2i`, profile `local-free` (today FLUX.2 klein 4B in ComfyUI, registry key `local-oss.flux2@klein-4b-fp8`, pinned for this series). gpu true, budgetUsd 0.
- Scoring help: `vision.review` (any vision model), but the **selection is human** (brief 4: do not rely on an AI score for attractiveness).
- A hosted image model (e.g. Qwen-Image-3.0 on `qwen-cloud`) may be used only with a grant. It must never be mixed into a series that was cast with another model without a recorded decision, because the look must stay the same.

```json
{"id": "rang-pepel/cast/aren/candidates", "project": "rang-pepel", "kind": "image.t2i",
 "skill": "production/skills/casting.md",
 "needs": {"task": "image.t2i", "profile": "local-free", "model": "local-oss.flux2@klein-4b-fp8"},
 "inputs": {"files": {"bible": "docs/series/rang-pepel/series.json"},
            "params": {"character": "aren", "candidates": 8, "width": 1088, "height": 1440, "seeds": [1, 2, 3, 4, 5, 6, 7, 8]}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/cast/casting/"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "choose one candidate: matches the block, most charismatic, real film actor, resembles no known person"}],
 "budgetUsd": 0, "gpu": true, "dependsOn": []}
```

## Inputs
- `{BIBLE}/series.json` → `cast[]` with `id`, `age`, `block` and `portraitPrompt` (the block plus a neutral studio portrait setup). Use the `portraitPrompt` **unchanged**.
- Guests: `{SERIES}/props.json` portrait prompts (Jorn and Ida were made that way).
- The other locked characters' `front.png` (the new face must be clearly different).

## Outputs
- `{SERIES}/cast/casting/<id>_klein_s<seed>.png` and `.json` (prompt, seed, refs, generator) per candidate.
- `{SERIES}/cast/casting/<id>_scores.json`: one row per candidate with the scores below and the reason for the choice (new file, this skill's convention).
- The chosen face becomes `{SERIES}/cast/<id>/front.png`, made by [character-references.md](character-references.md).
- `{SERIES}/cast/cast.json` → `heroes[]` entry with `casting: {"tried", "picked", "why"}`, `status`, `locked_at` and `sha256` of `front.png`.
- `{SERIES}/cast/contact_sheet.jpg`.

## Steps
1. **Age check before anything.** Every character is a fictional adult, 18 or older. Anyone shown sensually is 25 or older. This series asks every character to be clearly 25 or older (today 28 to 61). Write the age into the prompt as "a 29-year-old man", and reject any candidate who reads younger.
2. Check the GPU lock (`{LAB}/GPU_LOCK.txt`) and the free disk. Start ComfyUI with `bash {LAB}/kit-cinematic/scripts/start_comfyui.sh > {LAB}/outputs/comfy.log 2>&1 &` only if it is not running and the GPU is yours.
3. Render **6 or more candidates per major character** (8 were made for each hero of this series) and 4 per guest. Same prompt, different seeds, in one batch so the model loads once: `from stills import batch` (`{SERIES}/cast/scripts/stills.py`, run with `{PYC}` while ComfyUI is up), `batch([{dest, prompt, refs: [], w: 1088, h: 1440, seed}, ...])`. Give every file a unique name. The uploader names files by parent folder and file name, so equal names overwrite each other.
4. Make a contact sheet: `{PYL} {T}/sheet.py {SERIES}/cast/casting/<id>_sheet.jpg 4 360 <files...>`. **Look at every candidate at full size.**
5. Score every candidate from 0 to 5 on each line. Write the scores and one sentence of reason:
   | Criterion | What to look at |
   |---|---|
   | block match | every fixed mark is there and on the right side of the picture: scars, mole, streak, eye colour, hair |
   | charisma | eyes and bones that hold the screen; real asymmetry; would you remember the face tomorrow |
   | realism | looks like a real film actor photographed, not a render: skin with pores, no wax, no catalogue beauty |
   | distinctness | clearly different from every other locked character (shape of face, colouring, hair, age) |
   | age read | reads as the written age and clearly adult |
   | likeness risk | resembles no known actor or real person (1 = strong resemblance, reject) |
6. Measure the face against the locked characters with SFace (OpenCV Zoo, Apache-2.0; same person is above 0.363). For one still, copy it into an empty folder as `f_0000.png` and run `{PYL} {SERIES}/e01/work/clipqc.py <id> <folder>`. It prints the cosine to every `cast/<hero>/front.png` and which is nearest. `{SERIES}/cast/scripts/qc.py tries` does the same for files named `_tries/<hero>_<view>_s<seed>.png`. Two different heroes may still score above 0.363: Aren and Gast did (mean 0.40, max 0.58). So **distinctness is judged by eye**, and the number only warns.
7. A human chooses. Record `picked` and `why` in `cast.json`, e.g. "Strongest eyes and bones of 8, real asymmetry in the nose and brows, streak in the right place."
8. **Lock**: make the front reference (character-references.md), store its `sha256` in `cast.json`, and set `status` to "locked for production". From then on, a change of the face is a new decision with a reason, recorded in `cast.json` and in `docs/DECISIONS.md`.
9. Delete the rejected tries you made, or move them to `_tries/`, so nobody uses them by mistake.

## Prompt template
The character's `portraitPrompt` from `series.json`, unchanged. For Aren it starts: `Studio character reference portrait of Aren Tal, a 29-year-old man, ... Front view, head and shoulders, looking straight into the camera, neutral expression, mouth closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.`
A new character's portraitPrompt follows the same pattern: `Studio character reference portrait of {block}. Front view, head and shoulders, looking straight into the camera, neutral expression, mouth closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.`

For a vision model that pre-scores (the human still decides):
```
You are a casting director for a photoreal live-action vertical drama. Character: {block}. Age {age}.
Score each of the attached candidates 0-5 on: block match, charisma, realism, distinctness from {other_characters}, age read,
likeness risk (1 = resembles a known person). One sentence per score. Reject anyone who reads under {min_age}.
Return JSON: [{"file", "scores": {...}, "reason"}].
```

## Acceptance checks
- At least 6 candidates for each major character, all looked at, with scores in `<id>_scores.json`.
- The chosen face matches every fixed mark of the block. A human approved it. `cast.json` holds `picked`, `why`, `locked_at` and `sha256`.
- The new face is clearly different from every locked face by eye.
- No candidate resembles a known person, judged by a human. No face search was run for this series (a known gap in cast-report.json), so a human must look before publication.

## On failure
- No candidate has the marks right: choose on face and bones, then paint the marks onto the still with `{SERIES}/cast/scripts/repair.py`. FLUX cannot place scars exactly, and Aren's front was retouched this way.
- All candidates look alike or like catalogue models: change the block's distinctive features (bones, nose, asymmetry, skin) in the bible, with a decision recorded. Never change a locked block silently.
- The GPU is busy: queue the task. Never stop another job.

## Measured numbers
FLUX.2 klein 4B, 4 steps: about 7 s per still with no reference at 1088x1440 (m, cast-report.json timings). 8 seeds therefore take about 1 minute plus model loading (arithmetic, not a measured batch). Free RAM fell to 325 MB in one batch, so do not run heavy CPU jobs beside it.
