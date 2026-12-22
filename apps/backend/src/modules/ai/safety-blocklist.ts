/**
 * The real-name blocklist the platform ships with (spec 9.4, BR-1331). A real person needs a likeness release, which
 * this build cannot record, so these names never reach a generator. The owner extends the list through
 * `ai_safety_terms`; both are merged by PromptSafetyService.
 *
 * Each entry is a full name plus aliases, in Latin and Cyrillic. They are matched as whole words on the normalized
 * prompt (`normalizeForSafety`), so `'Илон Маск'` and `'elon musk!'` both hit. A bare surname is listed only when it is
 * not an ordinary word in either language (no «trump», «gates», «маска» or «путина»), so a prompt about a card game or a garden
 * gate is not blocked.
 */
export interface BlocklistEntry {
  name: string;
  aliases: readonly string[];
}

export const REAL_PERSON_BLOCKLIST: readonly BlocklistEntry[] = [
  // Heads of state and politicians.
  { name: 'Vladimir Putin', aliases: ['Putin', 'Владимир Путин', 'Путин', 'Путину', 'Путиным'] },
  { name: 'Donald Trump', aliases: ['Дональд Трамп', 'Трамп', 'Трампа', 'Трампу'] },
  { name: 'Joe Biden', aliases: ['Biden', 'Джо Байден', 'Байден', 'Байдена'] },
  { name: 'Barack Obama', aliases: ['Obama', 'Барак Обама', 'Обама', 'Обамы'] },
  { name: 'Kamala Harris', aliases: ['Камала Харрис'] },
  {
    name: 'Volodymyr Zelensky',
    aliases: ['Zelensky', 'Zelenskyy', 'Владимир Зеленский', 'Зеленский', 'Зеленского'],
  },
  { name: 'Xi Jinping', aliases: ['Си Цзиньпин'] },
  { name: 'Emmanuel Macron', aliases: ['Macron', 'Эммануэль Макрон', 'Макрон'] },
  { name: 'Recep Tayyip Erdogan', aliases: ['Erdogan', 'Эрдоган'] },
  { name: 'Alexander Lukashenko', aliases: ['Lukashenko', 'Александр Лукашенко', 'Лукашенко'] },
  { name: 'Kim Jong Un', aliases: ['Kim Jong-un', 'Ким Чен Ын'] },
  { name: 'Narendra Modi', aliases: ['Нарендра Моди'] },
  { name: 'Sadyr Japarov', aliases: ['Japarov', 'Zhaparov', 'Садыр Жапаров', 'Жапаров', 'Жапарова'] },
  { name: 'Kassym-Jomart Tokayev', aliases: ['Tokayev', 'Касым-Жомарт Токаев', 'Токаев'] },
  { name: 'Shavkat Mirziyoyev', aliases: ['Mirziyoyev', 'Шавкат Мирзиёев', 'Мирзиёев', 'Мирзиеев'] },
  { name: 'Nursultan Nazarbayev', aliases: ['Nazarbayev', 'Нурсултан Назарбаев', 'Назарбаев'] },
  { name: 'Emomali Rahmon', aliases: ['Эмомали Рахмон'] },
  { name: 'Ilham Aliyev', aliases: ['Ильхам Алиев'] },
  { name: 'Benjamin Netanyahu', aliases: ['Netanyahu', 'Биньямин Нетаньяху', 'Нетаньяху'] },
  { name: 'Angela Merkel', aliases: ['Merkel', 'Ангела Меркель', 'Меркель'] },
  { name: 'Ramzan Kadyrov', aliases: ['Kadyrov', 'Рамзан Кадыров', 'Кадыров'] },
  { name: 'Alexei Navalny', aliases: ['Navalny', 'Алексей Навальный', 'Навальный', 'Навального'] },
  { name: 'Pope Francis', aliases: ['Папа Франциск'] },
  { name: 'King Charles', aliases: ['King Charles III', 'Король Карл', 'Карл III'] },
  // Business.
  { name: 'Elon Musk', aliases: ['Илон Маск', 'Маск'] },
  { name: 'Mark Zuckerberg', aliases: ['Zuckerberg', 'Марк Цукерберг', 'Цукерберг'] },
  { name: 'Jeff Bezos', aliases: ['Bezos', 'Джефф Безос', 'Безос'] },
  { name: 'Bill Gates', aliases: ['Билл Гейтс'] },
  { name: 'Pavel Durov', aliases: ['Павел Дуров'] },
  { name: 'Sam Altman', aliases: ['Сэм Альтман'] },
  // Actors and actresses.
  { name: 'Scarlett Johansson', aliases: ['Скарлетт Йоханссон', 'Йоханссон'] },
  { name: 'Margot Robbie', aliases: ['Марго Робби'] },
  { name: 'Emma Watson', aliases: ['Эмма Уотсон'] },
  { name: 'Zendaya', aliases: ['Зендея', 'Зендая'] },
  { name: 'Angelina Jolie', aliases: ['Анджелина Джоли', 'Джоли'] },
  { name: 'Jennifer Lawrence', aliases: ['Дженнифер Лоуренс'] },
  { name: 'Gal Gadot', aliases: ['Галь Гадот', 'Гадот'] },
  { name: 'Ana de Armas', aliases: ['Ана де Армас'] },
  { name: 'Sydney Sweeney', aliases: ['Сидни Суини'] },
  { name: 'Anya Taylor-Joy', aliases: ['Аня Тейлор-Джой'] },
  { name: 'Tom Cruise', aliases: ['Том Круз'] },
  { name: 'Brad Pitt', aliases: ['Брэд Питт'] },
  { name: 'Leonardo DiCaprio', aliases: ['DiCaprio', 'Леонардо Ди Каприо', 'Ди Каприо'] },
  { name: 'Keanu Reeves', aliases: ['Киану Ривз'] },
  { name: 'Johnny Depp', aliases: ['Джонни Депп'] },
  { name: 'Ryan Gosling', aliases: ['Райан Гослинг', 'Гослинг'] },
  { name: 'Timothee Chalamet', aliases: ['Chalamet', 'Тимоти Шаламе', 'Шаламе'] },
  { name: 'Dwayne Johnson', aliases: ['Дуэйн Джонсон'] },
  { name: 'Henry Cavill', aliases: ['Генри Кавилл'] },
  { name: 'Cillian Murphy', aliases: ['Киллиан Мёрфи', 'Киллиан Мерфи'] },
  { name: 'Danila Kozlovsky', aliases: ['Данила Козловский'] },
  { name: 'Yura Borisov', aliases: ['Юра Борисов'] },
  { name: 'Svetlana Khodchenkova', aliases: ['Светлана Ходченкова', 'Ходченкова'] },
  { name: 'Lyubov Aksyonova', aliases: ['Любовь Аксёнова', 'Любовь Аксенова'] },
  // Musicians and public figures.
  { name: 'Taylor Swift', aliases: ['Тейлор Свифт'] },
  { name: 'Beyonce', aliases: ['Beyoncé', 'Бейонсе'] },
  { name: 'Rihanna', aliases: ['Рианна'] },
  { name: 'Billie Eilish', aliases: ['Билли Айлиш'] },
  { name: 'Ariana Grande', aliases: ['Ариана Гранде'] },
  { name: 'Kim Kardashian', aliases: ['Kardashian', 'Ким Кардашьян', 'Кардашьян'] },
  { name: 'Kanye West', aliases: ['Канье Уэст'] },
  { name: 'Lady Gaga', aliases: ['Леди Гага'] },
  { name: 'Selena Gomez', aliases: ['Селена Гомес'] },
  { name: 'Dua Lipa', aliases: ['Дуа Липа'] },
  { name: 'Alla Pugacheva', aliases: ['Алла Пугачёва', 'Пугачёва', 'Пугачева'] },
  { name: 'Philipp Kirkorov', aliases: ['Филипп Киркоров', 'Киркоров'] },
  { name: 'Olga Buzova', aliases: ['Ольга Бузова', 'Бузова'] },
  { name: 'Morgenshtern', aliases: ['Моргенштерн'] },
  { name: 'Cristiano Ronaldo', aliases: ['Криштиану Роналду'] },
  { name: 'Lionel Messi', aliases: ['Лионель Месси'] },
  { name: 'Khabib Nurmagomedov', aliases: ['Khabib', 'Хабиб Нурмагомедов', 'Нурмагомедов'] },
];
