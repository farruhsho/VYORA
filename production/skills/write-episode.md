# Skill: write an episode in 5-second scenes

Version 1, 2026-12-17. Sources: the founder's rules and the RULES string in `.claude/workflows/dastovia-rang-pepel.js`; `{LAB}/results/rank-playbook.md` sections 1, 5 and 7; `{LAB}/results/rank-methods.md` sections 1 and 9.

## Purpose
Write the shooting script of one episode, about 60 s in 9:16 format, so that a stranger understands it with the sound off. It needs a hook within 2 seconds, humiliation or danger, escalation, a reversal, faces that react, and a cliffhanger that hurts to leave. The script is built from 12 scenes of 5 seconds. Every scene becomes two generated clips, because our generator keeps a face for only about 73 frames (3 s) (m, RECIPE.md section 8).

## Task contract
- kind `text.screenplay`; `needs.task` `text.screenplay`; profile: the project default (`local-free`).
- On 2026-12-17 this machine has no local LLM runtime (measured: no Ollama, llama.cpp or LM Studio). On `local-free`, the router may therefore find no callable text model. If so, use `qwen-cloud` or `claude-first` (each needs its key, and a grant if priced), or a person writes it by this skill.
- The table read (step 6) uses `text.critic`. Prefer a different model family than the writer and record which one.
- gpu false; budgetUsd 0 unless a grant exists.

```json
{"id": "rang-pepel/e04/script/draft", "project": "rang-pepel", "kind": "text.screenplay",
 "skill": "production/skills/write-episode.md",
 "needs": {"task": "text.screenplay", "profile": "local-free", "model": null},
 "inputs": {"files": {"bible": "docs/series/rang-pepel/series.json", "bibleReadme": "docs/series/rang-pepel/README.md",
                      "playbook": "C:/project/vyora-lab/results/rank-playbook.md", "recipe": "C:/project/vyora-lab/results/RECIPE.md",
                      "previous": "C:/project/vyora-lab/episodes/rang-pepel/e03/script.md"},
            "params": {"episode": 4, "seconds": 60, "language": "ru"}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e04/script.md", "C:/project/vyora-lab/episodes/rang-pepel/e04/shots.json"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "a Russian speaker reads every line aloud: natural, not translated, each hero sounds different"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": []}
```

## Inputs
- `{BIBLE}/series.json` and `{BIBLE}/README.md`: the world, the ranks, the season of 5 episodes and their hooks, the cast with each `block`, and scenes s01-s06 of episode 1. They are **binding**.
- `{BIBLE}/CHARACTER_BIBLE.md` once it exists: identity, wardrobe and voice of every character. **Its faces, and the `block` texts of `series.json`, describe the first cast** (D-039 changed the actors on 2026-12-22, the texts were not rewritten): take the story, the ranks and the characters from the bible, the looks from still-prompt.md.
- `{LAB}/results/rank-playbook.md`, `rank-methods.md`, `RECIPE.md` (what the generator can and cannot do).
- The previous episode's `script.md` and `shots.json` (continuity: clothes, props, wounds, time of day).

## Outputs
- `{EP}/script.md`: the script in Russian, scene by scene: picture, line, delivery and sound.
- `{EP}/shots.json`: `{"slug","titleRu","premise","totalSeconds","cast":[{"id","nameRu","age","look","wardrobe","voice","rank"}],"shots":[...]}`. Each shot has `id` (s01a, s01b ...), `seconds`, `location`, `characters`, `framing`, `action`, `camera`, `speaker`, `lineRu`, `delivery`, `lipVisible`, `keyframePrompt`, `motionPrompt`, `graphics` and `sound`. This skill fills the story fields. [shot-list.md](shot-list.md) completes and lints the technical ones.

## Steps
1. Read the bible and the episode's plot and hook in `series.json` → `season[N-1]`. Keep the events of any scene the bible already gives. Keep their lines and prompts, and add only what is missing. Change a word only where RECIPE.md proves the generator cannot do it, and note the change. For example, the crystal throws light and sparks, not glass, so the shards are added in the edit.
2. Write a beat sheet first: hook (0-2 s), injustice, escalation, reversal, the reaction ladder, cliffhanger. For a rank-test episode, use the timing table below.
3. Cut it into **12 scenes of 5 seconds** (4.5-5.5 s each, about 60 s in total). Each scene has **two clips** (`s01a`, `s01b`). A clip has one clear action, 1-3 people, and medium or close framing. A clip may be trimmed in the cut. It is stretched only as a planned slow motion without moving lips (`retime.py`).
4. Write the lines: **8-12 lines, each at most 9 words, each under 4 s of speech**. At least 5 have the mouth visible. The pause and part of a line are laid over the listener's face. Reaction shots of awe get their own scenes.
5. Run `python -I production/skills/tools/lint_shots.py {EP}/shots.json --series {BIBLE}/series.json` and fix every error.
6. **Table read.** Three readers, each writing precise notes per scene with a better version and editing no file:
   (a) a 24-year-old who watches 50 vertical dramas a week: where do you swipe away, what is unclear, which moment gives goosebumps and which is silly;
   (b) a Russian dialogue writer: every line aloud, natural or translated, too long for its scene, does each hero sound different;
   (c) the director of photography with a weak local generator: which scenes will fail, how to restage them so the beat survives, continuity errors, character blocks that were changed.
