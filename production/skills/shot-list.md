# Skill: shot list (one card per clip, linted before the GPU starts)

Version 2, 2026-12-23. Sources: `{SERIES}/e01_v2/shots.json` (the list episode 1 v2 was shot from) and its critics' plan; [shoot-shot.md](shoot-shot.md) (lengths and limits of the present video model); `{LAB}/results/rank-methods.md` sections 3-8; `{LAB}/results/RECIPE.md` sections 4 and 8; the e01 shot list as it was really shot (`{SERIES}/e01/takes.md`).

## Purpose
Turn the script into one complete card per clip, so that the still, the video take, the voice and the edit can each be made without guessing. The keyframe is the cheapest place to fix anything. A card that breaks the lint goes back before the GPU starts.

## Task contract
- kind `text.screenplay`; `needs.task` `text.screenplay` (structured writing; `text.reasoning` also works); profile `local-free` by default (see write-episode.md about text models on this machine).
- gpu false; budgetUsd 0.

```json
{"id": "rang-pepel/e04/shotlist/final", "project": "rang-pepel", "kind": "text.screenplay",
 "skill": "production/skills/shot-list.md",
 "needs": {"task": "text.screenplay", "profile": "local-free", "model": null},
 "inputs": {"files": {"shots": "C:/project/vyora-lab/episodes/rang-pepel/e04/shots.json", "castFront": "C:/project/vyora-lab/episodes/rang-pepel/cast_v2/final/aren_front.png",
                      "example": "C:/project/vyora-lab/episodes/rang-pepel/e01_v2/shots.json", "methods": "C:/project/vyora-lab/results/rank-methods.md"}, "params": {}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e04/shots.json"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "all keyframe descriptions read in order like a comic: the story is clear"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e04/script/draft"]}
```

## Inputs
`{EP}/shots.json` with the story fields from [write-episode.md](write-episode.md); **the cast of record: `{SERIES}/cast_v2/final/<id>_{front,three_quarter,full}.png`** (D-039; still-prompt.md says what is different from the first cast in `{SERIES}/cast/cast.json`); `{SERIES}/e01_v2/shots.json` as the example of a complete list (30 shots), with its `look`, `prep`, `rejectRule` and `laterEpisodes` (what episode 1 v2 changes for episodes 2 and 3); `{SERIES}/props.json` (master pictures of places and props); RECIPE.md section 8 (what fails).

## Outputs
`{EP}/shots.json`, complete, in the **tool format**. Fill `graphics` and `sound` precisely: the effect and the exact visible event it sits on, and what goes silent.

### Two formats of shots.json
| | Story format | Tool format |
|---|---|---|
| used by | write-episode.md; `e01`, `e02`, `e03` (2026-12-18) | `e01_v2`, and every episode shot with its tools |
| ids | `s01a`: scene and clip | `a07`, `a08b`; the scene is the field `scene` |
| picture | `keyframePrompt`, `refs`, `seconds` | `keyPrompt`, `refFiles` (full paths, in the order of the prompt), `frames` |

**`keys.py`, `clips.py`, `make_edl.py` and `build_mix.py` stop with a KeyError on the story format.** The list of episode 2 as it lies in `{SERIES}/e02` has to be rewritten into the tool format first; its prompts describe the first cast and its `generator` is the deleted model. What each tool reads:

| Tool | Top level | Per shot |
|---|---|---|
| `keys.py` | `plates[]` (`file`, `refFiles`, `prompt`; may be `[]`) | `id`, `keyPrompt`, `keyVariants`, `keyFile`, `refFiles`; `keySteps` only when a key is made in several steps |
| `clips.py` | | `id`, `keyFile`, `motionPrompt`, `characters`, `faceHeightPct`, `lipVisible`, `takes`, `renderFrames` (49) |
| `make_edl.py` | `totalFrames`, `endCard.frames` | `id`, `frames`, `faceHeightPct`, `framing`, `keyFile`, `transition`; with a line: `lineRu`, `lineEn`, `speaker`, `voiceAt` or `voiceParts`, `reuseVoice` or `newVoiceFile` |
| `build_mix.py`, `check_mix.py` | `fps`, `endCard` | `id`, `frames`, and the same fields of the line (`startFrame` may be left out: the lengths win) |

