# Skill: edit (cut, captions, rank graphics, end card, export)

Version 2, 2026-12-23. Sources: `{SERIES}/e01_v2/cut/edit.py` and `edl.json` (how episode 1 v2 is cut), `{SERIES}/e01_v2/_tmp/critics/plan.txt`; the EDIT block of the shoot workflows; `{LAB}/toolkit/motion-kit/EDITING.md` and `README.md` (every command there was run on this machine on 2026-12-17); `{LAB}/results/rank-playbook.md` sections 5.4, 5.7, 5.10 and 8; `{LAB}/results/rank-methods.md` section 9; BR-1014.

## Purpose
Cut the selects, the voice and the mix into one episode that holds from the first frame to the cliffhanger: the hook within 2 seconds, cuts on movement and looks, J and L cuts, and no shot longer than it earns. Add the designed rank graphics (our signature), quiet Russian captions, and the end card. Export a captioned and a clean version.

## Task contract
- kind `edit`; `needs` null (no model); `inputs.params.adapter` `"none"`: the runner treats it as a manual step and waits until the outputs exist, because the motion kit and the edit scripts are not runner adapters. Local tools only: ffmpeg, and Node for the motion kit (`node {LAB}/toolkit/motion-kit/render.mjs ...`). The word timings inside the kit use Whisper on the CPU.
- A model may write the edit decision list (`text.reasoning`), but the cut itself is rendered by the tools.
- gpu false; budgetUsd 0.

```json
{"id": "rang-pepel/e01/edit/cut1", "project": "rang-pepel", "kind": "edit",
 "skill": "production/skills/edit.md",
 "needs": null,
 "inputs": {"files": {"shots": "C:/project/vyora-lab/episodes/rang-pepel/e01/shots.json", "selects": "C:/project/vyora-lab/episodes/rang-pepel/e01/selects/",
                      "cues": "C:/project/vyora-lab/episodes/rang-pepel/e01/audio/cues.json", "editing": "C:/project/vyora-lab/toolkit/motion-kit/EDITING.md"},
            "params": {"episode": 1, "adapter": "none"}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/cuts/cut1.mp4", "C:/project/vyora-lab/episodes/rang-pepel/e01/cuts/cut1_clean.mp4",
             "C:/project/vyora-lab/episodes/rang-pepel/e01/cuts/subs/ru.vtt"],
 "accept": [{"check": "exists"}, {"check": "ffprobe", "minDurationSec": 55, "width": 1080, "height": 1920},
            {"check": "human", "what": "watched once without sound (story clear) and once on a phone speaker"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e01/mix/temp"]}
```

## Inputs
`{EP}/selects/<shot>.mp4` (1080x1920, 24 fps: lip-synced and enlarged, see shoot-shot.md; a 576x1024 select also works for a draft), the lip-synced near-lossless versions in `{EP}/lips/`, `{EP}/audio/cues.json` and the stems in `{EP}/audio/mix/`, `{EP}/shots.json` (`graphics`, `sound`, `lineRu`), and the motion kit `{LAB}/toolkit/motion-kit/` (README.md, EDITING.md).

## Outputs
- `{EP}/cuts/cut1.mp4` (captions burned in, for previews) and `{EP}/cuts/cut1_clean.mp4` (no captions, for the app). The clean-file name is this skill's convention.
- `{EP}/cuts/subs/ru.srt` and `ru.vtt` (the app needs separate caption tracks for dubs).
- `{EP}/cuts/edit_cut1.*`: the edit script or decision list that **rebuilds the cut when one shot changes**.
- `{EP}/cuts/cut1_sheet.jpg` (contact sheet) and the measurement log.

