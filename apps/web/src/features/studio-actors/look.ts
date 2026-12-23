/**
 * Actors play adults, and a generated face often looks younger than its age: so a look starts from 25 here. The server
 * itself refuses everybody under 18.
 */
export const MIN_AGE = 25;

const WITH_UNIT = /(?<![\p{L}\d])(\d{1,3})\s*[-–—]?\s*(?:лет|год|years?|yrs?|y\.?\s?o(?!\p{L}))/iu;
const AFTER_WORD = /(?:возраст|(?<!\p{L})age)\D{0,12}(\d{1,3})(?!\d)/iu;
const FIRST_NUMBER = /^\s*(\d{1,3})(?!\d)(?!\s*(?:см|кг|cm|kg))/iu;

/** The age that a look names: «28 лет», «28-летняя», «возраст: 28», "28 years old", or a number at the very start. */
export function ageOf(look: string): number | null {
  const found = WITH_UNIT.exec(look) ?? AFTER_WORD.exec(look) ?? FIRST_NUMBER.exec(look);
  return found ? Number(found[1]) : null;
}
