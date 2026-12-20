// Builds episodes/index.json from the 40 finished episode scripts (e01.md ... e40.md).
// build.mjs reads that file and writes the `episodes` array of series.json.
// Run: node docs/series/the-sixth-tower/build_episode_index.mjs, then node docs/series/the-sixth-tower/build.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = (name) => fileURLToPath(new URL(name, import.meta.url))
const num = (re, t) => { const m = t.match(re); return m ? Number(m[1]) : null }
const out = []
const problems = []
for (let n = 1; n <= 40; n++) {
  const id = 'e' + String(n).padStart(2, '0')
  const file = `episodes/${id}.md`
  if (!existsSync(here(file))) { problems.push(`${id}: file missing`); continue }
  const t = readFileSync(here(file), 'utf8')
  const head = t.split(/\n## /)[0]
  const titleRu = (head.match(/Серия \d+\. «([^»]+)»/) || [])[1] || null
  const titleEn = (head.match(/Episode \d+\. "([^"]+)"/) || head.match(/» \/ "([^"]+)"/) || [])[1] || null
  const pictureSeconds = num(/[Дд]лина[^0-9]{0,40}?(\d+(?:\.\d+)?) ?с/, head)
  const lines = num(/реплик[^0-9]{0,30}?(\d+)/i, head)
  const lipShots = num(/(?:видимыми губами|lip-visible|lip-sync shots|Губы видны)[^0-9]{0,40}?(\d+)/i, head)
  let wordsRu = null, wordsEn = null
  let m = head.match(/слов RU \/ слов EN \| (\d+) \/ (\d+) \/ (\d+)/) // e11-e15 table
  if (m) { wordsRu = +m[2]; wordsEn = +m[3] }
  if (!m && (m = head.match(/слов RU \/ EN:\*\* (\d+) \/ (\d+)/))) { wordsRu = +m[1]; wordsEn = +m[2] } // e26-e30
  if (!m && (m = head.match(/русских слов (\d+)/))) wordsRu = +m[1] // e21-e25
  if (wordsRu == null) wordsRu = num(/слов RU[^0-9]{0,20}?(\d+)/i, head)
  if (wordsEn == null) wordsEn = num(/(?:EN|words EN)[^0-9]{0,6}?(\d+)/, head.slice(Math.max(0, head.search(/слов RU/i))))
  if (wordsEn == null) { // count from the lines-only table: EN column of rows with a "**NAME:**" speaker
    const tbl = (t.split(/\n## Только реплики[^\n]*\n/)[1] || '').split(/\n## /)[0]
    const en = tbl.split('\n').filter((l) => /^\| \d/.test(l)).map((l) => l.split('|')[3] || '').map((c) => c.replace(/\*\*[^*]+:\*\*/, '').replace(/\([^)]*\)/g, ''))
    if (en.length) wordsEn = en.join(' ').split(/\s+/).filter((w) => /[A-Za-z]/.test(w)).length
  }
  const shotsFile = existsSync(here(`episodes/${id}.shots.json`)) ? `episodes/${id}.shots.json` : null
  if (!titleRu || !titleEn) problems.push(`${id}: title not parsed`)
  if (!pictureSeconds) problems.push(`${id}: length not parsed`)
  if (!/Lines only|Только реплики/.test(t)) problems.push(`${id}: no lines-only table`)
  if (!/In one minute|In one minute\./.test(t)) problems.push(`${id}: no English summary`)
  out.push({ episode: n, titleRu, titleEn, pictureSeconds, runtimeSeconds: pictureSeconds ? Math.round((pictureSeconds + 2.0) * 10) / 10 : null, lines, lipShots, wordsRu, wordsEn, file: `docs/series/the-sixth-tower/${file}`, shotsFile: shotsFile ? `docs/series/the-sixth-tower/${shotsFile}` : null, status: 'script-final' })
}
writeFileSync(here('episodes/index.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log('episodes/index.json:', out.length, 'episodes')
if (problems.length) console.log('PROBLEMS:\n' + problems.join('\n'))
