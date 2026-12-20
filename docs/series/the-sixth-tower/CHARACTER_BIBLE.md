# ШЕСТАЯ БАШНЯ / THE SIXTH TOWER: библия персонажей

Написано 2026-12-20 по запросу основателя: герои «красивые, с модельными лицами, привлекательные и грозные, мужчины и женщины». Здесь каждый главный и второстепенный герой сезона: кто он, чего хочет, что скрывает, как меняется за 40 серий, с кем связан, точный паспорт идентичности (дословный текст для каждого промпта), промпты референсных портретов на английском, голос для синтеза на русском и английском и то, чего камера с этим героем не показывает никогда.

**Источник правды для паспортов:** `build.mjs` → `series.json` (`cast[].block`). Тексты паспортов ниже вставлены из `series.json` скриптом и совпадают с ним слово в слово; `check_bible.mjs` проверяет это при каждом запуске. Паспорт правится только в `build.mjs`, затем пересобирается `series.json` и обновляется этот файл. Портреты ещё не сгенерированы: ни одного GPU-задания не запускалось, кастинг начнётся после утверждения библии основателем.

## 1. Каст одним взглядом и проверка возраста

Все персонажи вымышленные взрослые. Возраст указан в каждом паспорте. Романтические и чувственные линии только между героями 30-36 лет. Флешбэк ночи падения — пять лет назад: Кире и Сабине тогда 25, Дамиру и Яну 28, Тео 31. Флешбэки снимаются **теми же лицами без омоложения**; моложе 25 в кадре не выглядит никто и никогда.

| id | Имя (RU / EN) | Возраст | Роль | Цвет | Силуэт и волосы | Сторона кадра | Романтическая линия |
|---|---|---|---|---|---|---|---|
| `kira` | Кира Вейл / Kira Vale (под именем Ирис Арден / Iris Arden) | 30 | героиня | изумруд | чёрное острое каре по линию челюсти, пальто с широкими плечами | слева, смотрит вправо (в серии 40 впервые справа) | Дамир, Ян |
| `damir` | Дамир Орлан / Damir Orlan | 33 | бывший жених, глава дома Орлан | полночный синий | широкие плечи тройки, чёрный зачёс назад | справа в конфликте, рядом с Кирой в союзе | Кира |
| `yan` | Ян Северин / Yan Severin | 33 | «решала» Кронов, скрытый наследник | графит и медь | длинное двубортное пальто, рыжий низкий узел, перчатки | справа, смотрит влево | Кира (помолвка по расчёту) |
| `augusta` | Августа Крон / Augusta Kron | 55 | матриарх, главная антагонистка актов I-III | бордо и рубин | футляр с высоким воротом, серебряный низкий пучок | справа, смотрит влево | нет |
| `sabina` | Сабина Крон / Sabina Kron | 30 | бывшая лучшая подруга, невеста Дамира | шампань-золото | слип и блейзер, длинные платиновые волны | справа до 23, затем рядом с Кирой | искра с Тео (взгляды, без поцелуя) |
| `teo` | Тео Варга / Teo Varga | 36 | совладелец Шестой башни, глава охраны Киры | оливковый хаки | огромная фигура, бритая голова, кожаная куртка | рядом с Кирой, за её правым плечом | искра с Сабиной |
| `corvin` | Корвин Делл / Corvin Dell | 61 | наставник-«спаситель», главный злодей | верблюжий и слоновая кость | длинное верблюжье пальто, трость с вороном, серебряный зачёс | справа, смотрит влево | нет |
| `timur` | Тимур Орлан / Timur Orlan | 66 | отец Дамира | тёмно-синий и белое | грузный, белая короткая борода | справа | нет |
| `mariam` | Мариам Оду / Mariam Odu | 59 | председатель заседаний Совета | чёрное и серебро | мантия Совета, седой короткий ёжик | центр стола | нет |
| `rem` | Рем Касс / Rem Kass | 42 | начальник охраны Кронов, человек Корвина | чёрное | плотный, бычья шея, пепельный ёжик | справа или в глубине | нет |
| `felix` | Феликс Грау / Felix Grau | 58 | нотариус Кронов | серое | худой, лысый | только голос и тело | нет |
| `aris` | Арис Вейл / Aris Vale | 58 | отец Киры, погиб пять лет назад | уголь и серебро | только спина, руки, силуэт | — | нет |
| `elina` | Элина Вейл / Elina Vale | 52 | мать Киры, дверь во второй сезон | чёрное и изумруд | только рука в перчатке | — | нет |

Покойный **Герард Крон** (муж Августы, отец Сабины и Яна) в кадре не появляется ни разу: ни лица, ни фото, только его завещание и голос основателя, который по завещанию переходит наследнику.

## 2. Различимость: семь лиц, которые не спутать на миниатюре

Основатель просил модельную красоту. Модельная красота здесь — это **кость, а не кожа**: высокие скулы, сильная челюсть, выразительные брови, ясный взгляд, плюс живая матовая кожа с порами и одна асимметрия у каждого. Восковая кожа и каталожное «идеальное» лицо читаются дёшево и запрещены (список «убить» в critic.md).

Две героини предыдущего сериала SFace посчитал одним человеком, хотя глазом они различались. Поэтому у семи главных героев различаются **сразу все** признаки:

| Признак | Кира | Дамир | Ян | Августа | Сабина | Тео | Корвин |
|---|---|---|---|---|---|---|---|
| Форма лица | овал, высокие острые скулы | квадрат, широкая челюсть | узкое угловатое, впалые щёки | длинное, орлиный нос | сердечко, острый подбородок | широкая квадратная челюсть | длинное узкое, высокий лоб |
| Кожа | светлая оливковая, матовая | тёплая светло-коричневая | бледная с веснушками | фарфоровая, тонкие возрастные линии | светлая с розовым подтоном | глубокая тёмно-коричневая | светлая обветренная, глубокие морщины |
| Глаза | серо-зелёные, крупные | тёмно-карие, глубокие | светлые янтарные | тёмно-карие | ледяные голубые | чёрные, глубоко посаженные | бледно-серые |
| Брови | прямые тёмные | тяжёлые прямые чёрные | прямые рыжие | тонкие дугой | мягкие светлые дугой | тяжёлые | тонкие серебристые |
| Волосы | чёрное каре по челюсть | чёрные, зачёс назад | тёмно-медные, низкий узел | серебристо-белый низкий пучок | платиновые волны ниже плеч | бритая голова | густые серебряные, зачёс назад |
| Асимметрия | шрам через бровь (слева в кадре) | горбинка перелома на переносице | шрам на подбородке (справа в кадре) | родинка под внешним углом глаза (справа в кадре) | родинка над губой (справа в кадре) | шрам через скальп над ухом (слева в кадре) | старый белый шрам в углу рта (слева в кадре) |
| Рост, сложение | 178 см, высокая стройная, прямые плечи | 188 см, широкоплечий | 186 см, высокий худой | 175 см, прямая как струна | 168 см, тонкая | 196 см, мощный | 185 см, высокий сухой, прямая спина |
| Цвет | изумруд | полночный синий | графит и медь | бордо и рубин | шампань-золото | оливковый хаки | верблюжий и слоновая кость |

Проверка на миниатюре: каждый герой узнаётся по силуэту и цвету в кадре 90×160 пикселей. Пары, которые надо особенно стеречь на SFace: Кира и Сабина (обе 30, обе женщины; разводим овал против сердечка, чёрное против платины, оливковую кожу против розовой), Дамир и Ян (обоим 33; разводим квадрат против узкого лица, зачёс против узла, тёмные глаза против янтарных).

## 3. Правила для всех героев

1. **Паспорт дословно.** Паспорт героя (`cast[].block`) вставляется в каждый ключевой кадр слово в слово, плюс его «предложение меток» (`marksSentence`). Промпт кадра никогда не пересказывает паспорт (lint B01). Смена костюма — это новый именованный образ со своим полным паспортом (`kira_council`, `damir_detained`); лицо в каждом образе описано тем же текстом.
2. **Метки на лице — по сторонам КАДРА.** «Шрам через бровь на левой стороне кадра» значит слева на картинке при фронтальном ракурсе. Носимые вещи (кольцо, брошь, часы, наушник) — по стороне самого героя. **Кадр никогда не отражается зеркально**: зеркало меняет местами шрамы, пробор и руку с кольцом.
3. **Порядок референсов.** Картинка 1 — `front.png` героя; картинка 2 — ракурс или эмоция, ближайшая к кадру (`three_quarter.png`, эмоция, `full_body.png` для общего плана); картинка 3 — мастер-план локации или макро предмета.
4. **Стороны экрана закреплены.** Кира всегда слева и смотрит к правому краю кадра. Августа, Корвин, а в сценах конфликта Дамир и Ян справа и смотрят к левому краю. Союзники стоят рядом с Кирой. Одна смена за сезон: в серии 40, когда Кира берёт Корону, она впервые стоит справа.
5. **Говорящие герои чисто выбриты.** Это нужно для липсинка. Борода только у Тимура Орлана, у него мало реплик и они звучат в основном поверх слушателя.
6. **Губы сомкнуты в первом кадре** каждого говорящего ключевого кадра: «lips closed and softly pressed together, the moment before she speaks». Никогда «parted lips» или «mouth open» в кадре под липсинк (lint L23).
7. **Глаза не светятся и не меняют цвет.** Свет ложится на кожу и ткань.
8. **Слёзы:** только влажные глаза, блестящие нижние веки, в крайнем случае одна тонкая прозрачная дорожка с бликом. Никогда «tear streaks», «tears running», «crying hard», «reddened lids».
9. **Руки:** кулак, ладонь плашмя на поверхности, рука на набалдашнике или за кадром. Открытые ладони с работой пальцами запрещены (лишние большие пальцы). Кольцо, ключ, печать — вставкой.
10. **Грозность показывается, а не говорится:** неподвижность, ровный взгляд, осанка, тихий голос, власть над комнатой, тяжёлый гардероб. Чем спокойнее герой, тем он больше. Главные герои не кричат; Сабина (и изредка Августа) кричит не чаще раза за серию и только со спины или за кадром.
11. **Никаких «похож на».** Ни один герой не описан через реального человека, актёра, певца или блогера. Голоса спроектированы, а не клонированы.

### 3.1 Шаблоны референсных промптов

Портреты для идентичности делаются FLUX.2 klein 4B (`local-oss.flux2@klein-4b-fp8`), по 8 кастинговых вариантов на героя, затем основатель выбирает одно лицо, и оно становится `front.png`. Остальные референсы делаются с `front.png` как картинкой 1.

- **Анфас** (`front.png`): `portraitPrompt` из `series.json` (приведён у каждого героя ниже).
- **Три четверти** (`three_quarter.png`): `threeQuarterPrompt`; лицо повёрнуто к правому краю кадра (сторона, куда смотрит Кира; для героев справа это ракурс «к ней»).
- **В полный рост** (`full_body.png`): `fullBodyPrompt`.
- **Эмоции** (`<emotion>.png`): шаблон ниже, где `<BLOCK>` — паспорт дословно, а `<EXPRESSION>` — фраза эмоции из раздела героя. У каждой эмоции два видимых признака.

