# РАНГ: ПЕПЕЛ: Character Bible

Written 2026-12-17 for founder brief 7 ("Advanced character production") and brief 4 (identity lock). It covers every major character: who they are, the exact identity lock text, every reference brief 7 asks for with its state, the voice, the lock rules and the identity-QC list. Everything below was read from the files named. Where a file and a picture disagree, both are quoted and the question goes to "Open decisions" (section 7). Nothing in this document changes a locked reference.

**Lab root:** `C:/project/vyora-lab/episodes/rang-pepel/`, written `LAB/` below. **Repository:** this worktree.

## 1. Sources of truth, in order

| What | File | Owner |
|---|---|---|
| Story, passports ("blocks"), episode 1 scenes | `docs/series/rang-pepel/series.json` (README.md is built from it by `build.mjs`) | series bible |
| Locked references: files, prompts, seeds, sha256, mark rules, known faults, SFace numbers | `LAB/cast/cast.json` (written by `cast/scripts/make_cast_json.py`), `LAB/cast/qc.json` | cast stage |
| Passports of Jorn, Ida and the shepherd, props | `series.json` `supportingCast` (from `build.mjs`), `LAB/props.json`, `LAB/scripts/common.py`, the "Гости" section of `LAB/e0N/script.md` | shoot |
| Shots and the references each shot uses | `LAB/e01/shots.json`, `LAB/e02/shots.json`, `LAB/e03/shots.json` | shoot |
| Voices | `LAB/voices/voices.json`, `LAB/voices/<id>/anchor.wav`, `LAB/voices/scripts/` | voice stage |
| Licences | `LAB/LICENSES.md` | every stage appends |
| Jobs that make the missing references | `production/jobs/rang-pepel/character-refs.json` (built by `build_character_refs.py`) | this document |

`build_character_refs.py` checks on every run that each passport is identical in `series.json`, `cast.json`, every `shots.json` and `props.json`. On 2026-12-17 it passed for all six characters. Since 2026-12-18 (D-034) an episode whose shoot has started (`keys`, `clips`, `lips`, `selects` or `finished` holds a file) keeps the passports it was shot with: in its `shots.json` only Jorn's and Ida's blocks may differ from today's text, and the check prints a NOTE for them; any other difference there (a hero, the shepherd, an age) still fails. Episode 1 keeps Jorn's and Ida's text of 2026-12-17.

## 2. Cast at a glance and age check

Every character is a fictional adult. Nobody in the series is shown sensually; the shoot's content rule is "all characters clearly adults of 25+, nothing sexual, no gore" (`.claude/workflows/dastovia-rang-pepel-shoot.js`).

| id | Name | Age | Rank | Role | 18+ | Shown sensually | References today |
|---|---|---|---|---|---|---|---|
| aren | Арен Тал (Aren Tal) | 29 | Пепел (lowest); really the Источник | hero, furnace stoker | yes | no | full set |
| mira | Мира Ланн (Mira Lann) | 28 | Серебро, healer | heroine | yes | no | full set |
| gast | Северин Гаст (Severin Gast) | 52 | Звезда, highest of the living | villain, high mage | yes | no | full set |
| jorn | Йорн Хельд (Jorn Held) | 38 | Золото, the city's best fighter | supporting, e01-e03 | yes | no | front portrait only |
| ida | Ида Вельм (Ida Velm) | 61 | Золото, head of a noble house | supporting, e01-e02 | yes | no | front portrait only |
| shepherd | Старый пастух (the old shepherd) | 78 | none | minor, one word in e03 | yes | no | none: casting job |

Minor roles without references: the guard of e03 ("a 40-year-old man with a broad plain face", one shot), the crowd of mages (not cast: `cast.json` known fault "the mages of the crowd are soft, dark and alike") and the crowd voices (designed adult voices, section 6).

**Flashback rule (episode 3).** Ten years before the story Aren was 19 and Mira 18, both adults. Aren is shown with his locked 29-year-old face; the dying girl is shown only as an adult woman's hand, with no passport (e03 script, "Память и возраст": "Никто в кадре не моложе 25"). Keep it so: no younger-looking face for anyone, ever.

**Likeness.** No real person was used, imitated or asked for; no face search was run (`LICENSES.md`). A human must look before publication.

## 3. Rules for every character

1. **Face marks: picture sides, not anatomy.** FLUX draws "left" and "right" of a face mark in a passport as sides of the PICTURE, and the locked references follow that (`cast.json` left_right_rule). So, in the anatomy of the person: Aren's streak and scar are on his own right side, Mira's mole is under her own left eye and Gast's scar is in his own left eyebrow. Prompts keep the picture wording for face marks; never write anatomical sides for them into a prompt. **Never mirror a frame or a clip.**
   **Garments: the person's own side (brooch precedent).** `cast.json` left_right_rule speaks of every "left" and "right" of a block, but it holds for face marks only: Mira's passport says "a silver leaf brooch on the left side of the chest" and her locked `front.png` shows it on the picture right, her own left; so what is worn follows the person's own side, and the Gold rank insignia on the picture-right sleeve of Jorn's and Ida's portraits is "on the left sleeve" in their passports (D-034, 2026-12-18).
