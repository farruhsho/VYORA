# THE SIXTH TOWER / ШЕСТАЯ БАШНЯ

A new original DASTOVIA vertical series: 40 episodes, one season, 9:16, in Russian (the master text) and English (a full adaptation, voiced and lip-synced in both). Rated 16+. All content is AI-generated and labelled as such on the platform. Working title: availability of "The Sixth Tower / Шестая башня" and of the names Velgrad, Kira Vale and Augusta Kron has not been checked yet (section 13).

Written 2026-12-20 for the founder's request: "a new film, an ultra-detailed script for 40 episodes, in English and Russian, heroes who are beautiful, with model faces, attractive and formidable, both men and women". Built on the winning pitch 1 (`docs/series/_new/pitches/pitch-1.md`), the writers' brief (`docs/series/_new/WRITERS_BRIEF.md`) and the notes of three judges (section 11). The Russian `README.md` is the master; this file says the same thing in English.

Bible files:

| File | What |
|---|---|
| `README.md` | logline, world, tone, style, the 40-episode structure, monetization, production (Russian master) |
| `README.en.md` | this file, the same in English |
| `CHARACTER_BIBLE.md` | 7 principals and 6 guests: personality, arc, identity lock, portrait prompts, voice, what the camera never shows |
| `LOCATIONS.md` | 13 master locations with prompts, light states and props; the season's props |
| `series.json` | the machine-readable bible: cast with blocks (`cast[].block`, read by `lint_shots.py`), locations, props, 40 episodes with access flags |
| `build.mjs` | builds `series.json` and `LOCATIONS.md`; blocks are edited only there |
| `check_bible.mjs` | checks that the character bible quotes every block word for word, ages, free episodes and paywall peaks |

## 1. Logline

Five years ago Kira Vale was pushed off a pier on the night of her engagement, framed for her father's murder, betrayed by her fiance and her best friend, and her house was erased from the Council of Five Towers. Now she returns to glittering Velgrad under a false name with borrowed money, to buy up everyone who buried her, piece by piece. Then she learns that both men are lying about that night: the one who saved her and the one who betrayed her.

**One line for the cover:** They buried her. She bought their city.

## 2. The premiere: the first 90 seconds

The hall at the top of the Crown, the tower of House Kron. The engagement of Damir Orlan and Sabina Kron: candles, a hundred dark silhouettes of guests, the whole night city behind the glass. **Second one:** a black envelope with a green wax seal slaps onto the white tablecloth in front of Sabina, and a voice from the dark says: "The party's over." A woman in a black coat with an emerald ring steps out of the dark: "Iris Arden", an investor nobody has heard of. She has bought the debt the Krons pledged this floor against: "This hall is mine now." The guests step back, Sabina goes pale, Damir slowly looks up and knows those eyes. Iris leans in to him: "You promised me this dance. Five years ago." Last shot: Augusta Kron, without raising her voice, to her head of security: "She's dead. So kill her again." Hard cut to black on the last syllable.

## 3. The world

**Velgrad** is a fictional megacity on a cold bay: glass, wet asphalt, neon in puddles, the lights of a hundred floors, and a steppe wind that comes in from the land and drives low clouds over the towers. The city is cosmopolitan and Eurasian in feel: names of many origins, festive lights on the pier railings, old families with seals of pressed felt bound in silver. No real country, city, culture or organisation is named or depicted.

**The Five Towers.** Five houses rule the city. Each has its own skyscraper and a chair at the round black table of the Council. The Council's decisions are law: who builds, who gets credit, who gets erased. There used to be six chairs. **The Sixth Tower**, the tower of House Vale, burned on the night its head, Aris Vale, died, and it has stood over the bay ever since as a charred skeleton. Its chair is empty and gathering dust.

**The Crown** means two things: the tallest tower in the city (House Kron) and the presiding chair of the Council, which the Krons have held for thirty years. The Council elects the holder of the Crown on the last night of the year. By the charter, the founder of the Crown tower has a personal "founder's vote" that breaks a tie; after Gerard Kron's death, his will passes that vote to his heir.

**The rules of the world** (every citizen knows them, and every deal rests on them):

