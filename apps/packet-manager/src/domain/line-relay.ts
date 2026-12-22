/**
 * Passes a package's lines on to `packet-manager`'s own output, from where they reach `logger`
 * like any service's.
 *
 * A package's process writes into a pipe this service holds, so without this its lines would live
 * in memory alone, until the next restart. A line that is JSON goes as it is; any other - a
 * library's print, a crash's stack - is wrapped, saying whose it is.
 *
 * A package that writes without end must not fill the disk nor push out of its files what others
 * wrote, so each has a budget of lines and of bytes: a burst goes through, a flood is cut to a
 * trickle. The rest are counted, not kept, and the count is said.
 */
import { logLevelInLine } from '@nebulahome/contracts';

/** The most a package may pass on at once, and how much of it comes back each second. */
const LINES = { burst: 200, perSecond: 20 };
const BYTES = { burst: 256 * 1024, perSecond: 8 * 1024 };

/** How long after the first line left out the count is said, in milliseconds. */
const SAY_AFTER_MS = 10_000;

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
  let lines: number = LINES.burst;
  let bytes: number = BYTES.burst;
  let countedAt = now();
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

  /** Says how many lines were left out since it last did. */
  const sayDropped = (): void => {
    say('warn', 'The package writes too much: lines were left out', { dropped });
    dropped = 0;
  };

  /**
   * The line to pass on.
   *
   * @param text - The line as the package wrote it.
   * @returns It, in the package's name; null for one that is no record, or cannot be written again.
   */
  const relayed = (text: string): string | null => {
    const record = recordOf(text);

    try {
      // Its own word for who it is would not do: a package could write in another's name.
      return record === null
        ? null
        : JSON.stringify({ ...record, service: `pkg-${packageId}`, packageId });
    } catch {
      return null;
    }
  };

  return (stream, text) => {
    if (text.trim() === '') {
      return;
    }

    const seconds = Math.max(0, now() - countedAt) / 1000;

    countedAt = now();
    lines = Math.min(LINES.burst, lines + seconds * LINES.perSecond);
    bytes = Math.min(BYTES.burst, bytes + seconds * BYTES.perSecond);

    if (lines < 1 || bytes < text.length) {
      if (dropped === 0) {
        // Later, and by itself: a package that falls silent would otherwise never have it said.
        setTimeout(sayDropped, SAY_AFTER_MS).unref();
      }

      dropped += 1;

      return;
    }

    lines -= 1;
    bytes -= text.length;

    const line = relayed(text);

    if (line === null) {
      // What is written to stderr is worth a look, unless the line itself says it is not.
      say(logLevelInLine(text) ?? (stream === 'stderr' ? 'warn' : 'info'), text);
    } else {
      write(line);
    }
  };
}
