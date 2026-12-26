# Skill: shoot a shot (Wan 2.2 I2V A14B: the recipe that made episode 1 v2, and its limits)

Version 2, 2026-12-23. Sources: `{LAB}/tools-series/{shoot14b.py,decode14b.py,retime.py,iris.py,up_esr.py}` (the settings are read from the code); the logs of `{SERIES}/e01_v2` (`pilot/run_clips*.log`, `clips/*.log`, `_tmp/lips_test.log`, `_tmp/up.log`): every number marked (m) was read there; `{SERIES}/e01_v2/_tmp/critics/plan.txt` (what the critics found in the clips); `{LAB}/results/rank-methods.md` sections 4b, 7 and 8. The old recipe for Wan 2.2 TI2V-5B is history (last section): **that model was deleted on 2026-12-22 (D-038)**. `{LAB}/results/RECIPE.md` still describes it: do not follow its video sections.

## Purpose
Turn a chosen keyframe into a clip of real movement: the same face and clothes, one visible action, and a cut that joins its neighbours. Judge every take, repair what can be repaired without a new take, and deliver one select at 24 fps, enlarged to 1080x1920 after the lip sync. **Never a still with a zoom.** Title cards and designed rank graphics are the only exceptions.

## Task contract
- kind `video.i2v`; `needs.task` `video.i2v`; profile `local-free`. Every clip starts from a picture. There is **no local text to video any more** (`video.t2v` has no chain in the local profiles): places, magic and backs of crowds also start from a key picture.
- **Pin the model of the episode** (`needs.model`): `local-oss.wan@2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step`. A different video model in the middle of an episode changes the look, so it is a recorded decision, never an automatic switch. The `qwen-cloud` profile puts Wan 3.0 and HappyWan first: an unpinned task there would change the look and cost money.
- One task per **list of clips**, not per clip: each model loads once for the whole list.
- **`"gpu": false`, although it uses the GPU.** `shoot14b.py` takes `{LAB}/GPU_LOCK.txt` itself. With `"gpu": true` the runner would hold that lock and the script would wait for its own runner. Set no `timeoutSec`: the script may wait up to 12 hours for the GPU.
- budgetUsd 0. A hosted model needs a grant and a pinned key.

```json
{"id": "rang-pepel/e02/shoot/batch-a", "project": "rang-pepel", "kind": "video.i2v",
 "skill": "production/skills/shoot-shot.md",
 "needs": {"task": "video.i2v", "profile": "local-free", "model": "local-oss.wan@2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step"},
 "inputs": {"files": {"clips": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/batch-a.json", "shots": "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/shots.json"},
            "params": {"env": {"MIN_DISK": "2.0"},
                       "labScript": {"script": "C:/project/vyora-lab/tools-series/shoot14b.py",
                                     "args": ["C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/batch-a.json", "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips"]}}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/a01_t1.mp4", "C:/project/vyora-lab/episodes/rang-pepel/e02_v2/clips/a02_t1.mp4"],
 "accept": [{"check": "exists"}, {"check": "ffprobe", "minDurationSec": 3.0, "width": 576, "height": 1024},
            {"check": "human", "what": "the action happened, same person, no melting hands or props, cuts with its neighbours (identity-qc.md)"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e02/key/a01", "rang-pepel/e02/key/a02"]}
```
Episode 1 v2 was started by hand (step 3), not through the runner: the contract is checked by the validator, but it has not been run yet. `env` is handed to the script; leave `MIN_DISK` out when something else writes to C ("What stops it"). The validator refuses `"gpu": true` for `shoot14b.py`.

## Inputs
The approved keys (`{EP}/keys/<shot>_key.png`, 864x1536 in e01 v2: 9:16 like the clip, so nothing is cut off), the shots (`{EP}/shots.json` in the tool format, shot-list.md; the story format of `e02` and `e03` stops `clips.py`), and the neighbours' selects.

