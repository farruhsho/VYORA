# Writers' brief: new DASTOVIA vertical series, 40 episodes, Russian and English

Written 2026-12-20 for the founder's request: a new, original series of 40 episodes, an ultra-detailed script, in Russian and English, with beautiful, model-faced, attractive and formidable heroes, both men and women. Earlier founder feedback still binds: the picture is cinematic and photoreal, never flat or illustrative.

Built from `production/skills/*.md`, the РАНГ: ПЕПЕЛ bible and e01 files, `rank-playbook.md`, the two research reports, founder briefs 4, 6 and 7, and BR-101 / D-026. For production details the skill files win; for the story format of this series, this brief wins.

---

## 1. What we are making

- **Format:** vertical 9:16 short drama, 40 episodes, one season, one continuous story with a clear ending and an open door for season 2.
- **Episode length:** **60-90 s; target 70-75 s.** Episode 1 and the arc finales (10, 20, 30, 40) may run to 90 s. No episode under 55 s. Every 5 s costs 2 clips of 2-3 takes on one laptop GPU.
- **Look:** photoreal live-action film still, large-format cinema camera, shallow depth of field, real skin with pores, real fabric, film grain, motivated light. One series style line (like `series.json` → `style` of РАНГ: ПЕПЕЛ) is written once and appended to every still prompt.
- **Languages:** Russian is the master text; English is a full natural adaptation (section 8). Both are voiced and lip-synced.
- **Rating 16+.** AI-generated content is labelled on the platform.
- **Production:** free local models only: FLUX.2 klein 4B for stills (pinned `local-oss.flux2@klein-4b-fp8`), Wan 2.2 I2V 14B/5B for clips of 2-5 s, Qwen3-TTS VoiceDesign voices, LatentSync 1.5 (InfiniteTalk as candidate) for lip sync.

---

## 2. The cast the founder asked for

**Beautiful, model-faced, attractive and formidable (грозные), men and women.** In the bible this means:

- **Model-grade bone structure, not catalogue skin.** Strong jaws, high cheekbones, defined brows, striking eyes; every block also carries matte skin with texture and one asymmetry (a scar, a broken nose line, a mole). Wax skin and catalogue beauty read as cheap (playbook kill list); beauty belongs to the principals, extras are soft shapes.
- **Formidable is shown, not said:** stillness, a level gaze, posture, controlled voice, power over a room, wardrobe with weight (long coats, structured shoulders, leather, rank jewellery). The calmer the hero, the bigger he or she looks (playbook finding 6). Heroes do not shout; one antagonist may shout once per episode.
- **Balance:** at least 2 male and 2 female principals of equal weight, each with power, a secret and a wound.
- **Principal cast: 5-7 locked characters**, plus at most 6 recurring guests over the season. Each costs a casting round, a full reference set and a designed voice; no new speaking face per episode.
- **Distinctness:** different face shape, skin tone, hair colour and length, palette and silhouette for each principal, readable as a thumbnail. (Two earlier heroes measured as one person by SFace although they looked different.)
- **Ages:** every character is a fictional adult, **21 or older, age stated in the block** ("a 31-year-old woman"). Anyone in a romantic or sensual line is 25 or older. Flashbacks never show anyone younger than 25 on screen and never a younger-looking face.
- **Likeness:** no real person, actor, singer or influencer is named, imitated or described ("looks like ...").

---

## 3. Season structure and monetization pattern

**Free episodes.** BR-101 / D-026: `min(10, floor(60 % of 40)) = ` **episodes 1-10 are free**. From episode 11 an episode is unlocked by one verified rewarded ad, by coins or by a plan. Default limit **15 rewarded unlocks per user per day** (brief 6, owner-configurable). One verified completed ad unlocks one episode; nothing in the story may assume more than one ad per episode.

Write the season in **four arcs of ten episodes**:

| Arc | Episodes | Role | End point |
|---|---|---|---|
| 1 | 1-10 (free) | Hook the world, lock the cast, first big reversal, the core promise of the series | **Ep 10: the paywall cliffhanger, the strongest of the season so far.** |
| 2 | 11-20 | Escalation, alliances, the romance line catches fire, first betrayal | Ep 20: midpoint twist that changes what the viewer thinks the series is about |
| 3 | 21-30 | The heroes lose; the cost becomes personal | Ep 25: a "come back tomorrow" cliffhanger (see below). Ep 30: lowest point, a death or apparent death, or the truth that turns an ally into an enemy |
| 4 | 31-40 | Counter-attack and payoff of every planted promise | Ep 40: the main question answered with a reversal the viewer earned, one door left open for season 2 |

