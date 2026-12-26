# One prompt, several shots: the free division

Design, 2026-12-24. No AI, no payment, no dependency. Nothing in the repository was changed, nothing was generated.

| File in this folder | What |
|---|---|
| `split.mjs`, `words.mjs` | the rules as a running draft, and their word lists as data |
| `corpus.json` | the 24 prompts, each with the ideal division written by hand before the rules |
| `unseen.json` | 36 more prompts the rules had not seen, with what they gave the first time |
| `check.mjs` | `node check.mjs` compares the rules with both sets, `node check.mjs p01` shows one prompt |

## 1. Answer first

1. **His prompt divides correctly:** the car in the rain (3 s, added by the studio), the hand with the phone (3 s), the eyes and the shock (5 s). 11 seconds, $0.28 at 480p. The full text is in section 2.
2. **The rules are good enough to propose, not to decide.** On 36 prompts they had never seen, 23 came out usable the first time: 11 exactly as by hand, 12 with one or two cuts more. In the other 13 an event was lost or two events shared one shot. The studio must therefore show the shots before the paid button.
3. **The missing outside shot is the strongest part:** right in 33 of 36 unseen prompts, and in all 24 of the corpus.
4. **Rules cannot translate.** The words of a Russian prompt stay Russian inside an English frame. The sibling report `model.md` found that the model's reference names only English and Chinese as prompt languages. Half of the corpus depends on this open question.
5. **Recommendation:** use the rules as the free default, as the check, and as the fallback. For Russian text and for prompts the rules doubt, a cheap text model ($0.001 to $0.003 per prompt, prices in `model.md`) does what rules cannot, once the owner agrees.

## 2. His prompt

### What he sees

| | | |
|---|---|---|
| **1** · 3 с · общий план, снаружи | Машина под дождём | добавила студия · «Убрать» |
| **2** · 3 с · деталь, в салоне | Alex’s hand holding a modern smartphone; the screen lights up… | |
| **3** · 5 с · крупно, в салоне | Alex’s expression changes from relaxed confidence to genuine shock | |

Below it is one button with the price: 480p $0.28, 720p $0.55, 1080p $1.10. From 14 January 2027 the prices double.

Under «Подробнее» he finds what was changed:

- «Alex Morgan» became «Alex», because a well-known footballer has that name.
- «Netflix» became «premium streaming».
- The message became light on the screen, because the model invents letters.
- «Reflected in the glass» became the light of the phone in his eyes.

### What the model gets

```text
A live-action film scene, 3 shots with hard cuts.

OVERALL SETUP
Place and time: nighttime, heavy rain falling over a luxury European city, a black luxury sedan.
People: Alex: a handsome 27-year-old man with dark chestnut slightly messy hair, hazel-green eyes, sharp jawline and light stubble, wearing a tailored black suit and white shirt.
Look: A photorealistic cinematic romantic thriller, realistic skin pores, natural facial microexpressions, cinematic lighting, shallow depth of field, 35mm film look, subtle handheld camera movement, premium streaming drama aesthetic.
Always: live-action footage of real people, natural skin with visible pores, natural hands, the same face in every shot, the same hairstyle in every shot.
Same people, same clothes, same light and same weather in every shot. Cuts only at the times given below.
No on-screen text, no subtitles. No watermarks, no logos. No music. No other people.

Shot 1 (0:00–0:03): Wide shot, the camera is outside, low above the road, a few metres from the car. The black luxury sedan rolls slowly along the wet street, street lights slide over its roof; its windows are dark; heavy rain falling over a luxury European city. No people in this shot. Sound: rain, a low engine and tyres on the road.
Shot 2 (0:03–0:06): Hard cut, the same sound goes on without a gap and becomes muffled. Extreme close-up, the camera is inside the car, on the front passenger seat, turned back to Alex on the back seat. Alex’s hand holding a modern smartphone; the screen lights up with a new message. The camera stays inside the car until the end. Sound: rain, muffled by the roof of the car, one short vibration of the phone.
Shot 3 (0:06–0:11): Cut on action, the movement goes on. Close-up, the camera is inside the car, on the front passenger seat, turned back to Alex on the back seat, slow push-in. Camera slowly pushes toward his eyes, the light of the phone screen is reflected in them. Alex’s expression changes from relaxed confidence to genuine shock. Sound: rain, muffled by the roof of the car.

Nobody speaks, all lips stay closed.
```

### Why this should cure the clip he complained about

I have not seen the clip, so this is a reading of the prompt. Three things invited a camera behind the window: rain outside, "eyes reflected in the glass", and no word about where the camera stands. The new text answers each one:

- The outside gets a shot of its own, so the model has no reason to mix it into the others.
- Each inside shot names the place of the camera, and shot 2 adds "The camera stays inside the car until the end."
- The glass is gone from the sentence about the eyes.

**One thing is assumed:** Alex sits on the back seat. His prompt does not say it, but "the front passenger seat, turned back to Alex" needs it.

## 3. What was measured

| Set | Exact | Only extra cuts | Lost or merged | Added shot right |
|---|---|---|---|---|
| Unseen batch 1, first run | 5 | 2 | 5 | 9 of 12 |
| Unseen batch 2, first run | 3 | 4 | 5 | 12 of 12 |
| Unseen batch 3, first run | 3 | 6 | 3 | 12 of 12 |
| **Unseen, first run, together** | **11 of 36** | **12** | **13** | **33 of 36** |
| Corpus, now | 23 of 24 | 0 | 1 | 24 of 24 |
| Unseen, now | 26 of 36 | 8 | 2 | 36 of 36 |

- **The bold row is the honest one.** The rows with "now" are the same prompts after the rules were repaired with their help, so they show that nothing broke, not how well the rules generalise. A next batch would probably land between the two.
- Apart from his own prompt, all prompts were written by me, and so were all ideals. Real prompts of the owner may be harder.
- "Exact" means: the same number of shots, and every event in the shot where the hand put it.
- Inside the 23 exact prompts of the corpus: side of the camera 92 of 92 shots, seconds within one second 91 of 92, size 83 of 92 (91 with the neighbouring size), kind of join 50 of 69. Joins are partly a matter of taste.
- Speed on this laptop: the first call about 0.1 s, then 2 ms for his prompt; 25,000 characters about 0.1 s. Empty text, one word, emoji and stray quotes do not break it.

## 4. The algorithm