```text
Studio character reference portrait of <BLOCK>. Front view, head and shoulders, <EXPRESSION>, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

Набор эмоций на каждого главного героя: нейтраль (это `front.png`), гнев, презрение, страх, благоговение (awe), горе с влажными глазами (не слёзы), фирменное выражение. Для каждой эмоции, кроме фирменной улыбки там, где она с закрытым ртом, губы сомкнуты.

---

## 4. Главные герои

### 4.1 Кира Вейл / Kira Vale, 30

**Кто.** Единственная дочь Ариса Вейла, главы шестого дома Вельграда. Пять лет назад, в ночь своей помолвки с Дамиром Орланом, упала с причала в чёрный залив; в ту же ночь погиб её отец, сгорела Шестая башня, а её саму заочно обвинили в его убийстве. Пять лет считалась мёртвой. Возвращается как **Ирис Арден / Iris Arden**, никому не известный инвестор с чужими деньгами (деньгами Корвина Делла).

**Характер.** Холодная, точная, терпеливая. Говорит мало и тихо, каждое слово кладёт как документ на стол. Не угрожает: сообщает. Умеет ждать. Смеётся редко, сухо, одной стороной рта. Под льдом — та же девушка, что любила танцевать и верила людям; именно её она прячет сильнее всего. Её оружие — бумаги, долги, время и чужие тайны; её слабость — десять минут, которых она не помнит.

**Почему она грозная.** Она входит, и комната замолкает. Она ни разу не повышает голос. Она стоит неподвижно, пока все вокруг двигаются. Она всегда знает на один ход больше и кладёт на стол предмет, который заканчивает разговор.

| | |
|---|---|
| **Хочет** | вернуть кресло дома Вейл в Совете и по частям уничтожить всех, кто её похоронил |
| **Нужно** | перестать быть чужим оружием (сначала Корвина, потом Яна) и выбрать правду, даже если правда против неё |
| **Рана** | её предали все, кого она любила, в одну ночь: жених, лучшая подруга, город |
| **Тайна** | она не помнит последних десяти минут той ночи и боится, что отца толкнула она сама |
| **Ложь, в которую верит** | «Доверять — значит дать врагу нож» |
| **Правда, к которой приходит** | она держала отца, а не толкала; доверять можно тем, кто платит за правду своей ценой |

**Арка по актам:**

| Акт | Серии | Кто она | Ключевые моменты |
|---|---|---|---|
| I. Возвращение | 1-10 | холодная мстительница под чужим именем | 1 выкупает зал помолвки; 2 держит все долги Орланов; 3 Ян знает её имя; 4 срывает свадьбу пломбой залога; 6 заявляет «долг крови»; 7 заявка принята; 8 первая близость с Дамиром; 10 снимает чужое имя сама: «Я Кира Вейл» |
| II. Сделки | 11-20 | игрок, который начинает чувствовать | 11-13 вскрывает ложь Дамира; 14 союз с Яном; 15 её кольцо у тела нотариуса; 17 узнаёт правду о Тео; 18 поцелуй на крыше; 20 завещание и предложение Яна |
| III. Падение | 21-30 | королева, которая теряет всё | 21 «да» Яну ради кресла; 22 счета заморожены; 24 правда о Яне, пощёчина; 25 кольцо у тела Тимура, Дамира уводят; 28 «гибель» Тео; 29 Совет отнимает кресло; 30 Корвин забирает башню, имя, кольцо и признаётся в убийстве отца |
| IV. Корона | 31-40 | женщина, которая выбирает правду и всё равно берёт трон | 31 союз с Августой; 34 вспоминает: держала отца; 35 инсценирует свою гибель; 38 «Никто не умирает дважды. Кроме меня»; 39 милосердие: «Ты будешь жить. Никем»; 40 Корона, Шестая башня возвращена городу, «Встань. Рядом, не ниже» |

**Отношения.**
- **Дамир** — первая любовь и первый предатель. Его взгляд она узнаёт раньше, чем он её. Любовь через вину, правду и равенство: в финале не он спасает её и не она его, они стоят рядом.
- **Ян** — единственный, кто всегда говорил ей правду, и единственный, кто её продал. Союз, помолвка по расчёту, пощёчина, его голос против неё, его голос за неё. Финал: он отпускает её, и это его единственный бескорыстный поступок.
- **Сабина** — бывшая лучшая подруга, заманила её на причал по приказу матери. Враг (1-19), союзница (19-40), сестра по выбору.
- **Тео** — тень за правым плечом и голос в наушнике. Совладелец, не слуга. Самый надёжный человек в её жизни.
- **Августа** — женщина, приказавшая её утопить. Враг на три акта, союзница в четвёртом. Её смерть Кира не празднует.
- **Корвин** — «спаситель» и наставник; пять лет растил её как оружие; убийца её отца.

**Паспорт идентичности (подробно).**
- **Лицо:** овальное, модельное, с высокими острыми скулами и чётко очерченной челюстью; подбородок аккуратный, не острый.
- **Глаза:** крупные, серо-зелёные, чуть миндалевидные; взгляд ровный, тяжёлый, моргает редко.
- **Брови:** прямые, тёмные, густые, без излома; через бровь на левой стороне кадра проходит тонкий светлый шрам, старый, с юности (он есть и во флешбэке ночи падения, поэтому это не след падения).
- **Нос:** прямой, узкий.
- **Губы:** полные, с чётким острым изгибом верхней губы; в покое сомкнуты; помада не нужна или очень тёмная нюдовая.
- **Кожа:** светлая оливковая, матовая, с живой фактурой и порами; без глянца и пудры.
- **Волосы:** глянцево-чёрное каре с прямым срезом ровно по линию челюсти (вернувшаяся Кира). Во флешбэке ночи падения — длинные прямые чёрные волосы до лопаток.
- **Рост и сложение:** 178 см, высокая, стройная, прямые квадратные плечи, длинная шея.
- **Постоянные метки:** шрам через бровь (левая сторона кадра). Больше никаких.
- **Гардероб по актам:** I-II — длинное чёрное структурное шерстяное пальто с широкими острыми плечами, белая шёлковая рубашка, застёгнутая под горло; III — чёрный тонкий свитер с высоким горлом под длинным угольным пальто с поднятым воротником (кольца нет с 25 до 39); IV — изумрудный костюм с длинным жакетом и широкими плечами поверх чёрной шёлковой рубашки. Флешбэк — изумрудное шёлковое вечернее платье в пол с высоким воротом и открытыми плечами.
- **Цвета:** чёрный, белый, глубокий изумруд; в IV акте добавляется золото. Изумруд в сезоне не носит больше никто.
- **Аксессуары:** изумрудное кольцо матери квадратной огранки на тонком жёлтом золоте, на правой руке (`emerald_ring`); печать Вейлов из чёрного войлока в серебряном ободе (`vale_token`); маленький наушник для голоса Тео (не в паспорте, только в кадрах, где он виден).

**Паспорт (основной образ `kira`, вставляется в каждый кадр дословно):**

```text
Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a long black structured wool coat with wide sharp shoulders over a white silk shirt buttoned to the throat, a square-cut emerald ring on the right hand, colour palette of black, white and deep emerald green
```

**Предложение меток:** A thin pale scar crosses her eyebrow on the left side of the picture; the skin is otherwise whole, no fresh wounds, no blood.

**Все образы Киры** (у каждого полный паспорт; лицо одинаковое слово в слово):

- **`kira`** (Акты I-II, «Ирис Арден» (1-20)):

  ```text
  Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a long black structured wool coat with wide sharp shoulders over a white silk shirt buttoned to the throat, a square-cut emerald ring on the right hand, colour palette of black, white and deep emerald green
  ```

  Портрет анфас для образа: `portraitPrompt` записи `kira` в `series.json` (тот же шаблон, что ниже).

- **`kira_bare`** (Без кольца: 15-17 (кольцо в уликах)):

  ```text
  Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a long black structured wool coat with wide sharp shoulders over a white silk shirt buttoned to the throat, no rings on the hands, colour palette of black, white and deep emerald green
  ```

  Портрет анфас для образа: `portraitPrompt` записи `kira_bare` в `series.json` (тот же шаблон, что ниже).

- **`kira_night`** (Флешбэк ночи падения (5 лет назад): 3, 5, 24, 34):

  ```text
  Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, long straight glossy jet-black hair falling to the shoulder blades, wearing a floor-length deep emerald silk evening gown with a high neck and bare shoulders, a square-cut emerald ring on the right hand, colour palette of deep emerald green and black
  ```

  Портрет анфас для образа: `portraitPrompt` записи `kira_night` в `series.json` (тот же шаблон, что ниже).

- **`kira_wet`** (Флешбэк, после воды: 5, 34):

  ```text
  Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, long straight glossy jet-black hair falling to the shoulder blades soaked and clinging to the neck, wearing a soaked floor-length deep emerald silk evening gown with a high neck and bare shoulders, wet skin glistening, a square-cut emerald ring on the right hand, colour palette of deep emerald green and black
  ```

  Портрет анфас для образа: `portraitPrompt` записи `kira_wet` в `series.json` (тот же шаблон, что ниже).

- **`kira_fall`** (Акт III, потеря (26-33; в 21-25 образ `kira` с кольцом, кольца нет с 25 до 39)):

  ```text
  Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a black high-neck fine knit sweater under a long charcoal wool coat with the collar turned up, colour palette of black, charcoal and deep emerald green
  ```

  Портрет анфас для образа: `portraitPrompt` записи `kira_fall` в `series.json` (тот же шаблон, что ниже).

- **`kira_council`** (Акт IV, корона, с кольцом (39-40; в 34-38 образ `kira_council_bare`)):

  ```text
  Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a sharply tailored deep emerald-green wool suit with a long jacket and wide shoulders over a black silk shirt, a square-cut emerald ring on the right hand, colour palette of deep emerald green, black and gold
  ```

  Портрет анфас для образа: `portraitPrompt` записи `kira_council` в `series.json` (тот же шаблон, что ниже).

- **`kira_council_bare`** (Акт IV без кольца: 34-38 (кольцо у Корвина до 39)):

  ```text
  Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a sharply tailored deep emerald-green wool suit with a long jacket and wide shoulders over a black silk shirt, no rings on the hands, colour palette of deep emerald green, black and gold
  ```

  Портрет анфас для образа: `portraitPrompt` записи `kira_council_bare` в `series.json` (тот же шаблон, что ниже).

**Референсы:**

Анфас (`front.png`):

```text
Studio character reference portrait of Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a long black structured wool coat with wide sharp shoulders over a white silk shirt buttoned to the throat, a square-cut emerald ring on the right hand, colour palette of black, white and deep emerald green. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

Три четверти (`three_quarter.png`):

