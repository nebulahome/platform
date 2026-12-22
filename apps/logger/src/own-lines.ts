/**
 * What `logger` says itself. It has no `s6-log` in front of it, so its lines go straight to the
 * container's output, whatever the owner chose for the others, and wait here for the database.
 */
import { SERVICE_NAME } from './config.js';
import { renderLines, type ContainerOutput } from './destinations/console.js';
import { parseLines } from './parse.js';
import type { LogRecord } from './record.js';

/** How many wait for the database at most; the oldest go first. */
const WAITING_LIMIT = 200;

/** The lines `logger` writes. */
export class OwnLines {
  readonly #output: ContainerOutput;
  readonly #startedAt = new Date().toISOString();
  #count = 0;
  #waiting: LogRecord[] = [];

  /**
   * Opens them.
   *
   * @param output - The container's output.
   */
  public constructor(output: ContainerOutput) {
    this.#output = output;
  }

  /**
   * Takes a line from the service's logger.
   *
   * @param line - The line, as JSON.
   */
  public write(line: string): void {
    const stamp = new Date().toISOString().replace('T', ' ').replace('Z', '000000');
    const records = parseLines(SERVICE_NAME, [
      { stamp, text: line.trimEnd(), file: this.#startedAt, offset: this.#count },
    ]);

    this.#count += 1;
    this.#waiting = [...this.#waiting, ...records].slice(-WAITING_LIMIT);
    this.#output
      .print(renderLines(records, { dockerLevel: 'everything', hidden: [] }))
      .catch(() => {
        // The output is closed: there is nobody left to tell.
      });
  }

  /**
   * Hands over the lines that wait.
   *
   * @param save - Saves them; when it fails they wait on.
   */
  public async drain(save: (records: readonly LogRecord[]) => Promise<void>): Promise<void> {
    const lines = this.#waiting;

    if (lines.length > 0) {
      await save(lines);
      this.#waiting = this.#waiting.filter((line) => !lines.includes(line));
    }
  }
}
