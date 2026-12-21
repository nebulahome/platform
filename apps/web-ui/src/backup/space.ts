/**
 * The room on a location, as its card shows it: what the backups take, what other files take,
 * what is free, how many more backups fit, and whether its retention can be kept at all.
 *
 * A location keeps `archivesKept(retention)` backups plus the one being written, besides the kept
 * ones (which retention never removes); when the room left for those is less, the card warns and
 * offers the largest retention that fits.
 */
import type { BackupFrequency, BackupLocationView, BackupRetention } from '@nebulahome/contracts';

import { archivesKept } from '@/backup/estimates';

/** What a location's space comes to. */
export type LocationSpace = {
  /** Its size. */
  readonly total: number;

  /** What is free. */
  readonly free: number;

  /** What its backups take. */
  readonly backups: number;

  /** What everything else on it takes. */
  readonly other: number;

  /** How many more backups of the expected size fit, or null when the size is not known. */
  readonly fits: number | null;

  /** Whether its retention cannot be kept: too little room for the backups it keeps. */
  readonly isShort: boolean;

  /** The largest retention that fits, when it cannot be kept; null when none is any smaller. */
  readonly suggestion: BackupRetention | null;
};

/** One day, in milliseconds. */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How many of a location's backups the clean-up after the next one removes.
 *
 * @param retention - What the location keeps.
 * @param madeAt - When each backup there was made, the kept ones left out: they always stay.
 * @param now - The moment.
 * @returns How many go.
 */
export function removedBy(
  retention: BackupRetention,
  madeAt: readonly Date[],
  now: number,
): number {
  return retention.mode === 'count'
    ? Math.max(0, madeAt.length + 1 - retention.value)
    : madeAt.filter((each) => each.getTime() < now - retention.value * DAY_MS).length;
}

/**
 * The largest retention of the same kind that leaves room for one more backup being written.
 *
 * @param retention - What the location keeps now.
 * @param slots - How many backups the room holds, the one being written included.
 * @param frequency - How often backups run.
 * @returns The retention, at least one backup or one day.
 */
export function retentionThatFits(
  retention: BackupRetention,
  slots: number,
  frequency: BackupFrequency,
): BackupRetention {
  if (retention.mode === 'count') {
    return { mode: 'count', value: Math.max(1, slots - 1) };
  }

  let days = retention.value;

  while (days > 1 && archivesKept({ mode: 'days', value: days }, frequency) + 1 > slots) {
    days -= 1;
  }

  return { mode: 'days', value: days };
}

/**
 * A location's space, from what was last read of it.
 *
 * @param location - The location.
 * @param each - The size a backup is expected to have; null before anything is known.
 * @param frequency - How often backups run.
 * @returns The space, or null when the location cannot say (FTP) or was never read.
 */
export function spaceOf(
  location: Pick<
    BackupLocationView,
    'freeBytes' | 'totalBytes' | 'archiveBytes' | 'keptBytes' | 'retention'
  >,
  each: number | null,
  frequency: BackupFrequency,
): LocationSpace | null {
  const { freeBytes: free, totalBytes: total } = location;

  if (free === null || total === null || total <= 0) {
    return null;
  }

  const other = Math.max(0, total - free - location.archiveBytes);

  if (each === null || each <= 0) {
    return {
      total,
      free,
      backups: location.archiveBytes,
      other,
      fits: null,
      isShort: false,
      suggestion: null,
    };
  }

  const keep = archivesKept(location.retention, frequency);
  const room = total - other - location.keptBytes;
  const isShort = room < (keep + 1) * each;
  const fitting = retentionThatFits(location.retention, Math.floor(room / each), frequency);

  return {
    total,
    free,
    backups: location.archiveBytes,
    other,
    fits: Math.floor(free / each),
    isShort,
    suggestion: isShort && fitting.value < location.retention.value ? fitting : null,
  };
}
