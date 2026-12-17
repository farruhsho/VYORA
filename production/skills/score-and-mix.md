# Skill: score, effects and mix

Version 1, 2026-12-17. Sources: `{LAB}/results/rank-playbook.md` section 5.9 (sound) and 4; `{LAB}/results/rank-methods.md` section 9; `{LAB}/toolkit/motion-kit/EDITING.md` section 6; `{SERIES}/music/{ace.py,musicqc.py,cues_e01.json,edit_e01.py}`, `{SERIES}/sfx/{mixer.py,dsp.py,sources.json}`, `{SERIES}/e01/audio/{build_cues.py,cues.json}`; `docs/BUSINESS_RULES.md` BR-1014.

## Purpose
Film sound: a score that follows the scene, effects placed on the action, silence on purpose, and dialogue clearly on top. No beeps and no cheap synthetic loop. The founder called the first preview's music "awful". Sound is also the largest gap we can win: three AI dramas studied had **no sound at all** in their wordless power moments (playbook 5.9).

## Task contract
- Music: kind `music`; `needs.task` `music`; profile `local-free` (today ACE-Step 1.5 turbo, MIT, in ComfyUI, registry key `local-oss.ace-step@1.5-turbo-comfy-repack`; its weights are deleted from the lab now, see step 4). gpu true.
- Effects and mix: kind `mix`; `needs` null (local Python and ffmpeg tools, no model). gpu false.
- budgetUsd 0. Every recording used needs a written licence for worldwide commercial use.

```json
{"id": "rang-pepel/e01/mix/temp", "project": "rang-pepel", "kind": "mix",
 "skill": "production/skills/score-and-mix.md",
 "needs": null,
 "inputs": {"files": {"cues": "C:/project/vyora-lab/episodes/rang-pepel/e01/audio/cues.json"}, "params": {"adapter": "none"}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/audio/mix/"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "heard once with eyes closed: one film, every word clear, silences where the cue sheet puts them"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": []}
```
The final loudness step can run in the runner's ffmpeg adapter. **Pass the target explicitly**, because the adapter's default is -14 LUFS and BR-1014 asks -16:
```json
{"id": "rang-pepel/e01/mix/loudness", "project": "rang-pepel", "kind": "mix",
 "skill": "production/skills/score-and-mix.md",
 "needs": null,
 "inputs": {"files": {}, "params": {"adapter": "ffmpeg", "op": "loudnorm", "input": "C:/project/vyora-lab/episodes/rang-pepel/e01/audio/mix/tempmix.wav", "targetLufs": -16, "truePeak": -1}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/audio/mix/mix_-16lufs.wav"],
 "accept": [{"check": "exists"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e01/mix/temp"]}
```

## Inputs
The script (`{EP}/script.md`, the `sound` field of every shot), the selects and their timings, the chosen line takes (`{EP}/audio/voice/`), the series' music candidates (`{SERIES}/music/candidates/`), the effect library (`{SERIES}/sfx/lib/`, `sfx/sources.json`).

## Outputs
- `{SERIES}/music/candidates/<cue>_s<seed>.flac` + `.json` (tags, lyrics structure, bpm, key, seed).
- `{EP}/audio/music/*.wav` (cues cut from the chosen candidates, 48 kHz, 24 bit; `edit_e01.py` is the e01 example).
- `{EP}/audio/sfx/*.wav` and their sources with licence in `{SERIES}/sfx/sources.json`.
- `{EP}/audio/cues.json`: `episode, fps 24, sampleRate 48000, duration, durationWithTail, shots {id: start s}, howToRead, mix {targetLufs, busDb, truePeakCeiling, duckDb}, silences [{from, to, mute[], why}], anchors {time: event}, cues [{id, bus, shot, file, start, dur, gainDb, duck, fadeIn, fadeOut, env, pan, note, sources}], sourceInfo`.
- `{EP}/audio/mix/stem_{dialogue,crowd,effects,music}.wav` + `tempmix.wav` (`mixer.py`), and a level picture (`mixlook.py`).

