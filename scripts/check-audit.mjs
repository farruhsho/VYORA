// npm audit of the production packages, without the findings that a person looked at and accepted for a while.
// Fails on every other high or critical advisory, and on an accepted one after its date. Usage: npm run audit:prod
import { spawnSync } from 'node:child_process';

/** Only with a reason why it cannot hurt the running product, and a date to look again. See docs/KNOWN_ISSUES.md, K-003. */
const ACCEPTED = {
  'GHSA-ggr8-5vv4-36mx': {
    until: '2027-03-01',
    why: 'deepmerge-ts in the Prisma command line: merges only our own config',
  },
  'GHSA-7589-6fvf-x4pw': {
    until: '2027-03-01',
    why: 'effect in the Prisma command line: sees no input of a visitor',
  },
};

const { stdout, error } = spawnSync('npm audit --omit=dev --json', {
  shell: true,
  encoding: 'utf8',
  maxBuffer: 1 << 26,
});
if (error) throw error;
const { vulnerabilities, error: refused } = JSON.parse(stdout);
if (!vulnerabilities) throw new Error(`npm audit gave no answer: ${JSON.stringify(refused)}`);

const advisories = new Map(
  Object.values(vulnerabilities)
    .flatMap(({ via }) => via)
    .filter((via) => typeof via === 'object' && ['high', 'critical'].includes(via.severity))
    .map((via) => [via.url.split('/').pop(), via]),
);
const today = new Date().toISOString().slice(0, 10);
let failed = false;
for (const [id, { name, title, url }] of advisories) {
  const accepted = ACCEPTED[id];
  const isFine = accepted !== undefined && today < accepted.until;
  failed ||= !isFine;
  console.log(
    `${isFine ? 'accepted' : 'FAIL    '}  ${name}: ${title} ${url}${accepted ? ` (${accepted.why}, until ${accepted.until})` : ''}`,
  );
}
for (const id of Object.keys(ACCEPTED))
  if (!advisories.has(id)) console.log(`solved    ${id}: take it off the list`);
if (advisories.size === 0) console.log('No high or critical advisory');
process.exit(failed ? 1 : 0);