## Steps
1. **Word timings and phrase borders**: `node render.mjs words --audio voice/<line>.wav --text "<exact line, *stressed* word>" --lang ru --out work/<line>.json`, then `node render.mjs phrases --words work/<line>.json`. Whisper gives the time and the **script** gives the spelling. Put all lines of a scene in one call: loading dominates (65-109 s for a 4-7 s take while the CPU was busy, m).
2. **Cut.**
   - Every cut lies inside a printed phrase range, or is a J- or L-cut on purpose. Never cut inside a word.
   - Every shot starts with an action already moving: drop the first 2-4 frames of a generated clip if it starts frozen, and trim 0.1-0.25 s of model warm-up.
   - Average shot 2.0-2.5 s, 21-26 shots in 50 s. Crack and burst 0.8-1.5 s. The hush is one unbroken shot of 2.5-3 s. The longest shot is the hero just before the touch or just after the burst.
   - The size changes at every cut (macro, face, wide). Hard cuts only: no whip pans, no glitch, no zoom transitions. Do not use speed to hide mistakes. Slow motion as a visible effect once at most, under 2.6 s, unless the scene is built on it (a23 of e01 v2: 96 frames = 4 s). A clip is slowed or reversed **before** the edit with `retime.py` (real in-between pictures, shoot-shot.md), never by repeating frames, and never while lips move or dust falls in reverse.
   - Cut on the **listener** when the line hurts him. Start his shot 4-8 frames before the last word ends (taste). Leave the speaker as soon as the meaning is clear.
   - J-cut, tested: the next voice starts 6 frames before its picture; `sound start = picture cut - start_frame / 24` (EDITING.md 3 has the ffmpeg command).
   - Eyes stay at about 35-40 % from the top in a close-up (taste). Two people look towards each other. If a take looks the wrong way, choose another take: **never mirror**.
   - The laugh after the false verdict keeps its 3-4 s.
   - A slow reaction: cut out the empty part, put an insert over it, come back when the person already reacts.
3. **Grade**: one film grade with fine grain over the whole episode. Brightness jumps between two shots of one room are corrected with a grade.
4. **Rank graphics** (never drawn by the video model): `rank`, `reading --reach <rank>`, `reading --lose`, `die`, `sting`, `card` from the motion kit, with `--x --y --size` set for the shot. One graphic at a time, never over the eyes. The ladder teaches the scale once with another candidate, in the same place and size as the hero's empty reading. The e01 commands are in EDITING.md section 5.
5. **Captions**: `node render.mjs captions --words work/<line>.json --lang ru --out work/<line>-cap.webm --vtt work/<line>.ru.vtt`. 1-2 lines of at most about 26 characters, white with a thin dark edge, no box, clear of the mouth. They are **off during the touch, the burst and the hush**. Standard place: the lower edge 538 px above the bottom (`docs/design/BRAND.md`), moved with `--bottom` when it would cover a brooch, a chain or a crystal. Safe area for eyes, captions and graphics: keep out of the top 8 %, the bottom 24 %, **the left 12 %** and the right 13 %. A 20:9 phone fills its screen and shows only x 0.10-0.90 of the picture: in e01 v2 the first letters of the rank words were cut off until this was changed.
6. **Sound**: lay the mix from score-and-mix.md. A beat of silence before the reversal. Effects on the action frames (the crack on its frame, the boom 2-3 frames later).
7. **Ending**: the cliffhanger ends on a face and an unfinished action, with a hard cut to black on the last syllable and 0.5 s of dark. Then a **1.5 s card: DASTOVIA, the series title, "Серия {N}"** (`card --episode "Серия {N}"`).
8. **Export**: lay the clips with `node render.mjs lay` (it sets the bt709 tags). 1080x1920, 24 fps, H.264 high quality. Encode the picture once at the end. Loudness per BR-1014: measure, then add plain gain (EDITING.md 7).
9. **Look**: a contact sheet and frame strips of every cut, once also cropped to 20:9. Transcribe the sound and compare it with the script.

