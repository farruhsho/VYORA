import fs from 'node:fs';
import { render } from './lib.mjs';
const OUT = 'C:/project/dastovia-series/docs/series/the-sixth-tower/episodes';
fs.mkdirSync(OUT, { recursive: true });
for (const n of process.argv.slice(2)) {
  const ep = (await import(`./e${n}.mjs`)).default;
  const r = render(ep);
  fs.writeFileSync(`${OUT}/e${n}.md`, r.md);
  console.log(`e${n}: ${r.total.toFixed(1)}s shots ${r.nShots} lines ${r.nLines} lip ${r.nLip} wordsRU ${r.wRu} EN ${r.wEn} bytes ${r.md.length}`);
  console.log(r.sylRows.filter(x=>x.includes('<<<')).join('\n'));
}