## Outputs
- `{EP}/clips/<shot>_t<take>.mp4`: 576x1024, 24 fps, 73 frames, CRF 10, no sound; beside it the resume files (table below) and `comfy.log`.
- `{EP}/lips/...` for talking shots ([voice-and-lipsync.md](voice-and-lipsync.md)).
- `{EP}/selects/<shot>.mp4` (576x1024, the chosen and repaired take), then the same name enlarged to 1080x1920 for the edit. Keep the 576 version (`selects_576/`): a later repair starts from it.
- A row per take in `{EP}/takes.md`, and the journal events.

## The recipe (from the code and the logs)
| Setting | Value |
|---|---|
| model | Wan 2.2 I2V A14B, two experts as GGUF Q5_K_M (10.79 GB each), and the lightx2v 4-step LoRAs 260412 (0.63 GB each). Files, licences: `production/models/registry.json` |
| sampling | **4 steps, cfg 1.0, shift 5, euler / simple.** Steps 1-2 on the high-noise expert (LoRA 0.8), steps 3-4 on the low-noise expert (LoRA 1.0) |
| size | **576x1024, 49 frames** (4n+1) at the native 16 fps. Nothing larger or longer was measured with this recipe |
| to 24 fps | RIFE 4.26 makes 3 pictures of every one, every second is kept: 49 frames become **73 frames = 3.04 s at 24 fps** |
| used length | 34 to 67 frames of the 73; one shot (a23) was slowed to 96 |
| takes | one take per shot was enough in e01 v2 (seed 8); only a05 and a06 got a second one, for the lip-sync test (seed 15). `a16_t2` and `a23_t2` are repaired copies of take 1 |

**Five passes, one ComfyUI process each**, started and stopped by the script, so that only one model is in memory:

| Pass | Does | Needs "room" | Leaves (resume file) |
|---|---|---|---|
| text | umt5 encodes the prompts | 6.0 GB | `<id>.cond.pt` |
| image | VAE encodes the key picture, before a 14B model is loaded | 6.5 GB | `<id>.img.pt`, `<id>.zero.pt` |
| high | steps 1-2 | 8.0 GB | `<id>.hi.pt` |
| low | steps 3-4 | 8.0 GB | `<id>.lat.pt` |
| decode | `decode14b.py`, without ComfyUI: VAE in strips, RIFE, straight to ffmpeg | 5.0 GB | `<id>.mp4` |

Parts it needs, besides the model files. **Never delete them:** `{LAB}/comfyui/custom_nodes/ComfyUI-GGUF` and `zz_w14t_keep_gguf_mmap.py` in the same folder (it calls itself a temporary helper, but it keeps the GGUF files out of the memory and writes the resume files), and `{SERIES}/cast_v2/gpu.py` (the lock, the disk guard, the start and stop of ComfyUI; `shoot14b.py`, `decode14b.py`, `keys.py` and `locked.py` import it from there).

"Room" = free commit memory + free disk on C above `MIN_DISK` + 1.5 GB (the page file may grow into it). A stopped run **continues where it was**: start the same command again. A finished `.mp4` is never made again: a new take needs a new id (`a07_t2`). If the key picture is newer than the `.img.pt` and there is no mp4 yet, that clip starts again from the image pass.

**Time (m), 576x1024, 49 frames, 4 steps:**

| Run | Free at the start | text | image | high | low | decode | Per clip |
|---|---|---|---|---|---|---|---|
| pilot, 2 clips | commit 9.5-10.3 GB, disk 12.7 GB | 36 s | not a pass yet | 367 s | 332 s | 83 s | **409 s** |
| lip-sync test, 4 clips | commit 9.9-10.2 GB, disk 9.0-10.1 GB | 38 s | not a pass yet | 671 s | 724 s | 130 s | **391 s** |
| night, 4 clips | commit 4.7-5.9 GB, disk 17.9 GB | 82 s (3 clips) | 67 s | 1027 s | 993 s | 27-28 s a clip | **583 s** |
| night, 4 clips | commit 4.9-5.7 GB, disk 14-17.7 GB | 129 s | 94 s | 1018 s | 1149 s | 24-31 s a clip | **643 s** |