```text
Studio character reference portrait of Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a long black structured wool coat with wide sharp shoulders over a white silk shirt buttoned to the throat, a square-cut emerald ring on the right hand, colour palette of black, white and deep emerald green. Three-quarter view, head and shoulders, the face turned towards the right edge of the picture, eyes on the camera, calm level gaze, lips closed, plain pure white seamless background, soft key light from the right of the picture, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

В полный рост (`full_body.png`):

```text
Full-length character reference photograph of Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid's bow, a thin pale scar crossing the eyebrow on the left side of the picture, a glossy jet-black blunt bob cut exactly at the jawline, wearing a long black structured wool coat with wide sharp shoulders over a white silk shirt buttoned to the throat, a square-cut emerald ring on the right hand, colour palette of black, white and deep emerald green. Standing straight facing the camera, weight on both feet, arms relaxed at the sides with the hands closed loosely, whole body from head to shoes visible, plain pure white seamless background, soft even diffused light, photorealistic, 50mm lens, no text.
```

**Эмоции (`<EXPRESSION>` для шаблона 3.1):**

| Файл | Фраза эмоции |
|---|---|
| `anger.png` | `anger held back, the jaw muscle tightened, the eyes narrowed and fixed on the camera, lips closed and pressed together` |
| `contempt.png` | `cold contempt, one corner of the mouth slightly raised, the head tilted back a little, eyelids half lowered, lips closed` |
| `fear.png` | `hidden fear, the breath held with the shoulders slightly raised, the eyes wide and still, lips closed` |
| `awe.png` | `quiet awe, the eyes shining and wide, the shoulders softly lowered, lips closed` |
| `grief.png` | `silent grief, wet eyes with glistening lower lids, the chin lowered slightly, lips closed and pressed together` |
| `signature.png` | `a cold faint half-smile on one side of the mouth, a level unblinking gaze straight into the camera, lips closed` |

**Голос.** Описание голоса (VoiceDesign): `Adult woman, 30 years old, low cool contralto with a velvet edge, slow and precise, every word placed, quiet power, almost never raises her voice.` Инструкция RU: `Adult woman, 30 years old, low cool velvet contralto, slow and precise. Native Russian speaker, realistic film dialogue.` Инструкция EN: `Adult woman, 30 years old, low cool velvet contralto, slow and precise. Native English speaker, neutral international accent, realistic film dialogue.`

Якорная фраза для проектирования голоса: RU «Праздник окончен. Этот зал теперь мой.» / EN "The party's over. This hall is mine now." Ударения в `voiceTextRu`: Ки́ра, Ве́йл, И́рис А́рден, Вельгра́д. Темп медленный, паузы перед последним словом фразы; на английском та же мелодия, без «американской» улыбки в голосе.

**Чего камера с Кирой не показывает никогда.**
- Плачущее лицо со слезами-дорожками; только влажные глаза.
- Крик крупным планом. Она не кричит вообще.
- Работу пальцами: кольцо снимается и надевается за склейкой или вставкой кулака.
- Зеркала и отражения (её двойник в отражении станет другим человеком).
- Поцелуй в кадре: лбы почти касаются, ладонь на челюсти, дыхание, срез.
- Удар в контакте: пощёчина (24) — замах, срез, голова Яна уже повёрнута.
- Падение в воду и тонущее тело: флешбэк — до (перила, огни, зелёный шёлк) и после (мокрая на досках).
- Её зеркально отражённый кадр (шрам уйдёт на другую сторону).
- Моложе 25 во флешбэке: в паспортах `kira_night` и `kira_wet` стоит тот же возраст 30 и то же лицо, меняются только волосы и платье.

**QC Киры.**
- [ ] SFace к `front.png` выше 0,363 и выше, чем к `front.png` Сабины.
- [ ] Шрам один, тонкий, светлый, через бровь на левой стороне кадра; не свежий, не красный.
- [ ] Каре ровно по линию челюсти (кроме флешбэка); не длиннее, не короче, без чёлки.
- [ ] Кольцо на правой руке в тех сериях, где оно у неё есть (нет в 15-17 и 25-38; в 34-38 изумрудный костюм без кольца — образ `kira_council_bare`).
- [ ] Глаза серо-зелёные, одинаковые, не светятся.
- [ ] Кожа матовая с порами, не восковая.

---

### 4.2 Дамир Орлан / Damir Orlan, 33

**Кто.** Глава дома Орлан, второго по силе дома Вельграда, бывший жених Киры. Пять лет назад дал под присягой показания, что Кира поссорилась с отцом на причале, и этим похоронил её, чтобы прикрыть собственного отца Тимура, который был на причале в 23:40. Через пять лет обручён с Сабиной Крон: этот брак спасает дом Орлан от долгов.

**Характер.** Сдержанный, надёжный, привыкший держать на плечах всю семью. Порядочный человек, который один раз в жизни сделал трусливый выбор и с тех пор живёт в нём. Говорит низко и близко, без лишних слов. Нежен только с Кирой и только без свидетелей. Когда задета честь — становится очень тихим.

**Почему он грозный.** Он ставит наглеца на место одним взглядом (4, 32): в комнате замолкают, когда он поднимает глаза. Его сила — плечи, неподвижность и абсолютное спокойствие. Он склоняется только перед ней (40).

| | |
|---|---|
| **Хочет** | спасти дом Орлан и вернуть Киру |
| **Нужно** | перестать спасать отца ценой правды и сказать правду вслух, при всех |
| **Рана** | он с юности расплачивается за решения отца; в ночь падения он выбрал отца, а не любимую |
| **Тайна** | ложные показания против Киры; его отец был на причале и привёз Арису Вейлу деньги |
| **Ложь, в которую верит** | «Семья важнее правды» |
| **Правда, к которой приходит** | семья, построенная на лжи, всё равно рушится; правда — единственное, что он может ей дать |

**Арка по актам:**

| Акт | Серии | Кто он | Ключевые моменты |
|---|---|---|---|
| I | 1-10 | предатель, который узнаёт её первым | 1 узнаёт взгляд; 2 «Женюсь завтра»; 4 взглядом затыкает насмешника; 7 голосует за Ирис против невесты; 8 первая близость в библиотеке; 10 ложное алиби: «В ту ночь она была со мной» |
| II | 11-20 | союзник с ложью на совести | 12 запирает дверь; 13 признание: «Я выбрал его. Теперь выбираю тебя»; 18 возвращает кольцо на крыше, поцелуй за срезом; 20 стоит в дверях сейфа и слышит предложение Яна |
| III | 21-30 | отвергнутый и обвиняемый | 21 воздерживается и уходит; 25 обвинён в выстреле в собственного отца, уведён в наручниках; 26 за матовым стеклом понимает: подставили обоих |
| IV | 31-40 | человек, который говорит правду публично | 32 освобождён показаниями Яна, рассвет у ворот; 38 кладёт на стол Совета показания отца и при всех признаёт своё лжесвидетельство; 40 на коленях на крыше на рассвете, «Встань. Рядом, не ниже» |

**Отношения.** Кира — любовь, вина, равенство в финале. Сабина — невеста по договору семей; к ней он честен и холоден, ни разу её не унижает. Тимур — отец, которого он любит и которого прикрывал пять лет. Ян — соперник: два спокойных мужчины, которые ни разу не повышают друг на друга голос. Августа — партнёр по сделке брака, затем враг.

**Паспорт идентичности (подробно).**
- **Лицо:** квадратное, модельное, сильная широкая челюсть, твёрдый подбородок, высокие скулы.
- **Глаза:** тёмно-карие, глубокие, тёплые, под тяжёлыми прямыми чёрными бровями.
- **Нос:** прямой, с маленькой горбинкой старого перелома на переносице.
- **Губы:** полные, твёрдые.
- **Кожа:** тёплая светло-коричневая, с живой фактурой.
- **Волосы:** короткие густые чёрные, зачёсаны прямо назад; под стражей несколько прядей падают на лоб.
- **Лицо чисто выбрито** весь сезон, включая серии под стражей (липсинк).
- **Рост и сложение:** 188 см, широкоплечий, атлетичный, без гипертрофированных мышц.
- **Гардероб по актам:** I-III до ареста — полночно-синяя тройка, белая рубашка с расстёгнутым воротом, часы из матовой стали на левом запястье; под стражей (25-32) — простая тёмно-серая рубашка, застёгнутая под горло, без часов; флешбэк — полночно-синий смокинг с чёрными атласными лацканами и бабочкой. В IV акте после освобождения он возвращается в основной образ.
- **Цвета:** полночный синий, белый, сталь. Синий в сезоне больше не носит никто.
- **Аксессуары:** стальные часы (на левом запястье, по стороне героя).

**Паспорт (основной образ `damir`):**

```text
Damir Orlan, a 33-year-old man, tall and broad-shouldered, striking model-like square face with a strong wide jaw and a firm chin, warm light brown skin with natural texture, deep dark-brown eyes under heavy straight black brows, a straight nose with a small healed break bump on the bridge, full firm lips, short thick black hair combed straight back, clean-shaven, wearing a midnight-blue three-piece suit with a white shirt open at the collar, a brushed steel wristwatch on the left wrist, colour palette of midnight blue, white and steel
```

**Предложение меток:** A small healed break bump sits on the bridge of his nose; he is clean-shaven; the skin is otherwise whole, no fresh wounds, no blood.

**Все образы Дамира:**

- **`damir`** (Акты I-III до ареста (1-25)):

  ```text
  Damir Orlan, a 33-year-old man, tall and broad-shouldered, striking model-like square face with a strong wide jaw and a firm chin, warm light brown skin with natural texture, deep dark-brown eyes under heavy straight black brows, a straight nose with a small healed break bump on the bridge, full firm lips, short thick black hair combed straight back, clean-shaven, wearing a midnight-blue three-piece suit with a white shirt open at the collar, a brushed steel wristwatch on the left wrist, colour palette of midnight blue, white and steel
  ```

  Портрет анфас для образа: `portraitPrompt` записи `damir` в `series.json` (тот же шаблон, что ниже).

- **`damir_night`** (Флешбэк ночи падения: 13, 34):

  ```text
  Damir Orlan, a 33-year-old man, tall and broad-shouldered, striking model-like square face with a strong wide jaw and a firm chin, warm light brown skin with natural texture, deep dark-brown eyes under heavy straight black brows, a straight nose with a small healed break bump on the bridge, full firm lips, short thick black hair combed straight back, clean-shaven, wearing a midnight-blue tuxedo with a black satin lapel, a white shirt and a black bow tie, a brushed steel wristwatch on the left wrist, colour palette of midnight blue, black and steel
  ```

  Портрет анфас для образа: `portraitPrompt` записи `damir_night` в `series.json` (тот же шаблон, что ниже).

- **`damir_detained`** (Под стражей (25-32)):

  ```text
  Damir Orlan, a 33-year-old man, tall and broad-shouldered, striking model-like square face with a strong wide jaw and a firm chin, warm light brown skin with natural texture, deep dark-brown eyes under heavy straight black brows, a straight nose with a small healed break bump on the bridge, full firm lips, short thick black hair combed straight back, clean-shaven, with a few strands of hair fallen loose over the forehead, wearing a plain dark-grey detention shirt buttoned to the throat, no watch, colour palette of dark grey and midnight blue
  ```

  Портрет анфас для образа: `portraitPrompt` записи `damir_detained` в `series.json` (тот же шаблон, что ниже).

**Референсы:**

Анфас:

```text
Studio character reference portrait of Damir Orlan, a 33-year-old man, tall and broad-shouldered, striking model-like square face with a strong wide jaw and a firm chin, warm light brown skin with natural texture, deep dark-brown eyes under heavy straight black brows, a straight nose with a small healed break bump on the bridge, full firm lips, short thick black hair combed straight back, clean-shaven, wearing a midnight-blue three-piece suit with a white shirt open at the collar, a brushed steel wristwatch on the left wrist, colour palette of midnight blue, white and steel. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

Три четверти:

```text
Studio character reference portrait of Damir Orlan, a 33-year-old man, tall and broad-shouldered, striking model-like square face with a strong wide jaw and a firm chin, warm light brown skin with natural texture, deep dark-brown eyes under heavy straight black brows, a straight nose with a small healed break bump on the bridge, full firm lips, short thick black hair combed straight back, clean-shaven, wearing a midnight-blue three-piece suit with a white shirt open at the collar, a brushed steel wristwatch on the left wrist, colour palette of midnight blue, white and steel. Three-quarter view, head and shoulders, the face turned towards the right edge of the picture, eyes on the camera, calm level gaze, lips closed, plain pure white seamless background, soft key light from the right of the picture, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

В полный рост:

```text
Full-length character reference photograph of Damir Orlan, a 33-year-old man, tall and broad-shouldered, striking model-like square face with a strong wide jaw and a firm chin, warm light brown skin with natural texture, deep dark-brown eyes under heavy straight black brows, a straight nose with a small healed break bump on the bridge, full firm lips, short thick black hair combed straight back, clean-shaven, wearing a midnight-blue three-piece suit with a white shirt open at the collar, a brushed steel wristwatch on the left wrist, colour palette of midnight blue, white and steel. Standing straight facing the camera, weight on both feet, arms relaxed at the sides with the hands closed loosely, whole body from head to shoes visible, plain pure white seamless background, soft even diffused light, photorealistic, 50mm lens, no text.
```

**Эмоции:**

| Файл | Фраза эмоции |
|---|---|
| `anger.png` | `anger held back, the jaw muscle tightened, the brows drawn low, lips closed and pressed together` |
| `contempt.png` | `cold contempt, the chin lifted slightly, the gaze lowered along the nose, lips closed` |
| `fear.png` | `fear held in, a hard swallow, the eyes wide and fixed, lips closed` |
| `awe.png` | `quiet awe, the eyes shining, the shoulders lowered, lips closed` |
| `grief.png` | `silent guilt and grief, wet eyes with glistening lower lids, the gaze lowered, lips closed and pressed together` |
| `signature.png` | `a slow look up from under the brows straight into the camera, steady and warm, the jaw set, lips closed` |

**Голос.** Описание голоса (VoiceDesign): `Man, 33 years old, warm deep baritone, dense and controlled, a slight roughness when he is moved, speaks low and close.` Инструкция RU: `Man, 33 years old, warm deep controlled baritone, low and close. Native Russian speaker, realistic film dialogue.` Инструкция EN: `Man, 33 years old, warm deep controlled baritone, low and close. Native English speaker, neutral international accent, realistic film dialogue.`

Якорная фраза: RU «Ты обещала вернуться. Я ждал.» / EN "You promised to come back. I waited." Ударения: Дами́р, Орла́н.

**Чего камера с Дамиром не показывает никогда.**
- Поцелуй и объятие в кадре (только лбы, ладонь на челюсти, срез).
- Наручники в работе: защёлкивание за кадром, в кадре руки за спиной и плечи.
- Драку: он останавливает людей взглядом, а не кулаком.
- Слёзы-дорожки; только влажные глаза.
- Щетину: он всегда чисто выбрит.
- Часы на правой руке или циферблат с читаемыми цифрами.

**QC Дамира.**
- [ ] SFace к `front.png` выше 0,363 и выше, чем к `front.png` Яна.
- [ ] Горбинка на переносице есть, нос не сломан заново.
- [ ] Чисто выбрит, без тени щетины.
- [ ] Волосы зачёсаны назад (кроме образа под стражей).
- [ ] Костюм полночно-синий, не чёрный и не серый.

---

### 4.3 Ян Северин / Yan Severin, 33

**Кто.** «Решала» дома Крон: человек, который делает то, о чём Августа не может попросить вслух. Незаконный сын покойного Герарда Крона, выросший при Короне как слуга; Августа знала, чей он сын, с первого дня. Пять лет назад Августа приказала ему утопить Киру. Он вытащил её из воды и отдал Корвину, потому что Корвин заплатил ему за молчание.

**Характер.** Холодный, сухой, насмешливый без улыбки. Говорит правду, потому что правда — самое острое оружие. Никому не служит до конца, даже себе. В перчатках всегда, кроме двух моментов: 14 (обе перчатки сняты, ключ на ладони) и 32 (отдаёт Кире правую перчатку: «Медь мне надоела»). С 32 и до финала его правая рука голая (в 40 голая рука с медной запонкой поднимается за Киру), левая в перчатке. Опасен тем, что не хочет ничего, кроме одного кресла.

**Почему он грозный.** Взгляд, после которого советник опускает глаза (7). Он всегда стоит там, откуда видна дверь. Он появляется в машине раньше неё (2). Он знает её имя, когда не знает никто.

| | |
|---|---|
| **Хочет** | получить Корону по завещанию отца |
| **Нужно** | понять, что ему нужна семья, а не трон |
| **Рана** | сын, которого отец так и не назвал сыном; слуга в доме собственного отца |
| **Тайна** | он наследник по завещанию; это он вытащил Киру из воды; он взял деньги Корвина за молчание; в ночь падения он видел из воды трость с вороном |
| **Ложь, в которую верит** | «Любовь — это сделка, которую никто не соблюдает» |
| **Правда, к которой приходит** | единственное, что он может выбрать свободно, — отпустить |

**Арка по актам:**

| Акт | Серии | Кто он | Ключевые моменты |
|---|---|---|---|
| I | 1-10 | тень Августы, знающая всё | 2 в её машине: «Здравствуй, Кира Вейл»; 3 причал, «И я знаю, кто тебя толкнул»; 5 «Тебя вытащил я. Корвин тебя купил»; 7 гасит насмешку взглядом; 7 получает приказ Августы |
| II | 11-20 | союзник и соперник Дамира | 11 «Спроси, где был его отец»; 14 союз, ключ от сейфа на ладони; 20 завещание называет его, он на колене: «Выйди за меня — возьмём город» |
| III | 21-30 | жених по расчёту, который предаёт | 21 его голос основателя возвращает Кире кресло; 24 признание и пощёчина; 29 голосует против неё: «Прости. Корона не ждёт» |
| IV | 31-40 | наследник, который отдаёт голос | 31 Августа кладёт на стол его свидетельство о рождении; 32 его показания освобождают Дамира; 34 в памяти Киры он внизу в воде; 39 «Мой голос — твой»; 40 отпускает её, теряет условие завещания и отдаёт голос основателя |

**Отношения.** Кира — союз, расчёт, правда, которую он ей должен; он её любит и ни разу этого не говорит. Августа — мачеха, хозяйка и тюремщица. Дамир — соперник, которого он уважает. Сабина — единокровная сестра, которая узнаёт об этом в 31; между ними холод, потом молчаливое признание. Корвин — человек, который купил его молчание.

**Паспорт идентичности (подробно).**
- **Лицо:** узкое, угловатое, модельное, впалые щёки, острая челюсть.
- **Глаза:** светлые янтарные, под прямыми рыжими бровями; взгляд прищуренный, оценивающий.
- **Нос:** длинный, прямой.
- **Губы:** тонкие, твёрдые.
- **Кожа:** бледная, с россыпью светлых веснушек на носу и скулах.
- **Волосы:** тёмно-медные (тёмно-рыжие), собраны в низкий узел на затылке; лоб открыт.
- **Чисто выбрит.** Маленький светлый шрам на подбородке (правая сторона кадра).
- **Рост и сложение:** 186 см, высокий, худой, длинные руки.
- **Гардероб:** длинное графитовое двубортное шерстяное пальто поверх чёрной рубашки, застёгнутой под горло, медные запонки, тонкие чёрные кожаные перчатки (весь сезон); на приёмах — чёрный смокинг с графитовыми шёлковыми лацканами, белая рубашка, тонкий чёрный галстук, те же запонки и перчатки.
- **Цвета:** графит и медь. Медь в сезоне больше не носит никто (кроме уголков книги Корвина, которую Тео отбирает у врага: это предмет, а не одежда).
- **Аксессуары:** медные запонки, чёрные перчатки (правая отдана Кире в 32; с 32 правая рука голая), медный ключ от сейфа Короны (14-20).

**Паспорт (основной образ `yan`):**

```text
Yan Severin, a 33-year-old man, tall and lean, striking model-like narrow angular face with hollow cheeks and a sharp jaw, pale skin with a scatter of light freckles across the nose and cheekbones, light amber eyes under straight auburn brows, a long straight nose, thin firm lips, dark copper-red hair pulled back into a low knot at the nape, clean-shaven, a small pale scar on the chin on the right side of the picture, wearing a long graphite-grey double-breasted wool coat over a black shirt buttoned to the collar, copper cufflinks, thin black leather gloves, colour palette of graphite and copper
```

**Предложение меток:** A small pale scar sits on his chin on the right side of the picture; light freckles cross his nose and cheekbones; the skin is otherwise whole, no fresh wounds, no blood.

**Все образы Яна:**

- **`yan`** (Весь сезон):

  ```text
  Yan Severin, a 33-year-old man, tall and lean, striking model-like narrow angular face with hollow cheeks and a sharp jaw, pale skin with a scatter of light freckles across the nose and cheekbones, light amber eyes under straight auburn brows, a long straight nose, thin firm lips, dark copper-red hair pulled back into a low knot at the nape, clean-shaven, a small pale scar on the chin on the right side of the picture, wearing a long graphite-grey double-breasted wool coat over a black shirt buttoned to the collar, copper cufflinks, thin black leather gloves, colour palette of graphite and copper
  ```

  Портрет анфас для образа: `portraitPrompt` записи `yan` в `series.json` (тот же шаблон, что ниже).

- **`yan_gala`** (Приёмы и помолвка: 20, 21, 24, 25, 40):

  ```text
  Yan Severin, a 33-year-old man, tall and lean, striking model-like narrow angular face with hollow cheeks and a sharp jaw, pale skin with a scatter of light freckles across the nose and cheekbones, light amber eyes under straight auburn brows, a long straight nose, thin firm lips, dark copper-red hair pulled back into a low knot at the nape, clean-shaven, a small pale scar on the chin on the right side of the picture, wearing a black tuxedo with graphite silk lapels, a white shirt and a thin black tie, copper cufflinks, thin black leather gloves, colour palette of black, graphite and copper
  ```

  Портрет анфас для образа: `portraitPrompt` записи `yan_gala` в `series.json` (тот же шаблон, что ниже).

**Референсы:**

Анфас:

```text
Studio character reference portrait of Yan Severin, a 33-year-old man, tall and lean, striking model-like narrow angular face with hollow cheeks and a sharp jaw, pale skin with a scatter of light freckles across the nose and cheekbones, light amber eyes under straight auburn brows, a long straight nose, thin firm lips, dark copper-red hair pulled back into a low knot at the nape, clean-shaven, a small pale scar on the chin on the right side of the picture, wearing a long graphite-grey double-breasted wool coat over a black shirt buttoned to the collar, copper cufflinks, thin black leather gloves, colour palette of graphite and copper. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

Три четверти:

```text
Studio character reference portrait of Yan Severin, a 33-year-old man, tall and lean, striking model-like narrow angular face with hollow cheeks and a sharp jaw, pale skin with a scatter of light freckles across the nose and cheekbones, light amber eyes under straight auburn brows, a long straight nose, thin firm lips, dark copper-red hair pulled back into a low knot at the nape, clean-shaven, a small pale scar on the chin on the right side of the picture, wearing a long graphite-grey double-breasted wool coat over a black shirt buttoned to the collar, copper cufflinks, thin black leather gloves, colour palette of graphite and copper. Three-quarter view, head and shoulders, the face turned towards the right edge of the picture, eyes on the camera, calm level gaze, lips closed, plain pure white seamless background, soft key light from the right of the picture, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

В полный рост:

```text
Full-length character reference photograph of Yan Severin, a 33-year-old man, tall and lean, striking model-like narrow angular face with hollow cheeks and a sharp jaw, pale skin with a scatter of light freckles across the nose and cheekbones, light amber eyes under straight auburn brows, a long straight nose, thin firm lips, dark copper-red hair pulled back into a low knot at the nape, clean-shaven, a small pale scar on the chin on the right side of the picture, wearing a long graphite-grey double-breasted wool coat over a black shirt buttoned to the collar, copper cufflinks, thin black leather gloves, colour palette of graphite and copper. Standing straight facing the camera, weight on both feet, arms relaxed at the sides with the hands closed loosely, whole body from head to shoes visible, plain pure white seamless background, soft even diffused light, photorealistic, 50mm lens, no text.
```

**Эмоции:**

| Файл | Фраза эмоции |
|---|---|
| `anger.png` | `cold anger, the eyes narrowed, the nostrils slightly flared, lips closed and thin` |
| `contempt.png` | `dry contempt, the head tilted slightly to one side, one brow barely raised, lips closed` |
| `fear.png` | `concealed fear, a slow swallow, the gaze sliding away from the camera for a moment, lips closed` |
| `awe.png` | `unguarded awe, the eyes widening slightly and shining, the shoulders dropping, lips closed` |
| `grief.png` | `restrained grief, wet eyes with glistening lower lids, the jaw tight, lips closed and pressed together` |
| `signature.png` | `a knowing look with the head tilted slightly, the eyes narrowed in a faint smile that does not reach the mouth, lips closed` |

**Голос.** Описание голоса (VoiceDesign): `Man, 33 years old, cool light baritone, dry and level, very little melody, a faint smile in the voice he never shows on the face.` Инструкция RU: `Man, 33 years old, cool dry level light baritone, unhurried. Native Russian speaker, realistic film dialogue.` Инструкция EN: `Man, 33 years old, cool dry level light baritone, unhurried. Native English speaker, neutral international accent, realistic film dialogue.`

Якорная фраза: RU «Здравствуй, Кира Вейл. Ты забыла меня поблагодарить.» / EN "Hello, Kira Vale. You forgot to thank me." Ударения: Ян Северин (Севери́н), Кро́на.

**Чего камера с Яном не показывает никогда.**
- Его в воде (34): только «блеск рыжих волос» в чёрной воде как дальний мягкий объект, без лица в фокусе.
- Ладонь без перчатки в работе: ключ лежит на неподвижной ладони вставкой (14), перчатку снимают за склейкой.
- Удар пощёчины в контакте (24): замах Киры, срез, его голова уже повёрнута, тонкая линия у губы.
- Поцелуй с Кирой: в сезоне его нет; помолвка — расчёт.
- Распущенные волосы: узел всегда собран (кроме сознательного решения основателя для финала).
- Улыбку с зубами.

**QC Яна.**
- [ ] SFace выше 0,363 к своему `front.png` и выше, чем к `front.png` Дамира.
- [ ] Веснушки есть, но не пятна; шрам на подбородке справа в кадре.
- [ ] Волосы тёмно-медные, не морковные и не каштановые; узел низкий.
- [ ] Перчатки на обеих руках.
- [ ] Глаза янтарные, не жёлтые и не светятся.

---

### 4.4 Августа Крон / Augusta Kron, 55

**Кто.** Матриарх дома Крон, хозяйка башни Корона и председательского кресла Совета, которое Кроны держат тридцать лет. Вдова Герарда Крона. Пять лет назад приказала утопить Киру, чтобы дом Вейл исчез вместе с главой. Спрятала завещание мужа, по которому Корона уходит его незаконному сыну Яну.

**Характер.** Холодная, умная, безупречно воспитанная. Никогда не спешит, никогда не просит, никогда не объясняет. Самое страшное говорит почти шёпотом («Значит, убейте её ещё раз»). Любит дочь так, как любят династию: требовательно и без тепла. В конце выбирает дочь, и это стоит ей жизни.

**Почему она грозная.** Она не встаёт, когда входят другие. Она не поднимает глаз от бумаг, когда отрекается от дочери (18). Её брошь-корона видна в каждом кадре.

| | |
|---|---|
| **Хочет** | удержать династию и кресло Короны |
| **Нужно** | признать, что её империя построена на лжи |
| **Рана** | муж, который любил другую женщину и оставил Корону её сыну |
| **Тайна** | спрятанное завещание; приказ утопить Киру; знала, что Ян — сын Герарда; связана с Корвином с ночи падения |
| **Ложь, в которую верит** | «Кроны не проигрывают, Кроны не кричат» |
| **Правда, к которой приходит** | единственное, что у неё было настоящего, — дочь |

**Арка по актам:**

| Акт | Серии | Кто она | Ключевые моменты |
|---|---|---|---|
| I | 1-10 | непобедимая королева | 1 «Она мертва. Значит, убейте её ещё раз»; 4 тайно переносит регистрацию; 6 «У мёртвых нет денег»; 7 приказ Яну; 8 бокал через руки дочери; 10 ордер |
| II | 11-20 | королева, которая начинает терять | 18 «С этой минуты ты мне не дочь»; 19 забирает у дочери имя и серьги отца; 20 её тайна в сейфе вскрыта |
| III | 21-30 | загнанная в угол | 21 теряет перевес в Совете; 23 звонит Корвину: «Она начинает вспоминать»; 29 голосует против Киры |
| IV | 31-40 | вынужденная союзница и мать | 31 союз с Кирой: «Я хотела тебя утопить. Его я хочу похоронить»; 36 встаёт рядом с дочерью и закрывает её от пули Рема; 37 признаётся Совету, прикалывает брошь Сабине и умирает |

**Отношения.** Сабина — дочь, которую она использует и в конце спасает. Ян — сын мужа, которого она держала в слугах. Кира — враг, затем союзница. Корвин — соучастник ночи падения, которого она в конце хочет похоронить. Мариам Оду — равная ей по возрасту и власти, единственная, кто говорит с ней без страха.

**Паспорт идентичности (подробно).**
- **Лицо:** длинное, элегантное, высокие скулы, острый орлиный нос; модельная кость зрелой женщины.
- **Глаза:** тёмно-карие, под тонкими бровями дугой; веки чуть опущены.
- **Губы:** тонкие, тёмно-бордовая помада; глубокие линии вокруг рта.
- **Кожа:** светлая фарфоровая с тонкими естественными возрастными линиями; не омолаживать.
- **Волосы:** серебристо-белые, гладко собраны в тугой низкий пучок.
- **Метка:** маленькая тёмная родинка под внешним углом глаза (правая сторона кадра).
- **Рост и сложение:** 175 см, прямая, как струна.
- **Гардероб:** приталенное бордовое платье-футляр с длинным рукавом и высоким воротом, рубиновая брошь в форме маленькой короны на левой стороне груди (по стороне героини). Один образ на весь сезон: королева не переодевается.
- **Цвета:** бордо, рубиновый, серебро.

**Паспорт:**

```text
Augusta Kron, a 55-year-old woman, tall and erect, striking long elegant face with high cheekbones and a sharp aquiline nose, fair porcelain skin with fine natural age lines and deep lines framing the mouth, dark-brown eyes under thin arched brows, thin lips with deep burgundy lipstick, silver-white hair pulled back into a tight low chignon, a small dark beauty mark below the outer corner of the eye on the right side of the picture, wearing a fitted long-sleeved burgundy sheath dress with a high neck, a ruby brooch in the shape of a small crown on the left side of the chest, colour palette of burgundy, ruby red and silver
```

**Предложение меток:** A small dark beauty mark sits below the outer corner of her eye on the right side of the picture; fine natural age lines; no fresh wounds, no blood.

**Референсы:**

Анфас:

```text
Studio character reference portrait of Augusta Kron, a 55-year-old woman, tall and erect, striking long elegant face with high cheekbones and a sharp aquiline nose, fair porcelain skin with fine natural age lines and deep lines framing the mouth, dark-brown eyes under thin arched brows, thin lips with deep burgundy lipstick, silver-white hair pulled back into a tight low chignon, a small dark beauty mark below the outer corner of the eye on the right side of the picture, wearing a fitted long-sleeved burgundy sheath dress with a high neck, a ruby brooch in the shape of a small crown on the left side of the chest, colour palette of burgundy, ruby red and silver. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