Every step works on the text the step before it left. What a step takes out or replaces goes into `replaced` or `warnings`, so the screen can show it.

**0. Is it a script?** A text with scene headings (INT., ИНТ.) or «ШОТ 07 · 5 с ·» goes to the parser that exists, `packages/contracts/src/script-text.ts`. Only a free prompt continues here.

**1. Language.** More than 30 % Cyrillic letters: Russian. Otherwise count known transliterated words (`ona`, `dver`, `smotrit`) against English function words. Three or more, and more than the English ones: transliterated Russian. It is turned into Cyrillic by a table, longest group first (`shch`, `zh`, `ya`), plus 17 words with a soft sign (`noch` → ночь).

**2. The request.** «Сделай видео, где…», "Create a video of…" at the start is removed.

**3. Negative prompt.** Cut from its label to the next empty line or the next label such as `Style:`. See section 7.

**4. Quotes.** Text in quotes, and dialogue with a dash («— Ты обещал, — говорит Вера»), becomes a token. Three kinds:
   - *written*: the 20 characters before it speak of a screen, sign or letter;
   - *name of a place*: up to three words after "club", "hotel", «кафе», without `?` or `!`;
   - *line*: everything else.

**5. Replacements.** Likeness ("looks like X") is removed, brands become the thing itself, a message on a screen becomes light, the glass of a reflection is named, "girl" becomes "woman". **If anything in the text points to a child, nothing about age is changed** (section 7).

**6. Did the author divide it himself?** Two or more marks such as `Shot 1`, `Scene 2`, `Сцена 3`, `1 кадр:` or a list `1. 2. 3.`: his division is kept, his seconds too, and nothing is added. Go to step 13.

**7. Sentences.** Split at `. ! ? …` before a capital letter, a digit or a quote, at `;` and at line breaks.

**8. Text without points.** A unit of 12 or more words with three or more verbs and no comma is cut at its verbs. The new clause begins at the subject of the verb: a person, an animal or a thing before it, with its adjectives. "и", "then", «вдруг» go with the clause that follows. Style, light and time words are taken out first.

**9. Verbs.** They decide everything after this.
   - English: only listed verbs, in the forms that can carry a sentence (`opens`, `opened` after a person, `they open`, `starts to open`). `-ing` counts only when nothing else in the piece does. After an article or an adjective a word is a noun ("the neon lights").
   - Russian: a listed stem with an ending of the present or the past. An unlisted word of five or more letters with a present ending also counts. A stop list holds the nouns that look like verbs («свет», «пистолет», «солдат»).
   - Each verb has a class: STATE, SEE, HEAR, FACE, HAND, BODY, OBJECT, SOUND, AMBIENT, SPEECH, WEATHER, MOOD.

**10. Pieces without a verb** go to the shared part, in this order: technical words are dropped (`4k`, `masterpiece`), then style, place, light, time and weather, look of a person, the rest to style. Sentences whose only verbs are weather or mood ("Heavy rain falls", "Silence fills the room") go there too.

**11. People.** A name or a noun followed by an age or by looks: "Alex Morgan, a handsome 27-year-old man with…". Also "a man in a black hat". Only the first name goes on. The sex comes from the words of the look, otherwise from the name; it decides whom "he" and «она» mean.

**12. One visible event, one shot.** Each sentence with a verb is a moment. It joins the shot before it only in these cases:

| Moment | What happens |
|---|---|
| The shot before it only shows a state ("sits by the window") | joins: the state opens the shot |
| A sound, a flicker, "hears" | joins |
| A state after an action | joins |
| A line, and the last shot shows the face of the same speaker without a line | the line is spoken there |
| A line otherwise | a close-up of its own |
| A sentence with three or more actions | cut again, at most two in one shot |
| "Opens the door and sees", "sees and turns pale" | stay together: it is one reveal |
| A sentence about the camera alone | not a shot: its movement goes to the shot where the target is seen |

**13. Inside or outside.** The first named container (car, train, bus, plane, ship, house, building) holds the story, when it stands after "in" or "inside", or in a piece without a verb. A moving vehicle as the subject ("the taxi brakes") is seen from outside. "Outside the club" and «на улице» at the start switch it.

**14. The added shot.** Section 5.

**15. Size, seconds, camera, joins.** Section 6.

**16. Names for pronouns.** "He" at the start of a shot becomes "Alex", because each shot must be readable alone. "Does not move" becomes "stays completely still": the model films a negation badly.

**17. Is it sure?** Section 9.

### Pseudocode

```text
function splitPrompt(raw):
  lang  = languageOf(raw)
  text  = lang == transliterated ? toCyrillic(raw) : raw
  text  = withoutRequest(text)
  text, negative = cutNegative(text)
  text, quotes   = quotesToTokens(text)             // LINE | WRITTEN | place name stays
  if mentionsChild(raw or text): warn(child)        // and change nothing about age
  else text = girlToWoman(text)
  text  = replace(text, likeness, brands, screenEvents, glassOfReflection)   // each noted

  units = authorsShots(text) or sentences(text)
  if not author's: units = units.flatMap(u => hasNoPoints(u) ? clausesAtVerbs(u) : u)
  container = first container after "in/inside", or in a verbless piece
  side      = null

  for u in units:
    side = sideNamedIn(u) or side
    size, move = cameraWords(u);  u = u without them
    if isOnlyCamera(u): give move to the shot of its target; continue
    u = takePeople(u)                               // shared.people, remembers he and she
    if has LINE(u):   speakLine(u); continue
    if has WRITTEN(u): u = light on the screen
    if only weather or mood in u: shared += u; continue
    if no verb in u:
      if size given and something visible in u: newShot(u)
      else shared += each piece of u by its kind
      continue
    shared += verbless pieces at the start and the end of u
    for piece in (actions(u) >= 3 ? cutLong(u) : [u]):
      m = moment(piece)                             // class, person, side, size, move
      if joins(m, lastShot): lastShot += m  else newShot(m)

  shots = moments.map(size, seconds, cameraPlace)
  if mayAddOutside(): shots.unshift(outsideShot(3 s, addedBy: studio))
  else if container and first shot inside: offer = outside
  joins(shots); namesForPronouns(shots)
  stretch to 5 s, shrink to 45 s, else warn(too-long)
  sure = no sign of doubt
  return { shared, shots, negative, replaced, warnings, offer, sure }
```

## 5. The shot the studio adds

It is added when **all six** are true:

1. The author did not number his shots.
2. The story has more than one moment.
3. The first shot is inside, or shows a detail inside.
4. The container is known: car, bus, train, plane, ship, house or another building.
5. Something outside is known: weather, street, city, forest, sea, "outside the window".
6. The author does not begin outside himself.

It lasts 3 seconds, is a wide shot without people, and uses only his words: his car with its colour, his weather, his time of day.

| Container | What the shot shows |
|---|---|
| car | rolls slowly along the (wet) street, dark windows; at night street lights slide over the roof |
| train, bus, plane, ship | the whole of it from outside; at night its windows glow |
| house, building | the whole of it from outside; at night one window glows |

If only number 5 is missing (a kitchen, and nothing is said about the outside), the studio adds nothing. It offers one press instead: «Показать снаружи». Inventing a street he did not write would be wrong.

With one moment nothing is added either: a one-action prompt stays one shot of 5 seconds.

## 6. Size, seconds, camera, joins

**Size.** The author's own words win. Otherwise:

| Moment | Size |
|---|---|
| face, seeing, turning round, a line | close-up |
| hand with a small thing; a small thing by itself | extreme close-up |
| hand at the first shot; a body moving; two people | medium shot |
| vehicle, crowd, someone leaving, a large thing | wide shot |
| the only shot of the film, with a person | medium shot |

**Seconds**, always whole, 2 to 5:

| Case | Seconds |
|---|---|
| one action | 3 |
| two actions, a state plus an action, or the author's first shot | 4 |
| an expression that changes while the camera moves | 5 |
| a crowd in three words or fewer ("Everyone freezes") | 2 |
| a line | words ÷ 2.3 + 1, rounded up, at most 5; 5 with two actions |
| the only shot | 5 |

The sum is raised to at least 5. Above 45 the longest shots shrink first, down to 2. If that is not enough, the warning `too-long` appears. Such a text belongs on the board as several clips, cut where the place or the time changes (`join.md`, section 2).

**Camera.** Each shot names where the camera stands. This table is the cure for his complaint.

| Code | Text |
|---|---|
| `car.outside` | the camera is outside, low above the road, a few metres from the {car} |
| `car.front_passenger` | the camera is inside the car, on the front passenger seat, turned back to {who} on the back seat |
| `car.driver` | the camera is inside the car, on the front passenger seat, turned to the driver |
| `car.seat` | the camera is inside the car, close above the seat |
| `ride.outside` | the camera is outside, far enough to show the whole {car} |
| `ride.inside` | the camera is inside the {car}, in the aisle, turned to {who} |
| `building.outside` | the camera is outside, across from the building, all of it in the frame |
| `house.outside` | the camera is outside, at a distance, the whole house in the frame |
| `room.wide` | the camera is inside, at the far wall, the whole room in the frame |
| `room.eye` | the camera is inside, two steps from {who}, at eye level |
| `room.two` | the camera is inside, at the side, both of them in the frame |
| `room.face` | the camera is inside, in front of {who}, at eye level, an arm’s length away |
| `room.table` | the camera is inside, close above the {thing} |
| `open.wide` | the camera is outside, at a distance, the whole place in the frame |
| `open.eye` | the camera is outside, a few steps from {who}, at eye level |
| `open.follow` | the camera is outside, in front of {who}, and moves back at the same pace |
| `open.face` | the camera is outside, in front of {who}, at eye level, an arm’s length away |
| `open.detail` | the camera is outside, close to the {thing} |

`{who}` is the person of the shot. When the text names no place at all, the words "outside" and "inside" are left out.

**Joins.** The transition is written at the start of the new shot, as Alibaba's guide asks.

| Join | When | Text |
|---|---|---|
| sound | the camera goes in or out; a sudden event | `Hard cut, the same sound goes on without a gap and becomes muffled.` (or `open`) |
| movement | the same person goes on | `Cut on action, the movement goes on.` |
| look | another person or thing | `Hard cut, eyeline match.` |

No dissolves. Everything is one clip, so rain, light and sound run on through the cuts, and nothing has to be glued.

## 7. What is taken out or changed

**Negative prompt.** HappyWan has no such field. The list is not sent; each entry becomes one of three things:

| He wrote (parts of words) | It becomes |
|---|---|
| cartoon, anime, cgi, 3d, render, illustration, drawing, painting, мульт, аним[еэ], рисов, рендер, 3д | live-action footage of real people |
| plastic, waxy, airbrushed, smooth skin, doll, пластик, воск, кукол, гладк* кож | natural skin with visible pores |
| hand, finger, limb, anatomy, deform, рук, пальц, конечност, анатоми, деформ, уродлив | natural hands |
| morph, inconsistent, changing (face\|character), different face, face change, меня* лиц, лиц* меня, разн* лиц, плыв | the same face in every shot |
| hairstyle, hair change, причёск, прическ | the same hairstyle in every shot |
| outfit, clothes change, costume, одежд, костюм | the same clothes in every shot |
| extra people, crowd, strangers, лишн* люд, посторонн, прохож | only the people named here are in the frame |
| text, caption, subtitle, letters, текст, субтитр, надпис, букв | `No on-screen text, no subtitles.` |
| watermark, logo, водян, логотип, вотермарк | `No watermarks, no logos.` |
| music, soundtrack, музык | `No music.` |
| slow motion, замедлен | `No slow motion.` |

Everything else in the list is dropped and shown under «Подробнее».

**Brands** become the thing itself:

| Brand | English | Russian |
|---|---|---|
| iphone, айфон* | smartphone | смартфон |
| macbook, макбук* | laptop | ноутбук |
| ferrari, lamborghini, porsche, феррари, ламборгини, порше | sports car | спортивная машина |
| tesla, тесла | electric car | электромобиль |
| bmw, mercedes(-benz)?, audi, lexus, бмв, мерседес*, ауди, лексус* | dark premium car | дорогая тёмная машина |
| netflix, hbo, disney, pixar, marvel, нетфликс* | premium streaming | дорогой онлайн-сериал |
| rolex, ролекс | steel wristwatch | стальные часы |
| nike, adidas, gucci, prada, chanel, louis vuitton, найк, адидас, гуччи | plain | без логотипа |
| whatsapp, telegram, instagram, tiktok, ватсап*, телеграм*, инстаграм* | messenger | мессенджер |
| coca-?cola, pepsi, starbucks, кока-?кол* | plain | без логотипа |

