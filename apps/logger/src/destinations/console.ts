/**
 * Lines out to the container's output, which is what `docker logs` shows.
 *
 * Anyone who may run `docker logs`, or collects it, reads this: so it carries what the owner chose,
 * and the names of the entities they would rather not have there are left out of it.
 */
import { writeSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';

import { PINO_LEVEL_BY_NAME, type DockerLogLevel, type HiddenLogName } from '@nebulahome/contracts';
import { formatLogContext, formatLogLine } from '@nebulahome/logging';

import type { LogRecord } from '../record.js';
import type { LoggerSettings } from '../settings.js';

/** The container's output. */
const STDOUT = 1;

/** How long to wait for room when the output is full, in milliseconds. */
const FULL_WAIT_MS = 20;

/** The least grave line each choice lets out. */
const FROM_LEVEL: Readonly<Record<DockerLogLevel, number>> = {
  errors: PINO_LEVEL_BY_NAME.error,
  problems: PINO_LEVEL_BY_NAME.warn,
  everything: PINO_LEVEL_BY_NAME.trace,
};

/** The domains of the entities each kind is. */
const DOMAINS: Readonly<Record<HiddenLogName, readonly string[]>> = {
  lock: ['lock'],
  camera: ['camera'],
  position: ['device_tracker', 'geo_location'],
  calendar: ['calendar'],
};

/**
 * Draws lines as the container's output shows them.
 *
 * @param records - The lines.
 * @param settings - What the owner chose.
 * @returns The text, a line end after each; empty when none goes out.
 */
export function renderLines(
  records: readonly LogRecord[],
  settings: Pick<LoggerSettings, 'dockerLevel' | 'hidden'>,
): string {
  const domains = settings.hidden.flatMap((kind) => DOMAINS[kind]);
  const names =
    domains.length === 0
      ? null
      : new RegExp(String.raw`\b(${domains.join('|')})\.[a-z0-9_]+`, 'gu');
  const lines = records
    .filter((record) => record.level >= FROM_LEVEL[settings.dockerLevel])
    .map((record) => {
      const context = formatLogContext({
        ...(record.instanceId === null ? {} : { instanceId: record.instanceId }),
        ...record.context,
        ...(record.traceId === null ? {} : { traceId: record.traceId }),
      });
      const line = formatLogLine({
        time: record.time,
        level: record.level,
        service: record.sourceId,
        msg: record.message,
      });

      return `${line}${context === '' ? '' : ` ${context}`}\n`;
    })
    .join('');

  return names === null ? lines : lines.replace(names, '$1.[hidden]');
}

/**
 * The container's output, written whole and in order.
 *
 * One write to a pipe may take only a part and say so in what it returns, and a full one refuses
 * for a moment: without looking at either, lines would be lost without a word.
 */
export class ContainerOutput {
  readonly #write: (bytes: Uint8Array) => number;
  #rest: Uint8Array = new Uint8Array();
  #emptied: Promise<void> = Promise.resolve();

  /**
   * Opens the output.
   *
   * @param write - Writes bytes and says how many it took; a test's own.
   */
  public constructor(write: (bytes: Uint8Array) => number = (bytes) => writeSync(STDOUT, bytes)) {
    this.#write = write;
  }

  /**
   * Writes a text. What fits goes out before this returns, so a last word before the process ends
   * is not lost.
   *
   * @param text - The text.
   * @returns Once all of it is out.
   */
  public async print(text: string): Promise<void> {
    const isIdle = this.#rest.length === 0;

    this.#rest = Buffer.concat([this.#rest, Buffer.from(text)]);

    if (isIdle) {
      this.#emptied = this.#empty();
    }

    await this.#emptied;
  }

  /** Writes what is waiting, a little later each time there is no room. */
  async #empty(): Promise<void> {
    while (this.#rest.length > 0) {
      try {
        this.#rest = this.#rest.subarray(this.#write(this.#rest));
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') {
          this.#rest = new Uint8Array();

          throw error;
        }

        // eslint-disable-next-line no-await-in-loop -- waiting for room is what the loop is for
        await setTimeout(FULL_WAIT_MS);
      }
    }
  }
}