1. Power is debt: whoever holds your debt holds you.
2. The Council votes openly, in front of everyone, by a raised hand.
3. A certified will of a head of house is stronger than blood.
4. The Council may strip a house that has lost face of its chair.
5. An empty chair is bought back with a "blood debt" (a sum equal to the fortune of the richest house) before the Winter Vote.
6. No one in Velgrad dies twice.

The sixth rule is a saying, and the series turns it inside out: Kira "dies" twice (on the night of the fall and in episode 35) and comes back both times. Her line in episode 38: "No one dies twice. Except me."

## 4. The engine of the series

**Every episode is one deal or one blow.** Kira takes something concrete from an enemy: a floor, a debt, a vote in the Council, a witness, a secret. The enemy strikes back, and it costs her something personal. The stake of every episode is shown with one object: an envelope, a key, a ring, the Council seal, the raven cane, the will, the ledger. In every episode power changes hands.

**Three threads pull the viewer through the season:**

1. **Revenge and truth:** who killed Aris Vale? The suspect changes every 3-5 episodes: Augusta (1-9), old Timur Orlan (11-13), Damir (10-13, 25), Yan (24), Kira herself (her missing ten minutes), and only in episode 30 the truth: Corvin Dell.
2. **Romance and choice.** Damir is her first love and the traitor who lied for his father. Yan is the Krons' cold fixer, who pulled her out of the water and is the only one who has always told her the truth, but he is bound by a clause of the will: he inherits the Crown only if he is married by the last night of the year. Every time he saves her, the question is: love or calculation? The finale answers it: he gives her his vote and loses the clause. Both are beautiful and dangerous, both want her, and she needs both as weapons.
3. **The Crown and the hidden heir.** From the middle of the season, revenge turns into a war for the presiding chair. Gerard Kron's will names as heir not Augusta but his illegitimate son, Yan.

**The ticking clock.** The viewer always sees a deadline: "Winter Vote: 20 days" (5-20), then "Last night of the year: 20 days" (20-40). Debt and vote counters run as edit graphics (section 7).

**The power fantasy.** The heroine everyone humiliated walks into a room, and the room goes quiet. She doesn't shout; she lays a document on the table. Every episode has a status slap, and a reaction ladder (3-5 faces, each with one physical change) shows the enemy has lost. The male power fantasy feeds the female audience too: once an act Damir or Yan puts an insolent man in his place with one look (4, 7, 21, 32), and both of them bow only to her.

**The price.** Every win costs Kira something, and from episode 21 to 30 she loses almost everything: money, a friend, her fiance, her chair, her ring and her name. That is why the final victory is earned.

## 5. Themes

- **The price of revenge.** To defeat monsters, Kira becomes their reflection and has to decide where to stop. The answer comes in episode 39: she does not kill Corvin or drown him; she does to him what was done to her, only honestly: she takes his name, his debts and his chair. "You'll live. As no one."
- **Debt and freedom.** In a city where everything is for sale, the only thing you can't buy is the truth about yourself.
- **Love as risk.** To trust is to hand your enemy a knife.
- **The family you choose is stronger than the family you're born to.** Teo, Sabina and Yan in the finale. Augusta, who chose the dynasty all her life, chooses her daughter once, at the end.
- **Equality, not rescue.** The last line of the romance: "Stand. Beside me, not below."

## 6. Tone

Cold gloss outside, fire inside. Lines are short and cutting, 2-6 words, never more than 9. The heroes don't raise their voices: the quieter, the more frightening. Only Sabina shouts (sometimes Augusta), at most once an episode and only from behind or off screen. Every episode has one dry joke before the turn, most often Teo's ("The coffee's still paid for", "Drowning isn't my style"). No swearing. The word "Impossible!" is said once in the season (episode 36, Corvin).

Romance lives in the look, the breath, a palm on a jaw, foreheads touching and the cut. A kiss is always behind a cut or in silhouette against the city lights. Violence is shown only as "before" and "after": sound, light, reaction.

## 7. Visual style

**What it is:** photoreal live-action cinema, as if shot on a large-format cinema camera. No flat illustration, no "render", no glossy advertising skin.

