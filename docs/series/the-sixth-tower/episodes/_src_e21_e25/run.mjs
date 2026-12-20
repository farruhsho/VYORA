import { write } from './common.mjs';
const eps = process.argv.slice(2);
for (const e of eps) {
  const ep = (await import('./' + e + '.mjs')).default;
  const r = write(ep);
  console.log(`e${ep.n}: ${r.total.toFixed(1)}s scenes ${r.nScenes} shots ${r.nShots} lines ${r.lines.length} words ${r.ruWords} lip ${r.lipN} bytes ${r.md.length}`);
  for (const i of r.issues) console.log('  !', i);
}
