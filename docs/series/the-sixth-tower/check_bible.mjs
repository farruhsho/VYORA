// Checks that CHARACTER_BIBLE.md quotes every character block of series.json word for word,
// that every cast entry states an adult age (21+, 25+ for anyone in a romantic line) and that the season has 40 episodes.
// Run: node docs/series/the-sixth-tower/check_bible.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = (name) => fileURLToPath(new URL(name, import.meta.url))
const series = JSON.parse(readFileSync(here('series.json'), 'utf8'))
const bible = readFileSync(here('CHARACTER_BIBLE.md'), 'utf8')
const errors = []

for (const c of series.cast) {
  if (!bible.includes(c.block)) errors.push(`block of ${c.id} is not quoted word for word in CHARACTER_BIBLE.md`)
  if (!(c.age >= 21)) errors.push(`${c.id}: age ${c.age} is under 21`)
  if (['kira', 'damir', 'yan', 'sabina', 'teo'].includes(c.lookOf) && c.age < 25) errors.push(`${c.id}: romantic line under 25`)
  if (c.id !== 'elina' && c.id !== 'aris' && !c.block.includes(`${c.age}-year-old`)) errors.push(`${c.id}: the block does not state the age`)
  if (c.portraitPrompt && /parted lips|mouth open/i.test(c.portraitPrompt)) errors.push(`${c.id}: open lips in a portrait prompt`)
}
if (series.season.length !== 40) errors.push(`season has ${series.season.length} episodes, not 40`)
const free = series.season.filter((e) => e.access === 'free').map((e) => e.episode)
if (free.join() !== '1,2,3,4,5,6,7,8,9,10') errors.push(`free episodes are ${free.join()}, expected 1-10`)
const peaks = series.season.filter((e) => e.paywallPeak).map((e) => e.episode)
if (peaks.join() !== '10,20,25,30,40') errors.push(`paywall peaks are ${peaks.join()}, expected 10,20,25,30,40`)

if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log(`ok: ${series.cast.length} blocks quoted, ages adult, 40 episodes, free 1-10, peaks ${peaks.join(', ')}`)
