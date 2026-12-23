import { expect, it } from 'vitest';
import { ageOf } from './look';

it.each([
  ['28 лет, тонкое лицо', 28],
  ['Стройная 28-летняя женщина', 28],
  ['Рост 180 см, 31 год, седые виски', 31],
  ['возраст: 35, тёмные волосы', 35],
  ['27, короткие волосы', 27],
  ['28 years old, long hair', 28],
  ['A 28-year-old woman', 28],
  ['Age 40, grey temples', 40],
  ['16 лет', 16],
])('reads the age from «%s»', (look, age) => {
  expect(ageOf(look)).toBe(age);
});

it.each(['', 'Длинные тёмные волосы', '180 см, чёрное пальто', 'Пальто 1990 года'])(
  'finds no age in «%s»',
  (look) => {
    expect(ageOf(look)).toBeNull();
  },
);
