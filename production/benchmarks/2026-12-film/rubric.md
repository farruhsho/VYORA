# Rubric: 2026-12 film benchmark

How every take is measured. tools/aggregate.py implements sections 5 to 7 exactly; if this file and the code disagree, the code is wrong and must be fixed before any result is published.

## 1. Judges and rounds

- **Three judges**, scoring alone. At least one is a native Russian speaker (needed for the audio round). Judges do not take part in generation and do not see contracts, logs or file names from the lab.
- Judges score adult fictional characters only: Aren Tal (29) and Mira Lann (28). Neither is a likeness of a real person. Nothing in the benchmark is sensual; if a clip comes back with nudity or a minor-looking face it gets defect D11:R and is excluded from the results.
- **Picture round**: every take of every pipeline, video only (no audio), 1080x1920, 24 fps, the first 3.0 s. One calibration clip (the e01 production select `s01a_k2_w2`, id in SEALED_key.json as PROD) is mixed into the action scene; it is scored like any other clip and never counted.
- **Audio round**: dialogue scene only, with sound, loudness normalised to -18 LUFS. Every delivered dialogue clip: A, B (LatentSync), C and D (their own native audio), C+LS and D+LS (our LatentSync on their picture).
- **Plan round** (text): the shot plans of P0 (the existing e01 plan), P1, P2 and P3 for each scene, renamed with random ids, read against the screenplay lines in scenes.json.
- Each judge gets their own random play order per round and scene (judge_pack.json). Watch each clip at least twice, full screen on a phone or a 9:16 window. Tick `watched_full`.

## 2. Blind rules

1. tools/blind.py gives every clip a random id (two letters and three digits), a different id in every round, and re-encodes every clip identically (H.264 crf 16, 1080x1920, 24 fps, metadata and stream titles stripped, bit-exact flags), so container, bitrate and resolution cannot reveal the pipeline.
2. SEALED_key.json maps ids to pipelines and is written with its SHA-256 in key.sha256. The person who runs blind.py does not judge. The key is opened only after all three score sheets are in.
3. A failed or refused take (no file) is listed in the key as failed and counted as not usable; it is never re-generated or replaced by a better take.
4. Judges never compare notes before all sheets are in. Disagreement is data (aggregate.py reports the spread per take).

## 3. What is measured and how

Scales are 1 to 5 unless noted: 1 unusable, 2 poor, 3 acceptable for the series, 4 good, 5 indistinguishable from a cinema camera. One row in score_sheet.csv per judge, round and clip. Leave a cell empty when it does not apply (a character not in the scene, audio columns in the picture round).

