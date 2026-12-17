import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const DIST = resolve(__dirname, '../../dist');
/** Windows cannot send SIGTERM, so there the parent asks the process to raise it itself. */
const LAUNCHER = `process.on('message', (signal) => process.emit(signal, signal)); require(process.env.APP_ENTRY)`;

/** `node dist/main` as a process of its own, on the database and the keys of this test file (`npm run build` first). */
export class BuiltApi {
  private output = '';

  private constructor(
    private readonly child: ChildProcess,
    private readonly directory: string,
    readonly url: string,
  ) {
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding('utf8').on('data', (text: string) => (this.output += text));
    }
  }

  static async start(env: Record<string, string> = {}): Promise<BuiltApi> {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    // Away from the .env file of the developer. `development`, so that the process runs its jobs itself.
    const directory = mkdtempSync(join(tmpdir(), 'app-e2e-'));
    const child = spawn(process.execPath, ['-e', LAUNCHER], {
      cwd: directory,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        LOG_LEVEL: 'info',
        PORT: String(port),
        PUBLIC_API_URL: url,
        APP_ENTRY: join(DIST, 'main.js'),
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const api = new BuiltApi(child, directory, url);
    try {
      await api.ready();
    } catch (error) {
      child.kill('SIGKILL');
      throw error;
    }
    return api;
  }

  get log(): string {
    return this.output;
  }

  /** Runs a built command line tool, for example `cli/grant-owner`, with the same environment. */
  async cli(name: string, ...args: string[]): Promise<string> {
    const env = { ...process.env, NODE_ENV: 'development' };
    const { stdout } = await promisify(execFile)(process.execPath, [join(DIST, `${name}.js`), ...args], {
      cwd: this.directory,
      env,
    });
    return stdout;
  }

  /** Asks for a graceful stop. Resolves with the time it took. */
  async stop(): Promise<number> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return 0;
    const startedAt = Date.now();
    const ended = new Promise((done) => this.child.once('exit', done));
    if (process.platform === 'win32') this.child.send('SIGTERM');
    else this.child.kill('SIGTERM');
    const timer = setTimeout(() => this.child.kill('SIGKILL'), 40_000);
    await ended;
    clearTimeout(timer);
    rmSync(this.directory, { recursive: true, force: true });
    return Date.now() - startedAt;
  }

  private async ready(): Promise<void> {
    for (let i = 0; i < 240; i++) {
      if (this.child.exitCode !== null)
        throw new Error(`The process ended with ${this.child.exitCode}:\n${this.output}`);
      const response = await fetch(`${this.url}/api/v1/health/ready`).catch(() => null);
      if (response?.ok) return;
      await sleep(250);
    }
    throw new Error(`The process is not ready after a minute:\n${this.output}`);
  }
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}