## Steps
1. **Cue list from the picture.** For each beat: what the sound does, which visible event an effect sits on (an exact time in `anchors`), and where silence falls (`silences`, with `why`). Silences are part of the score: do not fill them.
2. **Score.** Write cues as `{"name","tags","lyrics" (section structure only, instrumental),"sec","bpm","key","seeds":[...]}` and run `{PYC} {SERIES}/music/ace.py cues.json` with ComfyUI up. It makes **6 or more candidates per cue**, one graph per seed. The three-seed graph kept all models in memory and grew the page file by 8 GB. Measure them: `{PYT} {SERIES}/music/musicqc.py candidates/<cue>_*.flac` gives the loudness over time, range, onset rate, periodicity (loop feel), flatness, key and vocal-like band. Keep only candidates with real dynamics and no loop feel. Then listen.
3. One music line per episode: hook, pressure, turn, release. It does not restart at cuts. It **stops** before the reversal and returns with one instrument on the first face of awe. The series' themes exist: `a_ash`, `b_heart`, `c_dread`, `d_awe`, `e_recognition` (in `music/candidates`). Compose new cues on top of these themes.
4. If ACE-Step cannot run (its 9.3 GB of weights were deleted to make room for the shoot), use CC0 or public-domain recordings, with source and licence saved. Do not download it again while the shoot needs the disk.
5. **Effects**: CC0 sources (the e01 library uses FSD50K / Freesound CC0 sounds, with author, page and licence per file in `sourceInfo`) or carefully synthesised sounds (`sfx/dsp.py`). **A fake-sounding effect is worse than none.** Effects have a material (cloth, brass on stone, glass under stress), never bare tones.
6. Build `cues.json` with the episode's builder (`{EP}/audio/build_cues.py`), then render stems and a temp mix: `{PYT} {SERIES}/sfx/mixer.py {EP}/audio/cues.json {EP}/audio/mix` (it imports librosa through `finish_voice.py`, so it runs in the Qwen3-TTS venv). Look at the levels: `{PYT} {SERIES}/music/mixlook.py {EP}/audio/mix out.png` (it also prints how far the voice sits above the rest for every line).
7. Build order: dialogue → one continuous room tone per place (about -35 to -45 dB, under the whole scene; it glues shots from different generators) → effects on events → music → silence. Never join the clips' own sound end to end: raw clips differed by 8.9 LU in one test (m, rank-methods 9).
8. **Loudness: -16 LUFS integrated ±1 LU, true peak -1 dBTP or lower** (BR-1014, the DASTOVIA default; the e01 `cues.json` uses it). The older shoot prompts said -14 LUFS; BR-1014 is the rule. Measure first, then add the difference as plain gain (EDITING.md 7).

### What the sound does, beat by beat (playbook 5.9)
| Part | Sound |
|---|---|
| Humiliation | real room: shoes on stone, cloth, murmur, separate laughs left and right. Low drone, no melody |
| Verdict "zero" | the laugh swells and becomes unpleasant; one low string note under it |
| Before the touch | everything drops within 0.2 s to breath and room tone, about -50 to -55, **never digital zero**, for 1-1.5 s |
| First crack | one dry tick, close; the laughter keeps going for half a second |
| Rings | each ring one step higher, felt in the chest (40-80 Hz); the score builds from the same note |
| Last beat before the burst | a hole of 0.4-0.6 s |
| Burst | the crack first, then the boom 2-3 frames later: the peak of the episode |
| Hush | 2.5-3 s: shards tinkling down, one breath, far-off ringing |
| Faces | solo instrument or voice with the hero's theme, very quiet, growing as they rise |
| Cliffhanger | the music stops under the last line; one hit on the cut to black |

- Keep 15-20 dB between the quietest and loudest parts. A mocked edit had about 4 dB.
- A low hit under 80 Hz is silent on a phone: give it a second layer at 150-250 Hz.
- No accent may cover the last syllable of a word. Outside the burst, at most one accent every 3 s (taste, EDITING.md).
- Dialogue clearly on top: music is ducked under speech and rises between lines.

## Prompt template
ACE-Step cue (the e01 `a_ash` cue, as written in `cues_e01.json`):
```
{"name": "{cue}", "tags": "cinematic dark fantasy film score, instrumental, {lead instruments}, {pulse}, {emotion of the beat},
vast stone hall reverb, live orchestra recording, dynamic, quiet to loud",
 "lyrics": "[Intro - {how it starts}]\n\n[Build - {what enters}]\n\n[Swell - {peak}]\n\n[Outro - {how it ends}]",
 "sec": {seconds}, "bpm": {bpm}, "key": "{key}", "seeds": [{s1}, {s2}, {s3}]}
```
For a model writing the cue sheet: `Write cues.json for episode {N} from this script {script} and these shot starts {shots}. Rules: {beat_table} {loudness_rules}. Every effect has an anchor (a visible event at an exact time). List the silences with why. Use only files from {library} with their licence.`

## Acceptance checks
- Integrated loudness -16 LUFS ±1 and true peak ≤ -1 dBTP: `ffmpeg -hide_banner -i mix.wav -af ebur128=peak=true:framelog=quiet -f null -`.
- No digital silence before the end card: `ffmpeg -hide_banner -i episode.mp4 -af "silencedetect=n=-70dB:d=0.3" -vn -f null -` finds nothing.
- Every file in `cues.json` has a source and a licence that allows worldwide commercial use.
- Human: heard once with eyes closed (does it sound like one film?) and once on a phone speaker. **On 2026-12-17 nobody had listened to the e01 mix yet**: it was checked as numbers only.

## On failure
- Music sounds like a loop or a flat wall: more candidates with different seeds; cut sections from several candidates (`edit_e01.py`); or a CC0 recording.
- Dialogue drowned: raise the duck depth for music (e01 uses -6 dB) and effects (-7 dB), never push the voice into the limiter.
- ACE-Step swaps the machine: one seed per graph, stop other GPU jobs, and check the disk (`ace.py` watches a 6 GB floor).
