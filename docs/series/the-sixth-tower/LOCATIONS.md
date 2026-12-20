# ШЕСТАЯ БАШНЯ / THE SIXTH TOWER: локации

Собрано скриптом `build.mjs` из тех же данных, что и `series.json`; правьте скрипт, а не этот файл.

Тринадцать мастер-локаций на 40 серий. Новых мест не добавляем: меняем свет (ночь, гроза, рассвет, огонь, снег). Для каждой локации делается один мастер-план (plate) без людей по промпту ниже, это референс 3 в каждом кадре этого места. **Зеркал в сезоне нет**, стекло либо с городом в расфокусе, либо матовое, либо запотевшее. Весь текст (вывески, документы, экраны, счётчики) добавляется графикой в монтаже.

Строка стиля серии, добавляется к каждому промпту:

```text
photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

| id | Локация | Серии |
|---|---|---|
| `crown_hall` | Зал на вершине Короны / Crown Hall | Помолвка (1), приёмы (8, 9, 10), помолвка Яна (24, 25), финал (40). |
| `augusta_office` | Кабинет Августы и сейфовая комната / Augusta's office and vault room | 1, 7, 14, 19, 20 (сейф), 23, 31, 37. |
| `sixth_tower_hq` | Штаб Киры в Шестой башне / Kira's headquarters in the Sixth Tower | Опорная база Киры: 2, 5, 11, 16, 17, 22, 23, 27, 33, 35 (пожар), 40. |
| `night_pier` | Ночной причал у залива / The night pier | Место падения: 3, 5, 24, 28, 34, 39. |
| `parking_garage` | Подземная парковка / Underground car park | 2, 12, 22, 33 (возвращение Тео). |
| `orlan_library` | Библиотека особняка Орланов / The Orlan library | 8, 12, 13, 18 (до крыши), 32. |
| `crown_roof` | Крыша-вертолётная площадка Короны / The Crown rooftop helipad | 18, 21, 32 (рассвет), 40. |
| `council_chamber` | Зал Совета Пяти / The Council chamber | 6, 7, 21, 29, 36, 38, 40. |
| `corvin_conservatory` | Оранжерея Корвина над портом / Corvin's conservatory above the harbour | 5, 6, 16, 17, 22, 30, 36. |
| `visiting_room` | Комната свиданий за матовым стеклом / The visiting room | 26, 27, 31, 32 (освобождение Дамира, дверь в рассвет). |
| `kira_car` | Салон чёрного автомобиля / Inside the black car | 2, 3, 9, 15, 22, 35; канал наушника Тео. |
| `memorial_gallery` | Галерея памяти Пяти Башен / The Gallery of Remembrance | 35 (похороны «Ирис»), 37 (прощание с Августой). |
| `velgrad_exteriors` | Вельград: экстерьеры и перебивки / Velgrad exteriors and establishing plates | Перебивки между сценами, все серии. Только T2V без лиц. |

## `crown_hall`: Зал на вершине Короны / Crown Hall

**Где в сезоне:** Помолвка (1), приёмы (8, 9, 10), помолвка Яна (24, 25), финал (40).

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
Inside a vast banquet hall at the top of a glass skyscraper at night, a black polished stone floor, long tables with white tablecloths and tall white candles, a wall of floor-to-ceiling windows showing a glittering night city and a dark bay far below, a cascading crystal chandelier hanging high above, dozens of guests in evening clothes as soft dark out-of-focus shapes, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): warm amber candle and chandelier key light on faces, cold steel-blue city glow from the windows as rim light
- **Затемнение** (`blackout`): only the blue city glow through the windows, faces as silhouettes, one torch beam cutting the dark (25)
- **Рассвет** (`dawn`): pale grey-pink dawn through the windows, candles burned down, long soft shadows (40)

**Реквизит:** long tables, white cloths, tall candles; crystal chandelier; black envelope; champagne flutes (full, then empty); dark velvet ring box.

**Правила кадра:** Окна, а не зеркала: в стекле нет отражений лиц (снимаем под углом, город за стеклом в расфокусе). Гости только тёмными силуэтами.

## `augusta_office`: Кабинет Августы и сейфовая комната / Augusta's office and vault room

**Где в сезоне:** 1, 7, 14, 19, 20 (сейф), 23, 31, 37.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
A tall dark study high in a skyscraper, walls panelled in dark burgundy-stained wood, a massive black desk with a single brass lamp, a deep burgundy leather armchair, a tall window behind the desk with rain running down the glass and a blurred night city, a heavy steel vault door set into the panelling at the side, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): single warm brass desk lamp as key, cold blue window light behind as rim, deep shadows in the corners
- **Гроза** (`storm`): flashes of lightning through the rain-streaked window freezing the room for a frame, then darkness with the lamp (20, 37)
- **Сейф** (`vault`): inside the vault room: one bare overhead light, steel shelves, black document boxes, cold white (20)
- **Рассвет** (`dawn`): pale grey-pink dawn light through the tall window behind the desk, the brass lamp still burning warm, long soft shadows (4)
- **Первый свет до восхода** (`firstlight`): first cold blue light before sunrise through the tall window, the brass desk lamp still burning from the night, deep shadows (15)

**Реквизит:** brass desk lamp; black desk; steel vault door; Crown vault key; Gerard Kron's will; ruby crown brooch.

**Правила кадра:** Дождь только за стеклом. Экран телефона Августы всегда отвёрнут.

## `sixth_tower_hq`: Штаб Киры в Шестой башне / Kira's headquarters in the Sixth Tower

**Где в сезоне:** Опорная база Киры: 2, 5, 11, 16, 17, 22, 23, 27, 33, 35 (пожар), 40.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
An upper floor of a burned-out skyscraper shell at night, blackened concrete columns and soot-streaked walls, half the exterior wall open to the wind with the glittering night city and the bay beyond, a long steel work table with neatly stacked folders and a single work lamp, a clean dark rug under the table, an old leather armchair, thin construction sheeting moving in the wind, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): one warm work lamp on the table, cold blue city glow from the open wall, dust motes in the beam
- **Рассвет** (`dawn`): cold pale dawn through the open wall, the city waking in haze (16, 40)
- **Пожар** (`fire`): orange firelight from outside the frame flickering on soot walls, sparks and smoke drifting across (35, before and after only)
- **Пепел после пожара** (`ash`): cold grey dawn through the open burned wall, thin smoke drifting, grey ash everywhere, a few dying embers (35, after the fire)

**Реквизит:** steel work table; folders (text composited); work lamp; Vale token; coffee in a paper cup (full, then empty).

**Правила кадра:** Огонь только светом и искрами, без распространения пламени в кадре.

## `night_pier`: Ночной причал у залива / The night pier

**Где в сезоне:** Место падения: 3, 5, 24, 28, 34, 39.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
A long old wooden pier stretching into a dark cold bay at night, wet black planks, iron mooring posts and coiled ropes, a single tall lamp post with a cone of light, the glittering skyline of a glass city across the water, low cloud, fine rain falling, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Дождь** (`rain`): one sodium-amber lamp cone, rain streaks backlit, cold blue skyline across the water
- **Гроза** (`storm`): flashes of lightning over the bay, wind driving rain sideways, coats and hair whipping (28, 39)
- **Флешбэк (5 лет назад)** (`flashback`): same pier five years ago: dry planks, festive amber string lights along the rail, light mist (3, 5, 34)
- **Флешбэк после падения** (`flashback_cold`): the same pier five years ago after the fall: wet planks, the festive amber string lights on the rail dimmed and swaying, cold mist, blue night (5)
- **Без дождя** (`clear`): one sodium-amber lamp cone, dry air with no rain, cold blue skyline across the water, a light wind off the bay (34)

**Реквизит:** iron mooring posts; lamp post; coiled rope; Teo's car at the edge (28, before only).

**Правила кадра:** Вода только как поверхность и круги. Падение в воду: «до» (на краю) и «после» (круги, всплывший предмет), T2V без лиц. Никакой схватки в контакте.

## `parking_garage`: Подземная парковка / Underground car park

**Где в сезоне:** 2, 12, 22, 33 (возвращение Тео).

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
A deep underground car park of raw concrete, low ceilings with long rows of cold fluorescent tubes, wet floor reflecting the lights, painted pillars, a long black sedan parked in the foreground, darkness at the far end, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): cold green-white fluorescent overhead light, one tube flickering, pools of darkness between pillars
- **Фары** (`headlights`): a car's headlights from the far end blasting into the lens, silhouettes walking out of the glare (33)

**Реквизит:** black sedan; concrete pillars; Corvin's ledger (33).

**Правила кадра:** Номера машин и надписи на колоннах размыты или пусты; текст только графикой.

## `orlan_library`: Библиотека особняка Орланов / The Orlan library

**Где в сезоне:** 8, 12, 13, 18 (до крыши), 32.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
A two-storey private library in an old stone mansion, dark walnut shelves full of leather-bound books, a rolling ladder, a stone fireplace with a low fire, two deep blue velvet armchairs, a heavy wooden door, tall windows with rain outside, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): warm firelight from the fireplace as key, deep blue shadows, one green-shaded reading lamp
- **День** (`day`): grey rainy daylight through the tall windows, fire low

**Реквизит:** fireplace; blue velvet armchairs; heavy wooden door; crystal tumbler (held full, set down empty).

**Правила кадра:** Огонь в камине спокойный; без зеркал над камином (там картина без лиц).

## `crown_roof`: Крыша-вертолётная площадка Короны / The Crown rooftop helipad

**Где в сезоне:** 18, 21, 32 (рассвет), 40.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
The open rooftop helipad of a glass skyscraper at night, a wide concrete platform with faded markings, low steel railings, warning lights blinking red at the edge, the whole glittering city spread below to the dark bay, strong wind, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): cold blue city glow from below, red blinking warning lights as accents, wind in hair and coats
- **Дождь** (`rain`): heavy rain backlit by the city, everything glistening (18)
- **Рассвет** (`dawn`): warm gold sunrise breaking over the bay, long shadows, mist below (32, 40)
- **Снег** (`snow`): cold white overcast daylight, the first light snow of the season drifting down slowly, the grey city far below (35)

**Реквизит:** steel railing; red warning lights.

**Правила кадра:** Разметка площадки без читаемых букв. Ветер, дождь, рассвет: главный козырь локации.

## `council_chamber`: Зал Совета Пяти / The Council chamber

**Где в сезоне:** 6, 7, 21, 29, 36, 38, 40.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
A tall circular chamber of dark stone at the top of an old tower, a round black polished stone table with six high-backed black chairs, one chair empty and covered in dust, a ring of narrow tall windows showing the night city, a single round skylight above the table, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Заседание** (`session`): cold white top light from the round skylight falling on the table, faces lit from above, members at the edges as dark silhouettes
- **Ночь** (`night`): only the city glow through the narrow windows and low amber sconces
- **Рассвет** (`dawn`): the skylight turning gold at sunrise (40)

**Реквизит:** round black table; six chairs (one empty); Council seal; vote tablets (text composited).

**Правила кадра:** Члены Совета без лиц в фокусе, кроме Мариам Оду и героев. Счётчик голосов только графикой.

## `corvin_conservatory`: Оранжерея Корвина над портом / Corvin's conservatory above the harbour

**Где в сезоне:** 5, 6, 16, 17, 22, 30, 36.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
A tall Victorian-style glass conservatory on the roof of an old harbour office, lush dark tropical plants and white orchids, wrought-iron frame painted black, warm steam hanging in the air, a small round iron table with two chairs, through the fogged glass the cranes and lights of a night harbour, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): warm low lamps among the plants, steam glowing amber, cold blue harbour lights through the fogged glass
- **День** (`day`): soft white diffused daylight through the steam
- **Маяк** (`red`): the harbour beacon sweeping red through the glass every few seconds (30)

**Реквизит:** white orchids; iron table; raven cane; teacups (held full, set down empty); pruning shears (closed, on the table).

**Правила кадра:** Стекло запотевшее: отражений нет. Пар, а не дым.

## `visiting_room`: Комната свиданий за матовым стеклом / The visiting room

**Где в сезоне:** 26, 27, 31, 32 (освобождение Дамира, дверь в рассвет).

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
A narrow bare visiting room in a detention centre, pale grey walls, a steel counter with a thick frosted glass partition down the middle, a round speaking grille in the glass, two plain steel stools, one caged ceiling light, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **День** (`day`): flat cold overhead light, the frosted glass glowing softly, the person on the other side a soft blurred shape until they lean close
- **Рассвет** (`dawn`): the heavy steel door at the end of the room standing open onto a flood of pale gold dawn light, dust in the beam, cold flat overhead light inside (32, release)

**Реквизит:** frosted glass partition; speaking grille; steel stools.

**Правила кадра:** Стекло только матовое (по ту сторону размытый силуэт; лицо в фокусе, только когда герой наклоняется к решётке). Никаких отражений.

## `kira_car`: Салон чёрного автомобиля / Inside the black car

**Где в сезоне:** 2, 3, 9, 15, 22, 35; канал наушника Тео.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
The back seat of a long black luxury car at night, black leather seats, a dark partition behind the driver, rain beading on the side window with blurred neon city lights streaking past outside, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): moving coloured city light sliding across faces through the wet window, otherwise dark
- **Парковка за стеклом** (`garage`): cold green-white fluorescent light from the car park falling through the wet side window, the cabin otherwise dark (2, 3)

**Реквизит:** black leather seats; black envelope; earpiece.

**Правила кадра:** Только крупные и средние планы; водитель со спины или за перегородкой.

## `memorial_gallery`: Галерея памяти Пяти Башен / The Gallery of Remembrance

**Где в сезоне:** 35 (похороны «Ирис»), 37 (прощание с Августой).

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
A long cold memorial gallery of pale grey stone with tall narrow windows, rows of white lilies on low stands, a closed black lacquered coffin on a stone plinth at the end, mourners in black as soft out-of-focus shapes, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **День** (`day`): cold white overcast light through the tall windows, soft and even
- **Вечер** (`evening`): low candles along the walls, warm points in the grey

**Реквизит:** closed black coffin; white lilies; candles.

**Правила кадра:** Толпа без лиц в фокусе. Гроб всегда закрыт.

## `velgrad_exteriors`: Вельград: экстерьеры и перебивки / Velgrad exteriors and establishing plates

**Где в сезоне:** Перебивки между сценами, все серии. Только T2V без лиц.

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

```text
An aerial view of a glittering fictional coastal megacity at night, clusters of glass skyscrapers above a cold dark bay, wet streets glowing with amber and neon, five tall towers rising above the rest and a sixth tower as a blackened burned-out skeleton on the shore, steppe wind driving low cloud across the towers, photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos
```

**Свет по состояниям:**

- **Ночь** (`night`): steel-blue night, amber windows, neon reflected in wet asphalt
- **Гроза** (`storm`): lightning over the bay, rain curtains across the towers
- **Рассвет** (`dawn`): gold dawn haze over the water, towers in silhouette
- **Снег** (`snow`): light snow drifting over the city in the last week of the year (35-40)

**Реквизит:** the Sixth Tower skeleton; the Crown (tallest tower, lit crown-shaped top).

**Правила кадра:** Без людей в фокусе; без вывесок с читаемым текстом.

## Реквизит сезона (макро-референсы)

Каждый сюжетный предмет описывается в каждом промпте одними и теми же словами (колонка «Текст в промпте»). Макро-референс делается по шаблону: `Macro product photograph of <текст>, resting on dark polished stone, single soft warm key light from the left of the picture, shallow depth of field, real material texture, photorealistic, 100mm macro lens, no text.`

| id | Предмет | Текст в промпте | Серии |
|---|---|---|---|
| `envelope` | Чёрный конверт / black envelope | a heavy matte black envelope sealed with dark green wax pressed with a six-rayed star | 1, 6, 40 (двойник) |
| `emerald_ring` | Изумрудное кольцо матери / emerald ring | a square-cut deep green emerald ring on a thin yellow-gold band | весь сезон; у тела в 15, на полу в 25, отнято в 30, возвращено в 39 |
| `vale_token` | Печать Вейлов / Vale token | a round flat token of black pressed felt bound in a silver rim, with a six-rayed silver ornament in the centre | 3, 6, 17, 34, 38, 40 |
| `raven_cane` | Трость с вороном / raven cane | a black lacquered walking cane with a polished silver raven-head handle | весь сезон (ключ-арт сезона) |
| `council_seal` | Печать Совета / Council seal | a heavy round black iron seal stamp with a wooden handle, beside a pad of dark red wax | 4, 6, 21, 29, 38, 40 |
| `lien_seal` | Пломба залога / lien seal | a small lead lien tag on a red cord, wrapped around a dark velvet ring box | 4 |
| `vault_key` | Ключ от сейфа Короны / Crown vault key | a long heavy brass key with a bow shaped like a small crown | 6 (ключ Корвина: сталь), 14, 19, 20 |
| `will` | Завещание Герарда Крона / Gerard Kron's will | a thick folded cream parchment document tied with a burgundy ribbon and sealed with dark red wax | 20, 29, 37, 40 |
| `ledger` | Книга Корвина / Corvin's ledger | a thick black leather ledger with worn copper corners and a dark green ribbon marker | 28, 33, 38, 39 |
| `ruby_brooch` | Рубиновая брошь-корона / ruby crown brooch | a ruby brooch in the shape of a small crown set in silver | Августа весь сезон; Сабине в 37 |
| `photograph` | Старая фотография / old photograph | a creased old printed photograph held face down or at an angle so the image cannot be read | 4, 9 (содержание только графикой) |
| `poison_glass` | Бокал / champagne glass | a tall crystal champagne flute filled with pale gold sparkling wine | 8 (до и после, без разбитого стекла в кадре) |
| `earpiece` | Наушник Тео / earpiece | a small black in-ear earpiece | весь сезон (голос Тео за кадром) |
| `birth_certificate` | Свидетельство о рождении Яна / Yan's birth certificate | a folded cream official certificate paper with a dark red wax stamp in one corner, blank with no readable text | 31, 32 (текст «Отец: Герард Крон» только графикой), 40 |
| `emerald_bracelet` | Помолвочный браслет от Яна / engagement bracelet | a thin black silk cord bracelet with a small square emerald clasp | 24, 25 (на правом запястье Киры, снят за кадром после приёма) |
| `teo_gloves` | Оливковые перчатки Тео / Teo's olive gloves | a pair of olive-green leather gloves | 28 (только эта ночь; одна перчатка на воде) |
| `orlan_ring` | Кольцо Орланов / Orlan ring | a heavy yellow-gold ring set with a small dark-blue sapphire, in a dark velvet ring box | 40 (предложение Дамира на крыше) |
| `raven_figurine` | Серебряный ворон / silver raven figurine | a small polished silver raven figurine with folded wings, the size of a palm | 35 (на крышке гроба), 38 |
