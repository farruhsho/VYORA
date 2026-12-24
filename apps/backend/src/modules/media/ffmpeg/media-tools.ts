import { Injectable } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { AppConfig } from '../../../config/app-config.service';

/** FFmpeg could not read or write the file. The message is for logs: it contains paths. */
export class MediaToolError extends Error {
  constructor(
    message: string,
    /** Last lines of the log. */
    readonly log: string,
  ) {
    super(message);
    this.name = 'MediaToolError';
  }
}
/** The program ran longer than it may. */
export class MediaToolTimeout extends MediaToolError {}
/** The program never started, or the system ended it in the middle. Then it said nothing about the file. */
export class MediaToolStopped extends MediaToolError {}

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code;

/** This computer had no memory left. */
export const isOutOfMemory = (error: unknown): boolean =>
  ['ENOMEM', 'ERR_MEMORY_ALLOCATION_FAILED'].includes(codeOf(error) ?? '') ||
  (error instanceof MediaToolError &&
    /Cannot allocate memory|malloc of size \d+ failed|bad_alloc/i.test(error.log));
/** This computer had no disk space left. */
export const isDiskFull = (error: unknown): boolean =>
  ['ENOSPC', 'EDQUOT'].includes(codeOf(error) ?? '') ||
  (error instanceof MediaToolError && /No space left on device/i.test(error.log));
/**
 * The program read the file and refused it. Everything else is about this computer (no memory, no disk, too slow, ended
 * by the system), and the same file may pass a moment later.
 */
export const isFaultOfFile = (error: unknown): error is MediaToolError =>
  error instanceof MediaToolError &&
  !(error instanceof MediaToolTimeout) &&
  !(error instanceof MediaToolStopped) &&
  !isOutOfMemory(error) &&
  !isDiskFull(error);

export interface ToolOptions {
  signal: AbortSignal;
  timeoutMs: number;
  /** Working directory. Output names are relative to it. */
  cwd?: string;
  /** Called with the position in the output. */
  onPosition?: (milliseconds: number) => void;
  /** Work that may take longer. It gives way to everything else on this computer. */
  isBackground?: boolean;
}
export interface ToolOutput {
  stdout: Buffer;
  /** Complete log, up to 4 MB. */
  log: string;
}

const MAX_LOG_BYTES = 4 * 1024 * 1024;
const MAX_STDOUT_BYTES = 64 * 1024 * 1024;

/**
 * FFmpeg and ffprobe as child processes. Arguments are an array and never pass a shell. Inputs are opened with
 * `localInput`, so a prepared file cannot make FFmpeg call another address.
 */
@Injectable()
export class MediaTools {
  constructor(private readonly config: AppConfig) {}

  ffmpeg(args: readonly string[], options: ToolOptions): Promise<ToolOutput> {
    const progress = options.onPosition ? ['-progress', 'pipe:1', '-stats_period', '1'] : [];
    return this.run(
      this.config.get('FFMPEG_PATH'),
      ['-hide_banner', '-nostdin', '-nostats', '-y', ...progress, ...args],
      options,
    );
  }

  async ffprobe(args: readonly string[], options: ToolOptions): Promise<unknown> {
    const { stdout } = await this.run(
      this.config.get('FFPROBE_PATH'),
      ['-v', 'error', '-of', 'json', ...args],
      options,
    );
    return JSON.parse(stdout.toString('utf8')) as unknown;
  }

  /** First line of `ffmpeg -version`, for reports. */
  async version(signal: AbortSignal): Promise<string> {
    const { stdout } = await this.run(this.config.get('FFMPEG_PATH'), ['-version'], {
      signal,
      timeoutMs: 10_000,
    });
    return /^ffmpeg version (\S+)/.exec(stdout.toString('utf8'))?.[1] ?? 'unknown';
  }

  private run(command: string, args: readonly string[], options: ToolOptions): Promise<ToolOutput> {
    const { signal, timeoutMs, cwd, onPosition, isBackground } = options;
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const child = spawn(command, args, {
        cwd,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      if (isBackground) giveWay(child.pid);
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let failure: unknown = null;
      const stop = (reason: unknown) => {
        failure ??= reason;
        child.kill('SIGKILL');
      };
      const tail = () => Buffer.concat(stderr).toString('utf8').slice(-4000);
      const timer = setTimeout(
        () => stop(new MediaToolTimeout(`${command} ran longer than ${timeoutMs} ms`, tail())),
        timeoutMs,
      );
      const onAbort = () => stop(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });

      child.stdout.on('data', (chunk: Buffer) => {
        if (onPosition) {
          const at = [...chunk.toString('latin1').matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1];
          if (at !== undefined) onPosition(Math.floor(Number(at) / 1000));
          return;
        }
        stdoutBytes += chunk.length;
        if (stdoutBytes > MAX_STDOUT_BYTES) stop(new MediaToolError(`${command} writes too much`, tail()));
        else stdout.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderrBytes += chunk.length;
        if (stderrBytes <= MAX_LOG_BYTES) stderr.push(chunk);
        // A file that makes the program complain without end is broken, and the log would fill the memory.
        else stop(new MediaToolError(`${command} logs too much`, tail()));
      });
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
      };
      child.on('error', (error) => {
        finish();
        reject(new MediaToolStopped(`${command} could not start: ${error.message}`, ''));
      });
      child.on('close', (code) => {
        finish();
        if (failure) reject(failure as Error);
        else if (isEndedBySystem(code))
          reject(new MediaToolStopped(`${command} was ended by the system (${code}): ${tail()}`, tail()));
        else if (code !== 0) reject(new MediaToolError(`${command} ended with ${code}: ${tail()}`, tail()));
        else resolve({ stdout: Buffer.concat(stdout), log: Buffer.concat(stderr).toString('utf8') });
      });
    });
  }
}

/** A signal has no code. Windows gives its own error (0xC0……), which is none of the codes of FFmpeg. */
const isEndedBySystem = (code: number | null): boolean =>
  code === null || (code >= 0xc0000000 && code <= 0xc0ffffff);

function giveWay(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    setPriority(pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // It ended already, or this system does not allow it. The work itself is not worse for it.
  }
}

/** Opens only this file. Playlists and containers that point to another address fail. */
export const localInput = (file: string): string[] => ['-protocol_whitelist', 'file,pipe', '-i', file];