Plan **7 minutes a clip on a free machine and 11 with other programs open**, plus the restarts. One step took between 57 and 211 s. The light decode used 2.9-3.0 GB of VRAM; the VRAM of the sampling passes was not logged.

## What stops it on this laptop (8 GB VRAM, 15.6 GB RAM)
Memory, not the graphics card. ComfyUI with one expert takes 9-10 GB of commit memory (m). When less is free, Windows grows the page file on C, and the disk runs out.
- **Close the big programs first.** With 9.5-10 GB of commit memory free, 9-12 GB of free disk was enough and nothing was stopped (pilot, lip-sync test), although the disk fell to 2.9 GB in the test (m). With about the same memory and only 8 GB of disk, the guard stopped the first batches again and again (4 times in `clips/batchA2.log`, which still ended with 5 of 5). It is also the fast case. K-027 names Google Drive (5 GB) and Steam.
- **With other programs open, start with about 18 GB free on C.** Two night runs that began with 17-18 GB finished without a stop, although the disk fell to 3.3 and 2.8 GB on the way (m). With 6-8 GB free the guard stopped pass after pass, and twice a list ended with "text failed 4 times without progress" (m).
- `MIN_DISK` (environment variable, default 4.0 GB): the guard stops the script's **own** ComfyUI when C falls below it twice in a row. The night runs used `MIN_DISK=2.0`; with the default, the guard would probably have stopped the two good night runs above and the lip-sync test. Lower it only when nothing else writes to C, never below 2.
- After four failures in a row without a new file the script ends. Free disk or memory, then start the same command again.
- Once the disk fell to 0.3 GB; the stopped ComfyUI needed 84 minutes to end (22:24 to 23:48) (m). Do not let it come to that.
- Do not decode with ComfyUI's `VAEDecodeTiled`: it keeps whole clips in memory. It worked with 10 GB of commit memory free and failed again and again in the night. In time pieces of 32 frames it also gave every clip a dip of brightness at frames 36-48. `decode14b.py` replaced it; it also runs alone on finished `.lat.pt` files.
- Port 8188 must be free: stop your own ComfyUI (keys) first.

**The GPU queue.** One job at a time holds `{LAB}/GPU_LOCK.txt` (owner and pid; the lock of a dead process is removed by itself). `shoot14b.py` and `decode14b.py` take it themselves: never wrap them. Everything else that uses the card (`lips.sh`, `retime.py`, `up_esr.py`) goes through the queue: `{PYC} {EP}/locked.py "<what>" <command> [args] [--then <command> ...]`. A check of the web studio that waits goes first, for at most 45 minutes.

## Steps
1. Approve the keys ([still-prompt.md](still-prompt.md)). A human checks each one before it goes to video: same face as the portrait, lips closed, five clean fingers, **eyes open and with their right colour** (if they are closed, the model invents a colour later).
2. Write the list of clips: 2 to 11 in one file were run, more clips share the loading time better. `{EP}/clips.py list <out.json> a07:1 a11:1` builds it from shots.json (use the copy of the episode, README.md). **Read every prompt in the file before you start.** `clips.py` puts its own words around `motionPrompt`: the person (`WHO`), the place (`LOOK`: "Dark ancient stone hall ..."), who is meant in a shot of two (`MAIN`), and for take 2 of a talking shot a sentence from `REST` (a KeyError when the shot is not in it). A shot with `faceHeightPct` under 12 begins with "Wide shot of a vast round stone hall at night.", also when it shows a hand (a14, a18). `clip_overrides.json` replaces the prompt, seed or key of one take. By hand:
   ```json
   [{"id":"a07_t1","key":"C:/project/vyora-lab/episodes/rang-pepel/e02_v2/keys/a07_key.png","prompt":"...","seed":8,"frames":49,"w":576,"h":1024,"steps":4}]
   ```
