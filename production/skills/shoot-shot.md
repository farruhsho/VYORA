# Skill: shoot a shot (the measured Wan 2.2 recipe and its limits)

Version 1, 2026-12-17. Sources: `{LAB}/results/RECIPE.md` sections 1, 2, 4, 6 and 8 (every number marked (m) was measured on this laptop); `{SERIES}/e01/takes.md` and `{SERIES}/e01/work/{wanjob.py,select.sh,grade.py}` (how e01 is really being shot); `{SERIES}/notes/second-generator-report.json`; `{LAB}/results/rank-methods.md` sections 4b, 7 and 8.

## Purpose
Turn a chosen keyframe into a clip of real movement: a visible human action or a strong event, the same face and clothes, and a cut that joins its neighbours. Make 2-3 takes, judge them, and deliver one select finished to 1080x1920 at 24 fps. **Never a still with a zoom.** Title cards and designed rank graphics are the only exceptions.

## Task contract
- kind `video.i2v`; `needs.task` `video.i2v`; profile `local-free`. Text to video (`video.t2v`) is only for places, the meter, magic and backs of crowds, because it invents new faces.
- **Pin the model of the episode** (`needs.model` = the exact registry key of the video model the episode was shot with). Today that is Wan 2.2 TI2V-5B with the LongLive-Plug LoRAs, run in ComfyUI: registry key `local-oss.wan@2.2-ti2v-5b-fp16+longlive-4step`. The `qwen-cloud` profile puts Wan 3.0 and HappyWan first for `video.i2v`, so an unpinned task there would change the look. A fallback to another video model mid-episode changes the look, so it is a recorded decision, not an automatic switch.
- gpu true; budgetUsd 0 locally. A hosted model needs a grant and a pinned key.