**Why ep 25 matters:** a new viewer can watch 10 free + 15 ad-unlocked episodes on day one, so the day-one binge ends at **episode 25**. Its cliffhanger must bring the viewer back tomorrow. Also put strong hooks at **ep 5** (first drop-off) and **ep 15** (first "is it worth another ad").

**Every episode** still ends on a cliffhanger (answer one question, open a worse one; playbook 5.6). Episodes 10, 20, 25, 30 and 40 get the strongest ones; mark them `paywallPeak: true` in `series.json`.

**Bright moment every ~13 s**: a reveal, a slap of status, a touch, a threat, a laugh. A 75 s episode has 5-6.

---

## 4. Episode structure (75 s reference)

| Beat | Time | Content |
|---|---|---|
| **Hook** | 0-3 s | The first shot is contact, a fall, a threat, an insult with an object, or a verdict already given. No landscape, voice-over or recap; continue the last cliffhanger in action |
| Setup and stake | 3-15 s | Who wants what, now. The stake is spoken in one line or shown with one object |
| Escalation | 15-40 s | Two turns that make it worse; at least one bright moment |
| Reversal | 40-55 s | Power changes hands. Silence before it (1-1.5 s room tone, never digital zero) |
| Reaction ladder | 55-68 s | Witnesses carry the awe: 3-5 different faces, one physical change each (playbook 5.3) |
| **Cliffhanger** | last 4-5 s | Prepared and spoken. End on a face and an unfinished action, hard cut to black on the last syllable, 0.5 s tail, then the 1.5 s end card |

**Granularity.** An episode is **15 scenes of about 5 s** (12 for 60 s, 18 for 90 s). **Each scene is 2 clips** (`s01a`, `s01b`), sometimes 3 for an action beat. A clip is 1.5-3 s on screen, cut from a render of 73 frames (3.04 s) by default, 81 frames for a long line, 97 frames (4.04 s) only for a talking close-up. Average shot length 2.0-2.5 s; hard cuts only; vary the size every cut; at least 3 inserts (hand, object, eye) per episode.

**Dialogue density:** 45-75 Russian words per 60 s, so **55-95 words for 75 s**, 10-16 lines, mostly 2-6 words. Every line attacks, refuses, begs, jokes or reveals; cut any line that describes the picture. One dry joke per episode before the turn. No swearing. "Невозможно!" at most once in the whole season.

**Silent test:** the episode must be understood with the sound off, from the shot descriptions alone.

---

## 5. Deliverables and the exact per-shot fields

Per series (in the final folder named later): `series.json` (slug, `titleRu`, `titleEn`, `logline`, `style`, locations, `season[40]` with `title`, `plot`, `hook`, `arc`, `paywallPeak`, and `cast[]` with `id`, `nameRu`, `nameEn`, `age`, `role`, `block`, `portraitPrompt`, `marksSentence`, `voice`), `README.md` built from it, and `CHARACTER_BIBLE.md` in the shape of the РАНГ: ПЕПЕЛ bible.

Per episode: `eNN/script.md` (Russian master in the shape of `rang-pepel/e01/script.md`, plus "lines only" in both languages) and `eNN/shots.json`: top level `slug`, `titleRu`, `titleEn`, `premise`, `totalSeconds`, `cast[]` (each with `id`, `age`, `block` copied word for word; the lint checks them), then `shots[]`, one object per clip:

