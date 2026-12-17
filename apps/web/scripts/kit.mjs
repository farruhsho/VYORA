/**
 * Builds or starts /dev/kit with production scripts and the production Content-Security-Policy, which the development
 * server relaxes. The result lands in `.next-kit`, so it can never be deployed in place of `.next`.
 *
 *   npm run build:kit
 *   npm run start:kit -- --port 3210
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const [command, ...rest] = process.argv.slice(2);
if (command !== 'build' && command !== 'start') throw new Error('Use: kit.mjs build | start');

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const child = spawn(process.execPath, [next, command, ...rest], {
  stdio: 'inherit',
  env: {
    ...process.env,
    APP_KIT_BUILD: '1',
    APP_ENV_LABEL: process.env.APP_ENV_LABEL ?? 'DEV',
    // The stand-in of the browser tests and the development API. Pictures are allowed at build time.
    MEDIA_ORIGINS: process.env.MEDIA_ORIGINS ?? 'http://localhost:4010,http://localhost:4000',
  },
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 1));
