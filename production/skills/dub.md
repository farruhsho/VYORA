# Skill: dub for the world (the same voices, other languages, subtitles in 15 languages)

Version 1, 2026-12-17. Sources: the dub step of the shoot workflows; `{LAB}/toolkit/motion-kit/EDITING.md` sections 2 and 4; `{LAB}/results/rank-playbook.md` (accent complaints); voice-and-lipsync.md.

## Purpose
The app is for the whole planet. Each character keeps **their own voice** in every language, with the same emotion as the Russian take. The lines are **adapted, not translated word by word**, so each fits the length and mouth of its shot and sounds like a person of that country. Subtitles go out as separate tracks.

## Task contract
- Adaptation: kind `text.screenplay`; `needs.task` `text.screenplay` (writing dialogue in the target language). A second model or a person checks it with `text.critic`.
- Voices: `speech.tts` (today Qwen3-TTS, cloned from each character's locked anchor). Lip sync again: `lipsync`. Transcript check: `speech.stt`. Remix: `mix`.
- gpu true for voices and lip sync; budgetUsd 0.

```json
{"id": "rang-pepel/e01/dub/en-lines", "project": "rang-pepel", "kind": "text.screenplay",
 "skill": "production/skills/dub.md",
 "needs": {"task": "text.screenplay", "profile": "local-free", "model": null},
 "inputs": {"files": {"script": "C:/project/vyora-lab/episodes/rang-pepel/e01/script.md", "shots": "C:/project/vyora-lab/episodes/rang-pepel/e01/shots.json",
                      "voiceReport": "C:/project/vyora-lab/episodes/rang-pepel/e01/audio/voice/report.json"},
            "params": {"language": "en"}},
 "outputs": ["C:/project/vyora-lab/episodes/rang-pepel/e01/final/dub/en/lines.json"],
 "accept": [{"check": "exists"}, {"check": "human", "what": "machine draft, native review needed: a native English speaker reads the lines aloud against the picture"}],
 "budgetUsd": 0, "gpu": false, "dependsOn": ["rang-pepel/e01/edit/cut1"]}
```

## Inputs
The final cut (path in `{EP}/READY.txt`), its clean version, the stems (`{EP}/audio/mix/stem_*.wav`), `script.md`, `shots.json`, `{EP}/audio/voice/report.json` (seconds of each Russian take), `{SERIES}/voices/voices.json` (anchors), and the talking clips for lip sync.

## Outputs
- `{EP}/final/dub/<lang>/lines.json`: per line the shot, the Russian line, the adapted line, the target seconds and the mouth-visible flag (this skill's convention). Also `{EP}/final/dub/<lang>/takes/` and `voice/`.
- `{EP}/final/rang-pepel_e{NN}_<lang>.mp4`: the dubbed episode, remixed.
- `{EP}/final/subs/<lang>.srt` and `<lang>.vtt` for all 15 launch languages.
- `{EP}/final/dub/README.md`: which versions keep the Russian mouth movement, which were lip-synced again, and what is machine draft.

## Steps
1. **Order of work**: English, Spanish, Portuguese (Brazil), Chinese, then German, French, Italian, Japanese, Korean. The workflow prompts give these nine plus Russian as the languages Qwen3-TTS speaks. **A finished English and Spanish version is worth more than nine half-done ones.**
2. **Adapt** each line: the same intent (attack, refuse, beg, joke, reveal), a natural phrase a person of that country would say, and a length that fits the shot. For a mouth-visible line, aim at the Russian take's seconds and put the closed-lip sounds (p, b, m) where the Russian has them when the language allows. Rank names and the world's terms come from one glossary per language, the same in every episode.
3. **Voice**: clone each character's own anchor (`{SERIES}/voices/<id>/anchor.wav`; since episode 1 v2 Jorn and Ida have new ones, see "Voices since episode 1 v2" in voice-and-lipsync.md), with the target language and the delivery of the Russian take. Make 3 or more takes per line (voice-and-lipsync.md). Never use another person's voice. Never use a voice whose licence is unclear.
4. **Transcribe every dub with Whisper** and compare it with the intended line. Redo failures. Whisper is known to be weaker for Kazakh, Kyrgyz and Uzbek (not tested here), so a person checks those.
5. **Lip sync** the close-ups again for English and Spanish at least (`{EP}/lips.sh en <clips>` on the 576x1024 clips, then enlarge them again; ComfyUI stopped; voice-and-lipsync.md). Do the others when time allows. Say which versions keep the Russian mouth movement.
6. **Remix** with the same music and effects stems. Loudness per BR-1014 (-16 LUFS ±1, true peak ≤ -1 dBTP).
7. **Translate the graphics**: rank names, captions and the end card ("Серия {N}" → "Episode {N}" ...), rendered with the motion kit.
8. **Subtitles** (SRT and WebVTT) in all 15 launch languages: en ru uz hi zh it de es fr ar tr kk ky ja ko. **Uzbek, Hindi, Arabic, Turkish, Kazakh and Kyrgyz have no voice we may use commercially yet: subtitles only. Say so.**
9. Mark every translation **"machine draft, native review needed"** until a native speaker has reviewed it.

## Prompt template
```
Adapt the dialogue of "{titleRu}" episode {N} into {language} for a dubbed vertical drama. Do not translate word by word.
For each line: same intent, natural spoken {language} a person of that country would say, no swearing, at most {target_seconds} s
spoken (the Russian take lasts {ru_seconds} s), mouth visible: {lipVisible}. Keep these terms: {glossary}.
Lines: {lines_json}. Return JSON [{"shot","ru","adapted","targetSeconds","note"}]. Mark the file "machine draft, native review needed".
```

## Acceptance checks
- Every dubbed line is present in its Whisper transcript, and fits its shot (seconds measured).
- The voice of each character is nearest their own anchor (`rank.py`).
- Lip sync for English and Spanish close-ups: SyncNet offset -1..+1; confidence 5 or more, or a note who watched the shot with sound (voice-and-lipsync.md).
- `ffprobe` on every `final/*.mp4`: 1080x1920, 24 fps, picture and sound within 0.05 s. Loudness per BR-1014.
- 15 subtitle files in both formats. The README names what is machine draft and which languages are subtitles only.
- Human: a native speaker per dubbed language watches it once. Until then it stays a draft.

## On failure
- The adapted line is too long for the shot: shorten the line, never speed up the voice past natural speech, and never stretch the picture.
- The cloned voice drifts in another language: more takes; then the Base clone instead of VoiceDesign (or the reverse); then mark the language "subtitles only" for this episode and say why.
- No time: ship English and Spanish complete, the rest as subtitles.