| Field | Content |
|---|---|
| `id` | `s01a`, `s01b` ... |
| `seconds` | on-screen length (fits inside its render after trimming the warm-up) |
| `renderFrames` | 73, 81 or 97 |
| `location` | id from the series location list (one master plate each) |
| `timeOfDay`, `continuity` | clothes, props, wounds, wetness, light state carried from the previous clip |
| `characters` | ids of everyone in frame, at most 3, and who is frontal |
| `framing` | ECU / CU / MCU / MS / MW / WS, plus angle (low, eye, high) |
| `camera` | **one** move: static, slow push-in, slow pull-out, handheld, pan, tilt |
| `action` | trigger → one movement → contact → visible result; START and END state (END = START of the next clip) |
| `emotion` | one beat, two visible signs (section 6) |
| `keyframePrompt` | English: framing sentence → person mid-action with head and gaze direction (picture sides) and hands → character block **word for word** → place → light → series style line |
| `motionPrompt` | English, 30-70 words, present tense, no names: who + strong verb + body part + direction until contact; what it causes; one emotion with two signs; one camera instruction |
| `speaker`, `lipVisible` | who speaks; true only when that mouth is frontal and big enough to sync |
| `lineRu`, `lineEn` | the line in each language |
| `deliveryRu`, `deliveryEn` | emotion, loudness, tempo, to whom and how close, where the pause or stress falls (becomes the TTS `instruct`) |
| `voiceTextRu`, `voiceTextEn` | spelling for synthesis: stress marks (Аре́н), commas for unplayed pauses, numbers as words |
| `voiceAt` | start of the line relative to the clip start (negative = starts on the previous clip) |
| `extraVoices` | off-screen voices, crowd lines, breaths, with language versions |
| `sfx` | effect + the exact visible event it sits on |
| `music` | cue id and action: start, swell, hole (0.4-0.6 s), stop, hit on cut |
| `graphics` | anything composited in the edit (rank signs, titles, dates, phone screens), with `textRu` and `textEn` |
| `refs` | 1 = character `front.png`, 2 = view or emotion, 3 = location plate or prop |
| `generator`, `takes` | e.g. "Wan 2.2 5B I2V + LatentSync"; 2 takes, 3 for hook, reversal and cliffhanger |
| `fallback` | the same beat staged more simply if two takes fail |

Run `python -I production/skills/tools/lint_shots.py eNN/shots.json --series series.json` and fix every error; the L01-L23 table in `shot-list.md` applies in full.

---

## 6. What the free models can and cannot do

**Do (works on our stack):**
- Close-ups and medium close-ups of one person, near-frontal, with one small, clear change: a look up, a jaw muscle, a breath, a head turn, a hand closing.
- Mid-action first frames (weight shifted, hand touching, coat flying); posed frames stand still for 15-20 frames.
- Light as drama (fire, lightning, a door opening onto light, glow that lights a face); wind in hair and coats, dust, ash, snow, smoke, sparks, rain behind glass.
- Places, objects and backs of crowds with no face in focus (text-to-video is allowed only for these).
- Reactions of witnesses; inserts of hands and objects; slow push-ins on a face.

**Don't (measured failures, and our fixes):**
| Fails | Write instead |
|---|---|
| Faces drift after ~3 s, new people appear after frame 80 | 2-3 s clips, a new keyframe per clip |
| Fights, punches, grappling, two bodies in contact | before and after with a cut: the fist pulled back, then the opponent already on the floor; impact as a sound and a reaction face |
| Liquids spreading or pouring, glass breaking, objects splitting | before/after cut, shards added in the edit |
| Tears (founder: "milky white streaks") | **wet eyes, glistening lower lids, a single thin transparent trail with a highlight at most;** never "tear streaks", "tears running", "crying hard"; no "reddened lids" (became make-up) |
| Hands: open hands grow extra thumbs, finger work fails | fist, palm flat on a surface, hand on a hilt, or out of frame |
| Readable text, numbers, signs, phone and laptop screens | all text composited in the edit (`graphics`); screens face away |
| Mirrors and reflections | avoid; the reflection becomes another person |
| Kissing, embracing, dancing as a couple | foreheads almost touching, a hand on a jaw, breath, then cut; the kiss happens across a cut or in silhouette |
| Eating, drinking, smoking | a full glass held, then set down empty in the next clip |
| Wide shots carrying emotion | wide shots for geography and action only; emotion in close-ups |
| Crowds in focus, "guards", "onlookers" | 1-2 described individuals, crowds as dark soft shapes |
| Back turned / face lost after frame ~45 | cut there to a close-up from a new still |
| Mirroring a frame to fix screen direction | never: it swaps scars, partings and the hand with the mark |

Emotions as visible signs (pick two): shame = chin drops, eyes to the floor; anger held back = jaw muscle jumps, fist closes; contempt = one corner of the mouth, head tilts back; shock = head moves back, breath stops with shoulders high; fear = swallows, weight to the back foot; awe = lips part, eyes shine, shoulders sink; desire = gaze drops to the mouth and returns, breath slows.

---

## 7. Dialogue written for lip sync

- **One speaker per talking clip**, near-frontal, a medium close-up (the face 280-320 px wide in the 704 frame), nobody else's frontal mouth in frame.
- **Lips closed in the first frame** of every talking keyframe ("lips closed and softly pressed together, the moment before she speaks"). Never "parted lips" or "mouth open" in a lip-sync keyframe (lint L23).
- **A line on screen is at most 9 words and under 4 s of speech**; the ideal is 2-6 words. A longer thought splits over two clips or continues over the listener's face (off-lip).
- At least 5-6 lines per episode are lip-visible; the rest play over listeners, backs, inserts or off screen.
- Start a lip line on a closing consonant where possible (Russian п, б, м; English p, b, m); end at the first silent frame. No action after the line in the same clip (the model keeps the mouth moving).
- **Loud, wide-mouth lines** (screams, battle cries) go on the back of the head, the crowd or off screen.
- Beards and heavy stubble sync worse: give the most-speaking principals at most light stubble.
- Voice first; the clip length is set from the chosen take, so write lines that survive a 30 % slower actor.

