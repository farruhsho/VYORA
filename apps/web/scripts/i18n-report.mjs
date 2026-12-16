/**
 * How much of the interface each launch language has. A missing message shows in English; this report is where that is
 * visible.
 *
 *   npm run i18n:report               table of all languages
 *   npm run i18n:report -- --missing ar   the keys that one language still needs
 *
 * Ends with an error when a language that must be complete is not.
 */
import { LAUNCH_LOCALES } from '@platform/contracts/dist/common.js';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const ROOT = new URL('../src/i18n/messages/', import.meta.url);
/** Same lists as in src/i18n/messages/index.ts; its test compares them. */
const COMPLETE = ['en-US', 'ru'];
const DRAFT = ['ar'];

/** `{ 'common.save': 'Save' }` of one folder. */
function read(folder) {
  const directory = new URL(`${folder}/`, ROOT);
  if (!existsSync(directory)) return new Map();
  return new Map(
    readdirSync(directory)
      .filter((file) => file.endsWith('.json'))
      .flatMap((file) =>
        Object.entries(JSON.parse(readFileSync(new URL(file, directory), 'utf8'))).map(([key, text]) => [
          `${file.slice(0, -5)}.${key}`,
          text,
        ]),
      ),
  );
}

const source = read('en');
const names = new Intl.DisplayNames('en', { type: 'language' });
const rows = LAUNCH_LOCALES.map(({ code }) => {
  const own = code.startsWith('en-') ? source : read(code.split('-')[0]);
  const missing = [...source.keys()].filter((key) => !own.has(key));
  const unknown = [...own.keys()].filter((key) => !source.has(key));
  const status =
    missing.length === source.size
      ? 'English shown'
      : `${missing.length > 0 ? 'partly English' : 'complete'}${DRAFT.includes(code) ? ', draft without review' : ''}`;
  return { code, name: names.of(code), missing, unknown, status };
});

const wanted = process.argv[process.argv.indexOf('--missing') + 1];
if (process.argv.includes('--missing')) {
  const row = rows.find(({ code }) => code === wanted || code.split('-')[0] === wanted);
  if (!row) throw new Error(`Unknown language "${wanted}"`);
  for (const key of row.missing) console.log(`${key}\t${source.get(key)}`);
  console.log(`\n${row.code}: ${row.missing.length} of ${source.size} messages are missing`);
} else {
  console.log(`${'Language'.padEnd(28)}${'Translated'.padStart(12)}${'%'.padStart(6)}  Status`);
  for (const { code, name, missing, status } of rows) {
    const done = source.size - missing.length;
    const percent = Math.floor((done / source.size) * 100);
    console.log(
      `${`${code} ${name}`.padEnd(28)}${`${done}/${source.size}`.padStart(12)}${String(percent).padStart(6)}  ${status}`,
    );
  }
}

const broken = rows.filter(
  ({ code, missing, unknown }) => unknown.length > 0 || (COMPLETE.includes(code) && missing.length > 0),
);
for (const { code, missing, unknown } of broken) {
  console.error(
    `\n${code}: missing ${missing.join(', ') || 'nothing'}; unknown ${unknown.join(', ') || 'nothing'}`,
  );
}
process.exitCode = broken.length > 0 ? 1 : 0;