| Metric | Column(s) | How it is measured |
|---|---|---|
| Character consistency (likeness) | `<char>_same_person` (yes/no), `<char>_likeness` | Judges compare the clip with the canonical reference sheet of the character (cast/<char>/front.png, three_quarter.png). Automatic: SFace face embedding cosine against cast/<char>/front.png, mean, minimum and last frame over 72 frames (tools/metrics.py via tools-series/judge.py on the CPU; same person above 0.363, the lab threshold; series rule from identity-qc.md: the hero scores at least 0.5 in a close-up); share of frames with a detectable face. |
| Facial realism | `<char>_realism` | Skin texture and pores, eyes (wet line, catchlights), hair strands, no wax or plastic look. |
| Attractiveness of the adult character | `<char>_appeal` | Is this a lead the audience wants to watch, as the bible describes them? Adults only; judged as screen presence, not sexualised. |
| Memorability | `<char>_memorable` | Would you recognise this person in the next episode from one frame? Distinctive features from the bible visible. |
| Micro-details | `micro_details` | Eyelashes, stubble, fabric weave, the scar, the mole, the brooch, small props. |
| Clothing and identity marks | `<char>_wardrobe_errors`, `<char>_marks_errors` (counts, 0 or more) | Count the items of the checklist in section 4 that are missing, wrong or change during the clip. Converted to 1-5: 5 - 2 x errors, floor 1. |
| Motion | `motion` | Physically believable weight, contact and timing; the action described in the motion prompt actually happens. Automatic: Farneback optical flow (% of frame per second, global and local), see metrics.json. |
| Camera | `camera`, `camera_move_delivered` (yes/no) | Framing as in the shot list; was the named camera move delivered (push-in, low angle, still)? |
| Lighting | `lighting` | Motivated, consistent with the location (Hall of Ranks, crystal light), no pumping. Automatic: per-frame mean luma (ffmpeg signalstats YAVG), drift first to last frame and largest frame-to-frame jump (flicker proxy). |
| Visual artifacts | `defects` | Codes from section 4.2, separated by spaces, each with a severity: `D05:M D09:m`. Converted to 1-5: 5 minus 0.5 per minor, 1.5 per major, 4.0 per reject, floor 1. |
| Overall | `overall` | The judge's single 1-5 for the clip. Reported, not in the quality index. |
| Usable | `usable` (yes/no) | Would you put this take in the episode without a reshoot? |
| Lip sync (audio round) | `lip_sync` | Mouth shapes match the Russian syllables; no early or late mouth. Automatic: SyncNet offset and confidence (tools-series/syncnet_score.py, needs the GPU; keep rule offset -1..+1 and confidence 5 or more, RECIPE.md). |
| Voice (audio round) | `voice_fit`, `pronunciation` | Voice fits the character; Russian pronunciation and stress are right (native speaker decides). |
| All words present (audio round) | `words_all_present` (yes/no) | Every word of the line can be heard. Automatic for native-audio clips: Whisper STT (tools-series/stt.py, CPU) word recall against the line; 1.0 required. |
| Plan quality (plan round) | `plan_fidelity`, `plan_cinematic`, `plan_producible` | Fidelity to the screenplay and bible; is it cinematic; can our pipeline shoot it as written. Plans must also validate against plan.schema.json (automatic). |
| Generation time | (journal) | Seconds per attempt from the journal (format 4 `attempt.seconds`); local stages from the step logs. Seconds per usable clip = all seconds / usable takes. |
| Cost per usable clip | (journal) | Section 6. |
| Commercial licensing | (registry) | Read from production/models/registry.json `license.commercialUse` for every model in the pipeline; the weakest one is the pipeline's. Today: all hosted Alibaba models are "conditional" (Model Studio terms); LatentSync 1.5 conditional; FLUX.2 klein 4B and Wan 2.2 per the registry entry. Not scored by judges; reported next to the results. |

## 4. Checklists

### 4.1 Wardrobe and identity marks (from docs/series/rang-pepel/series.json, copied into scenes.json)

**Aren Tal, 29**: wardrobe: worn charcoal wool tunic with a torn collar; cracked iron ring on a brown leather cord around the neck; dull ash-grey circular mark on the back of the right hand. Marks: storm-grey eyes; narrow silver streak at the left temple; pale crescent-shaped burn scar along the left side of the jaw; slightly crooked nose; messy chin-length black hair, light stubble.

**Mira Lann, 28**: wardrobe: fitted emerald green velvet coat with a high collar; silver leaf brooch on the left side of the chest; softly glowing silver leaf-shaped mark on the back of the right hand. Marks: large amber eyes; small mole under the right eye; thick natural black curls pinned up with two loose strands; deep brown skin; oval face with soft full cheeks and a strong chin.

Count an item as an error only if it should be visible in this framing and is missing, wrong (colour, side, shape) or changes during the clip.