**The series style line** (appended to every frame prompt, word for word):

```text
photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Lenses.** The base look is a 40 mm anamorphic (slightly oval bokeh of city lights, a soft fall-off of focus to the edges). Close-ups: 85 mm, focus on the eyes, the background a bokeh of lights. Inserts of objects: 100 mm macro. Wide shots: 24-28 mm, only for geography and action, never for emotion. Camera: one move per clip (static, slow push-in, slow pull-out, handheld, pan, tilt).

**Light.** Motivated only: candles and a chandelier, a desk lamp, city lights behind glass, neon in puddles, headlights, a fireplace, lightning, the red sweep of the harbour beacon, dawn over the bay. The key is warm amber; fill and backlight are cold steel-blue. Light is the main dramatic tool: it goes out on the gunshot (25), flashes as lightning on a confession (20, 37), floods gold on the victory (40).

**City palette:** steel-blue night, amber windows, wet glass, neon in puddles, white tablecloths, black stone.

**A colour for each hero.** Everyone has a colour nobody else wears, and it reads at thumbnail size:

| Hero | Colour | Silhouette and hair |
|---|---|---|
| Kira Vale | emerald (+ black and white) | sharp black bob, wide coat shoulders |
| Damir Orlan | midnight blue (+ steel) | wide three-piece shoulders, black hair combed back |
| Yan Severin | graphite and copper | long double-breasted coat, red low knot, gloves |
| Augusta Kron | burgundy (+ ruby) | high-necked sheath dress, low silver chignon |
| Sabina Kron | champagne gold | slip dress and blazer, long platinum waves |
| Teo Varga | olive khaki | a huge frame, shaved head, leather jacket |
| Corvin Dell | camel and ivory | long coat, raven cane, silver hair combed back |

**Grade.** Cold shadows (steel, teal), warm skin and practicals (amber), blacks that never crush to zero, soft film grain, a light halation on bright lights. Flashbacks to the night of the fall are a touch warmer and softer, with festive lights on the railings and a light mist, and the faces stay the same. Act III is colder and darker; act IV brings back the warm gold of dawn.

**Edit graphics (both language versions):** counters "KRON · DEBT BOUGHT 27% / КРОНЫ · ДОЛГ ВЫКУПЛЕН 27%", "COUNCIL · FOR KIRA 4/6 / СОВЕТ · ЗА КИРУ 4/6", "WINTER VOTE · 20 DAYS / ДО ЗИМНЕГО ГОЛОСОВАНИЯ · 20 ДНЕЙ", name cards at first appearance, document text, screens. The generator never draws text.

**Season key art:** the silver raven's head of the cane in macro, the burning Sixth Tower in bokeh behind it; the second cover: the emerald ring on black stone.

## 8. Season structure: 40 episodes in 4 acts

The default episode is 70-75 s (15 scenes of about 5 s, 2 clips per scene). Episodes 1, 10, 20, 30 and 40 run up to 90 s. No episode is shorter than 55 s. Every episode ends on a cliffhanger: answering one question opens a worse one.

| Act | Episodes | Promise of the act | End point |
|---|---|---|---|
| I. The Return | 1-10, free | The dead bride takes the hall, the debts and the votes from her enemies. The price: they want her dead again. | 10: Kira unmasks herself, Damir gives her a false alibi |
| II. The Deals | 11-20 | Every alliance is a deal, every truth a weapon. Love catches fire, and with it the war for the Crown. | 20: the will and Yan's proposal |
| III. The Fall | 21-30 | She loses her money, her friend, her fiance, her chair, her ring and her name. The mentor turns out to be the killer. | 25: a gunshot in the dark; 30: "I bought you" |
| IV. The Crown | 31-40 | Enemies become allies, the dead come back, Kira takes the city without becoming a monster. | 40: the Crown, the Sixth Tower given back to the city, a door to season 2 |

**Reversal rhythm** (power changes hands sharply): 5, 10, 13, 15, 20, 25, 30, 33, 35, 38, 40. Gaps of 2-5 episodes.

### Act I. The Return (1-10, free)

1. **The Dead Don't Dance** (90 s). Iris Arden buys the hall of the Kron-Orlan engagement, and Damir recognises her: "You promised me this dance. Five years ago." *Ending: Augusta: "She's dead. So kill her again."*
2. **The Orlan Debt.** Underground car park: Rem Kass's men close in on Iris, and Teo stops them with one look. Iris holds every Orlan debt and demands the wedding be called off. Damir: "I marry tomorrow." *Ending: Yan is already sitting in the back of her car: "Hello, Kira Vale."*
3. **The Man in Graphite.** The pier in the rain, the very spot. Only three living people know her real name. Yan offers the truth for a floor of the Crown. The first flash of memory. *Ending: "And I know who pushed you."*
4. **The Wedding Moved Up.** Augusta secretly moves the ceremony to dawn; a lien seal on the ring box wrecks it. Sabina screams, and Damir silences a mocking guest with a look. *Ending: Sabina finds an old photograph of herself and Kira at twenty-five.*
5. **Who Pulled You Out** (extra hook). Corvin: "I saved you", and the deadline: twenty days to the Winter Vote. *Ending: Yan: "I pulled you out. Corvin bought you."*
6. **The Sixth Chair.** Kira claims the blood debt, and the Council laughs: the sum is the whole Crown. *Ending: Corvin lays a key on the table: "The money exists."*
7. **The Vote.** Damir votes for Iris against his own fiancee, and Yan's look kills a councillor's joke. The claim is accepted. *Ending: Augusta to Yan: "Find out what she forgot that night."*
8. **The Bottomless Glass.** The first closeness: the library, the fire, foreheads almost touching, cut. Then a reception: Teo knocks a glass out of Kira's hand, a glass Sabina brought her. *Ending: Sabina: "I carried it. Mother gave it to me."*
9. **The Photograph.** In front of everyone Sabina names Iris as Kira Vale, her father's killer. *Ending: Rem Kass in the corridor with the police: "Ms Vale, you are under arrest."*
10. **I Am Kira Vale** (90 s, **peak and paywall**). Kira sheds the false name herself; Augusta produces the warrant; Damir, in front of everyone: "That night she was with me." The wedding collapses. *Ending, whispered in the car: "You weren't there. Where were you?"*

### Act II. The Deals (11-20)

11. **The Alibi.** Kira is free thanks to Damir's lie. Yan: "Ask where his father was." Harbour Row belongs to Corvin. *Ending: Timur Orlan's car at the pier at 23:40.*
12. **Orlan's Father.** Three questions to the old man, three objects; a full glass becomes an empty one. *Ending: Damir locks the door behind Kira.*
13. **A Lie for a Father** (reversal). Damir confesses to perjury: "I chose him. Now I choose you." An almost-kiss, cut. *Ending: Timur: "Aris Vale asked me for money that night. I wasn't the only one."*
14. **The Copper Glove.** An alliance with Yan against Augusta; the notary Felix Grau keeps a document Augusta fears. *Ending: on Yan's palm, the key to the Crown vault.*
15. **The Ring** (extra hook, reversal). The notary is dead, Kira's emerald ring beside him, and her hand is bare. Her claim is suspended. *Ending: Teo: "I saw who took it off you."*
16. **The Ash Auction.** Rem Kass took the ring. The ruins of the Sixth Tower go to auction; Teo bids all his savings on the harbour plot and loses to a sealed bid. *Ending: Corvin gives Kira the deed: "A gift. For now."*
17. **The Mentor.** Cold in Corvin's eyes. Teo hands over his report: for five years Corvin paid him to spy, and for five years Teo wrote lies. He is a co-owner of the tower, not a servant. *Ending: "Your father gave me a share. Not a wage."*
18. **Rain over the Crown.** The rooftop, a downpour. Damir gives the ring back, foreheads together, the kiss behind the cut, dawn. Sabina watches from below. *Ending: Augusta: "From this moment you are not my daughter."*
19. **Sabina Without a Mother.** Augusta strips her daughter of her name in the house's affairs and of her father's earrings. Sabina comes to Kira in a borrowed coat. *Ending: a card with the vault code: "The vault opens once."*
20. **The Will** (90 s, **peak and paywall, midpoint**). A thunderstorm, the Crown vault. Gerard Kron's heir is Yan, if he marries by the last night of the year. Yan on one knee: "Marry me, and we take the city." *Ending: Damir in the doorway. He heard every word.* From here the story is no longer only about revenge; it is a war for the Crown.

### Act III. The Fall (21-30)

21. **Yes.** The Winter Vote: Kira says "yes" to Yan, and his founder's vote gives her back the Vale chair. Damir walks out. *Ending: "The chair is yours. Until the blood debt is paid in full."*
22. **The Freeze.** The Council freezes her accounts, Corvin's money vanishes, people leave. Teo: "The coffee's still paid for." *Ending: Corvin: "I froze nothing. So someone is stronger than both of us."*
23. **Sabina Chooses.** The exiled Sabina stays; the first spark between her and Teo. A confession: she sent the message that brought Kira to the pier. *Ending: Augusta calls Corvin: "She's starting to remember."*
24. **The Severin Engagement.** Yan confesses: Augusta ordered him to drown Kira; he pulled her out and handed her to Corvin for money. The slap, before and after. *Ending: "The engagement stands. Love doesn't."*
25. **Her Ring** (**peak and paywall, "come back tomorrow"**). The lights go out, a hand tears off the ring, a gunshot. Timur Orlan on the floor, Kira's ring beside him, Damir led away. *Ending: "It wasn't you. Was it?"*
26. **The Cell.** Frosted glass, minute by minute: they were both set up. *Ending: "Find whoever profits from both of us falling."*
27. **The Pawn Stands.** Sabina smuggles the security recording out of the Crown (the screen faces away). *Ending: "He has a cane. With a raven."*
28. **The Pier.** Teo goes after Corvin's ledger; a thunderstorm, a voice in the earpiece, a shot off screen. *Ending: Teo's car under the water, rings spreading and an olive glove. No body.*
29. **The Empty Chair.** Corvin has bought the votes; Yan votes against Kira for his rights as heir. *Ending: "Forgive me. The Crown doesn't wait."*
30. **I Bought You** (90 s, **peak and paywall, lowest point**). Corvin takes the tower, the debts, the name and the ring, and confesses that he pushed Aris Vale. *Ending: "I didn't save you, Kira. I bought you."*

### Act IV. The Crown (31-40)

31. **Enemies' Pact.** Kira and Augusta: "I wanted to drown you. Him I want to bury." *Ending: Yan's birth record: "Time the boy chose his father."*
32. **The Confession.** Yan's testimony frees Damir; dawn at the gates, foreheads for a second. *Ending: a bass voice in the silent earpiece: "Don't turn around."*
33. **Teo Lives** (reversal). Teo walks out of the headlights with Corvin's ledger. *Ending: "Drowning isn't my style."*
34. **The Shadow Remembers.** The missing ten minutes: Kira was holding her father, behind him was the raven cane, and in the water below was Yan. *Ending: "I was holding him. He was holding the cane."*
35. **The Second Death** (extra hook, reversal). Kira stages her death in a fire in the Sixth Tower; a closed coffin, Corvin smiles. *Ending: Kira watches the funeral from a neighbouring roof as snow falls.*
36. **The Raven's Council.** Corvin claims the Vale chair and the Crown; Augusta stands beside her daughter and shields her from Rem Kass's bullet (before and after). *Ending: "Don't scream. Krons don't scream."*
37. **The Queen Pays.** The dying Augusta confesses to the Council that she hid the will and pins her brooch on Sabina. *Ending: Sabina: "The Krons vote against the raven."*
38. **The Vote of the Dead** (reversal). Corvin sits in the Vale chair, and Kira walks in: "No one dies twice. Except me." The ledger, the testimony, Sabina's raised hand. *Ending: "Then we'll meet by the water."*
39. **The Raven at the Pier.** Storm: the cane raised, cut, Corvin on his knees. Kira takes his name, his debts and his chair: "You'll live. As no one." The ring is back. *Ending: Yan: "My vote is yours."*
40. **The Sixth Tower** (90 s, **finale and peak**). Yan releases Kira and gives her the founder's vote: Kira is elected to the Crown chair, the Sixth Tower goes back to the city, Harbour Row to Teo. For the first time this season Kira stands on the right of the frame. Dawn on the roof, Damir on one knee: "Stand. Beside me, not below." *The door to season 2: a black envelope, a twin of the emerald ring and a note in the handwriting of her mother, believed dead for twenty years: "You took their city. Now take back mine."*

## 9. Free and locked episodes

| What | Episodes | Why |
|---|---|---|
| Free | 1-10 | BR-101 / D-026: min(10, floor(60 % of 40)) = 10 |
| Locked | 11-40 | one verified completed rewarded ad unlocks one episode, or coins, or a plan; by default 15 rewarded unlocks per user per day (owner-configurable) |
| Peaks and paywall (`paywallPeak`) | 10, 20, 25, 30, 40 | the strongest cliffhangers of the season |
| Extra hooks (`extraHook`) | 5, 15, 35 | 5: the first drop-off; 15: "is it worth another ad?"; 35: before the final stretch |
| End of the day-one binge | 25 | 10 free + 15 ad-unlocked on the first day; the episode ends on the question viewers come back for tomorrow |

**Cliffhangers at the peaks:**

- **10:** "You weren't there. Where were you?" The alibi that saved Kira is a lie, and only she knows it. The viewer unlocks episode 11 to find out who Damir is covering for.
- **20:** Yan's proposal with Damir in the doorway. The love triangle and the war for the Crown in one shot.
- **25:** a gunshot in the dark, Kira's ring by the body, Damir led away: "It wasn't you. Was it?" The viewer doesn't know the answer and can't finish today.
- **30:** "I didn't save you, Kira. I bought you." Her only ally is her father's killer.
- **40:** victory, equality, and a note from a mother believed dead.

Nothing in the story assumes more than one ad per episode.

## 10. Rating 16+ and originality

- Every character is a fictional adult aged 30-66, with the age stated in every block. Romantic lines only between characters aged 30-36. Flashbacks to the night of the fall (five years ago) show the characters at 25 or older and use the same faces, never made younger.
- Violence only as "before" and "after": the slap (24), the glass (8), gunshots (25, 28, 36), a car in the water (28), a fire (35), the storm (39). No blood beyond a thin line at the lip or on a cuff. No torture, nudity, sexual content, swearing, drugs or school settings.
- Velgrad, the Five Towers, the Crown, the "blood debt", the Council charter and every name are invented. No real brands, cities, countries, organisations or people; no character is described as "looking like" anyone. The tropes (the "dead" bride returning, the hidden heir, the villainous mentor) are common; their expression is our own. The beats of the cloned market script are not repeated.

## 11. What we took from the judges

| Note | What was done |
|---|---|
| A 32-year-old heroine is a little old for the core audience | Kira 30, Sabina 30, Damir and Yan 33; "five years ago" instead of seven, so everyone is at least 25 in the flashbacks |
| The romance is too cool before the paywall | the first closeness (foreheads, cut) in episode 8; the kiss behind the cut in 18 |
| No ticking clock | the "Winter Vote" deadline (5-20), then "the last night of the year" (20-40); the will's clause ties Yan's fate to Kira |
| Her real name comes in episode 3, not earlier | Yan says her real name at the end of episode 2 |
| A "shadow banker pulling the strings" is close to an antisemitic stereotype | the character was rewritten: Corvin Dell, a former Council chairman removed by Aris Vale's vote, owner of the harbour fleet; his motive is power and humiliation, not "money" |
| Teo is the only dark-skinned lead and a "loyal servant" | Teo co-owns the tower under a contract with Aris, with his own goal (buy back Harbour Row, his mother's home), his own secret, his own stake at the auction, a romantic spark with Sabina and a reward in the finale; Mariam Odu, the Council speaker, is a second strong dark-skinned figure |
| A car in the water twice | water only in 28; the staged death in 35 is a fire and a closed coffin |
| The villainess needs a redemptive sacrifice | Augusta shields her daughter from a bullet (36) and confesses before she dies (37) |
| A visible progress counter | debt, vote and day counters as graphics in both versions |
| Off-screen channels for exposition | Teo's earpiece, a voice behind a door, a phone seen from behind: less lip sync |
| A screen-side swap as a sign of victory | in episode 40 Kira stands on the right for the first time |
| Mercy as the last act of power | Kira doesn't kill Corvin; she takes his name, debts and chair; "Beside me, not below" in the romantic finale |
| Eurasian texture without a real culture | mixed names, a steppe wind over the bay, the Vale seal of felt in silver |
| A recurring symbol for marketing | the cane with the silver raven's head and the emerald ring |

## 12. Production on free local models

**Stack:** FLUX.2 klein 4B (`local-oss.flux2@klein-4b-fp8`) for portraits, master plates and keyframes; Wan 2.2 I2V 14B/5B for 2-5 s clips (a render of 73 frames, 81 for a long line, 97 only for a talking close-up); Qwen3-TTS 1.7B VoiceDesign for voices, one voice per character for both languages; LatentSync 1.5 for lip sync (InfiniteTalk as a candidate). Nothing is generated, downloaded or paid for until the founder approves the bible and the first episodes.

**Why this can be shot:** it is a chamber drama of close-ups. The heroes' power lies in stillness, the look and the quiet line, which is exactly what FLUX + Wan do well: one person in frame, one small change (a look up, a jaw, a breath, a head turn, a closing fist). The stakes are objects, not action. Thirteen places, and the light changes rather than the place.

**Rules that hold the whole season:**

1. A character's block (`cast[].block` in `series.json`) goes into every keyframe word for word. A costume change is a new named look (`kira_council`, `damir_detained`), each with its own full block.
2. Face marks are given by the sides of the PICTURE; worn items by the person's own side. A frame is never mirrored.
3. Screen sides are locked: Kira is on the left looking right; Augusta, Corvin, and Damir and Yan in conflict, are on the right looking left. One swap: episode 40.
4. Clips of 2-3 s, a new keyframe for every clip. At most three characters in frame; crowds are dark soft silhouettes.
5. Speaking characters are clean-shaven. A line on screen is at most 9 words, ideally 2-6; the lips are closed in the first frame of every talking keyframe; loud lines are played from behind or off screen.
6. The English line stays within ±20 % of the Russian syllable count and fits the same clip.
7. No fights in contact, pouring liquids, breaking glass, tear streaks (wet eyes only), mirrors, readable text, open hands doing finger work, kisses in frame, or eating and drinking in progress. Every such beat has a before/after and a fallback in the shot list.
8. Before shooting an episode: `python -I production/skills/tools/lint_shots.py eNN/shots.json --series docs/series/the-sixth-tower/series.json`.

**The main risks and their fixes:**

| Risk | Fix |
|---|---|
| A gunshot in a dark hall (25) | the lights go out, silhouettes against the windows, the shot as sound on black, the lights come back on and the body is already on the floor; Timur's face turned away |
| A car in the water (28) | "before": the car at the edge of the pier (T2V, no faces); "after": rings on the water and a glove; no faces |
| The fire (35) | fire only as light and sparks in the windows, then smoke and ash; no spreading flames in frame |
| The funeral (35) | a close-up of Corvin, an insert of lilies and the closed coffin, a faceless crowd |
| The security recording (27) | the screen faces away, blue light on Sabina's face, the silhouette with the cane only as graphics or not shown |
| The storm on the pier (39) | only close-ups and backs, wind and rain, the blow covered by a cut |
| The rings at the ceremony (4) | the sealed box lies on the table, hands palm down, no finger work |
| Augusta's death (37) | close-ups, the daughter's hand closing on her mother's palm, cut; no blood |

## 13. Open questions for the founder

1. Approve the title "The Sixth Tower / Шестая башня" after an availability check (the title, Velgrad, Kira Vale, Augusta Kron); fallbacks: "Crown of Velgrad / Корона Вельграда", "Blood Debt / Долг крови".
2. Approve the cast from the first casting portraits (8 options per hero) before any shooting.
3. Approve the first episodes (script and shot list for 1-3) before any GPU work starts.
