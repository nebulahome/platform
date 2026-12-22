/**
 * What the owner chose about the lines, read again every few seconds.
 *
 * Read from the database rather than told over the bus: `logger` has no bus, and a choice about
 * what is written down can wait a few seconds.
 */
import { inArray } from 'drizzle-orm';
import { z } from 'zod';

import {
  DOCKER_LOG_LEVELS,
  HIDDEN_LOG_NAMES,
  PINO_LEVEL_BY_NAME,
  type DockerLogLevel,
  type HiddenLogName,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

/** What the owner chose. */
export type LoggerSettings = {
  /** Lines under this pino level are not saved. */
  readonly minLevel: number;

  /** What goes out to `docker logs`. */
  readonly dockerLevel: DockerLogLevel;

  /** The kinds of entities whose names do not. */
  readonly hidden: readonly HiddenLogName[];
};

/** What a house starts with, and what holds until the settings can be read. */
export const DEFAULT_SETTINGS: LoggerSettings = {
  minLevel: PINO_LEVEL_BY_NAME.info,
  dockerLevel: 'problems',
  hidden: HIDDEN_LOG_NAMES,
};

/** The keys, with how each value is read; one that does not read keeps its default. */
const KEYS = {
  minLevel: 'history.logs.min_level',
  dockerLevel: 'logs.docker.level',
  hidden: 'logs.docker.hidden',
} as const;

const settingsSchema = z.object({
  minLevel: z.int().min(10).max(60).catch(DEFAULT_SETTINGS.minLevel),
  dockerLevel: z.enum(DOCKER_LOG_LEVELS).catch(DEFAULT_SETTINGS.dockerLevel),
  hidden: z.array(z.enum(HIDDEN_LOG_NAMES)).catch([...DEFAULT_SETTINGS.hidden]),
});

/**
 * Reads what the owner chose.
 *
 * @param db - The database.
 * @returns The settings.
 */
export async function readLoggerSettings(db: Pick<Database, 'select'>): Promise<LoggerSettings> {
  const { settings } = schema.system;
  const rows = await db
    .select({ key: settings.key, value: settings.value })
    .from(settings)
    .where(inArray(settings.key, Object.values(KEYS)));
  const values = new Map(rows.map((row) => [row.key, row.value]));

  return settingsSchema.parse({
    minLevel: values.get(KEYS.minLevel),
    dockerLevel: values.get(KEYS.dockerLevel),
    hidden: values.get(KEYS.hidden),
  });
}