### One command instead of steps 2-5 and 8 (episode 1 v2)
`{PYL} {EP}/cut/edit.py [--lang en] [--draft] [--shots a13,a14]` (set `PYTHONUTF8=1`) builds the whole silent picture from `cut/edl.json`: per shot the clip, in-point, frames, exposure, camera move and effects, and the rank plates (`plate.py`, `fx.py`). Each shot is its own segment, so a new clip costs one shot, not the film. It also writes the captions (`captions_<lang>.srt`); `cut/make_vtt.py <folder>` turns them into the WebVTT files of the site.
- `level` in edl.json holds contrast and brightness near the first frame; `still_over` lays the still of the key over a detail that the video model broke (small figures in a wide shot, a hand); a slow push replaces a step that did not happen.
- The sound is built apart: `audio/build_mix.py --lang ru,en`, then `audio/check_mix.py` (e01 v2 Russian: passed, -16.0 LUFS, true peak -2.0 dBTP) (m). Picture and mix are joined at the end without a new encode of the picture (AAC 320k), as in `_tmp/final.sh`.
- `deliver/make_cover.py` makes the poster (1200x1800) and the cover (1920x1080).
- First run of a new episode: `{PYL} {EP}/cut/make_edl.py` writes `cut/edl.json` from shots.json; then tune `edl.json` by hand (a later run keeps the hand-tuned entries). The end card is the ready film `cut/gfx/card_<lang>.mp4`.
- All of it lies in `{SERIES}/e01_v2`. What to copy, which parts are content of episode 1, and the whole order from the key to the finished file: [README.md](README.md), "The next episode, step by step". The files of this way lie in `cut/work/` and `cut/`, not in `cuts/`: copy the finished film to `cuts/cut<k>.mp4` when a runner task waits for it there.

## Prompt template (for a model writing the edit decision list)
```
You are the editor of episode {N} of "{titleRu}". Selects with usable ranges: {takes_md}. Lines with word timings: {words_json}.
Cue sheet: {cues_json}. Rules: {cut_rules_of_this_skill}. Write the edit decision list as JSON:
[{"shot","file","in","out","start","jcut_frames","graphic":{"cmd","x","y","size","at"},"caption":true|false}],
then the list of missing material. Do not invent shots that do not exist.
```

## Acceptance checks (EDITING.md 8, all run)
- `ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,color_space,duration -of csv=p=0 cut1.mp4`: 1080x1920, 24/1, bt709, and picture and sound differ by less than 0.05 s.
- `ffmpeg -hide_banner -i cut1.mp4 -vf "blackdetect=d=0.1,freezedetect=n=0.001:d=0.5" -an -f null -`: only the ending may be black.
- `ffmpeg -hide_banner -i cut1.mp4 -af "silencedetect=n=-70dB:d=0.3" -vn -f null -`: nothing before the final card.
- `ffmpeg -hide_banner -i cut1.mp4 -af ebur128=peak=true:framelog=quiet -f null -`: -16 LUFS ±1, true peak ≤ -1 dBTP.
- Contact sheet looked at: `node render.mjs sheet --clip cut1.mp4 --out sheet.jpg`.
- The one-minute check of the playbook (section 8): story clear muted, then with sound only; rank word by second 3; real silence before the touch and after the burst; five different reactions; the mocker loses something; the hero is the quietest; 75 words or fewer; the last line makes it worse; every sign correct; the hero's first and last close-up are the same person.
- Human: watched on a phone at arm's length with its own speaker. A native speaker read the captions and the rank names.

## On failure
- A shot is missing or bad: leave a slug of the right length, keep cutting, and file a reshoot of **that shot only** (reshoot.md). The edit script rebuilds the cut when the new select arrives.
- A brightness or colour jump between two shots: grade, never regenerate for it.
- A clip breaks in its first or last frames: take another in-point before you ask for a new take.
- The story is unclear with the sound off: it is a story or shot-order fault. Return to write-episode.md or shot-list.md, not to the colour.