Три четверти:

```text
Studio character reference portrait of Augusta Kron, a 55-year-old woman, tall and erect, striking long elegant face with high cheekbones and a sharp aquiline nose, fair porcelain skin with fine natural age lines and deep lines framing the mouth, dark-brown eyes under thin arched brows, thin lips with deep burgundy lipstick, silver-white hair pulled back into a tight low chignon, a small dark beauty mark below the outer corner of the eye on the right side of the picture, wearing a fitted long-sleeved burgundy sheath dress with a high neck, a ruby brooch in the shape of a small crown on the left side of the chest, colour palette of burgundy, ruby red and silver. Three-quarter view, head and shoulders, the face turned towards the right edge of the picture, eyes on the camera, calm level gaze, lips closed, plain pure white seamless background, soft key light from the right of the picture, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

В полный рост:

```text
Full-length character reference photograph of Augusta Kron, a 55-year-old woman, tall and erect, striking long elegant face with high cheekbones and a sharp aquiline nose, fair porcelain skin with fine natural age lines and deep lines framing the mouth, dark-brown eyes under thin arched brows, thin lips with deep burgundy lipstick, silver-white hair pulled back into a tight low chignon, a small dark beauty mark below the outer corner of the eye on the right side of the picture, wearing a fitted long-sleeved burgundy sheath dress with a high neck, a ruby brooch in the shape of a small crown on the left side of the chest, colour palette of burgundy, ruby red and silver. Standing straight facing the camera, weight on both feet, arms relaxed at the sides with the hands closed loosely, whole body from head to shoes visible, plain pure white seamless background, soft even diffused light, photorealistic, 50mm lens, no text.
```

**Эмоции:**

| Файл | Фраза эмоции |
|---|---|
| `anger.png` | `cold anger, the nostrils flared, the eyes hard and still, lips closed and thin` |
| `contempt.png` | `regal contempt, the chin raised, the eyelids half lowered, lips closed` |
| `fear.png` | `fear behind a mask, the breath held, the eyes fixed a little too wide, lips closed` |
| `awe.png` | `reluctant awe, the eyes shining, the head drawn back slightly, lips closed` |
| `grief.png` | `a mother's grief, wet eyes with glistening lower lids, the chin trembling slightly, lips closed and pressed together` |
| `signature.png` | `an imperious stillness, the chin raised, a faint cold closed-lip smile, the gaze straight into the camera` |

**Голос.** Описание голоса (VoiceDesign): `Woman, 55 years old, low dry alto, aristocratic, perfect diction, cold and slow, the quieter she is the more dangerous.` Инструкция RU: `Woman, 55 years old, low dry aristocratic alto, cold and slow, perfect diction. Native Russian speaker, realistic film dialogue.` Инструкция EN: `Woman, 55 years old, low dry aristocratic alto, cold and slow, perfect diction. Native English speaker, neutral international accent, realistic film dialogue.`

Якорная фраза: RU «Кроны не кричат. Кроны решают.» / EN "Krons don't shout. Krons decide." Ударения: Авгу́ста, Крон.

**Чего камера с Августой не показывает никогда.**
- Пулю и рану (36): до — Рем поднимает пистолет, Августа шагает вперёд; после — она уже оседает на руках у Сабины. Крови нет.
- Смерть в процессе (37): крупные планы, рука дочери закрывается на неподвижной ладони матери, срез.
- Крик крупным планом: её единственный повышенный тон — со спины или за кадром.
- Распущенные волосы и другой костюм.
- Телефонный экран: телефон отвёрнут, голос за кадром.
- Омоложение кожи.

**QC Августы.**
- [ ] Возраст читается (55), линии у рта глубокие.
- [ ] Брошь-корона на месте (левая сторона груди героини = правая сторона кадра при анфасе).
- [ ] Родинка справа в кадре под внешним углом глаза.
- [ ] Платье бордовое, не красное и не фиолетовое.

---

### 4.5 Сабина Крон / Sabina Kron, 30

**Кто.** Дочь Августы, бывшая лучшая подруга Киры (они росли вместе, им было по 25 в ночь падения), невеста Дамира по договору домов. В ту ночь по приказу матери отправила Кире сообщение, которое привело её на причал. Пять лет живёт с этим, не зная, чем всё кончилось на самом деле.

**Характер.** Яркая, быстрая, ранимая и злая, когда больно. Единственная из героев, кто кричит (не чаще раза за серию, со спины). Всю жизнь пытается заслужить любовь матери. Когда её изгоняют, впервые оказывается сильнее, чем думала. Её смелость — тихая: вынести запись, отдать код, поднять руку.

**Почему она грозная.** Она бьёт словом при всех (9), она носит золото как броню, и в финале она — глава дома Крон, которая голосует против ворона.

| | |
|---|---|
| **Хочет** | любви матери и места рядом с ней |
| **Нужно** | выйти из тени матери и выбрать свою семью |
| **Рана** | её всю жизнь любили «за дом», а не за неё |
| **Тайна** | сообщение, заманившее Киру на причал; бокал в 8 она несла, не зная, что в нём |
| **Ложь, в которую верит** | «Если я буду идеальной дочерью, мама меня полюбит» |
| **Правда, к которой приходит** | мать любила её, но не так, как ей было нужно; семья — те, кто остался |

**Арка по актам:**

| Акт | Серии | Кто она | Ключевые моменты |
|---|---|---|---|
| I | 1-10 | соперница и единственный крикун | 1 конверт падает перед ней; 4 кричит, находит фото; 8 несёт бокал; 9 при всех называет Ирис Кирой Вейл |
| II | 11-20 | разоблачённая пешка | 18 видит поцелуй на крыше; 18 мать отрекается; 19 изгнана, отдаёт Кире код сейфа |
| III | 21-30 | союзница с виной | 23 признание о сообщении; искра с Тео; 27 выносит запись охраны: «У него трость. С вороном» |
| IV | 31-40 | глава дома Крон | 36 мать закрывает её от пули; 37 брошь-корона на её груди: «Кроны голосуют против ворона»; 38 поднимает руку за Киру; 40 рядом с Кирой и Тео |

**Отношения.** Кира — подруга, предательство, прощение. Августа — мать. Дамир — жених, которого она не любит, но за которого держалась ради матери. Тео — первый человек, который видит в ней её саму (23+): споры, улыбка, взгляды; без поцелуя в сезоне 1. Ян — единокровный брат.

**Паспорт идентичности (подробно).**
- **Лицо:** сердечком, модельное, мягкие высокие скулы, изящный острый подбородок.
- **Глаза:** ледяные голубые, под мягкими светлыми бровями дугой.
- **Нос:** маленький, чуть вздёрнутый.
- **Губы:** полные, розовые.
- **Кожа:** светлая, тёплый розовый подтон, живая фактура.
- **Волосы:** длинные платиново-светлые блестящие свободные волны ниже плеч.
- **Метка:** маленькая родинка над верхней губой (правая сторона кадра).
- **Рост и сложение:** 168 см, тонкая.
- **Гардероб по актам:** I-II — шёлковое платье-комбинация цвета шампань-золото под кремовым приталенным блейзером, золотые серьги-капли; флешбэк — длинное платье шампань-золото с пайетками на тонких бретелях; изгнание (19-36) — длинный тренч цвета шампань с поясом поверх кремового свитера, без серёг; глава Кронов (37-40) — кремовый брючный костюм, блузка шампань, рубиновая брошь-корона матери на левой стороне груди.
- **Цвета:** шампань, крем, золото; в финале добавляется рубин матери.

**Паспорт (основной образ `sabina`):**

```text
Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture, wearing a champagne-gold silk slip dress under a cream tailored blazer, gold drop earrings, colour palette of champagne, cream and gold
```

**Предложение меток:** A small beauty mark sits above her upper lip on the right side of the picture; the skin is otherwise whole, no fresh wounds, no blood.

**Все образы Сабины:**