3. Look at the free disk and memory, then start it from `{LAB}` in the background: `MIN_DISK=2.0 {PYC} -u {T}/shoot14b.py <clips.json> {EP}/clips > {EP}/clips/batch-a.log 2>&1`. The log shows the free commit memory and disk every few seconds, `<pass>: n clips in s` after each pass, and `DONE n of n`.
4. Judge every take to the same depth. A strip of 6 frames per clip: `{EP}/clips.py strips <out.jpg> <clips...>`; then the clip itself in motion. Judge in this order: **did the action happen → is it the same person → hands, bodies and props → does it join its neighbours → beauty**. Write the usable range in frames, not only yes or no. identity-qc.md has the ten defects; its SFace tools want a folder of frames (`ffmpeg -i a07_t1.mp4 -start_number 0 <folder>/f_%04d.png`).
5. Give every take one decision: keep / trim around it / repair (below) / better retake / must redo / was good, bring it back. Log it in `takes.md` and in the journal.
6. Repair, then lip sync the talking shots, then enlarge. This order matters: the lip sync works on the 576x1024 clip.
7. When the selects are accepted, the `.pt` files may go. Keep every mp4.

### Repairs without a new take
| Problem | Tool | How it was used in e01 v2 |
|---|---|---|
| clip too short for its moment, or a beat that needs more time | `{PYC} {T}/retime.py <in> <out> first=<frame> speed=<x> n=<frames>`: real in-between pictures (RIFE), 24 fps in and out | a23: `first=0 speed=0.7579 n=96` (73 frames to 96) |
| the lips go on moving silently after the line | the same with `head=`: these frames stay untouched, the rest is stretched | a27: `head=28 first=28 speed=0.2413 n=30`: frames 0-27 as they are, 28-35 stretched over 30 frames |
| the action runs in the wrong order | the same with `rev=`: the first frames, played backwards | a17: `rev=48 first=0 speed=0.8545 n=56`: now the light falls first, then her eyes rise |
| the irises have the wrong colour | `{PYL} {T}/iris.py <in> <out> like=<good clip>@<frame>` or `col=<B,G,R>` or `sat=<0..1>`, with `sheet=<jpg>` to look at it; CPU | a27 has corrected irises in the film; for a06 it was tried and not used. One run found no iris ("colour nan"): look at the sheet |
| orange sparks in a cold blue shot (a13, a14) | a small cleaner written for these two shots; not a tool of tools-series | trim, or grade the spot in the edit |

Reverse only what has no direction: no speech, no falling dust or cloth, no step. Slow a clip only in a part without lips in motion. A short stretch hides well; `speed=0.24` works only because almost nothing moves there. `retime.py` stops with an error if the source is too short. Its running time was not logged.

### Enlarge to 1080x1920 (last, after the lip sync)
`{PYL} {T}/up_esr.py <in> <out> mix=0.55` through `locked.py`: Real-ESRGAN `realesr-general-x4v3` (BSD-3), mixed 0.55 with a plain enlargement and weaker where the picture is flat or out of focus, so that skin keeps its grain and does not turn to plastic. 35-80 s for clips of 36 to 96 frames (m, from the time stamps). Compare the frame count of input and output: the loop in `{SERIES}/e01_v2/_tmp/up.sh` does that, tries three times and skips finished files.

## Prompt template (motion prompt)
What was sent for every clip of e01 v2, 57 to 86 words (counted in the lists of 29 clips):
```
{Close-up | Medium shot | Wide shot} of {who, in one short phrase with clothes and hair}. {what stays still}. {one action, with direction and end}. {lips: "speaks one short sentence with small, natural lip movement" or "the lips rest together"}. {others: stand still, seen from behind}. The camera is locked on a tripod. {the place and light in one sentence}, shallow depth of field, matte natural skin, the face stays the same, photorealistic film, natural colour.
```
Example (a07): "Close-up of a beautiful woman with long dark curls in an emerald velvet gown. She takes a breath and speaks one clear sentence toward the upper right with natural lip movement, her gaze steady, her head still. The man in the foreground stays still, seen from behind. The camera is locked on a tripod. Dark ancient stone hall, soft cinematic light, shallow depth of field, matte natural skin, the face stays the same, photorealistic film, natural colour."

