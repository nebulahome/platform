/**
 * Passes a package's lines on to `packet-manager`'s own output, from where they reach `logger`
 * like any service's.
 *
 * A package's process writes into a pipe this service holds, so without this its lines would live
 * in memory alone, until the next restart. A line that is JSON goes as it is; any other - a
 * library's print, a crash's stack - is wrapped, saying whose it is.
 *
 * A package that writes without end must not push this service's own lines out of its files, so
 * each may write so many a second and the rest are counted, not kept.
 */
import { logLevelInLine } from '@nebulahome/contracts';

/** How many lines a second one package may pass on. */
const LINES_PER_SECOND = 200;

/** The window the lines are counted in, in milliseconds. */
const WINDOW_MS = 1000;

/** What the relay needs. */
export type LineRelayOptions = {
  /** Whose lines they are. */
  readonly packageId: string;

  /**
   * Takes one line, without its line end.
   *
   * @param line - The line.
   */
  readonly write: (line: string) => void;

  /** The clock, in milliseconds. */
  readonly now?: () => number;
};

/** Takes a package's lines. */
export type LineRelay = (stream: 'stdout' | 'stderr', text: string) => void;

/**
 * Whether a line is a record already: a JSON object with a message.
 *
 * @param text - The line.
 * @returns The record, or null.
 */
function recordOf(text: string): Record<string, unknown> | null {
  if (!text.startsWith('{')) {
    return null;
  }

  try {
    const value: unknown = JSON.parse(text);

    return typeof value === 'object' && value !== null && 'msg' in value ? value : null;
  } catch {
    return null;
  }
}

/**
 * Makes the relay of one package.
 *
 * @param options - See {@link LineRelayOptions}.
 * @returns What takes its lines.
 */
export function createLineRelay(options: LineRelayOptions): LineRelay {
  const { packageId, write, now = Date.now } = options;
  let windowStart = now();
  let passed = 0;
  let dropped = 0;

  /**
   * Writes a line in the package's name.
   *
   * @param level - How grave it is.
   * @param msg - What it says.
   * @param more - What else it carries.
   */
  const say = (level: string, msg: string, more: Record<string, unknown> = {}): void => {
    write(
      JSON.stringify({
        level,
        time: new Date(now()).toISOString(),
        service: `pkg-${packageId}`,
        packageId,
        ...more,
        msg,
      }),
    );
  };

  return (stream, text) => {
    if (text.trim() === '') {
      return;
    }

    if (now() - windowStart >= WINDOW_MS) {
      if (dropped > 0) {
        say('warn', 'The package writes too much: lines were left out', { dropped });
      }

      windowStart = now();
      passed = 0;
      dropped = 0;
    }

    if (passed >= LINES_PER_SECOND) {
      dropped += 1;

      return;
    }

    passed += 1;

    const record = recordOf(text);

    if (record === null) {
      // What is written to stderr is worth a look, unless the line itself says it is not.
      say(logLevelInLine(text) ?? (stream === 'stderr' ? 'warn' : 'info'), text);
    } else {
      // Its own word for who it is would not do: a package could write in another's name.
      write(JSON.stringify({ ...record, service: `pkg-${packageId}`, packageId }));
    }
  };
}
