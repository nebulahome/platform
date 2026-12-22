/**
 * Two weeks of believable lines, for working on the Logs page: outside the container no service
 * writes the files `logger` follows.
 *
 * `pnpm --filter @nebulahome/logger seed`. Run twice, it adds nothing: a line's id comes from its
 * place, and the places are the same all day.
 */
import { loadConfigOrExit } from '@nebulahome/config';
import { createDatabase } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { loggerEnvSchema, SERVICE_NAME } from './config.js';
import { saveLines } from './destinations/database.js';
import { idOf } from './parse.js';
import type { LogRecord } from './record.js';

/** How far back the lines go. */
const DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a kind of line is written from. */
type Sample = Pick<LogRecord, 'sourceKind' | 'sourceId' | 'level' | 'message'> & {
  /** How many a day. */
  readonly perDay: number;
  readonly instanceId?: string;
  readonly context?: Readonly<Record<string, unknown>>;

  /** Of the last so many days alone. */
  readonly days?: number;
};

const SAMPLES: readonly Sample[] = [
  {
    sourceKind: 'integration',
    sourceId: 'shelly',
    instanceId: 'garage-relay',
    level: 40,
    message: 'The device did not answer in 5000 ms',
    context: { host: '192.0.2.61', attempt: 3 },
    perDay: 40,
    days: 2,
  },
  {
    sourceKind: 'integration',
    sourceId: 'solax',
    instanceId: 'inverter',
    level: 50,
    message: 'Reading the registers failed: illegal data address 0x0144',
    context: { unit: 1 },
    perDay: 6,
    days: 5,
  },
  {
    sourceKind: 'package',
    sourceId: 'music',
    level: 50,
    message: 'The account refused the token: sign in again',
    perDay: 3,
  },
  {
    sourceKind: 'service',
    sourceId: 'backup',
    level: 40,
    message: 'The network share is full: the oldest copy was kept',
    perDay: 1,
  },
  {
    sourceKind: 'service',
    sourceId: 'core',
    level: 60,
    message: 'Core failed with an error it did not catch',
    context: {
      err: { type: 'TypeError', message: 'x is undefined', stack: 'TypeError: x\n    at y' },
    },
    perDay: 1,
    days: 1,
  },
  { sourceKind: 'service', sourceId: 'core', level: 30, message: 'Automation run', perDay: 160 },
  { sourceKind: 'service', sourceId: 'api', level: 30, message: 'Request completed', perDay: 90 },
  {
    sourceKind: 'service',
    sourceId: 'postgres',
    level: 30,
    message: 'checkpoint complete',
    perDay: 60,
  },
  {
    sourceKind: 'integration',
    sourceId: 'shelly',
    instanceId: 'kitchen-light',
    level: 30,
    message: 'The device is connected',
    perDay: 12,
  },
  {
    sourceKind: 'package',
    sourceId: 'music',
    level: 30,
    message: 'Playing on Living room',
    perDay: 20,
  },
];

/**
 * The lines of one sample.
 *
 * @param sample - The sample.
 * @param place - Its place among them.
 * @param midnight - The start of today.
 * @returns The lines, none in the future.
 */
function linesOf(sample: Sample, place: number, midnight: number): LogRecord[] {
  const days = sample.days ?? DAYS;

  return Array.from({ length: days * sample.perDay }, (unused, index) => {
    // A step that shares nothing with the day's length spreads them without a pattern to the eye.
    const time = midnight + DAY_MS - ((index * days * DAY_MS * 0.618_034) % (days * DAY_MS));

    return {
      time: new Date(time),
      id: idOf(`seed-${String(place)}`, String(midnight), index),
      level: sample.level,
      sourceKind: sample.sourceKind,
      sourceId: sample.sourceId,
      instanceId: sample.instanceId ?? null,
      message: sample.message,
      traceId: `seed-${String(place)}-${String(index % 7)}`,
      context: sample.context ?? {},
    };
  }).filter((line) => line.time.getTime() < Date.now());
}

const config = loadConfigOrExit(loggerEnvSchema);
const logger = createLogger({
  service: SERVICE_NAME,
  version: config.NEBULA_VERSION,
  level: 'info',
  pretty: true,
});

if (config.NODE_ENV === 'development') {
  const database = createDatabase({
    connectionString: config.DATABASE_URL,
    applicationName: SERVICE_NAME,
    role: 'nebula_logger',
  });
  const midnight = new Date().setHours(0, 0, 0, 0);
  const lines = SAMPLES.flatMap((sample, place) => linesOf(sample, place, midnight));

  await saveLines(database.db, logger, lines, 0);
  await database.close();
  logger.info({ lines: lines.length }, 'The Logs page has something to show');
} else {
  logger.error('Made-up lines go into a development database alone: set NODE_ENV=development');
  process.exitCode = 1;
}
