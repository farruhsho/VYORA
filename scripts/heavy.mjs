// Runs a heavy command (build, test run, browser, flutter) in one of a few machine-wide places, so that
// several engineers and a GPU job can share 16 GB of memory: node scripts/heavy.mjs npx jest src/modules/media
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, writeSync, closeSync, readFileSync, rmSync } from 'node:fs';
import { freemem, tmpdir } from 'node:os';
import { join } from 'node:path';

const PLACES = Number(process.env.HEAVY_PLACES ?? 2);
const MIN_FREE_GB = Number(process.env.HEAVY_MIN_FREE_GB ?? 1.2);
const MAX_MEMORY_WAIT_MS = 5 * 60_000;
const dir = join(tmpdir(), 'app-heavy');
const command = process.argv.slice(2);

if (command.length === 0) {
  console.error('usage: node scripts/heavy.mjs <command> [arguments]');
  process.exit(2);
}
mkdirSync(dir, { recursive: true });

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

/** Takes a place, or returns null. A place whose owner has died is given back first. */
function take() {
  for (let i = 0; i < PLACES; i++) {
    const file = join(dir, `place-${i}`);
    try {
      const handle = openSync(file, 'wx');
      writeSync(handle, String(process.pid));
      closeSync(handle);
      return file;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let owner = 0;
      try {
        owner = Number(readFileSync(file, 'utf8'));
      } catch {
        continue;
      }
      if (owner > 0 && !alive(owner)) rmSync(file, { force: true });
    }
  }
  return null;
}

let place = take();
const started = Date.now();
while (!place) {
  await sleep(1500);
  place = take();
}
const waited = Math.round((Date.now() - started) / 1000);
if (waited > 2) console.error(`[heavy] waited ${waited} s for a place`);
const release = () => rmSync(place, { force: true });

const memoryFrom = Date.now();
while (freemem() / 2 ** 30 < MIN_FREE_GB && Date.now() - memoryFrom < MAX_MEMORY_WAIT_MS) await sleep(3000);

const child = spawn(command.map((part) => (/[\s"&|<>^()]/.test(part) ? `"${part.replaceAll('"', '\\"')}"` : part)).join(' '), {
  shell: true,
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
process.on('exit', release);
child.on('error', (error) => {
  console.error(`[heavy] ${error.message}`);
  process.exit(1);
});
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