- **`sabina`** (Акты I-II (1-19)):

  ```text
  Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture, wearing a champagne-gold silk slip dress under a cream tailored blazer, gold drop earrings, colour palette of champagne, cream and gold
  ```

  Портрет анфас для образа: `portraitPrompt` записи `sabina` в `series.json` (тот же шаблон, что ниже).

- **`sabina_night`** (Флешбэк ночи падения: 9, 23, 34):

  ```text
  Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture, wearing a long champagne-gold sequinned evening gown with thin straps, gold drop earrings, colour palette of champagne and gold
  ```

  Портрет анфас для образа: `portraitPrompt` записи `sabina_night` в `series.json` (тот же шаблон, что ниже).

- **`sabina_exile`** (Изгнание (19-36)):

  ```text
  Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture, wearing a long champagne trench coat belted at the waist over a cream knit sweater, no earrings, colour palette of champagne and cream
  ```

  Портрет анфас для образа: `portraitPrompt` записи `sabina_exile` в `series.json` (тот же шаблон, что ниже).

- **`sabina_head`** (Глава Кронов (37-40)):

  ```text
  Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture, wearing a cream tailored trouser suit with a champagne silk blouse, a ruby brooch in the shape of a small crown on the left side of the chest, colour palette of cream, champagne and ruby red
  ```

  Портрет анфас для образа: `portraitPrompt` записи `sabina_head` в `series.json` (тот же шаблон, что ниже).

**Референсы:**

Анфас:

```text
Studio character reference portrait of Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture, wearing a champagne-gold silk slip dress under a cream tailored blazer, gold drop earrings, colour palette of champagne, cream and gold. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

Три четверти:

```text
Studio character reference portrait of Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture, wearing a champagne-gold silk slip dress under a cream tailored blazer, gold drop earrings, colour palette of champagne, cream and gold. Three-quarter view, head and shoulders, the face turned towards the right edge of the picture, eyes on the camera, calm level gaze, lips closed, plain pure white seamless background, soft key light from the right of the picture, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

В полный рост:

```text
Full-length character reference photograph of Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture, wearing a champagne-gold silk slip dress under a cream tailored blazer, gold drop earrings, colour palette of champagne, cream and gold. Standing straight facing the camera, weight on both feet, arms relaxed at the sides with the hands closed loosely, whole body from head to shoes visible, plain pure white seamless background, soft even diffused light, photorealistic, 50mm lens, no text.
```

**Эмоции:**

| Файл | Фраза эмоции |
|---|---|
| `anger.png` | `hurt anger, the brows drawn together, the chin lifted, lips closed and pressed together` |
| `contempt.png` | `bright contempt, one corner of the mouth raised, the eyes cold and narrowed, lips closed` |
| `fear.png` | `open fear, a hard swallow, the eyes wide, the shoulders raised, lips closed` |
| `awe.png` | `awe, the eyes shining and wide, the shoulders softening, lips closed` |
| `grief.png` | `grief, wet eyes with glistening lower lids, the chin lowered, lips closed and pressed together` |
| `signature.png` | `a brittle bright closed-lip smile that does not reach the ice-blue eyes, the head held high` |

**Голос.** Описание голоса (VoiceDesign): `Woman, 30 years old, bright clear mezzo-soprano, quick and emotional, breath close to the surface, sharp when hurt.` Инструкция RU: `Woman, 30 years old, bright clear mezzo-soprano, quick and emotional. Native Russian speaker, realistic film dialogue.` Инструкция EN: `Woman, 30 years old, bright clear mezzo-soprano, quick and emotional. Native English speaker, neutral international accent, realistic film dialogue.`

Якорная фраза: RU «Посмотрите на неё. Это Кира Вейл.» / EN "Look at her. That's Kira Vale." Ударения: Саби́на, Крон.

**Чего камера с Сабиной не показывает никогда.**
- Крик крупным планом анфас: только со спины, из-за кадра или общим планом.
- Экран с записью охраны (27): экран отвёрнут, синий свет на её лице, рука сжимает край стола.
- Бокал в процессе (8): полный бокал в её руке, затем пустая ладонь; звон стекла за кадром.
- Слёзы-дорожки.
- Фотографию лицом к камере (содержание только графикой).
- Зеркало, у которого она поправляет причёску (зеркал в сезоне нет).

**QC Сабины.**
- [ ] SFace выше 0,363 к своему `front.png` и выше, чем к `front.png` Киры.
- [ ] Волосы платиновые, не жёлтые и не седые.
- [ ] Родинка над губой справа в кадре.
- [ ] Серьги есть только в образах `sabina` и `sabina_night`.

---

### 4.6 Тео Варга / Teo Varga, 36

**Кто.** Совладелец Шестой башни: по договору с Арисом Вейлом ему принадлежит седьмая доля. Бывший чемпион подпольного ринга Портового ряда; Арис вытащил его оттуда, дал образование, работу и долю, а не жалованье. Глава охраны Киры, её водитель и голос в её наушнике. Пять лет Корвин платит ему за отчёты о Кире, и пять лет Тео пишет ложь.

**Характер.** Огромный, спокойный, медленный, с сухим тёплым юмором. Говорит вполголоса. Видит всё. Ничего не доказывает кулаком: хватает одного взгляда. Самый свободный человек в сериале, потому что знает, чего хочет.

**Почему он грозный.** Охрана отступает от одного взгляда (2). Он единственный, кто «умер» и вернулся с книгой врага. Его юмор звучит в самые страшные минуты, и от этого страшнее врагу, а не зрителю.

| | |
|---|---|
| **Хочет** | выкупить Портовый ряд, где стоял дом его матери (его держит флот Корвина) |
| **Нужно** | жить для себя: позволить себе хотеть и быть любимым |
| **Рана** | дом матери, отнятый портовыми долгами; годы на ринге |
| **Тайна** | Корвин платит ему за слежку, а он пять лет пишет ложные отчёты; он видел, кто снял кольцо Киры |
| **Ложь, в которую верит** | «Мой долг — охранять, а не хотеть» |
| **Правда, к которой приходит** | он партнёр, его доля и его желания равны её |

**Арка по актам:**

| Акт | Серии | Кто он | Ключевые моменты |
|---|---|---|---|
| I | 1-10 | молчаливая стена и сухой юмор | 2 останавливает охрану взглядом, «Трое слева. Скучно»; 8 выбивает бокал из руки Киры |
| II | 11-20 | партнёр, а не слуга | 15 «Я видел, кто его снял»; 16 ставит все сбережения на портовый участок и проигрывает; 17 отчёт и правда: «Твой отец дал мне долю. Не жалованье» |
| III | 21-30 | друг, который «гибнет» | 22 «Кофе пока оплачен»; 23 впервые улыбается Сабине; 28 причал, выстрел за кадром, машина под водой, тела нет |
| IV | 31-40 | вернувшийся | 32 голос в наушнике: «Не оборачивайся»; 33 выходит из света фар с книгой Корвина: «Утонуть — не мой стиль»; 38 кладёт книгу на стол Совета; 40 Портовый ряд — его |

**Отношения.** Кира — дочь человека, который его спас; друг и партнёр. Сабина — искра: спорят, он улыбается, она остаётся. Корвин — хозяин его долга и его матери-дома; враг. Рем Касс — тот, кто стрелял в него на причале.

**Паспорт идентичности (подробно).**
- **Лицо:** сильное, модельное, широкая квадратная челюсть, высокие скулы.
- **Глаза:** глубоко посаженные, чёрные, под тяжёлыми бровями.
- **Нос:** широкий прямой. **Губы:** полные.
- **Кожа:** глубокая тёмно-коричневая, с живой фактурой и бликом на скулах.
- **Голова:** чисто выбритая; лицо чисто выбрито.
- **Метка:** длинный светлый заживший шрам через скальп над ухом (левая сторона кадра), память ринга.
- **Рост и сложение:** 196 см, очень высокий, мощный, широкие плечи; самая большая фигура сезона.
- **Гардероб:** I-III — оливковая кожаная куртка поверх чёрной водолазки, маленький чёрный наушник в правом ухе; после возвращения (33-40) — потёртая тёмно-оливковая вощёная куртка с высоким воротом поверх чёрной водолазки, тот же наушник.
- **Цвета:** оливковый хаки, чёрный.

**Паспорт (основной образ `teo`):**

```text
Teo Varga, a 36-year-old man, very tall and powerfully built with wide shoulders, striking model-like strong face with a broad square jaw and high cheekbones, deep dark-brown skin with natural texture, deep-set black eyes under heavy brows, a broad straight nose, full lips, a cleanly shaved head, clean-shaven face, a long pale healed scar across the scalp above the ear on the left side of the picture, wearing an olive-green leather jacket over a black turtleneck, a small black earpiece in the right ear, colour palette of olive khaki and black
```

**Предложение меток:** A long pale healed scar runs across his scalp above the ear on the left side of the picture; he is clean-shaven; no fresh wounds, no blood.

**Все образы Тео:**

- **`teo`** (Акты I-III (1-28)):

  ```text
  Teo Varga, a 36-year-old man, very tall and powerfully built with wide shoulders, striking model-like strong face with a broad square jaw and high cheekbones, deep dark-brown skin with natural texture, deep-set black eyes under heavy brows, a broad straight nose, full lips, a cleanly shaved head, clean-shaven face, a long pale healed scar across the scalp above the ear on the left side of the picture, wearing an olive-green leather jacket over a black turtleneck, a small black earpiece in the right ear, colour palette of olive khaki and black
  ```

  Портрет анфас для образа: `portraitPrompt` записи `teo` в `series.json` (тот же шаблон, что ниже).

- **`teo_returned`** (Возвращение (33-40)):

  ```text
  Teo Varga, a 36-year-old man, very tall and powerfully built with wide shoulders, striking model-like strong face with a broad square jaw and high cheekbones, deep dark-brown skin with natural texture, deep-set black eyes under heavy brows, a broad straight nose, full lips, a cleanly shaved head, clean-shaven face, a long pale healed scar across the scalp above the ear on the left side of the picture, wearing a weathered dark olive waxed canvas jacket with a high collar over a black turtleneck, a small black earpiece in the right ear, colour palette of dark olive and black
  ```

  Портрет анфас для образа: `portraitPrompt` записи `teo_returned` в `series.json` (тот же шаблон, что ниже).

**Референсы:**

Анфас:

```text
Studio character reference portrait of Teo Varga, a 36-year-old man, very tall and powerfully built with wide shoulders, striking model-like strong face with a broad square jaw and high cheekbones, deep dark-brown skin with natural texture, deep-set black eyes under heavy brows, a broad straight nose, full lips, a cleanly shaved head, clean-shaven face, a long pale healed scar across the scalp above the ear on the left side of the picture, wearing an olive-green leather jacket over a black turtleneck, a small black earpiece in the right ear, colour palette of olive khaki and black. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

Три четверти:

```text
Studio character reference portrait of Teo Varga, a 36-year-old man, very tall and powerfully built with wide shoulders, striking model-like strong face with a broad square jaw and high cheekbones, deep dark-brown skin with natural texture, deep-set black eyes under heavy brows, a broad straight nose, full lips, a cleanly shaved head, clean-shaven face, a long pale healed scar across the scalp above the ear on the left side of the picture, wearing an olive-green leather jacket over a black turtleneck, a small black earpiece in the right ear, colour palette of olive khaki and black. Three-quarter view, head and shoulders, the face turned towards the right edge of the picture, eyes on the camera, calm level gaze, lips closed, plain pure white seamless background, soft key light from the right of the picture, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

В полный рост:

```text
Full-length character reference photograph of Teo Varga, a 36-year-old man, very tall and powerfully built with wide shoulders, striking model-like strong face with a broad square jaw and high cheekbones, deep dark-brown skin with natural texture, deep-set black eyes under heavy brows, a broad straight nose, full lips, a cleanly shaved head, clean-shaven face, a long pale healed scar across the scalp above the ear on the left side of the picture, wearing an olive-green leather jacket over a black turtleneck, a small black earpiece in the right ear, colour palette of olive khaki and black. Standing straight facing the camera, weight on both feet, arms relaxed at the sides with the hands closed loosely, whole body from head to shoes visible, plain pure white seamless background, soft even diffused light, photorealistic, 50mm lens, no text.
```

**Эмоции:**