Still true from the first recipe, and not disproved by this model:
- **Action first, reaction of others second, camera last.** Present tense, no names. Looks live in the keyframe. Say where a movement ends.
- **A negative prompt does nothing**: at cfg 1 it is not computed (the script encodes one, it has no effect). Say what you want to see.
- Talking clip: the first frame has closed lips, and the prompt lets the person TALK. Do not ask for a silent face to dub over. The words come from the lip sync.
- Words do not make an action faster. A shorter clip does.
- For strong action (tested on the old model only): `{who} {strong verb + body part + direction} until {contact or limit}. {what it causes: cloth, hair, dust}. {reaction of others}. {one camera instruction}.`

**Not tested on this model:** a shove, a fall, a run, a fight, a moving camera. The biggest movements asked for in e01 v2 were one slow step, a small lean and a sinking fan. Plan a pilot of two clips before an episode depends on more.

## Acceptance checks
- The action in the card happened inside the usable range.
- identity-qc.md passed for every face, hand, prop and costume in the usable range. **No SFace value is recorded for e01 v2**: its takes were judged on frames, by the critics too; no log says that anyone watched the clips in motion with sound.
- The clip is 576x1024, 24 fps, 73 frames; the finished select is 1080x1920, 24 fps, and at least as long as the shot's `frames`, with the same frame count as before the enlarging.
- Nothing important lies outside x 0.12-0.88 of the picture: a 20:9 phone shows only 0.10-0.90.
- A human watched the clip in motion and agrees.

## On failure
| Seen in e01 v2 | Do this |
|---|---|
| a prop in motion falls apart: Ida's fan became a smear from frame 13-15 (a24) | use the part without it (the film starts at frame 30 and frames her tighter); keep moving props out of the next key |
| small figures in a wide shot: the face doubles from frame 20-34, the arm stretches at frame 72 (a23) | lay the still of the key over the small figure in the edit; tell the emotion in a close-up |
| a step hardly brings him closer (a13) | a slow camera move in the edit |
| the eyes close in the middle (a01 at frames 12-20) or stay half shut (a24, frames 5-28) | choose another in-point: a01 starts at frame 30 |
| the mouth hardly opens in a talking take (a05, take 2: its prompt asked for closed lips) | the take whose prompt says "speaks" (take 1) gave the better lips |
| the colour of the irises is invented | `iris.py`; next time a key with open eyes |

- An action fails three times: restage it so that the story beat survives (the card's FALLBACK), split it, or hide it behind a cut. Change the staging, not the adjectives. Try another seed before writing "the model cannot do this".
- The machine swaps or the script gives up: see "What stops it". Never stop a process you did not start.
- **Reject and regenerate only the affected shot.** Accepted selects stay.

## History: Wan 2.2 TI2V-5B (deleted on 2026-12-22, D-038)
The first cut of episode 1 was shot with Wan 2.2 TI2V-5B and the LongLive LoRAs through `wan_batch.py`: 704x1280, 73 frames, native 24 fps, about 100 s a clip. Its measurements stay in `{LAB}/results/RECIPE.md`, in the registry entry and in version 1 of this file (git). These were measured on it and **not** checked on the A14B model: the face is gone after about frame 45 when the hero turns his back, new people appear after frame 80-100, action shots get darker (66 to 52 in 73 frames), text to video. `wan_batch.py`, `select.sh`, `wanjob.py` and `finish_1080.sh` belong to that recipe. `wan14b_batch.py` (w4a8 files) was never rendered; use `shoot14b.py`.
