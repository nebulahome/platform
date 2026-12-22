/**
 * Running the kernel's tools: `conntrack -E` followed for as long as `netwatch` runs, restarted with a growing
 * wait when it ends, and the short commands (`conntrack -L`, `nft`) run to the end.
 */
import { spawn } from 'node:child_process';

import { backoffDelayMs } from '@nebulahome/bus';
import type { PlatformLogger } from '@nebulahome/logging';

/** What a command printed and how it ended. */
export type CommandResult = {
  /** The exit code; null when it could not start or was killed. */
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
};

/** The most a short command may print before it is stopped. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/**
 * Runs a command to its end.
 *
 * @param command - The program.
 * @param args - Its arguments; nothing goes through a shell.
 * @param options - What it reads on its input, and how long it may take.
 * @param options.input - Its input.
 * @param options.timeoutMs - When it is killed.
 * @returns What it printed and its exit code; never throws.
 */
export function runCommand(
  command: string,
  args: readonly string[],
  options: { readonly input?: string; readonly timeoutMs?: number } = {},
): Promise<CommandResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => child.kill('SIGKILL'), options.timeoutMs ?? 30_000);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) child.kill('SIGKILL');
      else out.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout: '', stderr: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      });
    });
    // A command that ends before reading its input (or never reads it) would make the write fail with
    // EPIPE: an error event nobody listened to ends the whole process (seen in the container).
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.input ?? '');
  });
}

/** What following a command's lines needs. */
export type FollowOptions = {
  readonly command: string;
  readonly args: readonly string[];
  readonly onLine: (line: string) => void;
  readonly logger: PlatformLogger;
};

/** A command followed line by line, restarted when it ends. */
export class LineFollower {
  readonly #options: FollowOptions;
  #child: ReturnType<typeof spawn> | undefined;
  #restart: NodeJS.Timeout | undefined;
  #attempt = 0;
  #isStopped = true;

  /**
   * Prepares the follower; nothing runs until {@link LineFollower.start}.
   *
   * @param options - The command and where its lines go.
   */
  constructor(options: FollowOptions) {
    this.#options = options;
  }

  /** Starts the command. */
  start(): void {
    this.#isStopped = false;
    this.#spawn();
  }

  /** Stops the command and every restart. */
  stop(): void {
    this.#isStopped = true;
    clearTimeout(this.#restart);
    this.#child?.kill('SIGTERM');
  }

  /** Starts the command once, and plans the next start when it ends. */
  #spawn(): void {
    const { command, args, onLine, logger } = this.#options;
    const startedAt = Date.now();
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.#child = child;
    let partial = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      const lines = `${partial}${text}`.split('\n');
      partial = lines.pop() ?? '';
      for (const line of lines) onLine(line);
    });
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      // Told to stop, `conntrack` counts there what it showed.
      if (this.#isStopped) return;
      logger.warn({ command, output: text.trim().slice(0, 500) }, 'The kernel tool complained');
    });
    child.on('error', (error) => {
      logger.warn({ err: error, command }, 'Could not run a kernel tool');
    });
    child.on('close', (code) => {
      if (this.#isStopped) return;
      // A run that lasted a minute was a good one: the wait starts again from the shortest.
      this.#attempt = Date.now() - startedAt > 60_000 ? 1 : this.#attempt + 1;
      const delayMs = backoffDelayMs(this.#attempt, { baseMs: 1000, maxMs: 60_000 });
      logger.warn({ command, code, delayMs }, 'A kernel tool stopped; starting it again');
      this.#restart = setTimeout(() => {
        if (!this.#isStopped) this.#spawn();
      }, delayMs);
      this.#restart.unref();
    });
  }
}