| Файл | Фраза эмоции |
|---|---|
| `anger.png` | `quiet menace, the head lowered slightly, the eyes fixed from under the brows, lips closed` |
| `contempt.png` | `amused contempt, one brow raised, the head tilted back slightly, lips closed` |
| `fear.png` | `rare fear, a slow swallow, the eyes still and wide, lips closed` |
| `awe.png` | `quiet awe, the eyes shining, the shoulders lowering, lips closed` |
| `grief.png` | `held grief, wet eyes with glistening lower lids, the jaw set, lips closed and pressed together` |
| `signature.png` | `a slow warm one-sided closed-lip smile, the eyes amused and calm` |

**Голос.** Описание голоса (VoiceDesign): `Man, 36 years old, very deep soft bass, slow, relaxed, warm dry humour, never hurries, speaks half-voice.` Инструкция RU: `Man, 36 years old, very deep soft bass, slow and relaxed, dry humour. Native Russian speaker, realistic film dialogue.` Инструкция EN: `Man, 36 years old, very deep soft bass, slow and relaxed, dry humour. Native English speaker, neutral international accent, realistic film dialogue.`

Якорная фраза: RU «Утонуть — не мой стиль.» / EN "Drowning isn't my style." Ударения: Те́о Ва́рга. Многие его реплики звучат в наушнике Киры: это голос за кадром поверх её затылка, без липсинка.

**Чего камера с Тео не показывает никогда.**
- Драку и удары: он останавливает взглядом; бокал (8) — замах, срез, пустая ладонь Киры.
- Его ранение и машину с ним внутри (28): машина у края причала без лиц, затем круги и оливковая перчатка на воде.
- Плавание и выход из воды.
- Наушник крупно в работе пальцами.
- Стереотип «верного слуги»: он не открывает дверь машины с поклоном, не ест отдельно, не ждёт в коридоре; он садится за стол.

**QC Тео.**
- [ ] Шрам на скальпе слева в кадре, светлый, заживший.
- [ ] Голова и лицо чисто выбриты.
- [ ] Масштаб: выше всех в кадре.
- [ ] Куртка оливковая (I-III) или тёмно-оливковая вощёная (IV), не чёрная.

---

### 4.7 Корвин Делл / Corvin Dell, 61

**Кто.** Бывший председатель Совета Пяти Башен. Шесть лет назад потерял кресло: решающим стал голос Ариса Вейла. Ушёл в порт и построил портовый флот Вельграда. Через год в ночь помолвки Киры столкнул Ариса с причала. Затем купил у Яна полуживую Киру, пять лет растил её как оружие против Кронов и выдавал себя за её спасителя и наставника. Его мотив — **власть и унижение**, а не деньги: он хочет вернуть себе кресло, с которого его прогнали при всех.

**Характер.** Мягкий, отеческий, терпеливый. Всегда тёплый голос и холодные глаза. Говорит долгими паузами. Никогда не угрожает прямо. Его жестокость — в заботе: он «дарит» Кире башню (16), чтобы потом забрать (30). Единственный раз за сезон произносит «Невозможно!» (36).

**Почему он грозный.** Он ни разу не спешит. Трость с серебряной головой ворона — его корона. Он входит в комнату последним, и смех смолкает (6).

| | |
|---|---|
| **Хочет** | Корону Вельграда и кресло, с которого его прогнали |
| **Нужно** | (злодей) признать, что власть, взятая чужими руками, не его |
| **Рана** | публичное унижение: голос Ариса Вейла сместил его при всём Совете |
| **Тайна** | он столкнул Ариса Вейла; купил Киру; платит Рему Кассу; связан с Августой с ночи падения; стоит за выстрелами 25, 28, 36 |
| **Ложь, в которую верит** | «Человек принадлежит тому, кто его спас» |
| **Что с ним делает финал** | Кира забирает у него имя, долги и кресло, но оставляет жизнь: «Ты будешь жить. Никем» |

**Арка по актам:**

| Акт | Серии | Кто он | Ключевые моменты |
|---|---|---|---|
| I | 1-10 | наставник и спаситель | 5 «Я тебя спас», срок до Зимнего голосования; 6 кладёт ключ: «Деньги есть» |
| II | 11-20 | тень в порту | 11 Портовый ряд принадлежит ему; 16 тайная ставка на аукционе, «Подарок. Пока»; 17 первый холод в глазах |
| III | 21-30 | игрок, который выходит из тени | 22 «Я ничего не замораживал»; 25 выстрел на помолвке (руками Рема); 28 причал; 29 скупает голоса; 30 «Я не спас тебя, Кира. Я тебя купил» |
| IV | 31-40 | поверженный | 35 улыбается у закрытого гроба; 36 Совет ворона; 38 садится в кресло Вейлов, «Тогда встретимся у воды»; 39 на коленях на причале, уведён |

**Отношения.** Кира — «дочь», которую он вырастил как оружие. Арис Вейл — человек, который его унизил и которого он убил. Августа — соучастница ночи падения, затем враг. Тео — человек, которому он платил и который ему лгал. Рем Касс — его руки. Ян — продавец, у которого он купил Киру.

**Паспорт идентичности (подробно).**
- **Лицо:** длинное узкое, строгое, модельная кость зрелого мужчины, впалые щёки, высокий лоб.
- **Глаза:** бледно-серые, под тонкими серебристыми бровями; взгляд тёплый ртом и холодный глазами.
- **Нос:** тонкий, с горбинкой. **Губы:** тонкие.
- **Кожа:** светлая обветренная, глубокие естественные линии (портовый ветер).
- **Волосы:** густые серебряные, зачёсаны прямо назад; в шторм (39) мокрые и растрёпаны ветром.
- **Чисто выбрит.** Маленький старый белый шрам в углу рта (левая сторона кадра).
- **Рост и сложение:** 185 см, высокий сухой, прямая спина; трость не от слабости, а как знак.
- **Гардероб:** длинное верблюжье шерстяное пальто поверх водолазки цвета слоновой кости; чёрная лакированная трость с полированной серебряной рукоятью в форме головы ворона (`raven_cane`). В шторм — то же пальто, промокшее.
- **Цвета:** верблюжий, слоновая кость, серебро.

**Паспорт (основной образ `corvin`):**

```text
Corvin Dell, a 61-year-old man, tall and gaunt with a straight back, striking severe long narrow face with hollow cheeks and a high forehead, light weathered skin with deep natural lines, pale grey eyes under thin silver brows, a thin hooked nose, thin lips, thick silver hair combed straight back, clean-shaven, a small old white scar at the corner of the mouth on the left side of the picture, wearing a long camel wool overcoat over an ivory turtleneck, holding a black walking cane with a silver raven-head handle, colour palette of camel, ivory and silver
```

**Предложение меток:** A small old white scar sits at the corner of his mouth on the left side of the picture; deep natural lines; no fresh wounds, no blood.

**Все образы Корвина:**

- **`corvin`** (Весь сезон):

  ```text
  Corvin Dell, a 61-year-old man, tall and gaunt with a straight back, striking severe long narrow face with hollow cheeks and a high forehead, light weathered skin with deep natural lines, pale grey eyes under thin silver brows, a thin hooked nose, thin lips, thick silver hair combed straight back, clean-shaven, a small old white scar at the corner of the mouth on the left side of the picture, wearing a long camel wool overcoat over an ivory turtleneck, holding a black walking cane with a silver raven-head handle, colour palette of camel, ivory and silver
  ```

  Портрет анфас для образа: `portraitPrompt` записи `corvin` в `series.json` (тот же шаблон, что ниже).

- **`corvin_storm`** (Шторм на причале: 39):

  ```text
  Corvin Dell, a 61-year-old man, tall and gaunt with a straight back, striking severe long narrow face with hollow cheeks and a high forehead, light weathered skin with deep natural lines, pale grey eyes under thin silver brows, a thin hooked nose, thin lips, thick silver hair combed straight back, clean-shaven, a small old white scar at the corner of the mouth on the left side of the picture, with silver hair wet and blown loose by the wind, wearing a long soaked camel wool overcoat over an ivory turtleneck, holding a black walking cane with a silver raven-head handle, colour palette of camel, ivory and silver
  ```

  Портрет анфас для образа: `portraitPrompt` записи `corvin_storm` в `series.json` (тот же шаблон, что ниже).

**Референсы:**

Анфас:

```text
Studio character reference portrait of Corvin Dell, a 61-year-old man, tall and gaunt with a straight back, striking severe long narrow face with hollow cheeks and a high forehead, light weathered skin with deep natural lines, pale grey eyes under thin silver brows, a thin hooked nose, thin lips, thick silver hair combed straight back, clean-shaven, a small old white scar at the corner of the mouth on the left side of the picture, wearing a long camel wool overcoat over an ivory turtleneck, holding a black walking cane with a silver raven-head handle, colour palette of camel, ivory and silver. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

Три четверти:

```text
Studio character reference portrait of Corvin Dell, a 61-year-old man, tall and gaunt with a straight back, striking severe long narrow face with hollow cheeks and a high forehead, light weathered skin with deep natural lines, pale grey eyes under thin silver brows, a thin hooked nose, thin lips, thick silver hair combed straight back, clean-shaven, a small old white scar at the corner of the mouth on the left side of the picture, wearing a long camel wool overcoat over an ivory turtleneck, holding a black walking cane with a silver raven-head handle, colour palette of camel, ivory and silver. Three-quarter view, head and shoulders, the face turned towards the right edge of the picture, eyes on the camera, calm level gaze, lips closed, plain pure white seamless background, soft key light from the right of the picture, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

В полный рост:

```text
Full-length character reference photograph of Corvin Dell, a 61-year-old man, tall and gaunt with a straight back, striking severe long narrow face with hollow cheeks and a high forehead, light weathered skin with deep natural lines, pale grey eyes under thin silver brows, a thin hooked nose, thin lips, thick silver hair combed straight back, clean-shaven, a small old white scar at the corner of the mouth on the left side of the picture, wearing a long camel wool overcoat over an ivory turtleneck, holding a black walking cane with a silver raven-head handle, colour palette of camel, ivory and silver. Standing straight facing the camera, weight on both feet, arms relaxed at the sides with the hands closed loosely, whole body from head to shoes visible, plain pure white seamless background, soft even diffused light, photorealistic, 50mm lens, no text.
```

**Эмоции:**

| Файл | Фраза эмоции |
|---|---|
| `anger.png` | `cold fury under control, the jaw tight, the pale eyes unblinking, lips closed and thin` |
| `contempt.png` | `fatherly contempt, a slight tilt of the head, the eyelids lowered, lips closed in a faint smile` |
| `fear.png` | `sudden fear, the head drawn back, the breath stopped with the shoulders high, lips closed` |
| `awe.png` | `cold appraisal mistaken for awe, the eyes widening slightly, the chin lowered, lips closed` |
| `grief.png` | `false grief, wet eyes with glistening lower lids, the mouth composed, lips closed` |
| `signature.png` | `a warm fatherly closed-lip smile with cold unsmiling pale eyes, the gaze straight into the camera` |

**Голос.** Описание голоса (VoiceDesign): `Man, 61 years old, soft warm low baritone, fatherly and patient, a little hoarse, long pauses, never raises his voice.` Инструкция RU: `Man, 61 years old, soft warm fatherly low baritone, a little hoarse, patient. Native Russian speaker, realistic film dialogue.` Инструкция EN: `Man, 61 years old, soft warm fatherly low baritone, a little hoarse, patient. Native English speaker, neutral international accent, realistic film dialogue.`

Якорная фраза: RU «Я тебя спас. Ты помнишь, Кира?» / EN "I saved you. Do you remember, Kira?" Ударения: Корви́н Делл.

**Чего камера с Корвином не показывает никогда.**
- Толчок Ариса (34): только трость с вороном за спиной отца в свете праздничных огней, затем пустые перила.
- Удар тростью в контакте (39): трость поднята (до), срез, он уже на коленях (после).
- Стрельбу: он никогда не держит оружие, стреляет Рем, и в момент выстрела никого нет в кадре.
- Деньги, пересчёт купюр, «паука на паутине»: никакой визуальной риторики «теневого финансиста»; его власть — порт, флот, кресло.
- Улыбку с зубами.

**QC Корвина.**
- [ ] Возраст читается (61), морщины глубокие.
- [ ] Трость с головой ворона, серебро полированное, голова ворона одна и та же (макро-референс).
- [ ] Шрам в углу рта слева в кадре.
- [ ] Пальто верблюжье, не коричневое и не бежевое.

