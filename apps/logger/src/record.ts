/**
 * One line, read: what `logger` hands to the database and to the container's output.
 */

/** Who can have written a line. */
export type SourceKind = 'service' | 'integration' | 'package' | 'browser';

/** One line. */
export type LogRecord = {
  readonly time: Date;

  /** Made from the file and the offset it was read at: the same each time it is read. */
  readonly id: string;

  /** A pino level, 10 through 60. */
  readonly level: number;
  readonly sourceKind: SourceKind;

  /** The service's name, the vendor's id or the package's id. */
  readonly sourceId: string;

  /** The slug of the device it is about, when it is about one. */
  readonly instanceId: string | null;
  readonly message: string;
  readonly traceId: string | null;
  readonly context: Readonly<Record<string, unknown>>;
};
