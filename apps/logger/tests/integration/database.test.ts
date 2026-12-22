/**
 * Lines into a real `history.logs`: read twice they are there once, and one the database refuses
 * takes nobody with it.
 *
 * Needs the development stack: `pnpm infra:up` and `pnpm db:migrate`. Every row carries a trace id
 * unique to the run and is removed afterwards.
 */
import { randomUUID } from 'node:crypto';

import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabase, schema } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { saveLines } from '@/destinations/database.js';
import { parseLines } from '@/parse.js';
import { readLoggerSettings } from '@/settings.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

const { logs } = schema.history;
const traceId = `run-${randomUUID()}`;
const database = createDatabase({ connectionString: DATABASE_URL, applicationName: 'logger-test' });

/** What `logger` works with, as the role it has in a house; `database`, the superuser, does the rest. */
const asService = createDatabase({
  connectionString: DATABASE_URL,
  applicationName: 'logger-test',
  role: 'nebula_logger',
});
const said: string[] = [];
const logger = createLogger(
  { service: 'logger', version: '1', level: 'info' },
  { write: (line: string) => said.push(line) },
);

/** Lines of the hub, all of the same millisecond. */
const lines = parseLines(
  'hub',
  Array.from({ length: 50 }, (unused, index) => ({
    stamp: new Date().toISOString().replace('T', ' ').replace('Z', '000000'),
    text: JSON.stringify({ level: 'warn', msg: `line ${String(index)}`, traceId }),
    file: traceId,
    offset: index * 100,
  })),
);

/**
 * What the run has saved, in the order the page shows it.
 *
 * @returns The messages.
 */
async function saved(): Promise<string[]> {
  const rows = await database.db
    .select({ message: logs.message })
    .from(logs)
    .where(eq(logs.traceId, traceId))
    .orderBy(asc(logs.time), asc(logs.id));

  return rows.map((row) => row.message);
}

afterAll(async () => {
  await database.db.delete(logs).where(eq(logs.traceId, traceId));
  await asService.close();
  await database.close();
});

describe('saveLines', () => {
  it('saves a line read twice once, in the order it was written', async () => {
    const time = lines[0]?.time ?? new Date();
    const together = lines.map((line) => ({ ...line, time }));

    await saveLines(asService.db, logger, together.slice(0, 30), 30);
    await saveLines(asService.db, logger, together, 30);
    expect(await saved()).toEqual(lines.map((line) => line.message));
  });

  it('leaves out the one line the database refuses, and says so without what it held', async () => {
    const refused = {
      ...lines[0]!,
      id: randomUUID(),
      message: 'refused',
      context: { text: 'half a \ud800character' },
    };
    const after = { ...refused, id: randomUUID(), message: 'after it', context: {} };

    await saveLines(asService.db, logger, [refused, after], 30);
    expect(await saved()).toContain('after it');
    expect(await saved()).not.toContain('refused');
    expect(said).toHaveLength(1);
    expect(said[0]).not.toContain('half a');
  });

  it('rejects when the database is away, so that no line counts as saved', async () => {
    const away = createDatabase({
      connectionString: 'postgres://nebula:nebula@127.0.0.1:1/nebula',
      applicationName: 'logger-test',
      connectTimeoutSeconds: 1,
    });

    await expect(saveLines(away.db, logger, lines, 30)).rejects.toThrow();
    await away.close(0);
  });
});

describe('readLoggerSettings', () => {
  it('reads what the owner chose, and keeps the default of what does not read', async () => {
    const { settings } = schema.system;
    const undone = new Error('undone');
    let read: unknown;

    // Undone at the end: the house's own choices stay as they are.
    await database.db
      .transaction(async (tx) => {
        await tx
          .update(settings)
          .set({ value: 40 })
          .where(eq(settings.key, 'history.logs.min_level'));
        await tx
          .update(settings)
          .set({ value: 'loud' })
          .where(eq(settings.key, 'logs.docker.level'));
        await tx
          .update(settings)
          .set({ value: ['lock'] })
          .where(eq(settings.key, 'logs.docker.hidden'));
        await tx.execute(sql`SET LOCAL ROLE nebula_logger`);
        read = await readLoggerSettings(tx);

        throw undone;
      })
      .catch((error: unknown) => {
        if (error !== undone) {
          throw error;
        }
      });

    expect(read).toEqual({ minLevel: 40, dockerLevel: 'problems', hidden: ['lock'] });
  });
});