**Names of real people.** A likeness is always removed. A first and last name becomes the first name, with a warning, because a fixed list cannot know every famous person. The check on the server stays the judge.

**Words on a screen.** "An anonymous message appears" becomes "the screen lights up with a new message". If he wrote the words of the message, they are kept in `replaced[].overlay`, to be laid over the finished video later.

**Children.** The studio makes adults only. My first version turned every "girl" into an adult woman, also "a little girl". That would have hidden a child from the check. Now any sign of a child stops the rule, and the words stay as they are.

This needs two things on the server:

- **The original text must be checked too**, not only the assembled one, and transliterated text after its conversion. The check knows no «devochka».
- **The present list has a gap.** `MINOR_TERMS` in `apps/backend/src/modules/ai/prompt-safety.service.ts` does not hold "little girl", "young girl" or "boy". I ran the patterns of that list on "a little girl runs through the park" and "a boy opens the door": both pass. The terms in the database (`ai_safety_terms`) were not looked at. `CHILD` in `split.mjs` has these words.

**The texts he sees**, all under 60 characters:

| Code | Text |
|---|---|
| `child` | «Студия снимает только взрослых» (stops here) |
| `no-action` | «Напишите, что происходит в кадре» (stops here) |
| `too-long` | «Длиннее 45 секунд. Разделите на две части» (stops here) |
| `who-speaks` | «Кто говорит эту фразу?» |
| `real-name` | «Известные имена убраны» |
| `brand` | «Марки убраны» |
| `screen-text` | «Текста не будет, экран просто загорится» |
| `glass` | «Отражение снимем изнутри» |
| `age` | «Герои взрослые» |
| `past` | «Есть воспоминание. Проверьте кадры» |

## 8. Putting it together again as one prompt

`composePrompt(plan, { pictures, force })` writes these parts in this order. A line without content is left out.

```text
A live-action film scene, {n} shots with hard cuts.          one shot: "one continuous shot, no cuts"

OVERALL SETUP
Place and time: …
People: {name}: {look}.                                       with a picture: "{name} is the person in Image 1, identical face, hair and clothes."
Light: …
Look: …
Always: {positive words from the negative prompt}.
Same people, same clothes, same light and same weather in every shot. Cuts only at the times given below.
No on-screen text, no subtitles. {No watermarks, no logos.} {No music.} {No other people.}

Shot {n} ({from}–{to}): {join} {Size}, {where the camera stands}{, movement}. {What happens.} {Line.} Sound: {…}.

Nobody speaks, all lips stay closed.                          only without lines
```

Rules for it:

- **Ranges join without gaps** and end exactly at the seconds of the job. Independent tests in `model.md` found that written times are what puts the cuts in place.
- **Length and 9:16 are sent as settings**, not as words.
- **A look is never described twice.** With a picture attached, the words about face and clothes go out.
- **A line:** `Вера speaks in Russian: "…" Only Вера’s lips move.` One line per shot.
- **Sound** has a constant part (rain, music of the club, the room) and up to two sounds of the action. Inside, the rain is "muffled by the roof of the car".
- **"No music"** is left out when music belongs to the story. **"No other people"** is left out in a crowd, a street, a club, and when the rules are unsure.
- **The added shot** says "No people in this shot." When the camera has gone in for good, the first inside shot says "The camera stays inside until the end."
- **No picture of the first frame** may be sent with it: it would show Alex inside the car and remove the car shot (`model.md`, section 2).

## 9. What the rules cannot do

### In the corpus

| Prompt | Problem |
|---|---|
| **p24**: a man by the sea, thoughts, a wedding ten years ago | **Not divided well.** 2 shots instead of 4. Memories and "what might have been" have no visible verb. |
| p09, p17, p18: no punctuation, one of them transliterated | Right now, but the rules were tuned on them. Of the five unseen texts of this kind, two lost an event at the first run. |
| p08: a chase of eight moments | Divided correctly, but 29 seconds instead of 23. A chase wants shorter shots. |
| p21, p22: "он" without a name | Divided correctly, but the text says "the person". |

### In general

- **Unknown words.** This is the main cause of the 13 failures: "tears fill her eyes" fell into the style, "the lights go out" into the light. Each repair adds words, and the next prompt brings new ones.
- **Telling about the film** instead of the story: "The video starts with…, then we see…".
- **Memories, dreams, thoughts, negations.**
- **Two people of the same sex:** "he" can be given to the wrong one.
- **What the author does not say:** which seat, who stands left or right, that a relaxed face should be seen before the shock. A text model can propose that.
- **Translation.**

### Signs of doubt

`sure` is false when one of these is true: no punctuation, a memory, a shot without a verb, no action at all, more than two words of the prompt that ended up nowhere, a sentence with a verb among the style words, a camera sentence that became a shot.

**This sign is weak.** Of the two unseen prompts that still lose or merge an event, it catches one (k06) and misses the other (m03). It also doubts divisions that are right. So it can ask him to look twice, but it cannot replace the look.

Then the screen says «Проверьте кадры: мог что-то упустить» and offers a second, quiet way: «Снять по моему тексту». `composePrompt` without `force` writes that version. The opening shot and the setup stay, and his story follows in full, with "every event in a shot of its own, 2 to 5 seconds each". Nothing can get lost, but the model chooses the cuts.

## 10. Building it

- **Place:** `packages/contracts/src/prompt-split.ts` and `prompt-words.ts`, beside `script-text.ts`, because web and server both need them. Start after the present edits of `script-text.ts` are committed. It does not touch that file.
- **It is a draft, not finished code.** `split.mjs` is dense and has no types. Port it step by step, with `corpus.json` and `unseen.json` as test data. Two parts of `finish` should become functions of their own: adding or removing the outside shot, and the joins. «Убрать» and «Показать снаружи» need both.
- **Changes by hand** (seconds, text, remove, add) work on the plan, not on the text. `composePrompt` takes the plan, so nothing is divided again.
- **Browser:** the patterns use lookbehind, which Safari has only from 16.4.
- **Server:** keep the original text, the plan and the assembled text with the job. Check the original for children, and the assembled text for everything.
- **Screen**, following `docs/design/SIMPLE_UI.md`: one field, then the list of shots, then one button with the price. Seconds, camera and the assembled text stay under «Подробнее».
- **The skill `ai-serial`** allows several shots in one clip only after the founder's decision. His message asks for exactly this. The price of it: one bad shot means paying for the whole clip again.