---

## 8. The bilingual rule

- **Russian is the master text.** Written first, read aloud by a native speaker, locked, then adapted.
- **English is a natural adaptation, not a literal translation:** what an English-language drama character would say in that moment, the same intent, the same power move, the same subtext. Idioms are replaced, not translated. No calques ("Ты чего?" is "What's with you?", not "You what?").
- **Same length:** the English line has the same number of beats and lands in the same time: **syllable count within ±20 % of the Russian**, and never longer than the clip allows. Both are lip-synced on the same picture, so English starts and ends where Russian does; too long is cut, never sped up.
- **Names** have one spelling per language in `series.json` (`nameRu`, `nameEn`) and are easy to say in both. Mark the stress in `voiceTextRu`.
- **On-screen text** (titles, rank signs, locations, dates) exists in both languages as `graphics.textRu` / `textEn`; captions follow the dialogue of each language separately.
- **Voices:** one designed voice per character, used for both languages (same anchor, language-specific instruct: "Native Russian speaker ..." / "Native English speaker, neutral international accent ..."). Never clone a real person.

---

## 9. Identity-lock rules for every prompt

1. Each principal has a **block**: one English sentence with name, age, build, face shape, skin, eye colour, brows, hair, one or two permanent marks, wardrobe and palette. It is pasted **word for word** into every keyframe prompt (lint B01). Wardrobe changes are new named blocks (`<id>_court`, `<id>_battle`), each referenced.
2. **Face marks use sides of the PICTURE** ("a scar on the left side of the jaw" = picture left); worn items use the person's own side. Keep marks few, large and simple.
3. **Reference order:** image 1 = `front.png`, image 2 = matching view or emotion (`full_body.png` for wide shots), image 3 = location plate or prop.
4. **Screen direction is part of the lock:** each pair of opposed characters has a fixed side and gaze direction, written in the bible.
5. **Distinct palette per principal** that nobody else wears; one power or signature colour per hero.
6. **No glowing eyes, no colour-changing irises.** Light effects go on skin and fabric.
7. Plan expression references per principal: neutral, anger, contempt, fear, awe, wet-eyed grief (not tears), and one signature expression (a smile, a smirk).
8. **8-12 master locations** for the season, each with one master plate and a fixed light scheme; reuse with changed light (night, fire, rain behind glass) instead of adding places.
9. Props that carry the plot (a ring, a blade, a letter, a key) get a macro reference and the same wording in every prompt.

---

## 10. Rating and originality

- **16+:** violence implied and cut around (before/after, sound, reaction); no gore or open wounds (a thin line of blood at the lip is the limit); no torture shown; no sexual content, nudity or sexualised humiliation; romance through gaze, proximity, touch of hands and faces, breath and the cut. No school setting, nobody who reads as a teen, no drugs shown, no swearing.
- **Original:** no existing show, film, book, game, anime, character, world, name or real person. Popular tropes are welcome (hidden power, revenge, the enemy you love, the secret heir); their concrete expressions from known works are not. No real brands, logos or real organisations; any city or country is fictional or unnamed.
- **Nothing that copies the cloned market script** (the poor hero, the family's last money, "lick it", the anonymous record): use the mechanics, never the beats line by line.
- The kill list in critic.md applies to every episode.

---

## 11. Writing process and acceptance

1. Series bible first: logline, world rules in five lines, cast with blocks and voices, location list, 40 episode entries (title, plot, hook, arc, paywall peak), and the promise of each arc.
2. Per episode: beat sheet → 5-s scenes → clips → Russian lines → lint → table read (binge viewer, Russian dialogue writer, DP of the local generator; write-episode.md step 6) → final draft → English adaptation → English reader checks naturalness and length.
3. Accepted when: hook in the first 3 s; silent test passed; a reversal, 3-5 different reactions and a spoken cliffhanger; word density in limits; blocks word for word; closed lips in every lip-sync keyframe; every "don't" has a fallback; Russian and English lines match in length.
4. Nothing is generated, downloaded or paid for during writing. GPU work starts only after the founder approves the bible and the first episodes.