7. Final draft: apply every note that makes the episode better and reject the rest with a reason. Run the lint again. Check that each character block is word for word the one in `series.json` (lint code B01).

### Hook and story rules
- **The first shot contains contact, a fall or a threat**: a hit in progress, an insult with an object, or a verdict already given. Never a landscape with voice-over, and never a hero who only stands and looks.
- The rank word is **heard and understood by second 3**, and the scale by second 5. One earlier candidate shows the scale.
- The hero is the quietest person in the hall and **never shouts**. One person may shout once: the examiner or the villain.
- Every line attacks, refuses, begs, jokes or reveals. Cut any line that describes what we see. One dry joke before the turn makes it hit harder. No swearing.
- Awe is carried by witnesses. Run the reaction ladder: expert, loudest mocker, front row, the kind one, the highest-ranked who stands up, the hero last, then the mocker again in awe. One face per reaction, one physical change that starts inside the shot.
- The mocker loses something we saw him have: his smile, his seat, his voice.
- Cliffhanger: answer one question and open a worse one. End on a face and an unfinished action, hard cut to black on the last syllable, 0.5 s of tail, then the 1.5 s end card. Never end on a pose, and never just stop.
- **Never let the video model draw letters, digits or rank signs.** Rank graphics are added in the edit (`graphics` field).
- Emotion: shame, anger held back, shock, awe, goosebumps, and admiration on the faces of those who laughed. The reaction shots are as important as the magic.

### Timing for a rank-test episode (playbook 5.2, for 45-60 s)
| Beat | Time |
|---|---|
| first insult | 0:00-0:02 |
| scale explained by another candidate | 3-4 s |
| silence before the touch | 1.0-1.5 s |
| touch to false low verdict | 2-3 s |
| laughter after the verdict | 3-4 s; do not shorten it, it is the fuel |
| touch to first sign | 7-8 s, at the peak of the laughter |
| first sign to burst | 7-9 s |
| hush after the burst | 2.5-3 s |
| faces | 10-12 s, at least 5 different reactions |
| cliffhanger | 4-5 s, prepared and spoken |

Dialogue density measured in four hit dramas: 54-104 words a minute. For 50 s: 45-75 Russian words in total, mostly 2-6 words a line. Nobody explains anything from the touch to the end of the hush.

### Content rules
Original world, names and characters, with no existing franchise and no real person's likeness. Every character is an adult. In this series every character is clearly 25 or older (cast ages 28-61 today). Nothing sexual, no gore, no sexualised humiliation, no floor-licking, no school pupils.

## Prompt template
```
You are the showrunner of the vertical drama "{titleRu}" (DASTOVIA). Write episode {N} of 5, about 60 s, 9:16.
BIBLE (binding): {series_json}
THIS EPISODE in the bible: {season_entry}
PREVIOUS EPISODE (continuity): {previous_script}
RULES: {rules_section_of_this_skill}
GENERATOR LIMITS (measured): a clip lasts 73 frames (3.04 s), 1.4 to 2.8 s of it are used; 2 clips per 5-second scene; every clip starts
from a still, there is no text to video; calm acting works, strong body action is not tested yet; no readable text in the picture.
Return: (1) script.md in Russian, scene by scene; (2) shots.json with the fields
{shots_json_fields}, keyframePrompt = framing, then the character block of every hero in frame WORD FOR WORD,
then the place, then the style line of series.json; motionPrompt = movement, physics, facial change and camera only, never looks.
```

## Acceptance checks
- `lint_shots.py` exits 0 (no errors). Read the warnings and fix them or justify them in `script.md`.
- The hook is in the first 2 s. The rank word lands by second 3. There is a reversal, at least 5 different reactions, and a spoken cliffhanger.
- A person who does not know the script tells the story back from the shot descriptions alone (the silent test).
- Human: a native Russian speaker reads every line aloud.

## On failure
- Lint error B01 (block changed): copy the block from `series.json` again. Never paraphrase it.
- A scene the DP reader calls unshootable: restage it so the beat survives (show before and after with a cut, move it to a reaction, use an insert). Do not delete the beat.
- The story is not clear with the sound off: that is a story fault, so rewrite before anything is generated.
- The model refuses or invents facts about the generator: give it RECIPE.md section 8 and retry once. Then hand the task to a person.
