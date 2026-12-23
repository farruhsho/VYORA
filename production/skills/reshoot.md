# Skill: reshoot and re-cut

Version 2, 2026-12-23. Sources: `{SERIES}/e01_v2/_tmp/critics/plan.txt` (15 confirmed findings of episode 1 v2, none of which needed a new take); the reshoot step of the shoot workflows; `{LAB}/results/rank-methods.md` section 8 (choosing takes, retakes); founder brief 7 ("Reject bad outputs and regenerate only affected shots").

## Purpose
Fix every valid "must" finding of the critics, and as many "should" findings as the deadline allows. Keep everything that is already good, and save a new cut only if it is really better.

## Task contract
- kind: that of each fix. New takes are `video.i2v` (shoot-shot.md), new keys `image.t2i` / `image.edit` (still-prompt.md), new lines `speech.tts` and `lipsync` (voice-and-lipsync.md), music `music`, and the re-cut `edit`. This skill writes one task contract per affected shot, never one for the whole episode.
- Pin the same model keys as the episode's accepted shots (the look must match): an episode shot with Wan 2.2 A14B is never repaired with another video model. The first cut of e01 was shot with Wan 2.2 TI2V-5B, whose weights are deleted (D-038): new shots for it are not possible, episode 1 v2 replaces it.
- `"gpu": false` for `shoot14b.py`, which takes the GPU lock itself (shoot-shot.md); true for the other renders. budgetUsd 0. A new take needs a **new id** (`a04_t2`): a finished clip is never made again.

```json
{"id": "rang-pepel/e02/reshoot/a04-take2", "project": "rang-pepel", "kind": "video.i2v",
 "skill": "production/skills/shoot-shot.md",
 "needs": {"task": "video.i2v", "profile": "local-free", "model": "local-oss.wan@2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step"},
 "inputs": {"files": {"clips": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/reshoot-a04.json", "finding": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/reviews/cut1_editor.json"},
            "params": {"shot": "a04", "change": "one change from the finding",
                       "labScript": {"script": "C:/project/vyora-lab/tools-series/shoot14b.py",
                                     "args": ["C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/reshoot-a04.json", "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips"]}}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/a04_t2.mp4", "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/a04_t3.mp4"],
 "accept": [{"check": "exists"}, {"check": "ffprobe", "minDurationSec": 3.0, "width": 576, "height": 1024},
            {"check": "human", "what": "the finding is fixed and nothing else got worse (identity-qc.md)"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e02/critic/editor-cut1"]}
```

## Inputs
`{EP}/reviews/cut<k>_*.json`, `{EP}/script.md`, `{EP}/shots.json`, `{EP}/takes.md`, `{EP}/qc/*.json`, and the current cut and edit script.

## Outputs
- `{EP}/reviews/reshoot_cut<k+1>.json`: every finding with `accepted` or `rejected` and the reason, the fix applied, and the task ids. This is this skill's convention.
- New takes, keys, lines and cues under their usual paths, with **new names**. Old takes are kept.
- `{EP}/cuts/cut<k+1>.mp4` (and `_clean`), **only if it is really better than cut k**.
- `{EP}/READY.txt`: the full path of the best cut in the **first line**. This is written as the very last step.

## Steps
1. Read all findings. **Validate each one** by looking at the frames it names. Reject a wrong finding with a reason, and never act on a finding you could not confirm.
2. Sort the valid findings by the cheapest place to fix them:
   1. the edit (another in-point, trim, reorder, insert, regrade, a slow camera move, the still of the key over a broken detail, caption, graphic, mix level). Fix in the cut before you regenerate. In episode 1 v2 a later in-point was the repair of a01, and with a tighter frame of a24;
   2. a repair of the finished clip: slower, or played backwards (`retime.py`), other irises (`iris.py`), another way of putting the mouth back (`lips_compose.py`, no graphics card needed). See shoot-shot.md and voice-and-lipsync.md;
   3. audio (a new line take, a new cue, a silence);
   4. a new video take from the same key (new seed; about 7 to 11 minutes of GPU a take);
   5. a new key (still-prompt.md), then new takes;
   6. a script change (a line, a beat, a restage). Run the lint again.
3. Write one task per affected shot. **Regenerate only the affected shots.** Never re-render a scene or the episode because one shot failed.
4. Retakes: one change at a time if the cause is unknown; all known faults at once if they are clear. The same fault twice means you stop rolling. Use the card's FALLBACK, split the shot, hide it behind a cut, or move the information to another shot. Try another seed before writing "the model cannot do this".
5. Every new or repaired clip goes through identity-qc.md and is enlarged again (`up_esr.py`): an old enlarged copy of a changed select shows the old fault. Check its continuity with its neighbours (light, wardrobe, screen side, eye line).
6. Re-cut with the edit script (edit.md). Compare cut k and cut k+1 side by side, shot by shot, and write what got better and what got worse.
7. Save `cut<k+1>.mp4` only if it is really better. Otherwise keep cut k and say so.
8. Write `READY.txt` last.

Priority when time is short (deadline, shared GPU): the hook, the reversal and the cliffhanger first. Then the "must" findings of episode 1 before anything of later episodes.

## Prompt template
```
You are the director of the reshoot of "{titleRu}" episode {N}. Findings: {reviews}. Script: {script}. Takes and QC: {takes_md} {qc}.
For each finding: accepted or rejected (reason, after looking at frames {frames}); the cheapest fix (edit, audio, retake, new key, script);
the task contract of the fix (one per affected shot, skill file named). Do not regenerate shots that no finding names.
Return JSON: {"findings":[{"shot","problem","decision","reason","fix","taskId"}], "tasks":[...]}.
```

## Acceptance checks
- Every finding has a decision and a reason. Every "must" is fixed, or rejected with evidence.
- No accepted select was overwritten. Every new take has a QC file.
- The side-by-side comparison is written. `READY.txt` exists and its first line is an existing file.

## On failure
- A "must" cannot be fixed within the deadline: say so in `reshoot_cut<k+1>.json` and in the report. Do not hide it.
- The new cut is worse: keep cut k, write why, and point `READY.txt` at cut k.
