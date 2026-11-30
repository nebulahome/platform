/**
 * Putting the script in the kernel, and keeping it there (HANDOFF_FIREWALL.md §6.3.6, PLAN_FIREWALL.md F5.2).
 *
 * `nft -c -f` checks the script; `nft -f` applies it whole, in one transaction. The last script that worked is
 * kept in root's folder and put back first when `netwatch` starts, before the database is even read. Every 30
 * seconds the table is compared with what was applied - its rules and sets without their elements or counters,
 * which change by themselves - and applied again when a `flush ruleset` or a firewall service removed or changed
 * it (F0).
 */
import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { normalizeIp } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import { runCommand } from '../conntrack/runner.js';

import { watchScript } from './build.js';

/** The file the last script that worked is kept in. */
export const LAST_GOOD_FILE = 'last-good.nft';

/** How long `nft` may take with a large script (F0: 1.5 s for 70,000 ranges on a PC). */
const NFT_TIMEOUT_MS = 60_000;

/** How an apply went. */
export type ApplyResult = { readonly ok: boolean; readonly error: string | null };

/** What the applier needs. */
export type RuleApplierOptions = {
  /** The `nft` command. */
  readonly nft: string;
  /** Root's folder for the last script that worked. */
  readonly stateDir: string;
  readonly logger: PlatformLogger;
};

/**
 * The first lines of what `nft` printed on a failure.
 *
 * @param stderr - What it printed.
 * @returns A short reason.
 */
function reasonOf(stderr: string): string {
  return (stderr.trim() || 'nft failed').split('\n').slice(0, 3).join(' ').slice(0, 300);
}

/** Applies the firewall's script and keeps it in place. */
export class RuleApplier {
  readonly #options: RuleApplierOptions;
  #script: string | null = null;
  #shape: string | null = null;

  /**
   * Remembers the command and the folder.
   *
   * @param options - The command, the folder and the logger.
   */
  constructor(options: RuleApplierOptions) {
    this.#options = options;
  }

  /**
   * The script applied last, or null before the first.
   *
   * @returns The script.
   */
  get script(): string | null {
    return this.#script;
  }

  /**
   * Puts back the last script that worked, or the observation chain alone when there is none.
   *
   * @returns How it went.
   */
  async restore(): Promise<ApplyResult> {
    const saved = await readFile(join(this.#options.stateDir, LAST_GOOD_FILE), 'utf8').catch(
      () => null,
    );
    if (saved !== null) {
      const result = await this.apply(saved, false);
      if (result.ok) return result;
      this.#options.logger.warn(
        { reason: result.error },
        'The last firewall rules no longer apply',
      );
    }
    return this.apply(watchScript(), false);
  }

  /**
   * Checks a script, then applies it; unchanged and still in place, it is left as it is.
   *
   * @param script - The script.
   * @param isSaved - Whether it becomes the last script that worked.
   * @returns How it went; on a failure the table stays as it was.
   */
  async apply(script: string, isSaved = true): Promise<ApplyResult> {
    if (script === this.#script && (await this.#readShape()) === this.#shape) {
      return { ok: true, error: null };
    }
    const { nft } = this.#options;
    const check = await runCommand(nft, ['-c', '-f', '-'], {
      input: script,
      timeoutMs: NFT_TIMEOUT_MS,
    });
    if (check.code !== 0) return { ok: false, error: reasonOf(check.stderr) };
    const applied = await runCommand(nft, ['-f', '-'], {
      input: script,
      timeoutMs: NFT_TIMEOUT_MS,
    });
    if (applied.code !== 0) return { ok: false, error: reasonOf(applied.stderr) };

    this.#script = script;
    this.#shape = await this.#readShape();
    if (isSaved) {
      const file = join(this.#options.stateDir, LAST_GOOD_FILE);
      try {
        await writeFile(`${file}.tmp`, script, { mode: 0o600 });
        await rename(`${file}.tmp`, file);
      } catch (error) {
        this.#options.logger.warn({ err: error }, 'Could not keep the firewall rules on disk');
      }
    }
    return { ok: true, error: null };
  }

  /**
   * Applies the last script again when the table vanished or was changed by somebody else.
   *
   * @returns True when it had to.
   */
  async watch(): Promise<boolean> {
    if (this.#script === null) return false;
    const shape = await this.#readShape();
    if (shape !== null && shape === this.#shape) return false;
    this.#options.logger.warn('The firewall table was removed or changed; applying it again');
    const script = this.#script;
    this.#script = null;
    const result = await this.apply(script);
    if (!result.ok)
      this.#options.logger.error({ reason: result.error }, 'Could not apply it again');
    return true;
  }

  /**
   * The table's rules and sets, without elements and counters, as a hash.
   *
   * @returns The hash, or null when the table is not there.
   */
  async #readShape(): Promise<string | null> {
    const listed = await runCommand(
      this.#options.nft,
      ['-s', '-t', 'list', 'table', 'inet', 'nebulahome'],
      { timeoutMs: 20_000 },
    );
    return listed.code === 0 ? createHash('sha256').update(listed.stdout).digest('hex') : null;
  }
}

/** Attempts the firewall dropped from one address to one port. */
export type StoppedEntry = {
  readonly remote: string;
  readonly protocol: 'tcp' | 'udp';
  readonly port: number;
  readonly packets: number;
};

/**
 * A value as an object, to read its fields.
 *
 * @param value - Anything.
 * @returns It, when it is an object; otherwise an empty one.
 */
function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/**
 * Reads a `stopped` set as `nft -j list set` prints it.
 *
 * @param json - What it printed.
 * @returns Each element with its counter; an element that does not parse is left out.
 */
export function parseStoppedSet(json: string): StoppedEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  const items = objectOf(parsed)['nftables'];
  const entries: StoppedEntry[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    const elements = objectOf(objectOf(item)['set'])['elem'];
    for (const each of Array.isArray(elements) ? elements : []) {
      const element = objectOf(objectOf(each)['elem']);
      const concat = objectOf(element['val'])['concat'];
      if (!Array.isArray(concat) || concat.length !== 3) continue;
      const [address, proto, port] = concat as unknown[];
      const remote = typeof address === 'string' ? normalizeIp(address) : null;
      const protocol =
        proto === 'tcp' || proto === 6 ? 'tcp' : proto === 'udp' || proto === 17 ? 'udp' : null;
      const packets = objectOf(element['counter'])['packets'];
      if (
        remote === null ||
        protocol === null ||
        typeof port !== 'number' ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65_535 ||
        typeof packets !== 'number' ||
        !Number.isFinite(packets)
      ) {
        continue;
      }
      entries.push({ remote, protocol, port, packets });
    }
  }
  return entries;
}

/** Turns the counters of the `stopped` sets into what was dropped since the last reading. */
export class StoppedCounter {
  #last = new Map<string, number>();

  /**
   * What each element dropped since the last reading. An element that went away and came back, or a table applied
   * again, starts from zero.
   *
   * @param entries - The elements now.
   * @returns The elements that dropped something, with how many packets.
   */
  take(entries: readonly StoppedEntry[]): StoppedEntry[] {
    const next = new Map<string, number>();
    const changed: StoppedEntry[] = [];
    for (const entry of entries) {
      const key = `${entry.remote}|${entry.protocol}|${String(entry.port)}`;
      const before = this.#last.get(key) ?? 0;
      const packets = entry.packets >= before ? entry.packets - before : entry.packets;
      next.set(key, entry.packets);
      if (packets > 0) changed.push({ ...entry, packets });
    }
    this.#last = next;
    return changed;
  }
}
