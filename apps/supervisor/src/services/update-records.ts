/**
 * What an update of Nebula Home writes down, in `updates/` of the data directory: the updater
 * (`platform-updater.ts`) and the supervisor (`platform-updates.ts`) share it, one after the other.
 *
 * - `current.json`, the marker: an update is being checked. The version that comes up reads it.
 * - `last.json`, the outcome: how the last one ended, until the owner has read it.
 * - `journal.json`, the updater's own: how far it has got. The old container is stopped while it
 *   works, and Docker does not start again what was stopped by hand: a power cut then would leave
 *   the house without a platform. So Docker starts the updater again instead, and the journal tells
 *   it where to go on. It stays once the update is over, for the supervisor to take away what the
 *   update left behind (`leftovers.ts`).
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { UPDATES_DIRECTORY } from '@nebulahome/config';
import {
  platformUpdateMarkerSchema,
  platformUpdateOutcomeSchema,
  timestampSchema,
  type PlatformUpdateOutcome,
} from '@nebulahome/contracts';

const JOURNAL_FILE = 'journal.json';
const MARKER_FILE = 'current.json';
const OUTCOME_FILE = 'last.json';

/**
 * How far an update has got.
 *
 * `replacing` - the old version is being stopped, copied aside and replaced; `confirming` - the new
 * one was started and is watched; `finishing` - it is healthy, and the old one goes; `restoring` -
 * the old one is being put back; `done` - nothing is left to do.
 */
const UPDATE_STAGES = ['replacing', 'confirming', 'finishing', 'restoring', 'done'] as const;

const snapshotSchema = z.object({
  /** The volume, or the host's folder, copied. */
  source: z.string().min(1),

  /** The volume it is copied to. */
  copy: z.string().min(1),

  /** Where the platform's container mounts it. */
  folder: z.string().min(1),
});

/** One volume copied aside. */
export type Snapshot = z.output<typeof snapshotSchema>;

const updateJournalSchema = z.object({
  /** The updater container writing it: another one starts an update of its own. */
  updater: z.string().min(1),

  /** The new version's image. */
  image: z.string().min(1),
  startedAt: timestampSchema,
  stage: z.enum(UPDATE_STAGES),

  /** Whether the new version may have written to the volumes: the copies go back then. */
  hasNewVersionRun: z.boolean(),
  snapshots: z.array(snapshotSchema),

  /** Why the old version is being put back. */
  failure: z.string().nullable(),

  /** What was done so far, for the outcome. */
  log: z.array(z.string()),

  /** Whether the copies are the owner's way back: neither version could be started. */
  areSnapshotsKept: z.boolean(),
});

/** How far an update has got, and what it made. */
export type UpdateJournal = z.output<typeof updateJournalSchema>;

/** An update being checked: the versions, and when it began. */
export type UpdateMarker = z.output<typeof platformUpdateMarkerSchema>;

/**
 * Reads one of the records.
 *
 * @param dataDir - The platform's data directory.
 * @param file - Which.
 * @param schema - What it must hold.
 * @returns It, or null when there is none or it does not read.
 */
async function readRecord<TSchema extends z.ZodType>(
  dataDir: string,
  file: string,
  schema: TSchema,
): Promise<z.output<TSchema> | null> {
  try {
    const text = await readFile(path.join(dataDir, UPDATES_DIRECTORY, file), 'utf8');

    return schema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * Writes one of the records whole and to the disk itself: they are read after a power cut.
 *
 * @param dataDir - The platform's data directory.
 * @param file - Which.
 * @param record - What it says.
 */
async function writeRecord(dataDir: string, file: string, record: unknown): Promise<void> {
  const folder = path.join(dataDir, UPDATES_DIRECTORY);
  const target = path.join(folder, file);

  await mkdir(folder, { recursive: true });
  await writeFile(`${target}.partial`, `${JSON.stringify(record, null, 2)}\n`, { flush: true });
  await rename(`${target}.partial`, target);
}

/**
 * Reads the last update's journal.
 *
 * @param dataDir - The platform's data directory.
 * @returns It; null when there is none, or an updater that kept none made the last update.
 */
export async function readUpdateJournal(dataDir: string): Promise<UpdateJournal | null> {
  return readRecord(dataDir, JOURNAL_FILE, updateJournalSchema);
}

/**
 * Writes the journal.
 *
 * @param dataDir - The platform's data directory.
 * @param journal - What it says.
 */
export async function writeUpdateJournal(dataDir: string, journal: UpdateJournal): Promise<void> {
  await writeRecord(dataDir, JOURNAL_FILE, journal);
}

/**
 * Reads the marker of an update being checked.
 *
 * @param dataDir - The platform's data directory.
 * @returns It, or null when no update left one.
 */
export async function readUpdateMarker(dataDir: string): Promise<UpdateMarker | null> {
  return readRecord(dataDir, MARKER_FILE, platformUpdateMarkerSchema);
}

/**
 * Leaves the marker that says an update is being checked.
 *
 * @param dataDir - The platform's data directory.
 * @param marker - The versions, and when it began.
 */
export async function writeUpdateMarker(dataDir: string, marker: UpdateMarker): Promise<void> {
  await writeRecord(dataDir, MARKER_FILE, marker);
}

/**
 * Takes the marker away.
 *
 * @param dataDir - The platform's data directory.
 */
export async function removeUpdateMarker(dataDir: string): Promise<void> {
  await rm(path.join(dataDir, UPDATES_DIRECTORY, MARKER_FILE), { force: true });
}

/**
 * Reads how the last update ended.
 *
 * @param dataDir - The platform's data directory.
 * @returns It, or null when there was none or the owner has dismissed it.
 */
export async function readUpdateOutcome(dataDir: string): Promise<PlatformUpdateOutcome | null> {
  return readRecord(dataDir, OUTCOME_FILE, platformUpdateOutcomeSchema);
}

/**
 * Writes how an update ended.
 *
 * @param dataDir - The platform's data directory.
 * @param outcome - How.
 */
export async function writeUpdateOutcome(
  dataDir: string,
  outcome: PlatformUpdateOutcome,
): Promise<void> {
  await writeRecord(dataDir, OUTCOME_FILE, outcome);
}

/**
 * Forgets how the last update ended.
 *
 * @param dataDir - The platform's data directory.
 */
export async function removeUpdateOutcome(dataDir: string): Promise<void> {
  await rm(path.join(dataDir, UPDATES_DIRECTORY, OUTCOME_FILE), { force: true });
}