```json
{"id": "rang-pepel/e01/shoot/s03a", "project": "rang-pepel", "kind": "video.i2v",
 "skill": "production/skills/shoot-shot.md",
 "needs": {"task": "video.i2v", "profile": "local-free", "model": "local-oss.wan@2.2-ti2v-5b-fp16+longlive-4step"},
 "inputs": {"files": {"key": "C:/project/vyora-lab/episodes/rang-pepel/e01/keys/s03a_s4.png", "shots": "C:/project/vyora-lab/episodes/rang-pepel/e01/shots.json"},
            "params": {"shot": "s03a", "w": 704, "h": 1280, "n": 81, "seeds": [1, 2], "steps": 4, "cfg": 1.0, "shift": 5}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/clips/", "C:/project/vyora-lab/episodes/rang-pepel/e01/selects/s03a.mp4"],
 "accept": [{"check": "exists"}, {"check": "ffprobe", "minDurationSec": 2.9, "width": 1080, "height": 1920},
            {"check": "human", "what": "the action happened, same person, no melting hands, cuts with its neighbours (identity-qc.md passed)"}],
 "budgetUsd": 0, "gpu": true, "dependsOn": ["rang-pepel/e01/key/s03a"]}
```
(`minDurationSec` is the shot's `seconds` from shots.json.)

## Inputs
The chosen key (`{EP}/keys/...`), the shot (`motionPrompt`, `seconds`, `lipVisible`, `takes`, `fallback`), the neighbours' selects (for the cut), and `{EP}/work/motion_overrides.json` if a prompt was corrected.

## Outputs
- `{EP}/clips/<take>/<take>.mp4` (raw take, 24 fps) and `<take>.json` (settings). The PNG frames are deleted after judging.
- `{EP}/finished/<take>_1080.mp4` (the whole take graded and finished) and `{EP}/selects/<shot>.mp4` (cut to the planned length from the in-point).
- A row per take in `{EP}/takes.md`, and the journal events (`attempt`, `task_done` with sha256).

## The recipe (measured, RECIPE.md)
| Setting | Value |
|---|---|
| model | Wan 2.2 TI2V-5B (Apache-2.0) + the two LongLive-Plug LoRAs (NVIDIA, Apache-2.0): few-step strength 1.0, cfg LoRA 0.5 (`wan_batch.py` defaults) |
| sampling | **4 steps, cfg 1.0, shift 5, euler / simple** |
| size | **704x1280** (multiples of 32), frames **73** (4k+1). 81 for a long line, 97 for a talking close-up |
| VAE decode | tile 512 / temporal 64 (default in `wan_batch.py`): 67 s incl. loading, 4.9 GB VRAM, no seams seen (m) |
| batch | 3 or more shots per file: the models load once. Sampling 34 s per shot in a batch of 3 (m) |
| plan | **about 100 s per 3-second shot plus 30-60 s for its still** on a free machine (two measurements added; a whole batch with the 512 default was not run in one go). Allow 2-3 takes |
| under load | 2 clips of 704x1280x89 took 285 s each when other programs held the RAM (m) |
| finish | `bash {T}/finish_1080.sh in.mp4 out.mp4 5`: Lanczos to 1080x1920, sharpening, light grain, steady 24 fps, 6.4 s for 108 frames, CPU (m). No AI upscaler: SeedVR2 took 365 s for 33 frames and drained the RAM (rejected) |

| Run (m) | Time | Result |
|---|---|---|
| 480x832x49, no LoRA, 20 steps, cfg 5, shift 8 | 109 s | big motion, the face melts by frame 10: rejected |
| 704x1280x73, LoRA 4 steps, batch of 3 | 34 s sampling per shot + decode | best: use this |
| 704x1280x97, LoRA, single | 207 s | talking close-up, very good |
| 704x1280x121, LoRA, single | 249 s | good to about frame 80, then a new man appears |
| 704x1280x121, no LoRA, 24 steps | 1000 s | the old recipe |

## Steps
1. GPU lock (`{LAB}/GPU_LOCK.txt`) and disk check (stop under 6 GB free). Start ComfyUI if it is not running and the GPU is yours: `bash {LAB}/kit-cinematic/scripts/start_comfyui.sh > {LAB}/outputs/comfy.log 2>&1 &`.
2. Write the shot file. Either `{PYC} {EP}/work/wanjob.py out.json s01a:k2:1,2 s03a:k1:1:n81` (it builds the list from shots.json, the overrides and a film suffix), or by hand:
   ```json
   [{"name":"s01a_k2_w1","image":"C:/.../keys/s01a_s2.png","w":704,"h":1280,"n":73,"seed":1,"prompt":"...","out":"C:/project/vyora-lab/episodes/rang-pepel/e01/clips"},
    {"name":"s01a_k2_w2","image":"C:/.../keys/s01a_s2.png","w":704,"h":1280,"n":73,"seed":2,"prompt":"..."}]
   ```
   `image: null` = text to video. `out` is read from the first shot only. Put 3 or more shots in one file.
3. Render: `{PYC} {T}/wan_batch.py shots.json`. Output: PNG frames, a settings json, and a 24 fps mp4 per take.
4. Judge every take to the same depth ([identity-qc.md](identity-qc.md)): a frame strip every 12 frames and SFace per 12 frames (`{PYL} {EP}/work/clipqc.py <hero> <take folder> sheet.jpg`), movement (`{PYL} {T}/judge.py <front.png> <take>`), and then your own eyes. Judge in this order: **did the action happen → is it the same person → hands and bodies → does it join its neighbours → beauty**. Write the usable range in frames, not only yes or no.
5. Give every take one decision: keep / trim around it / fix in post / better retake / must redo / was good, bring it back. Log it in `takes.md` (shot, take, verdict, in-point, note) and in the journal.
6. Select: `bash {EP}/work/select.sh <shot> <take> <in frame> <grade 0-1> [lip|beard]`. It grades every frame back toward the first frame (`grade.py`, strength 0.8 is the default), lip-syncs if asked (voice-and-lipsync.md, ComfyUI must be stopped), finishes to 1080, and cuts `selects/<shot>.mp4` to the planned `seconds`. **It refuses a take that is too short: never stretch.**
7. Delete the PNG frames of judged takes. Keep the mp4.

## Prompt template (motion prompt)
**Action first, reaction of others second, camera last.** 30-70 words, present tense, no names, never looks (looks live in the keyframe).
```
{who} {strong verb + body part + direction} until {contact or limit}. {what it causes: cloth, hair, dust, light, objects}.
{reaction of others}. {one emotion, two visible signs}. {one camera instruction, with where it ends}. Cinematic film scene, realistic physics, natural motion.
```
Tested text (RECIPE 4): "The man in the charcoal overcoat is shoved hard from behind and stumbles forward, his feet slip on the stone floor, he catches his balance, then whips his head around and turns back with fury at the older man in the navy suit. Coat and hair swing with the movement, the crowd flinches and steps back. Handheld camera follows him, whip of motion blur. Cinematic film scene, 35mm, realistic physics, natural fast motion."
- **A negative prompt does nothing here**: at cfg 1 it is not computed. Say what you want. Words after "never" are still words to the model: "lips closed ... never smiles and never opens her mouth" opened the lips at frame 24 and turned anger into a smile by frame 63 (m).
- Talking clip: the first frame has closed lips, and the prompt lets the person TALK: "speaks angrily ... with clear natural lip movement, her brows draw together, her eyes flash, her chin pushes forward". Do not ask for a silent face to dub over.
- A still camera gets one sentence: "The camera is locked on a tripod." Give the empty seconds something to do: shifts weight, swallows, grips the coat.
- Words do not make an action faster. A shorter clip does.

## Acceptance checks
- The action in the card happened inside the usable range. The movement numbers say it moves: the action half-second under 30 on the PSNR movement measure, and no shot except a deliberate pause above 36 for a full second (a provisional gate from one clip, rank-methods 8).
- identity-qc.md passed for every face, hand and costume in the usable range.
- `selects/<shot>.mp4` is 1080x1920, 24 fps, and as long as `seconds` (ffprobe).
- A human looked at the strip and agrees.

## On failure
| Fails (m) | Do this |
|---|---|
| the hero turns his back; face gone after about frame 45 | cut there to a close-up from a new still |
| new people appear after about frame 80-100 | stay at 73 frames; use 1.5-2.5 s of each take |
| action shots get darker and flatter: brightness 66 to 52 in 73 frames, 44 at 121; suits bluer, walls warmer | short cuts; `grade.py` to the first frame |
| something like a hand enters the top right corner at the end of 89-frame clips | trim the last 8 frames, or render 73-81 |
| small faces in wide shots are soft | wide shot for action only, emotion in close-ups |
| hair stands up like a cartoon, the hero jumps up shouting (e01 s01a takes 1 and 3) | another seed first, then a calmer verb |
| text to video: first 18 frames of a burst are calm; the camera hardly moves although "drone flies fast" | trim the calm frames; do not rely on T2V camera moves |
- An action fails three times: restage it so that the story beat survives (the card's FALLBACK), split it, or hide it behind a cut. Change the staging, not the adjectives. Try another seed, length and size before writing "the model cannot do this".
- ComfyUI or the machine swaps: stop, free RAM (stop ComfyUI before voice or lip-sync work), and never kill a process you did not start.
- **Reject and regenerate only the affected shot.** Accepted selects stay.

## Second generator: status on 2026-12-17
Wan 2.2 I2V A14B (Apache-2.0, LightX2V 4-step distillation) has a workflow and `{T}/wan14b_batch.py`, but it was **never rendered**. Its two files (8.4 GB each after 4-bit packing) do not fit the disk with the page-file growth, and the script refuses to start under 24 GB free. Wan 2.2 Fun InP 5B is named as the best alternative (Apache-2.0, start and end frame) but was neither downloaded nor tested. Until one of them is measured here, the 5B recipe above is the only video recipe, and "several generators" is not met yet.