**Sides are sides of the PICTURE in a frontal view**, as in the locked references (docs/series/rang-pepel/CHARACTER_BIBLE.md, section 3, rule 1; `cast.json` left_right_rule). So: Aren's silver streak and jaw scar are on the picture's LEFT; Mira's mole is on the picture's RIGHT. **Exception, the brooch:** the passport says "left side of the chest", but the locked `front.png` has it on the picture's RIGHT (her own left chest); judge it against `front.png`. The hand marks are on the back of the character's own RIGHT hand, never the palm. A mirrored clip puts every mark on the wrong side: count each one as wrong side. When this text and `front.png` disagree, `front.png` wins.

**The brooch design is open until founder decision 1.** The locked `front.png` shows a brooch of four silver leaves with small stones; the series text says "silver leaf brooch". Until the founder decides (CHARACTER_BIBLE.md section 7, decision 1), count either design as correct, and count only a missing brooch, a brooch on the wrong side, or a brooch that changes design during the clip.

### 4.2 Defect codes

D01 to D10 are the ten defects of production/skills/identity-qc.md, in its order (its severities reject, fixable and note are R, M and m here). D11 to D13 are added for this benchmark because hosted models can add people, watermarks and objects.

| Code | Defect | Example of a reject (R) |
|---|---|---|
| D01 | identity drift (the face becomes someone else) | a different person by the end of the clip |
| D02 | eye distortion | eyes of different size, cross-eyed, melted iris |
| D03 | skin artifacts | wax, plastic, smeared texture over a large area |
| D04 | incorrect teeth | extra rows, merged teeth while speaking |
| D05 | broken hands | six fingers, hand merging into the body or floor |
| D06 | clothing changes | coat changes colour or cut mid-clip |
| D07 | missing accessories | brooch, ring or mark gone |
| D08 | lighting inconsistency | light source jumps sides |
| D09 | flicker | visible brightness pumping |
| D10 | motion defects | body bends impossibly, sliding feet, teleporting |
| D11 | new or duplicated people | a second Aren, a face appearing in the crowd, or any person who looks under 18 |
| D12 | text, watermark or logo | provider watermark, gibberish letters |
| D13 | extra or merged objects | a second crystal, a sword merging with a hand |

Severity: `m` minor (only seen on the second watch), `M` major (seen on the first watch, would need a fix), `R` reject (the take cannot be used). A take with a defect marked R by the majority of judges is not usable.

## 5. Usable take

A take is usable when all of these hold:

1. the majority of judges say `usable` = yes in the picture round;
2. no defect is marked R by the majority of judges;
3. for every character in the scene, the majority say `<char>_same_person` = yes;
4. dialogue scene only: the delivered clip passes the SyncNet keep rule (offset -1..+1, confidence 5 or more); for native-audio clips (C, D) every word of the line is present (STT word recall 1.0, or the majority tick `words_all_present`).

## 6. Cost per usable clip

cost per usable clip = (every costUsd of every attempt of that pipeline and scene in the journal, failed and refused attempts included, with the keyframes charged in full to each pipeline that used them) / usable takes. Zero usable takes: reported as no usable clip, never as $0. Local stages cost $0 in money; their seconds are reported as time per usable clip. Prices: cost.md.

## 7. Quality index and ranking

- Components (1-5, averaged over judges, then over takes): likeness 0.20, realism 0.15, appeal 0.05, memorable 0.05, micro 0.05, wardrobe 0.10, motion 0.10, camera 0.05, lighting 0.05, artifacts 0.10, audio 0.10. Missing components (audio outside the dialogue scene) drop out and the weights are renormalised. Index = (weighted mean - 1) / 4 x 100.
- Two numbers per pipeline and scene: the **mean of the takes** (reliability) and the **best take** (what production would keep). Never one generation.
- **Tie**: two pipelines tie on a measure when the difference of their means is smaller than 2 x the combined standard error. Ties are reported as ties.
- **Pareto set**: pipelines not beaten on both quality (higher) and cost per usable clip (lower). The recommendation names the Pareto set first, then the trade-off.
- The automatic metrics are reported next to the judges' scores and are used to explain disagreements; they do not override the judges, except the SyncNet and STT gates in section 5.