## 11. The corpus

| | Language | What it tests | Shots by hand | Shots by the rules |
|---|---|---|---|---|
| p01 | English | the founder’s own prompt | 2 +1, 11 s | 2 +1, 11 s |
| p02 | English | one action | 1, 5 s | 1, 5 s |
| p03 | English | one action inside, the street outside is mentioned: still one shot | 1, 5 s | 1, 5 s |
| p04 | English | a talk of two people in a café, nothing known about the outside | 4, 15 s | 4, 15 s |
| p05 | English | inside a train, the mountains outside are named | 3 +1, 14 s | 3 +1, 14 s |
| p06 | English | the author has numbered the shots | 4, 15 s | 4, 15 s |
| p07 | English | inside a house, the forest outside is named | 4 +1, 17 s | 4 +1, 17 s |
| p08 | English | eight moments of a chase in the open | 8, 23 s | 8, 29 s |
| p09 | English | messy, not one point or comma | 5, 16 s | 5, 16 s, unsure |
| p10 | English | a list of style words around one action | 1, 5 s | 1, 5 s |
| p11 | English | a club; the author shows the street himself, so nothing is added | 6, 20 s | 6, 20 s |
| p12 | English | brands, a real actor and words on a screen | 3, 10 s | 3, 10 s |
| p13 | Russian | одно действие | 1, 5 s | 1, 5 s |
| p14 | Russian | такси; автор сам начал с улицы, добавлять нечего | 3, 11 s | 3, 12 s |
| p15 | Russian | кухня; что снаружи, не сказано, поэтому ничего не добавлено | 4, 14 s | 4, 13 s |
| p16 | Russian | автор сам разделил: Сцена 1, 2, 3, 4 | 4, 13 s | 4, 14 s |
| p17 | Russian | без единого знака препинания | 4, 15 s | 4, 14 s, unsure |
| p18 | transliterated | транслитом и без знаков | 4, 14 s | 4, 14 s, unsure |
| p19 | Russian | разговор через тире, кабинет ночью, за стеклом город | 5 +1, 19 s | 5 +1, 20 s |
| p20 | Russian | клуб, а на улице снег | 5 +1, 21 s | 5 +1, 21 s |
| p21 | Russian | негативный промпт и список слов о стиле по-русски, башня в грозу | 4 +1, 17 s | 4 +1, 18 s |
| p22 | transliterated | транслит со знаками, два кадра | 2, 6 s | 2, 7 s |
| p23 | Russian | свадьба: семь событий внутри, церковь на холме снаружи | 7 +1, 27 s | 7 +1, 27 s |
| p24 | Russian | мысли, прошлое и отрицания: трудный для правил | 4, 16 s | 2, 7 s, unsure |

`+1` marks the shot added by the studio. In p03, p04, p15, p17 and p22 the studio only offers it.

## 12. Not verified

- Nothing was filmed. Whether HappyWan follows this text must be shown by one paid clip: his prompt, 11 seconds at 480p, $0.28.
- Russian words in a prompt, and Russian speech.
- That the back seat, the 3 seconds and the joins please him.
- How well the rules do on prompts he writes himself.

## Appendix: word lists

Generated from `words.mjs`. `*` stands for any ending. In Russian, verbs are given as stems.

### English

**Verbs by class**

- STATE: argue, talk, chat, discuss, quarrel, sit, stand, lie, wait, hold, wear, lean, rest, sleep, be, kneel, hang
- SEE: see, notice, spot, recognise, recognize, realise, realize, discover, find
- HEAR: hear, listen
- FACE: look, stare, gaze, glance, watch, smile, laugh, cry, weep, frown, blink, breathe, gasp, freeze, read, wake, nod, blush, tremble, think, remember, sigh, exhale, swallow, grin, smirk, pray, sob, squint, yawn
- HAND: take, put, place, pick, grab, open, close, press, pull, push, cut, write, type, hand, give, show, pour, throw, drop, touch, reach, knock, tear, sign, draw, unlock, lock, stop, hit, break, lift, lay, stir, load, aim, point, wipe, pack, unpack, light, play, set, order, drink, eat, sip, smoke, pay, count, sew, fold, wrap, polish, shake, squeeze, stroke, scratch, peel, feed, carry, catch, clean, wash, comb, fix, burn, hammer, swipe, scroll, dial, hang
- BODY: walk, run, jump, climb, fall, slip, hide, step, enter, leave, follow, chase, dance, turn, trot, swim, fly, ride, drive, crawl, fight, hug, kiss, go, come, get, approach, cross, rush, escape, arrive, pass, race, sprint, stagger, back, rise, spin, let, feed, carry, sneak, stumble, land, gallop, skate, crouch, bow, wave, lean, kick, punch, dive, drag, march, limp, duck, roll, skip, vanish, wander, storm, charge
- OBJECT: appear, roll, slide, shatter, crash, explode, burn, fade, move, glow, boil, brake, shine, swing, collapse, float, land, change, speed, skid, drift, rise, approach, wobble, tremble, shake, sway, turn, spin, start, stop
- AMBIENT: flicker
- SOUND: ring, beep, whistle, howl, buzz, bark, roar, crackle, echo, chime, tick
- SPEECH: say, ask, whisper, shout, answer, reply, scream, murmur, tell, yell, mutter, call
- MOOD: fill, feel, seem, become, matter, speak, mean, linger, hang
- WEATHER: rain, snow, fall, pour, blow, drizzle

**Everything else**