### 4.8 Голоса главных героев (сводка для Qwen3-TTS VoiceDesign)

Один спроектированный голос на героя для обоих языков: тот же якорь, разный `instruct` («Native Russian speaker...» / «Native English speaker, neutral international accent...»). Ни один голос не клонирует реального человека.

| id | Тембр | Темп | Громкость | Акцент EN |
|---|---|---|---|---|
| kira | низкое прохладное бархатное контральто | медленный, точный | тихо, почти никогда не повышает | нейтральный международный |
| damir | тёплый глубокий баритон | ровный | низко и близко | нейтральный международный |
| yan | прохладный сухой лёгкий баритон | неспешный | ровно, без мелодии | нейтральный международный |
| augusta | низкий сухой аристократический альт | медленный | чем тише, тем страшнее | нейтральный международный |
| sabina | яркое чистое меццо-сопрано | быстрый | эмоционально, резко, когда больно | нейтральный международный |
| teo | очень глубокий мягкий бас | медленный, расслабленный | вполголоса | нейтральный международный |
| corvin | мягкий тёплый низкий баритон с хрипотцой | терпеливый, с паузами | никогда не повышает | нейтральный международный |

---

## 5. Второстепенные герои

У гостей только портрет анфас (кастинг 4 варианта); полный набор референсов не делается. Тимур, Мариам и Рем говорят; Феликс — одна реплика из-за двери; Арис и Элина в кадре без лица.

### 5.1 Тимур Орлан / Timur Orlan, 66

**Кто.** Отец Дамира, бывший глава дома Орлан. В ночь падения в 23:40 был на причале: привёз Арису Вейлу деньги, о которых тот просил. Ушёл до того, как Ариса столкнули, и пять лет молчал, потому что его присутствие делало его подозреваемым. Попросил сына солгать. В серии 25 ранен на помолвке (тело на полу, лицо отвёрнуто), в 26 жив, но без сознания; в 38 его показания приносит Дамир.

**Характер.** Тяжёлый, усталый, гордый. Отвечает молчанием и полным бокалом (12). Любит сына и стыдится этого выбора.

**Серии:** 11-13, 25 (лежит на полу, лицо отвёрнуто), 34 (флешбэк, со спины)

**Паспорт:**

```text
Timur Orlan, a 66-year-old man, heavy-set, broad square face with a heavy jaw, warm light brown skin with deep lines, dark-brown eyes under thick white brows, short white hair combed back, a short neat white beard, wearing a dark navy cardigan over a white shirt, a gold signet ring on the left hand, colour palette of navy and white
```

**Портрет:**

```text
Studio character reference portrait of Timur Orlan, a 66-year-old man, heavy-set, broad square face with a heavy jaw, warm light brown skin with deep lines, dark-brown eyes under thick white brows, short white hair combed back, a short neat white beard, wearing a dark navy cardigan over a white shirt, a gold signet ring on the left hand, colour palette of navy and white. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

**Голос:** Man, 66 years old, heavy slow hoarse bass, tired authority. Борода мешает липсинку: его реплики звучат в основном поверх лица слушателя или в профиль.

**Никогда:** лицо в момент ранения; кровь; падение в процессе. Только «после»: тело на полу, лицо отвёрнуто, золотой перстень на руке.

### 5.2 Мариам Оду / Mariam Odu, 59

**Кто.** Председатель заседаний Совета Пяти, глава дома Оду. Нейтральна. Считает голоса, оглашает устав, читает сумму «долга крови». Её лицо — лицо закона Вельграда: никто не видел, как она улыбается. Сильная тёмнокожая фигура власти, равная Августе.

**Характер.** Ровная, официальная, без эмоций. Одна фраза — один удар молотка.

**Серии:** 6, 7, 21, 29, 38, 40

**Паспорт:**

```text
Mariam Odu, a 59-year-old woman, tall, long oval face with high cheekbones, deep brown skin with fine lines, dark calm eyes, close-cropped grey natural hair, small silver stud earrings, wearing a black high-collared Council robe with a heavy silver chain of office across the chest, colour palette of black and silver
```

**Портрет:**

```text
Studio character reference portrait of Mariam Odu, a 59-year-old woman, tall, long oval face with high cheekbones, deep brown skin with fine lines, dark calm eyes, close-cropped grey natural hair, small silver stud earrings, wearing a black high-collared Council robe with a heavy silver chain of office across the chest, colour palette of black and silver. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

**Голос:** Woman, 59 years old, resonant measured alto, formal, no emotion.

**Никогда:** читаемый текст устава (только графикой); удар печатью в контакте (вставка: печать поднята, затем оттиск уже на воске).

### 5.3 Рем Касс / Rem Kass, 42

**Кто.** Начальник охраны Кронов, тайно на жалованье у Корвина. Снимает кольцо с Киры при «досмотре» на гала (показано в 16), стреляет в темноте на помолвке (25), на причале в Тео (28) и на ступенях Совета в Сабину (36). В момент выстрела никогда не в кадре. Уведён вместе с Корвином в 39.

**Характер.** Плоский, отрывистый, без эмоций. Исполнитель, не игрок.

**Серии:** 1, 2, 9, 10, 25, 28, 36, 39

**Паспорт:**

```text
Rem Kass, a 42-year-old man, stocky and thick-necked, wide flat face with a flattened nose, ruddy pale skin, small grey eyes, buzz-cut ash-blond hair, clean-shaven, wearing a black suit with a black shirt and no tie, a coiled clear earpiece wire behind the right ear, colour palette of black
```

**Портрет:**

```text
Studio character reference portrait of Rem Kass, a 42-year-old man, stocky and thick-necked, wide flat face with a flattened nose, ruddy pale skin, small grey eyes, buzz-cut ash-blond hair, clean-shaven, wearing a black suit with a black shirt and no tie, a coiled clear earpiece wire behind the right ear, colour palette of black. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

**Голос:** Man, 42 years old, flat clipped low voice, no emotion.

**Никогда:** выстрел в кадре, оружие крупно в момент выстрела, вспышка у ствола; наручники в работе пальцами. До — поднятая рука со спины или силуэт; после — звук на чёрном и реакция.

### 5.4 Феликс Грау / Felix Grau, 58

**Кто.** Нотариус Кронов, хранитель завещания Герарда Крона. Боится Августу и всё же собирается отдать документ Яну («Завтра. Не по телефону», голос за дверью в 14). Найден мёртвым в серии 15 с кольцом Киры рядом.

**Серии:** 14 (голос за дверью), 15 (только тело, лицо отвёрнуто)

**Паспорт:**

```text
Felix Grau, a 58-year-old man, thin and narrow-shouldered, bald head, pale skin, wearing a dark grey three-piece suit and round steel cufflinks, colour palette of grey
```

**Портрет (для кастинга фигуры; лицо в кадре не нужно):**

```text
Studio character reference portrait of Felix Grau, a 58-year-old man, thin and narrow-shouldered, bald head, pale skin, wearing a dark grey three-piece suit and round steel cufflinks, colour palette of grey. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.
```

**Голос:** Man, 58 years old, thin nervous tenor (one line off screen in e14).

**Никогда:** лицо мёртвого; кровь; причина смерти. Только тело за столом со спины или лицом от камеры, рука на столе, кольцо рядом вставкой.

### 5.5 Арис Вейл / Aris Vale, 58 (в момент гибели)

**Кто.** Отец Киры, глава дома Вейл. Шесть лет назад его голос сместил Корвина с председательского кресла. В ночь помолвки дочери просил денег у Тимура Орлана и не только у него (дом Вейл был в долгах). Столкнут с причала Корвином. Дал Тео долю в башне, а не жалованье. **Лица в кадре нет никогда:** спина, руки, пальто, силуэт против огней, фото на столе, которое не читается.

**Серии:** только память: 5, 17, 30, 34 (со спины, руки, силуэт); фото на столе (лицо не читается)

**Паспорт (только со спины):**

```text
Aris Vale, a 58-year-old man seen from behind, tall with broad straight shoulders, thick silver hair at the collar, wearing a long charcoal wool overcoat, a round black felt-and-silver Vale token in the right hand, colour palette of charcoal and silver
```

**Голос:** нет реплик.

**Никогда:** лицо, падение, тело в воде.

### 5.6 Элина Вейл / Elina Vale, 52

**Кто.** Мать Киры, двадцать лет считавшаяся погибшей. Дверь во второй сезон: в финале серии 40 в кадре только её рука в чёрной кожаной перчатке, чёрный конверт и двойник изумрудного кольца, надетый поверх перчатки, и записка её почерком (текст графикой): «Ты взяла их город. Теперь верни мой».

**Серии:** 40 (только рука и почерк)

**Паспорт (только рука):**

```text
the hand of a 52-year-old woman in a fitted black leather glove, holding a heavy black envelope with a dark wax seal, a twin square-cut emerald ring worn over the glove on the ring finger, colour palette of black and deep emerald green
```

**Голос:** нет реплик в сезоне 1 (голос проектируется во втором сезоне).

**Никогда:** лицо (тайна второго сезона).

---

## 6. Эпизодические роли и голоса толпы

Без паспортов и референсов; в фокусе не бывают.

| Роль | Где | Как снимать |
|---|---|---|
| Члены Совета (пять домов) | 6, 7, 21, 29, 36-38, 40 | тёмные мягкие силуэты вокруг круглого стола, поднятые руки со спины; лиц в фокусе нет |
| Гости приёмов и помолвок | 1, 4, 8, 9, 24, 25 | тёмные мягкие силуэты в вечерней одежде, свечи, огни; 1-2 описанных гостя-насмешника — взрослые мужчины 40-50 лет, только со спины или в расфокусе |
| Охрана Кронов, люди Рема | 1, 2, 9, 25 | силуэты в чёрном, со спины, в глубине кадра |
| Полиция | 9, 10, 15, 25 | голос из коридора, тени в двери, без лиц |
| Аукционист | 16 | голос за кадром, удар молотка вставкой |
| Скорбящие на похоронах | 35 | толпа со спины в снегу, чёрные зонты, лиц нет |

**Голоса толпы:** шёпот гостей, смех Совета (6), гул зала — спроектированные взрослые голоса (25-60 лет), по 3-4 варианта на язык, записаны отдельно для RU и EN.

## 7. Пары и стороны кадра

| Пара | Слева | Справа | Когда меняется |
|---|---|---|---|
| Кира — Августа | Кира, смотрит вправо | Августа, смотрит влево | в 31 они союзницы, но стороны сохраняются (союз врагов) |
| Кира — Корвин | Кира | Корвин | никогда |
| Кира — Дамир (конфликт) | Кира | Дамир | в союзе Дамир рядом с ней, слева от центра; в 40 Кира справа, Дамир слева |
| Кира — Ян | Кира | Ян | никогда; в 40 Ян отдаёт голос, стоя слева, когда Кира впервые справа |
| Кира — Сабина | Кира | Сабина до 23 | с 23 Сабина рядом с Кирой |
| Кира — Тео | Кира | Тео за её правым плечом | — |

Смена сторон в 40 — единственная за сезон и снимается как знак победы: Кира проходит через центр кадра в клипе с медленным наездом, после склейки она уже справа.

## 8. Открытые решения для основателя

1. Утвердить каст по кастинговым портретам: по 8 вариантов на каждого главного героя, по 4 на гостя. До утверждения ни одного кадра сериала не генерируется.
2. Утвердить имена после проверки занятости (Кира Вейл, Августа Крон, Вельград, «Шестая башня»).
3. Финал Яна: оставить узел собранным или распустить волосы в 40 как знак свободы (это новый образ `yan_free` с полным паспортом).
4. Голос Элины Вейл для второго сезона.

## 9. Правила изменения

- Паспорт (лицо или костюм) правится только в `build.mjs`, затем `node docs/series/the-sixth-tower/build.mjs` пересобирает `series.json` и `LOCATIONS.md`, затем обновляются паспорта в этом файле, затем `node docs/series/the-sixth-tower/check_bible.mjs` подтверждает дословное совпадение.
- После того как серия начала сниматься, её `shots.json` хранит паспорта, с которыми её снимали; изменение паспорта главного героя после старта съёмок требует решения основателя и записи в `docs/DECISIONS.md`.
- Новый костюм — новый образ с новым id, никогда не правка старого.