2. **Reference order.** Image 1 is always `<id>/front.png`; image 2 is the view or emotion closest to the shot (`full_body.png` for wide shots, `three_quarter.png` or `profile.png` when Aren's scar cheek is large); image 3 is the place (`cast.json` how_to_shoot_a_frame).
3. **Prompt.** The passport goes in word for word, plus the marks sentence of the character. A shot prompt never paraphrases a passport.
4. **Looks.** Aren looks towards the right edge of the picture; Gast, Jorn, Ida, and Mira when she answers Aren, look towards the left edge (e01-e03 scripts, "Взгляды").
5. **Hands.** Open hands came out with two thumbs. A hand is a fist, a palm flat on stone, or out of frame. Count fingers before a clip is made.
6. **Same model for references.** Every locked reference was made with FLUX.2 klein 4B fp8 (Apache-2.0; the 9B is non-commercial). New references for this cast use the same model so the set stays one family; the jobs pin it through their prompts and the klein graph of `cast/scripts/stills.py`.

## 4. The three main characters

### 4.1 Арен Тал (Aren Tal), 29

**Who.** Cleans the furnaces under the Hall of Ranks. Silent, patient, protects others from himself. Speaks quietly and little (`series.json`). Ten years ago he was the Source, the strongest ever born, and gave his light to save a dying girl: Mira (e03).
**Relationships.** Mira: the only one who sees him as a person; he says «ты» only to Mira and Jorn. Gast: stole his light and built the ranks on it. Jorn: humiliates him in e01, is spared by him in e02, asks forgiveness in e03.

**Identity lock text (passport, word for word):**

```text
Aren Tal, a 29-year-old man, lean and tall, angular face with high cheekbones and a slightly crooked nose, light olive skin, storm-grey eyes, straight dark eyebrows, messy chin-length black hair with one narrow silver streak at the left temple, light stubble, a pale crescent-shaped burn scar along the left side of the jaw, wearing a worn charcoal wool tunic with a torn collar, a cracked iron ring on a brown leather cord around the neck, a dull ash-grey circular mark on the back of the right hand, colour palette of charcoal, ash grey and ember orange
```

**Marks sentence (add to every frame of him):** "One narrow silver streak runs through his black hair at the temple on the left side of the picture, and one old healed pale crescent scar lies on the jaw on the same side. The skin is otherwise whole: no wounds, no cuts, no blood."
**Side rule:** front view: streak and scar both on the LEFT of the picture. Turned to the right edge he shows both (his hero side: `three_quarter.png`, `profile.png`). Turned to the left edge neither may be visible.

| Brief 7 item | State | Where |
|---|---|---|
| Canonical face reference | exists | `LAB/cast/aren/front.png` (sha256 0228444434…); picked from 8 castings: `cast/casting/aren_klein_s3.png`, "strongest eyes and bones of 8, real asymmetry in the nose and brows, streak in the right place"; sheet `cast/casting/sheet_aren.jpg` |
| Front portrait | exists | `front.png` (the canonical face) |
| Three-quarter portrait | exists | `three_quarter.png`, SFace to front 0.78 |
| Side portrait | exists | `profile.png`, 0.547 |
| Full-body reference | exists | `full_body.png` (costume photograph), 0.862 |
| Expression sheet | partly | files: `anger.png` 0.821, `rage.png`, `fear.png` 0.804, `contempt.png` 0.714, `awe.png` 0.73, `white_light.png` 0.727; together only as a row of `cast/contact_sheet.jpg`. Missing: pain (e02 s12b, e03 s01b), tears of happiness and horror (e03 s12c), and a per-character sheet. Jobs `aren-pain`, `aren-tears`, `sheet/aren` |
| Hair reference | missing | hair is seen only from front and side. Job `aren-hair_back` |
| Wardrobe reference | partly | front: `full_body.png`. Missing: back view (job `aren-wardrobe_back`) and the memory costume of e03, the tunic under "a long plain white wool cloak" (job `aren-wardrobe_cloak`) |
| Accessories | partly | mark: `hand_mark.png` (fist; open hands had two thumbs). Ring: visible in `front.png`, no close reference: job `aren-ring` |
| Skin and fabric details | missing | job `aren-detail_skin_fabric` (scar, stubble, pores, wool weave, leather cord) |
| Voice identity | exists | section 4.4 |
| Body proportions | words only | "lean and tall"; full-body prompt "natural adult proportions, the head is one eighth of the height". No height in cm (open decision 6) |
| Signature characteristics | defined | narrow silver streak at the temple, pale crescent scar on the jaw (both picture-left in front view), storm-grey eyes, slightly crooked nose, cracked iron ring on a brown leather cord, dull ash-grey circle on the back of the right hand, charcoal / ash grey / ember orange |

**Wardrobe (locked):** knee-long charcoal wool tunic, torn collar, frayed sleeves, wide cracked leather belt, coarse dark grey trousers tucked into old soft knee-high leather boots wrapped with straps, ash on knees and hands; cracked iron ring on a brown leather cord. Episode 3 memory only: the same, under a long plain white wool cloak (e03 shots s04a, s05b).
**Mark states:** dull ash-grey, no glow (e01 until the touch) → white light (e01 s05 onwards, `white_light.png`). In the memory, before e03 s06b, the grey circle is never visible (e03 script, "Метка").

**Never changes:** face and bone structure; the streak (one, narrow, picture-left in front view); the scar (one, pale, healed, never red); eye colour; hair length; the ring; the tunic, belt and boots (except the e03 cloak over them); the mark on the back of the right hand only.

**Identity-QC list (Aren):**
- [ ] Same person: SFace to `front.png` above 0.363 AND higher than to Gast's front (between Aren and Gast the measured maximum is 0.58, above the threshold, so the threshold alone does not separate them).
- [ ] The scar did not turn into fresh red cuts or move to the other cheek (seen in 4 of 6 Aren frames of proof round 2; fix: `three_quarter.png` or `profile.png` as reference 2, else `cast/scripts/repair.py` ruler, then heal).
- [ ] Exactly one narrow silver streak, picture-left in front view; not a grey head of hair.
- [ ] Storm-grey eyes, both alike, not glowing (except the white-light scenes, where only reflections shine).
- [ ] Teeth (when the mouth opens): one natural row.
- [ ] Hands: four fingers and a thumb; the mark is on the back of the RIGHT hand, never on the palm or the face.
- [ ] Tunic torn and dirty, never clean or new; ring on the cord present in every chest-up frame.
- [ ] Lighting matches the scene's key (ember warm vs cold blue); grade the clip back to its first frame.
- [ ] Clip: no flicker of the scar or streak between frames, no face morph in the first 10 frames, no limb melting in action.

### 4.2 Мира Ланн (Mira Lann), 28

**Who.** Silver-rank healer, the only one who sees Aren as a person. Speaks fast and straight, cannot keep silent (`series.json`). In e02 her every spell is drawn from Aren; in e03 she learns she was the dying girl he saved.

**Identity lock text (word for word):**

```text
Mira Lann, a 28-year-old woman, oval face with soft full cheeks and a strong chin, deep brown skin, large amber eyes, a small mole under the right eye, thick natural black curls pinned up with two loose strands, wearing a fitted emerald green velvet coat with a high collar and a silver leaf brooch on the left side of the chest, a softly glowing silver leaf-shaped mark on the back of the right hand, colour palette of emerald, silver and warm brown
```

**Marks sentence:** "One small mole under the eye, no other marks." **Side rule:** front view: the mole is on the RIGHT of the picture; turned to the left edge she shows it.

| Brief 7 item | State | Where |
|---|---|---|
| Canonical face reference | exists | `LAB/cast/mira/front.png` (8ec3adcb7f0b…); from 8 castings, `cast/casting/mira_klein_s3.png`, "most present look of 8, deepest skin tone, strong chin, full cheeks" |
| Front portrait | exists | `front.png` |
| Three-quarter portrait | exists | `three_quarter.png`, 0.802 |
| Side portrait | exists | `profile.png`, 0.482 |
| Full-body reference | exists | `full_body.png`, 0.812 |
| Expression sheet | partly | `anger.png` 0.719, `fear.png` 0.712, `contempt.png` 0.671, `awe.png` 0.767, `tears.png`; missing: warm scolding tenderness (e02 s12a) and the sheet. Jobs `mira-tender`, `sheet/mira` |
| Hair reference | missing | job `mira-hair_back` (how the curls are pinned, the two loose strands) |
| Wardrobe reference | partly | front: `full_body.png`; back view missing: job `mira-wardrobe_back` |
| Accessories | partly | mark: `hand_mark.png` (fist with one silver leaf). Brooch: decided (D-034, 2026-12-18): four leaves as in `front.png`, open decision 1. `LAB/props/brooch.png`, used by e03 shots s02a, s12a, s12b, does not exist yet: it is a crop of `front.png` (`props.json` "brooch"), not a generation; the gate `rang-pepel/cast/decision/1` is to be rejected, so job `mira-brooch` never runs. Bare fist of the memory: `cast/mira/hand_fist.png` is used by e03 s05a and s11b and does not exist: job `mira-hand_fist` |
| Skin and fabric details | missing | job `mira-detail_skin_fabric` (mole, skin, a loose curl, velvet pile) |
| Voice identity | exists | section 4.4 |
| Body proportions | words only | no build words in the passport; full-body prompt "natural adult proportions, the head is one eighth of the height" |
| Signature characteristics | defined | deep brown skin, large amber eyes, one small mole (picture-right in front view), curls pinned up with exactly two loose strands, emerald velvet high-collar coat, silver leaf brooch, softly glowing single silver leaf on the back of the right hand; emerald / silver / warm brown |

**Wardrobe (locked):** emerald velvet coat with a high collar, small silver buttons and a flared skirt to mid-calf, tall dark brown laced leather boots; the silver brooch on the right side of the picture (her left chest).
**What the locked picture shows (checked at full size on 2026-12-17):** the brooch in `front.png` is a cluster of FOUR silver leaves around small stones; `cast.json` wardrobe says the same ("silver brooch of four leaves"). The eyes read warm brown with an amber tone.

**Never changes:** face; skin tone (never lightened); the one mole and its side; the curls and the two loose strands; the emerald velvet coat; one brooch design for the whole series; the single-leaf mark on the back of the right hand.

**Identity-QC list (Mira):**
- [ ] SFace to `front.png` above 0.363 and higher than to the other fronts (profile is the weak view: 0.482).
- [ ] Skin tone the same as `front.png`; no lightening by the grade or by a light-skinned crowd reference.
- [ ] One mole, picture-right in front view; no extra moles or freckles.
- [ ] Amber-brown eyes, not glowing; with tears, both eyes alike.
- [ ] Exactly two loose strands; curls never straightened.
- [ ] The brooch present when the chest is in frame, always the same design: four veined silver leaves with small clear stones, as `front.png` (open decision 1, D-034).
- [ ] Hands: the leaf mark only on the back of the right hand; fingers counted. In the e03 memory: bare hand, no mark, no passport, no face.
- [ ] Velvet reads as velvet (pile, sheen), not satin or plastic; coat colour emerald, not teal or black.
- [ ] Clip: lip sync on her spoken lines, no mouth chewing on short lines, no flicker of the mark.

### 4.3 Северин Гаст (Severin Gast), 52

**Who.** High mage of the city. Polite, never raises his voice, and that is why he frightens (`series.json`). Divided the stolen light among the "chosen" and invented the ranks (e03).

**Identity lock text (word for word):**

```text
Severin Gast, a 52-year-old man, long narrow face with hollow cheeks and a sharp straight nose, very pale skin, ice-blue eyes, slicked-back silver-white hair, a neat short silver beard, a thin vertical scar cutting through the right eyebrow, wearing an immaculate floor-length white coat with gold embroidery and a stiff high collar, a heavy gold chain across the chest, a glowing golden eight-pointed star mark on the back of the right hand, colour palette of ivory, gold and ice blue
```

**Marks sentence:** "One thin old pale scar through one eyebrow, healed, no blood. His eyes are natural ice-blue and do not glow." **Side rule:** front view: the eyebrow scar is on the RIGHT of the picture; turned to the left edge he shows it.

| Brief 7 item | State | Where |
|---|---|---|
| Canonical face reference | exists | `LAB/cast/gast/front.png` (747c8c0e24e1…); from 8 castings, `cast/casting/gast_klein_s1.png`, "hollow cheeks, polite mouth and cold eyes; the richest embroidery" |
| Front portrait | exists | `front.png` |
| Three-quarter portrait | exists | `three_quarter.png`, 0.731 |
| Side portrait | exists | `profile.png`, 0.502 |
| Full-body reference | exists | `full_body.png`, 0.86 |
| Expression sheet | partly | `anger.png` 0.835, `fear.png` 0.687, `contempt.png` 0.787, `awe.png` 0.645; missing: his signature polite cold smile (e01 s04a, e02 s03b, s11c) and the sheet. Jobs `gast-polite_smile`, `sheet/gast` |
| Hair reference | missing | job `gast-hair_back` |
| Wardrobe reference | partly | front: `full_body.png`; back view missing: job `gast-wardrobe_back` |
| Accessories | partly | mark: `hand_mark.png` (fist, glowing gold eight-pointed star). Chain of office: visible in `front.png`, no close reference: job `gast-chain` |
| Skin and fabric details | missing | job `gast-detail_skin_fabric` (eyebrow scar, pale skin, collar embroidery) |
| Voice identity | exists | section 4.4 |
| Body proportions | words only | face "long narrow, hollow cheeks"; full-body prompt "natural adult proportions, the head is one eighth of the height" |
| Signature characteristics | defined | slicked-back silver-white hair, short silver beard, ice-blue eyes that never glow, the eyebrow scar (picture-right), floor-length white robe with gold embroidery, ONE chain of flat engraved square plates (not a jewellery chain), the gold star only on the back of the right hand; ivory / gold / ice blue |

**Wardrobe (locked):** white floor-length ceremonial coat that hides the shoes, gold embroidery on collar, cuffs, front edges and hem; one chain of office of flat engraved square plates; no star on the chest.
**What the locked picture shows:** the scar in `front.png` is a thin vertical line from the forehead into the picture-right eyebrow, pinkish rather than pale. Accept it as locked; in new frames ask for "old, pale, healed".

**Never changes:** face; hair always slicked back; beard short; the scar and its side; eyes natural ice-blue; white robe; one chain of square plates; star only on the hand.

**Identity-QC list (Gast):**
- [ ] SFace to `front.png` above 0.363 and higher than to Aren's front (proof s03 reached only 0.375: a weak pass).
- [ ] Eyes do NOT glow (both proof rounds of scene 3 had glowing blue eyes, and so did e01 keys s04a_s1/s2; the chosen s04a_s4 says the crystal's light as a rim light, `LAB/e01/takes.md`; `cast.json` eyes_prompt edit as the last resort).
- [ ] The eyebrow scar present, thin, on the picture-right side in front view; never a fresh cut.
- [ ] No star on the chest; the star mark never floats beside the hand (fix: `gast/hand_mark.png` as a separate insert).
- [ ] The chain is flat square plates, never links or a necklace; embroidery present.
- [ ] Teeth (rarely seen: he smiles with closed lips): one natural row.
- [ ] Clip: beard lip sync is untested ("Липсинк на бороде не проверен"): check the first close-up before shooting more.

### 4.4 Voices of the main characters

All voices were designed from a text description with **Qwen3-TTS 1.7B VoiceDesign** (Apache-2.0); no recording of a real person was used or imitated (`LAB/voices/voices.json`, `LICENSES.md`). Each hero has one locked anchor; every line of the series is spoken FROM that anchor.

| id | Anchor file | sha256 (first 16) | Length | Format | Designed from (job, seed, take) | Voice id used in every instruct |
|---|---|---|---|---|---|---|
| aren | `LAB/voices/aren/anchor.wav` | 4102fe43123095d4 | 13.65 s | 24 kHz, 24-bit, mono | `aren_s11_2` (design_jobs.json, seed 11, take 2) | "Male, 29 years old, soft low husky baritone, breathy, restrained. Native Russian speaker, realistic film dialogue." |
| mira | `LAB/voices/mira/anchor.wav` | 6133b815a56515d0 | 10.68 s | same | `miraB_s21_3` (design2_jobs.json, seed 21, take 3) | "Adult woman, 30 years old, warm low slightly husky mezzo, quick and alive. Native Russian speaker, realistic film dialogue." |
| gast | `LAB/voices/gast/anchor.wav` | fe934a2d625439ad | 11.58 s | same | `gast_s11_2` (design_jobs.json, seed 11, take 2) | "Man, 52 years old, dry velvety aristocratic baritone, impeccable diction. Native Russian speaker, realistic film dialogue." |

Design prompts (what made the anchor) are in `voices.json` "design_prompt"; the anchor texts in "text".

**TTS settings (as run, `LAB/voices/scripts/tts.py`):** weights `C:/project/vyora-lab/repos/qwen3-tts/weights/Qwen3-TTS-12Hz-1.7B-VoiceDesign` (resharded into 6 files, 404 of 404 tensors checked identical), bfloat16, SDPA attention, CUDA. Mode "design + ref": the anchor's speech codes are the in-context prompt (`icl_mode` true, `x_vector_only_mode` false; these weights have no speaker encoder) and the instruct is the voice id above plus the delivery of the line (e.g. `e02_lines.py`). Language "Russian". `min_new_tokens` 10 (without it one take in five ended after 0.2 s); `max_new_tokens` set per line (24 to 90 in `e02_lines.py`; 12.5 codes per second). Temperature: no job file sets one; the weights' `generation_config.json` says do_sample true, temperature 0.9, top_k 50, top_p 1.0, repetition_penalty 1.05 (that tts.py's merge takes exactly these was not traced line by line). Seeds and takes per line are in the job files (`e01_*.json`, `e02_*.json`); the chosen take of every e01 line and its loudness target (−18 to −21.5 LUFS) is in `LAB/e01/audio/picks.json`, finished by `voices/scripts/finish_voice.py`.

**Voice direction (`shots.json` cast "voice"):**
- Aren: «Низкий мягкий баритон с хрипотцой, будто давно не разговаривал. Тихо, по 2-4 слова, воздух перед главным словом. Всем «вы», кроме Миры и Йорна. Не кричит никогда.» Stress: Аре́н.
- Mira: «Тёплое живое меццо, быстро, через запятые, на одном дыхании. Сердится и смеётся одним и тем же голосом, на слезах голос садится.»
- Gast: «Сухой бархатный баритон, безупречная дикция. Одна гладкая законченная фраза, жестокое слово последним, без восклицаний. Голос ломается один раз, в финале серии 1.»

**Dubbing.** No dub voices exist yet. A dub must start from the same anchor (cross-lingual continuation of the anchor codes) so the timbre stays; check it by ear against the anchor before any line is accepted. Accent: native standard Russian for all.

**Licence:** Qwen3-TTS 1.7B VoiceDesign, Apache-2.0; voices are AI-made: where a store or a country asks for a label, the episode needs one (`LICENSES.md`).

## 5. Supporting characters (front portrait only today)

Both were made on 2026-12-17 by the e01 shoot from the prompts recorded in `cast/jorn/front.json` and `cast/ida/front.json` (the portrait prompts of that day, word for word; no reference, seed 3 of 4; `LAB/e01/takes.md`; tries in `cast/jorn/_tries`, `cast/ida/_tries`). `props.json` "jorn/front" and "ida/front" now hold the D-034 text of 2026-12-18 (sections 5.1 and 5.2), not the prompts the portraits were made from. No casting reason was recorded. Their faces are already in chosen e01 keyframes (Jorn: s02a finished, s02b, s08a, s10c keys; Ida: s06a, s10a keys), so `front.png` is locked by continuity: it must not be replaced.

### 5.1 Йорн Хельд (Jorn Held), 38

**Who.** Gold rank, the city's best fighter. Thick hoarse bass, plain street speech, throws words to the stands; when scared, three or four small words remain. Boasts in e01, is sent to kill Aren in e02, is spared, asks forgiveness in e03 («Я громче всех смеялся. Прости.»).

**Identity lock text (word for word):**

```text
Jorn Held, a 38-year-old man, huge and broad-shouldered, square heavy face on a thick neck, ruddy freckled skin, small pale grey-green eyes, a shaved head, a thick copper-red beard with two long thin braids hanging at the sides of the beard, wearing a dark crimson leather coat with bronze shoulder plates and a wide brown belt, a glowing golden shield-shaped Gold rank insignia on the left sleeve, a glowing golden shield-shaped mark on the back of the right hand, colour palette of crimson, bronze and copper
```

**Corrected on 2026-12-18 to the locked picture (D-034):** two long thin beard braids instead of one short braid, the ear notch removed, pale grey-green eyes instead of bright green; the Gold rank insignia on the sleeve added. The badge is on the picture-right sleeve (his own left), so the block says "left sleeve": garments follow the person's own side, as Mira's brooch does (rule 1 of section 3). Episode 1 was shot with the old text and keeps it.

**What the locked picture shows (`cast/jorn/front.png`, 74bf0a61795f5e4c…, checked at full size):** shaved head, ruddy freckled skin, full copper-red beard that is NOT tied into one braid; two long thin braids hang at the sides of the beard; no ear notch visible on either ear; eyes pale grey-green; crimson leather coat with bronze shoulder plates and a wide brown belt; a glowing gold shield-shaped badge on the left sleeve (picture right) and no mark on a hand. The chosen e01 key s02b_s3 carries the same braid and the same sleeve badge. See open decisions 2 and 3.

| Brief 7 item | State | Where |
|---|---|---|
| Canonical face reference | exists (with deviations above) | `LAB/cast/jorn/front.png` |
| Front portrait | exists | same |
| Three-quarter portrait | missing | job `jorn-three_quarter` (turned to the left edge, as in his shots) |
| Side portrait | missing | job `jorn-profile` |
| Full-body reference | missing | job `jorn-full_body` (coat with tails, heavy boots: e02 s06a) |
| Expression sheet | missing | jobs `jorn-roar` (e01 s02a, e02 s07a, s08a), `jorn-drained` (e02 s10a), `jorn-remorse` (e03 s10a), sheet `sheet/jorn` |
| Hair reference | missing | job `jorn-hair_beard` (shaved head, beard, braids) |
| Wardrobe reference | missing | front from `front.png`; back: job `jorn-wardrobe_back` |
| Accessories | partly | mark on the hand: missing, job `jorn-hand_mark`; shoulder plates and belt in `front.png`; the bronze war hammer is a prop (`props.json` "hammer", `LAB/props/hammer.png` missing, made by the shoot) |
| Skin and fabric details | missing | job `jorn-detail_skin_fabric` |
| Voice identity | exists | `LAB/voices/jorn/anchor.wav` (68960664fef94c7d…, 12.62 s), designed from `jornB_s21_2`; id "Giant man, 45 years old, extremely low heavy bass voice, around 85 Hz, gravelly and hoarse, the pitch stays low even when he is loud." Settings as in 4.4 |
| Body proportions | words only | "huge and broad-shouldered, square heavy face on a thick neck": the biggest body in the cast |
| Signature characteristics | defined | shaved head, copper-red beard and braids, freckles, bronze shoulder plates on crimson leather, the hammer |

**Identity-QC list (Jorn):** same face as `front.png` (SFace: `cast/scripts/qc.py`, wired for him on 2026-12-18); beard and braids as `front.png`; head shaved; freckles present; shoulder plates bronze; the sleeve badge as decided (decision 2); the shield mark on the back of the right hand where a hand mark is in the story (e01 s02a, s10c); fingers counted on the hammer grip; beard lip sync tested first (e01 script rule 6); teeth one natural row in the roar.

### 5.2 Ида Вельм (Ida Velm), 61

**Who.** Gold rank, head of a noble house. Dry cracked old voice; one word in e02 («Вор!»), otherwise a chuckle and breath. Laughs behind her fan in e01, screams "thief" in e02, and is the first to rise when Aren spares Jorn.

**Identity lock text (word for word):**

```text
Ida Velm, a 61-year-old East Asian woman, small round face with fine wrinkles, light golden skin, narrow dark brown eyes under thin arched eyebrows, smooth snow-white hair in a high bun held by two black lacquer pins, wearing a plum purple silk robe with wide sleeves and a black sash, a glowing golden shield-shaped Gold rank insignia on the left sleeve, a glowing golden shield-shaped mark on the back of the right hand, colour palette of plum purple, black and gold
```

**Changed on 2026-12-18 (D-034):** the Gold rank insignia on the sleeve added, picture right as in `front.png` (her own left), so "left sleeve" in the block: garments follow the person's own side, as Mira's brooch does (rule 1 of section 3). Episode 1 keeps the old text.

**What the locked picture shows (`cast/ida/front.png`, 03e4ca37ab5f7763…):** matches the passport (white bun, two black pins with round black ends, plum silk robe with a black sash, fine wrinkles), except that the shield mark is a gold badge on the left sleeve (picture right) instead of the back of the right hand. The chosen e01 key s06a_s2 carries the same badge and her signature accessory, an open black lacquer fan.

| Brief 7 item | State | Where |
|---|---|---|
| Canonical face reference | exists | `LAB/cast/ida/front.png` |
| Front portrait | exists | same |
| Three-quarter portrait | missing | job `ida-three_quarter` |
| Side portrait | missing | job `ida-profile` |
| Full-body reference | missing | job `ida-full_body` |
| Expression sheet | missing | jobs `ida-disgust_laugh` (e01 s06a), `ida-fear` (e02 s02a), `ida-wet_eyes` (e01 s10a, e02 s11a), sheet `sheet/ida` |
| Hair reference | missing | job `ida-hair_back` (bun, the two pins) |
| Wardrobe reference | missing | back: job `ida-wardrobe_back` |
| Accessories | missing | fan: job `ida-fan`; mark on the hand: job `ida-hand_mark` |
| Skin and fabric details | missing | job `ida-detail_skin_fabric` |
| Voice identity | exists | `LAB/voices/ida/anchor.wav` (318f70b0ae6d68da…, 15.37 s), from `ida_s31_4`; id "Old woman, 65 years old, dry cracked thin aristocratic voice." Settings as in 4.4 |
| Body proportions | words only | "small round face"; no build words |
| Signature characteristics | defined | snow-white high bun with two black lacquer pins, plum silk with wide sleeves and black sash, black lacquer fan, narrow eyes under thin arched brows |

**Identity-QC list (Ida):** same face as `front.png` (SFace: `cast/scripts/qc.py`, wired for her on 2026-12-18); bun high and smooth with exactly two black pins; robe plum, never pink or blue; fan black lacquer, one design; the badge as decided (decision 2); an old hand matching her face, fingers counted around the fan; real wrinkles, no smoothing.

## 6. Minor roles and crowd voices

- **The old shepherd, 78** (e03 s04b, one whispered word «Источник…»). Passport (`props.json`, e03 script): "The old shepherd, a 78-year-old man, broad weathered brown face with deep wrinkles, heavy grey eyebrows, dark wet eyes, a long white beard full of snow, wearing a rough sheepskin hood pushed back on his shoulders, colour palette of cream, brown and snow white". `cast/shepherd/front.png` is referenced by e03 s04b and does not exist: casting job `shepherd-front` (4 candidates, the `props.json` prompt word for word). No voice anchor exists for him yet.
- **The guard of e03**, about 40, one shot, described only in the shot prompt. No reference needed unless he recurs.
- **Crowd voices**: designed adults (`voices/design/crowdman_*`, `crowdwoman_*`, `crowdwoman2_*`, and six strangers `vor_*` for e02), text description only, no anchor of a real person.

## 7. Open decisions for the founder (or the director the founder names)

1. **Mira's brooch: four leaves or one?** The locked `front.png` and `cast.json` have four leaves with small stones; the e03 script asks for ONE leaf with the veins of her hand mark, and to fix the portrait before shooting Mira, or else to crop the brooch as it is and use it in every frame. Changing it now means re-editing every Mira reference with the brooch; keeping four leaves costs nothing. The job `mira-brooch` makes one-leaf candidates and waits for the gate task `rang-pepel/cast/decision/1` in `production/jobs/rang-pepel/character-refs.json`: approve the gate for one leaf; reject it if four leaves stay (the job then never runs) and crop `front.png`. **Decided 2026-12-18 (D-034): four leaves stay.** The e03 script and shots now describe the brooch as in the portrait (four veined silver leaves with small clear stones at the centre); the gate is still to be rejected by a person (`dp.py reject`), so `mira-brooch` never runs.
2. **Jorn's and Ida's sleeve badges.** Both locked portraits, and the chosen e01 keyframes, show a glowing gold shield badge on the left sleeve; the passports put the mark on the back of the right hand. Recommendation: read the badge as the Gold rank insignia on the sleeve, keep it for continuity, and keep the hand mark as written (jobs `jorn-hand_mark`, `ida-hand_mark`). The marks dying in e01 s10c must then also dim the badge, or the badge must be kept out of that frame. **Decided 2026-12-18 (D-034):** the badge is the Gold rank insignia and stays; both passports now carry "a glowing golden shield-shaped Gold rank insignia on the left sleeve" (their own left, the picture right of both portraits: garments follow the person's own side, rule 1 of section 3); the hand marks stay as written.
3. **Jorn: passport vs picture.** The passport says one short beard braid, a notch in the left ear and bright green eyes; the locked picture has two long braids at the sides of the beard, no visible notch and pale grey-green eyes. Clips are already shot from the picture. Recommendation: keep the picture and correct the passport text (in `props.json`, the scripts and the shoot's generator) in one recorded change, so prompts stop asking for what the picture does not have. **Decided and applied 2026-12-18 (D-034)** in every copy except episode 1, which is shot.
4. **Voice ages.** The designed voice ids say Mira 30 (design prompt 32) for a 28-year-old, Jorn 45 for a 38-year-old, Ida 65 for a 61-year-old. They are locked and in use; no change proposed, recorded so nobody "fixes" them silently.
5. **Gast's scar colour.** It is pinkish in `front.png`; prompts ask for pale. No change proposed.
6. **Heights.** No height is fixed for anyone. When two characters share a frame (Mira and Aren in e01 s03, Jorn over Aren in e02), the generator decides. If it matters, fix relative heights once (e.g. Jorn tallest, then Aren) and add the sentence to the two-person shot prompts.

## 8. Lock rules and change control

- A locked reference (`cast/<id>/<view>.png`, listed in `cast.json` with its sha256) is never overwritten. `production/jobs/rang-pepel/pick.py` refuses to replace one without `--replace "reason"` and logs the old sha256. A replacement needs the founder's written approval, recorded in `docs/DECISIONS.md`.
- The passport, marks sentence and side rule above never change silently; a change is one recorded edit applied everywhere at once (`series.json` + `build.mjs`, `cast.json`, `props.json`, `LAB/scripts/common.py` with `e0N.py`, the jobs in `character-refs.json` (rebuild them), this document, every `shots.json` and `script.md` of an episode not yet shot). An episode whose shoot has started keeps the text it was shot with. `build_character_refs.py` fails when the copies differ; the one exception is Jorn's and Ida's blocks in the `shots.json` of a shot episode, which it prints as a NOTE (D-034, section 1).
- New references join the lock only after a human pick; the cast owner then adds them to `cast.json` (its generator `make_cast_json.py` lists views by name and needs the new names).
- Wardrobe changes are new references (like `wardrobe_cloak`), never edits of the old ones.
- Injuries and visible changes that the story makes (Aren's mark glowing, marks dying, sweat, tears, ash) are scene states, written in the shot prompt; they never enter a reference.

## 9. Measured identity numbers (SFace cosine, same person above 0.363; `LAB/cast/qc.json`)

| | to front: 3/4 | profile | full body | mean of all pairs in the set | weakest pair |
|---|---|---|---|---|---|
| Aren | 0.78 | 0.547 | 0.862 | 0.657 | profile-contempt 0.41 |
| Mira | 0.802 | 0.482 | 0.812 | 0.64 | profile-awe 0.413 |
| Gast | 0.731 | 0.502 | 0.86 | 0.65 | profile-awe 0.44 |

Between heroes: Aren-Mira mean 0.308 (max 0.443), Aren-Gast 0.396 (max 0.58), Mira-Gast 0.292 (max 0.429). Proof frames of e01 scenes 1-6 (test frames, best of 2 seeds; s01, s03, s05 retouched): own front 0.573, 0.688, 0.375, 0.501, 0.371, 0.668. SFace and YuNet are used for checks only (their training data is not documented: legal opinion before use inside the product). The numbers support the eye; they do not replace looking.

## 10. Making what is missing

`production/jobs/rang-pepel/character-refs.json` has 47 tasks:

- 1 CPU step that puts the reference pictures into ComfyUI's input folder.
- 1 founder decision gate, `rang-pepel/cast/decision/1` (Mira's brooch, open decision 1). Under D-034 four leaves stay, so a person rejects this gate (`python production/dp.py reject production/jobs/rang-pepel/character-refs.json rang-pepel/cast/decision/1 --by "<name>" --reason "D-034: four leaves stay"`, as in the jobs README) and the job `mira-brooch`, which depends on it, never runs; the brooch is cropped from `front.png` instead.
- 40 image tasks (39 edits and the shepherd's casting). Each makes 4 candidates with FLUX.2 klein 4B fp8 through ComfyUI. They use profile local-free, `needs.model` pinned to `local-oss.flux2@klein-4b-fp8`, budget 0 and the GPU. `mira-brooch` is one of the 40 and is not to run (above), so 39 are meant to run.
- 5 reference-sheet tasks (CPU).

The tasks run after the series shoot releases the GPU. Every pick is a person's choice, recorded in `LAB/cast/_review/picks.jsonl` (`pick.py` creates it at the first pick; it does not exist before). How to run, pick, approve, reject and lock: `production/jobs/rang-pepel/README.md`.