- Size of the shot: **detail** extreme close-?up, macro( shot)?, insert( shot)?, detail shot; **close** close-?up, tight shot; **medium** medium( close-?up)?( shot)?, mid shot, waist-up, two-shot; **wide** wide( angle)?( shot)?, establishing shot, full shot, long shot, aerial( shot| view)?, drone shot
- Movement of the camera: **push** push(es|ing)? (in|toward|towards|into), dolly in, zooms? in, moves? closer; **pull** pull(s|ing)? (back|out|away), dolly out, zooms? out; **pan** pans?( left| right)?, panning; **tilt** tilts? (up|down); **follow** camera follows, tracking shot, tracks; **orbit** orbits?, circles, circling, arc shot; **still** static( shot| camera)?, locked(-off)?, fixed camera
- Time: night, night-?time, midnight, dawn, sunrise, morning, noon, midday, afternoon, day, day-?time, dusk, sunset, evening, twilight, winter, summer, autumn, spring, # ?(am|pm)
- Weather: rain, rainy, snow, snowy, snowfall, fog, foggy, mist, storm, stormy, thunder, thunderstorm, blizzard, wind, windy, sunny, overcast, heat, smoke, steam, dust
- Light: light, lights, lighting, neon, lamp, lamps, lamplight, candlelight, moonlight, sunlight, glow, backlit, golden hour, blue hour, shadows, strobe, chiaroscuro, low-key, high-key
- Open places: street, streets, city, town, village, road, highway, bridge, forest, woods, mountains?, hill, cliff, sea, ocean, beach, shore, lake, river, desert, field, park, square, market, alley, roof, rooftop, bus stop, station, cemetery, garden, yard, harbou?r, rails, tokyo, paris, london, dubai, new york, rome
- Something outside is known: rain, rainy, snow, snowy, fog, storm, street, city, road, bridge, forest, woods, mountains?, hill, cliff, sea, ocean, desert, field, village, outside, river, lake
- Containers: **train** subway car, train car, metro, subway train, train, compartment, carriage; **car** car, sedan, taxi, cab, limousine, limo, suv, sports car, van; **bus** bus; **plane** plane, jet, airplane, cockpit; **ship** ship, yacht, boat, submarine; **house** house, cabin, mansion, villa, cottage, castle; **building** airport, factory, penthouse, basement, attic, cellar, palace, temple, mosque, barn, workshop, salon, courtroom, bank, casino, club, hotel, office, tower, skyscraper, church, restaurant, cafe, café, bar, hospital, museum, theat(re|er), library, shop, store, apartment, school, warehouse, garage, kitchen, bedroom, room, corridor, hallway, elevator, lift, hall, studio, lighthouse, prison, gym
- Inside: inside, interior, indoors, in the back seat, on the back seat
- The author begins outside: (exterior|outdoors), outside (the|a) 
- Signs of an inside: seat, dashboard, steering wheel, stairs, bed, desk, altar, counter, curtain, door, table, elevator
- People: both, older one, younger one, other one, woman, man, men, women, girl, boy, guy, lady, gentleman, courier, detective, driver, waiter, waitress, bartender, bouncer, crowd, everyone, people, guests, soldier, doctor, nurse, stranger, bride, groom, chef, cook, musician, pianist, dancer, boxer, thief, killer, policeman, officer, keeper, watchmaker, monk, king, queen, knight, fisherman, singer, teacher, passenger, passengers, neighbou?r, lawyer, assistant, boss, agent, judge, priest, pilot, sailor, captain, scientist, maid, butler, guard, bodyguard, businessman, businesswoman, model, actress, actor, artist, painter, student, patient, sister, sisters, brother, brothers, daughter, son, grandmother, grandfather, friend, friends, figure, rider, hunter, mechanic, farmer, spy, hacker, witch, prince, princess, warrior, mother, father, wife, husband, he, she, they, someone, nobody, couple
- Animals: fox, dog, cat, horse, wolf, bird, birds, raven, crow, bear, deer, lion, tiger, eagle
- Female: woman, girl, lady, she, her, waitress, bride, queen, wife, mother, nurse, actress, dress, gown, skirt
- Male: man, boy, guy, gentleman, he, his, him, groom, king, husband, father, stubble, beard, moustache, policeman
- Female first names: emma, nora, maya, anna, sofia, sophia, maria, kate, lena, mia, olivia, alice, clara, eva, laura, sarah, julia, elena, rose, lily, grace, diana, helen
- Look: hair, eyes?, jaw(line)?, stubble, beard, moustache, skin, freckles, scar, glasses, wearing, dressed, dress, gown, suit, jacket, coat, shirt, sweater, hat, cap, raincoat, uniform, boots, jeans, skirt, scarf, hoodie, year-old, years old, handsome, beautiful, slim, tall, bald, tattoo, curly, blonde, brunette, gloves, robe, armou?r, haircut, bob, blouse, heels, trousers, pants, tie, vest, t-shirt, apron, helmet, mask, earrings, necklace, lips, eyebrows, cheekbones, face, bandage
- Clothes behind "in": blouse, apron, helmet, mask, trousers, vest, tie, dress, gown, suits?, jackets?, coats?, shirts?, sweaters?, hats?, caps?, raincoats?, uniforms?, boots, jeans, skirt, scarf, hoodies?, robes?, gloves, armou?r, glasses, hair, beard, black, white, red
- Style: rich look, cinematic, photo-?realistic, realistic, realism, hyper-?realistic, film (look|grain|still), 35mm, 50mm, 85mm, 100mm, #mm, lens, bokeh, depth of field, pastel, aesthetic, mood, moody, dreamy, gritty, vintage, noir, thriller, drama, romantic, romance, horror, mystery, comedy, documentary, slow motion, handheld, colou?rs?, colou?r grading, desaturated, teal and orange, anamorphic, microexpressions, skin pores, textures?, atmospheric, premium, dark, epic, sci-fi, cyberpunk, 1d{3}s, style, film, movie, grain, tense, scary, story, contrast, suspense, suspenseful, elegant, luxurious, beautiful, volumetric
- Technical words, dropped: 4k, 8k, hd, uhd, high detail, highly detailed, ultra[- ]detailed, masterpiece, best quality, high quality, award[- ]winning, trending on *, unreal engine, octane render, sharp focus
- Format, dropped: vertical( video)?( 9[:x]16)?, 9[:x]16, 16[:x]9, portrait format, (#|ten|five|fifteen) ?(seconds?|sec|s)( long| video)?
- Small things: phone, smartphone, screen, message, ring, key, keys, photo, photograph, letter, envelope, gear, watch, glass, cup, candle, note, coin, knife, gun, necklace, bracelet, button, card, box, cigarette, lighter, pen, book, kettle, flower, rose
- Large things: door, doors, window, curtain, gate, wall, wave, waves, oranges, car, train, bus, taxi, ship, crowd, shadow, beam, tree, trees, lighthouse, fire
- Something written: screen, message, text, sign, note, letter, caption, subtitle, display, headline, reads
- A message arrives: `((?:an?|the|new) (?:\w+ )?(?:message|text message|text|notification|sms)) (?:appears?|pops up|comes in|arrives|lights up)(?: on (?:the|his|her) (?:phone |smartphone )?(?:screen|phone|display))?`
- Manner of a line: quietly, softly, loudly, coldly, angrily, calmly, slowly, nervously, firmly, sadly, bitterly, gently
- Order: then, after that, suddenly, next, finally, a moment later, meanwhile
- Sure signs of a room: bed, desk, sofa, couch, stove, fireplace, chandelier
- Request to the studio: `(?:please )?(?:make|create|generate|i want|i need)(?: me)?(?: an?)?(?: short)?(?: (?:video|clip|scene))(?: (?:of|where|in which|about|with))?`
- Actions of the face: (raise|lift|lower|open|close|roll|drop|shift)(s|es|ing)? (his|her|their) (eyes|gaze|head|eyelids), turns? pale, stops? breathing, does not move, holds? (his|her) breath
- Negation: does not, doesn’t, doesn't, do not, don't, did not, didn't, never, cannot, can't
- Memory and thought: remembers, flashback, years ago, years earlier, thinks about, imagines, dreams of, in the past

### Russian

**Verbs by class**

- STATE: сид, стоит, стоят, стоял, леж, спит, спят, жд[её]т, держ, наход, вис[ия]т, прислони, жив[её]т
- SEE: вид[ияе], увид, замеча, замет, узна[её], узнал, понима, понял, обнаруж, наход[ия]т
- HEAR: слыш, услыш, слуша, прислушив
- FACE: смотр, посмотр, гляд, улыб, плач, сме[её]тся, хмур, морга, дыш, выдыха, вздыха, бледне, замира, замер, кива, просыпа, читае, читаю, читал, дума, вспомина, удивля, пуга, красне, мрачне, шевел, дрож
- HAND: бер[её]т, берут, взял, клад[её], полож, стави, открыва, открыл, закрыва, нажима, реж, пиш, да[её]т, протягива, показыва, налива, вылива, наполн, броса, бросил, включа, выключа, снима, надева, тян, рв[её]т, каса, стуч, доста[её], складыва, переда[её], зажига, зажёг, вытира, листа, кида, поднос, подбира, рису, игра, прижима, корм, чист, меша, разрыва, сжига, прячет
- BODY: ид[её]т, идут, ходит, беж, бег, прыга, пада, упал, заход, вход, выход, подход, отход, уход, уезжа, приезжа, спуска, садится, садятся, вста[её]т, танцу, прячется, оборачива, обернул, повора, отступа, выбега, вбега, подбега, убега, убежа, останавлива, тормоз, обнима, целу, толка, лез, плыв, лет, прибега, возвраща, догоня, преследу, мчит, скач, шага, проход, перебега, вскакива, ед[её]т, едут, подъезжа, подьезжа, подезжа, отъезжа, поднимается, поднимаются, поднима
- OBJECT: появля, загора, гасн, разбива, взрыва, гор[ия]т, кат[ия]тся, распахива, закипа, кип, опуска, качае, отъезжа, вспыхива, освеща, смыва, меня, трескае, рушит, трогае
- AMBIENT: развева, мига, мерца, треп[ея]щ, моргает свет
- SOUND: звон[ия]т, звен, свист, гуд, обрыва, зву[чк], игра[её]т музык, гремит, лает, воет, стиха
- SPEECH: говор, сказа, скаж, спраш, спроси, отвеча, ответил, ш[её]пч, шепта, прошепт, крич, крикн, произнос, бормоч, зов[её]т, шип[ия]т
- WEATHER: ид[её]т (снег|дождь|ливень), ль[её]т, морос, вал[ия]т снег, сыпет
- MOOD: висит напряжение, чувству, кажется, значит, царит

**Everything else**

- Look like verbs and are none: свет, цвет, рассвет, кабинет, портрет, силуэт, букет, пакет, билет, пистолет, браслет, лет, нет, привет, ответ, паркет, предмет, туалет, секрет, скелет, самол[её]т, вертол[её]т, пол[её]т, л[её]д, кредит, гранит, магнит, аппетит, минут, тут, институт, маршрут, салют, уют, приют, парашют, халат, плакат, автомат, солдат, брат, аромат, закат, салат, формат, чат, аппарат, назад, гранат, ребят, пять, десять, опять, взгляд, ряд, сад, яд, парад, фасад, наряд, этот, тот, вот, кот, живот, рот, пот, лот, флот, блокнот, поворот, совет, буфет, макет, жилет, дуэт, сюжет, бюджет, интернет, поэт, атлет, балет, скат, стат, зонт, кнут, плут, скит, вид, щит, кит, бит, ритуал, канат, мат, пират, квадрат, дипломат, адвокат, ремонт, фронт, горизонт
- Size of the shot: **detail** очень крупн*( план*)?, деталь, макро(съ[её]мка)?; **close** крупн*( план*)?, крупно; **medium** средн* план*, по пояс; **wide** общ* план*, с высоты, с дрона, панорама
- Movement of the camera: **push** наезд*, камера (медленно |плавно )?(приближа*|наезжа*); **pull** отъезд* камеры, камера (медленно |плавно )?(отдаля*|отъезжа*); **pan** камера (медленно |плавно )?(панорамиру*|скольз*); **tilt** камера (медленно |плавно )?(поднима*|опуска*); **follow** камера (* )?след*; **orbit** обл[её]т*, камера (* )?(кружит|облета*); **still** камера (стоит|неподвижна|статична), статичн* (кадр|камера)
- Time: ночь*, ночн*, ночи, полноч*, рассвет*, утр*, полдень, день, дн[её]м, вечер*, закат*, сумерк*, зим*, лет(о|ний|няя|нее|ом), осен*, весн*
- Weather: дожд*, ливень, ливн*, снег*, снежн*, туман*, гроз[аыуе], ветер, ветр*, метел*, вьюг*, жар[аы], дым, пар, пыль, шторм*
- Light: свет, света, светом, огни, неон*, ламп[аыуеой]*, фонар*, свеч*, тон[а]?, луч*, сияни*, полумрак, тени, золотой час
- Open places: улиц*, город*, дорог*, мост*, лес*, гор[аыуе]?, горн*, холм*, мор[еяю], пляж*, берег*, озер*, рек[аиуе], пустын*, пол[еяю], парк*, площад*, рын*, переул*, крыш*, остановк*, вокзал*, кладбищ*, двор*, сад[уа]?, деревн*, бишкек*, москв*
- Something outside is known: дожд*, ливень, снег*, туман*, гроз[аыуе], шторм*, на улице, снаружи, за окн*, за стеклом, улиц*, город*, дорог*, мост*, лес(у|а|ом)?, гор[аыуе], горн*, холм*, мор[еяю], берег*, пустын*, деревн*
- Containers: **car** машин*, автомобил*, такси, седан*, лимузин*, джип*; **bus** автобус*, маршрутк*; **train** поезд*, купе, вагон*, электричк*; **plane** самол[её]т*; **ship** подводн* лодк*, яхт*, корабл*, катер*; **house** дом, дома, доме, особняк*, изб*, хижин*, дач*, замк*, замок; **building** аэропорт*, завод*, фабрик*, цех*, подвал*, чердак*, пентхаус*, дворц*, храм*, банк*, казино, суд, салон*, мастерск*, палат*, клуб*, отел*, гостиниц*, офис*, башн*, небоскр[её]б*, церк*, мечет*, ресторан*, кафе, бар, баре, больниц*, музе*, театр*, библиотек*, магазин*, квартир*, подъезд*, кухн*, кабинет*, спальн*, комнат*, коридор*, лифт*, зал, зале, студи*, тюрьм*, гараж*, склад*
- Inside: внутри, в салоне, на заднем сиденье, интерьер
- The author begins outside: (снаружи|на улице|экстерьер), у входа в, возле, перед (домом|зданием|клубом)
- Signs of an inside: сидень*, рул*, лестниц*, кроват*, стол*, алтар*, стойк*, окн[аоу], двер*, плит*
- People: мужчина, женщина, девушка, парень, старик, старуха, незнаком(ец|ка), гости, люди, толпа, водитель, невеста, жених, охранник, официант, официантка, полицейский, врач, повар, муж, жена, дочь, сын, брат, сестра, друг, подруга, мать, отец, бабушка, дедушка, дед, девочка, капитан, матрос, л[её]тчик, пилот, медсестра, пациент, бизнесмен, босс, адвокат, судья, учитель, студентка?, продавец, бармен, таксист, актриса, актёр, модель, танцовщица, боксёр, солдат, музыкант, певица, рыбак, монах, художни(к|ца), кто-то, все, он, она, они, следователь, курьер, сосед, соседка, пассажиры
- Animals: лиса, собака, п[её]с, кошка, кот, лошадь, конь, волк, птица, птицы, медведь
- Female: бабушк*, дочь, сестра, подруга, медсестра, актриса, модель, танцовщица, женщин*, девушк*, она, е[её], невест*, жена, мать, официантка, соседка, певица, художница, старуха, незнакомка, плать*, юбк*
- Male: мужчин*, парень, парня, он, его, жених*, муж, муж[аеу], отец, старик*, бород*, щетин*, водител*
- Male names ending like female ones: никита, илья, саша, женя, миша, дима, лёша, леша, паша, ваня, коля, толя, юра, слава, лёва, гриша, петя, костя
- Look: волос*, глаз[аы]?, скул*, щетин*, бород*, ус[ыа], кож[аи], шрам*, очк*, лиц[оа], плать*, костюм*, куртк*, пальто, плащ*, рубашк*, свитер*, халат*, шляп*, юбк*, пиджак*, джинс*, кепк*, шарф*, форм[аеу], одет*, красив(ый|ая|ые), высок*, худ*, седой, седая, седые, лысый, лет, года?, виск[иа], стрижк*, блузк*, брюк*, галстук*, каблук*, туфл*, серьг*, маск*, фартук*, тулуп*, бинт*, брюнет*, блондин*, перчатк*
- Clothes behind "in": рубашк*, плать*, костюм*, куртк*, пальто, плащ*, шляп*, пиджак*, форм[еуы], маск[еу], ч[её]рном, белом, красном, сером, синем, халат*, кепк*
- Style: кино, кинематографичн*, фотореали*, реали(зм|стичн*), триллер*, драм*, мелодрам*, романтич*, ужас*, хоррор, детектив*, комеди*, нуар*, # ?мм, глубин* резкости, боке, плёнк*, пленк*, зерн*, замедленн*, настроени*, цвета, стил*, атмосфер*, страшн*, грустн*, красиво, мрачн*, тревожн*, как в (старом )?(кино|фильме), ручная камера, дорого, богато, роскошн*
- Technical words, dropped: 4к, 4k, 8к, 8k, высок* детализаци*, высок* качеств*, шедевр, суперкачеств*
- Format, dropped: вертикальн*( видео| формат)?( 9[:x]16)?, 9[:x]16, 9 на 16, 16[:x]9, # ?(секунд*|сек|с)
- Small things: телефон*, смартфон*, экран*, сообщени*, кольц*, ключ*, фотографи*, фото, письм*, писем, конверт*, часы, бокал*, стакан*, чашк*, свеч*, записк*, монет*, нож*, пистолет*, чайник*, коробк*, книг*, цвет(ок|ы), сигарет*, билет*
- Large things: двер*, окн*, штор*, ворот*, волн*, машин*, поезд*, автобус*, такси, толп*, тень, дерев*, молни*, костёр, огонь
- Something written: экран*, сообщени*, надпис*, написан*, вывеск*, записк*, письм*, смс, текст*, имена на песке, приходит
- A message arrives: `((?:на экране (?:телефона )?)?(?:появляется|приходит|высвечивается) (?:\p{L}+ ){0,2}(?:сообщение|смс|уведомление|текст)(?: на (?:экране|телефоне|телефон))?)`
- Manner of a line: тихо, громко, шёпотом, шепотом, холодно, зло, спокойно, нервно, твёрдо, твердо, грустно, нежно, резко
- Order: потом, затем, вдруг, внезапно, после этого, наконец, через секунду, тем временем, и тут
- Sure signs of a room: стол*, кроват*, плит*, печ[иьк]*, диван*, подоконник*, люстр*
- Request to the studio: `(?:сделай|сними|создай|нужно|хочу|сгенерируй)\p{L}*(?: мне)?(?: (?:видео|ролик|клип|сцену))?(?:,? (?:где|как|в котором|про то как|что))?`
- Actions of the face: (поднима|опуска|закрыва|открыва|отвод)* (глаза|взгляд|голову|веки), бледне*, не двигается, не шевелится
- Negation: не
- Memory and thought: вспомина*, лет назад, год назад, в прошлом, дума* о, мечта*, представля*, флешб[еэ]к*, во сне