- `frames`: the used length at 24 fps. `faceHeightPct`: height of the face in % of the picture; under 12 `clips.py` calls the shot a wide shot, also when it is a hand. `takes`: 1 to start with; e01 v2 planned 2 to 3 and used one take of almost every shot.
- `voiceParts`: which half of a line falls on which shot (`shot`, `at`, `textRu`, `textEn`, `lips`, and `takeIn`/`takeOut` to cut a take). `lipMode`: `face` for smooth faces, `lips` for beard and stubble. **No tool reads `lipMode`**: it reminds the person at the lip sync (voice-and-lipsync.md).
- For people: `light`, `screenDirection`, `delivery`, `sound`, `music`, `graphics`, `generator`, and `fallback` (the same beat staged more simply).

## Steps
1. For every clip write the shot card (rank-methods section 4):
   ```
   PURPOSE  what the viewer must feel or learn          START  posture, hands, gaze, prop state, screen side at frame 0
   action   trigger -> one movement -> contact point -> visible result
   END      state at the last frame (= START of the next clip)
   LEAKS    for a reaction: emotion + two visible signs + how it settles
   OTHERS   where the other mouths are                  SEAM   why we cut here: movement, look, sound, interruption
   sound    effect + the exact visible event it sits on GENERATOR  model, size, frames, seed, takes
   FALLBACK the same beat, staged more simply, if two takes fail
   ```
   Put PURPOSE, START, END, LEAKS, OTHERS and SEAM inside `action`, `sound` or `delivery` when the schema has no field.
2. Every clip is rendered at the same length: 49 frames at 16 fps, which become **73 frames = 3.04 s at 24 fps**. Nothing longer was measured on the present model. `frames` of a shot must fit inside that: e01 v2 used 34 to 67 of the 73. A beat that needs more time is split, or a calm clip is slowed with real in-between pictures (`retime.py`: a23 went from 73 to 96 frames). A line longer than its shot runs on over the listener.
3. Choose `refFiles` per clip (still-prompt.md): the portrait of the hero in the view of the shot from `cast_v2/final` (`_front`, `_three_quarter`, or `_full` for wide shots), then the place plate or a key of the same camera. In e01 v2, 18 of the 30 keys were made from portraits alone, without a plate.
4. Stage around the generator's limits. The first five rows were seen on Wan 2.2 A14B (e01 v2), the others on the deleted 5B model (RECIPE.md section 8) and are kept as caution, not as measurements of the present model:
   | Fails | Do this |
   |---|---|
   | a prop that moves falls apart (a fan, frame 13-15) | keep props still, or out of the picture; the sound can tell of them |
   | small figures in a wide shot double or stretch | wide shot for the place and the light, emotion in close-ups |
   | one step hardly moves him through the room | show start and arrival with a cut, or move the camera in the edit |
   | eyes closed in the key: the model invents an iris colour | open eyes with the right colour in the key |
   | strong body action (shove, fall, run) and camera moves: not tested | a pilot of two clips before the episode depends on it |
   | hero turns his back; face gone after about frame 45 (5B) | cut there to a close-up from a new still |
   | action shots get darker and flatter (5B) | short cuts; hold each shot near its first frame in the edit |
   | there is no local text to video | places, magic and backs of crowds start from a key picture too |
5. Talking clips (lipVisible): near-frontal face, about 40-45 % of the picture width (a medium close-up; 280-320 px in the old 704 frame, which is 230-260 px in the 576 frame), **lips closed in the first frame**, one speaker, and nobody else with a visible frontal mouth. Enter on "п", "б" or "м". Leave at the first silent frame. Loud lines with a wide-open mouth go on the back, the crowd or the meter.
6. Keep faces, hands, props and text inside x 0.12-0.88 of the picture: a 20:9 phone cuts 10 % off each side (found by the critics of e01 v2).
7. Run `python -I production/skills/tools/lint_shots.py {EP}/shots.json` (it knows both formats; `--series {BIBLE}/series.json` adds the word-for-word check of the character blocks, for the story format only), then check the lint table below by eye. Then read all keyframe descriptions in order as a comic.

