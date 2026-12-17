# Skill: critic (three blunt reviews of a cut)

Version 1, 2026-12-17. Sources: the critic step and the REVIEW schema of the shoot workflows; `{LAB}/results/rank-playbook.md` sections 4, 7 and 8; `{LAB}/results/rank-methods.md` section 3 (stage 8, five passes).

## Purpose
Watch a cut the way the founder will, and say what makes a viewer leave or laugh. Three critics each look from one side. They edit nothing. Their findings drive [reshoot.md](reshoot.md).

## Task contract
- kind and `needs.task` `vision.review` for the viewer and editor critics, who look at frames; `text.critic` for a transcript-only review. (The runner requires kind = `needs.task` for model tasks.) A text-only model can review only the transcript against the script. It must say so and must not judge the picture.
- Profile `local-free` by default. A critic should be a **different model family from the one that wrote or cut the episode** when one is available. Record the key of every critic.
- gpu false; budgetUsd 0 unless a grant exists.

```json
{"id": "rang-pepel/e01/critic/editor-cut1", "project": "rang-pepel", "kind": "vision.review",
 "skill": "production/skills/critic.md",
 "needs": {"task": "vision.review", "profile": "local-free", "model": null},
 "inputs": {"files": {"cut": "C:/project/vyora-lab/episodes/rang-pepel/e01/cuts/cut1.mp4", "script": "C:/project/vyora-lab/episodes/rang-pepel/e01/script.md",
                      "playbook": "C:/project/vyora-lab/results/rank-playbook.md"},
            "params": {"role": "editor", "fps": 4}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/reviews/cut1_editor.json"],
 "accept": [{"check": "exists"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e01/edit/cut1"]}
```

## Inputs
The cut (`{EP}/cuts/cut<k>.mp4`), the script (`{EP}/script.md`), the playbook, and for the sound critic a transcript with word times.

## Outputs
`{EP}/reviews/cut<k>_<role>.json` (role = viewer | editor | sound), one per critic, in the REVIEW shape of the workflows:
```json
{"score": 0, "wouldKeepWatching": false, "storyAsUnderstood": "the plot as understood from the cut alone",
 "fixes": [{"shot": "s04a", "problem": "what is wrong, seen where", "fix": "the concrete change", "severity": "must|should"}],
 "scale": "0-100", "critic": "model key or person", "date": "YYYY-MM-DD"}
```
`score` is 0-100 (this skill's convention; state it in `scale`).

## Steps
1. Extract frames at **4 or more per second** and look at them in order: `ffmpeg -y -i cut.mp4 -vf "fps=4,scale=270:-2,tile=8x6" {EP}/reviews/cut<k>_strip_%02d.jpg`. Transcribe the sound (Whisper, `stt.py` or the motion kit's `words`).
2. **First write the plot you understood from the cut alone.** Only then read `script.md` and compare.
3. Review from your role:
   - **Viewer, 24, watches 50 vertical dramas a week, merciless**: the hook, clarity, emotion, where you would swipe away, and whether you want episode 2.
   - **Film editor**: real movement in every shot (measure the movement so a disguised still is caught: `judge.py` flow, or the PSNR movement command in rank-methods 8), faces that change, morphing, lip sync on frame strips, cheap-looking graphics, cut rhythm.
   - **Sound supervisor and native Russian speaker**: voices, wrong stress, unnatural or translated lines, music, balance, silences that are digital zero, effects that sound fake.
4. Compare with the playbook's kill list (section 7) and the one-minute check (section 8).
5. Be as blunt as the founder. Use **"must" only for what makes a viewer leave or laugh**. Everything else is "should". Every fix names the shot and a concrete change.

### Kill list (playbook 7, shortened): any of these is a "must"
The first shot has no contact, fall or threat · people pose while the camera drifts · letters, digits or signs drawn by the video model · the hook promises what never appears · the same face on two characters, or a face, hair or coat that changes between shots · wax skin, catalogue beauty · emotion without transition · a crowd with one shared expression · a mouth that moves without sound, or sound without a mouth · the same trailer voice for everyone, or an accent that drifts · the hero shouting, anyone shouting twice · music at one level from start to end, digital silence where an effect should be · glow that lights nobody · "Impossible!" more than once, any sentence that explains the joke · cruelty with no reason and no end · a hero who lets his place be taken without acting · physical nonsense · an ending that is cut off instead of built · sexualised humiliation (forbidden for us).

## Prompt template
```
You are {role_description}. Watch the cut {cut} of "{titleRu}" episode {N}: frames at 4 per second are attached in order,
and the transcript is {transcript}. FIRST write the plot you understood from the cut alone. THEN compare with the script {script}.
Compare the quality with this playbook: {playbook_sections_4_7_8}. Be as blunt as the founder. "must" only for what makes a viewer
leave or laugh. Do not edit anything. Return JSON: {"score" (0-100), "wouldKeepWatching", "storyAsUnderstood", "fixes":[{"shot","problem","fix","severity"}]}.
```

## Acceptance checks
- Three review files exist, one per role, each with `storyAsUnderstood` written before the comparison.
- Every fix names a shot id (or "episode") and a concrete change.
- The critic's model key or name is recorded.

## On failure
- The critic cannot see frames (text-only model): it writes `"scope": "transcript only"` and leaves picture judgements out. Run the editor role again with a vision model or a person.
- Two critics contradict each other: both findings go to reshoot.md, which decides with a reason.