### Lint (rank-methods section 6): reject the card when
| Code | Reject when | Do instead |
|---|---|---|
| L01 | no verb that changes the picture (blink, breathe, gaze, stand) | give the person something to want |
| L02 | more than one main action, or 3+ chained verbs | split |
| L03 | more than two emotion beats in a clip | split, or hide the change in a head turn or a cut |
| L04 | expression A turns into B on camera | start B after a blink or look down, or cut |
| L05 | facial beat but the face is under 1/3 of the frame height | closer framing |
| L06 | close-up, but hands, table and prop must be visible too | move them to an insert |
| L07 | "crowd", "guards", "onlookers" in focus | 1-2 described individuals, or dark blurred shapes already in the keyframe |
| L08 | a speaking person plus another frontal face | single |
| L09 | negative wording, "exactly one", "no cuts" | say what is there |
| L10 | frozen, motionless, perfectly still, lips pressed shut | name a small action. e01 v2 did write "his head stays perfectly still" for the parts that must not move, **beside** one named movement; a card with only stillness is still rejected |
| L11 | eyes snap wide, jaw drops, mouth gapes | small signs (table below) |
| L12 | vague place: next to, nearby | a landmark in the picture: "left of the pillar" |
| L13 | numbers for size or distance, angles in degrees | what is cut off, what becomes visible |
| L14 | two camera moves, or "locked" and "push in" together | one |
| L15 | an object is named that must not be seen | remove the word everywhere |
| L16 | clothing or prop state differs from the bible | correct the keyframe, not the text |
| L17 | readable text, digits or rank letters in the picture | graphics in the edit |
| L18 | a visible line longer than the clip allows | shorter line or line over the listener |
| L19 | action after the line in the same clip | next clip; the model keeps the mouth moving to the end |
| L20 | same size, person and angle as the clip before | change or merge |
| L21 | liquid spreading, an object splitting, precise finger work | before and after, with a cut |
| L22 | an old version of a changed instruction is still in the prompt | search the whole prompt before every retake |
| L23 | a lip-sync shot whose keyframe has "lips parting", "parted lips" or "mouth open" | "lips closed and softly pressed together, the moment before she speaks" (RECIPE.md section 5: LatentSync starts from closed lips) |

Emotions as visible signs (choose two): shame = chin drops, eyes to the floor, hand closes over the torn cloth; anger held back = jaw muscle jumps, nostrils widen, fist closes at his side; contempt = one corner of the mouth, head tilts back; shock = head moves back, breath stops with the shoulders high; fear = swallows, weight to the back foot; awe = lips part, eyes shine, shoulders sink. A reaction reads in 1.5-2 s.

Sequence rules: the end state of clip N is the start state of clip N+1. Neighbours differ in size **and** subject or angle. No more than two calm clips in a row. Plan 2-3 inserts (hand, meter, mark): they rescue the edit. Chaining: by default every clip has its own keyframe. For the same camera again, use one clean frame of an accepted take as the composition picture, at most two links. Never chain last frame to last frame to last frame.

## Prompt template
```
Complete the shot list of episode {N} of "{titleRu}". For every clip of {shots_json} write the shot card
(PURPOSE, START, action, END, LEAKS, OTHERS, SEAM, sound, GENERATOR, FALLBACK) and fill the fields of the tool format:
{table "What each tool reads"}. Example of a finished list: {e01_v2_shots_json}.
Cast and references: {cast_json_summary}. Known faults of the cast and how to stage around them: {cast_known_faults}.
Generator limits, measured: {limits_table_of_step_4}. Lint rules: {lint_table}.
keyPrompt: framing and lens -> person (the description of still-prompt.md word for word) with body and head direction -> frozen mid-action and hands
-> what is in front, beside and behind -> light direction, then the style line. motionPrompt: 30-70 words, present tense, no names,
[who][strong verb + body part + direction] until [contact]. [what it causes]. [one emotion, two signs]. [one camera instruction].
Return the complete shots.json only.
```

## Acceptance checks
- `lint_shots.py` exits 0. Every remaining warning is answered in the card.
- Every shot has `refFiles` that exist, `takes` and `fallback`. Every lipVisible shot names a closed-lips first frame.
- Read as a comic, the keyframe descriptions tell the story (human).

## On failure
A card fails the lint: fix the card, never the lint. The same beat is impossible in two drafts: use its FALLBACK, split it, or move the information to another clip.
