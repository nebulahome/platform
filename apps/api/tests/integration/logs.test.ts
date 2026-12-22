/**
 * The log against a real database: what each filter leaves in, one problem for many lines, the
 * steps that led to it, and a page that follows it without a hole.
 *
 * Needs the development stack: `pnpm infra:up` and `pnpm db:migrate`. Every line is of a source
 * unique to the run and is removed afterwards.
 */
import { randomUUID } from 'node:crypto';

import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type {
  LogLineView,
  LogProblemDetail,
  LogSummary,
  LogTailReply,
} from '@nebulahome/contracts';
import { createDatabase, schema } from '@nebulahome/db';

import { readAuditName } from '@/services/audit-trail.js';
import { writeSettings } from '@/services/settings.js';
import { bearer, buildTestServer, stopHub } from '@/testing/hub-harness.js';
import { integrationDevice } from '@/testing/integration-devices.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

const { logs } = schema.history;
const run = `run${randomUUID().slice(0, 8)}`;
const vendor = `${run}-vendor`;
const other = `${run}-package`;
const print = (letter: string): string => randomUUID().replaceAll('-', '').slice(1) + letter;
const socket = print('a');
const refused = print('b');
const traceId = `${run}-trace`;

let database: ReturnType<typeof createDatabase>;

/** What `api` works with, as the role it has in a house; `database`, the superuser, does the rest. */
let asService: ReturnType<typeof createDatabase>;
let server: FastifyInstance;
let retentionBefore: unknown;

/** A line of the run. */
type Line = Partial<typeof logs.$inferInsert> & { readonly secondsAgo: number };

/**
 * Writes lines.
 *
 * @param lines - The lines, each with how long ago it was.
 */
async function write(...lines: Line[]): Promise<void> {
  await database.db.insert(logs).values(
    lines.map(({ secondsAgo, ...line }) => ({
      time: new Date(Date.now() - secondsAgo * 1000),
      id: randomUUID(),
      level: 30,
      sourceKind: 'integration',
      sourceId: vendor,
      message: 'A line',
      ...line,
    })),
  );
}

/**
 * Reads something of the log.
 *
 * @param path - What, after `/logs`.
 * @param permissions - What the reader holds.
 * @returns It.
 */
async function read<T>(path: string, ...permissions: string[]): Promise<T> {
  const response = await server.inject({
    method: 'GET',
    url: `/api/v1/logs${path}`,
    headers: { authorization: await bearer('logs:read', ...permissions) },
  });

  expect(response.statusCode, response.body).toBe(200);

  return response.json();
}

/**
 * What a line of the tail says.
 *
 * @param text - The line.
 * @returns Its message.
 */
const saidIn = (text: string): string => (JSON.parse(text) as { msg: string }).msg;

beforeAll(async () => {
  database = createDatabase({ connectionString: DATABASE_URL, applicationName: 'logs-test' });
  asService = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_api',
    applicationName: 'logs-test',
  });
  server = await buildTestServer(true, asService.db);
  await database.db.insert(schema.registry.devices).values(
    integrationDevice({
      slug: `${run}-lamp`,
      kind: 'shelly/switch-pm',
      transport: 'shelly/rpc',
      name: 'Hall lamp',
    }),
  );
  await write(
    { secondsAgo: 7200, level: 50, message: 'Socket did not open', fingerprint: socket },
    {
      secondsAgo: 60,
      level: 50,
      message: 'Socket did not open now',
      fingerprint: socket,
      instanceId: null,
    },
    { secondsAgo: 50, level: 20, message: `Asked 100% of ${run}`, context: { host: '192.0.2.7' } },
    {
      secondsAgo: 40,
      level: 40,
      message: 'The device refused',
      fingerprint: refused,
      instanceId: `${run}-lamp`,
      traceId,
      context: { err: { message: 'No state in the answer' } },
    },
    { secondsAgo: 41, sourceKind: 'package', sourceId: other, message: 'Asked for it', traceId },
    { secondsAgo: 39, sourceKind: 'package', sourceId: other, message: 'Went on', traceId },
  );
  await database.db.insert(schema.system.auditLog).values({
    actorType: 'user',
    actorLabel: run,
    action: 'entity.command',
    result: 'success',
    traceId,
  });
});

afterAll(async () => {
  if (retentionBefore !== undefined) {
    await database.db.execute(
      sql`UPDATE system.settings SET value = ${JSON.stringify(retentionBefore)}::jsonb WHERE key = 'history.logs.retention_days'`,
    );
    await database.db.execute(sql`SELECT system.apply_retention('history.logs.retention_days')`);
  }

  await database.db.delete(logs).where(inArray(logs.sourceId, [vendor, other]));
  await database.db
    .delete(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, `${run}-lamp`));
  await database.db
    .delete(schema.system.auditLog)
    .where(eq(schema.system.auditLog.traceId, traceId));
  await asService.close();
  await database.close();
  await server.close();
  stopHub();
});

const mine = `sources=integration:${vendor},package:${other}`;

describe('GET /logs/summary', () => {
  it('says each problem once, with how many times and when, and counts every level', async () => {
    const summary = await read<LogSummary>(`/summary?${mine}`);

    expect(
      summary.problems.map(({ fingerprint, message, count, level }) => [
        fingerprint,
        message,
        count,
        level,
      ]),
    ).toEqual([
      [refused, 'The device refused', 1, 'warning'],
      [socket, 'Socket did not open now', 2, 'error'],
    ]);
    expect(summary.problems[0]?.device).toEqual({
      id: `${run}-lamp`,
      name: 'Hall lamp',
      exists: true,
    });
    expect(summary.counts).toEqual({ error: 2, warning: 1, info: 2, debug: 1 });
    expect(summary.bars).toHaveLength(24);
    expect(summary.bars.reduce((total, bar) => total + bar.errors, 0)).toBe(2);
    expect(summary.sources).toContainEqual({ kind: 'integration', id: vendor, problems: 3 });
  });

  it('keeps the chart whole and the legend full when a stretch and a level are chosen', async () => {
    const from = new Date(Date.now() - 45_000).toISOString();
    const summary = await read<LogSummary>(`/summary?${mine}&from=${from}&levels=warning`);

    expect(summary.problems.map(({ fingerprint }) => fingerprint)).toEqual([refused]);
    expect(summary.counts).toMatchObject({ error: 0, warning: 1, info: 2 });
    expect(summary.bars.reduce((total, bar) => total + bar.errors, 0)).toBe(2);
  });

  it.each([
    ['1h', 12],
    ['7d', 7],
    ['14d', 14],
  ])('cuts %s into %i bars', async (period, count) => {
    const { bars } = await read<LogSummary>(`/summary?${mine}&period=${period}`);

    expect(bars).toHaveLength(count);
    expect(bars.map((bar) => bar.from)).toEqual(bars.map((bar) => bar.from).toSorted());
  });
});

describe('GET /logs', () => {
  it('finds every word anywhere in a line, and takes a sign for itself', async () => {
    const find = async (q: string): Promise<string[]> =>
      (await read<{ items: LogLineView[] }>(`?${mine}&q=${encodeURIComponent(q)}`)).items.map(
        (line) => line.message,
      );

    expect(await find('192.0.2.7 asked')).toEqual([`Asked 100% of ${run}`]);
    expect(await find('100%')).toEqual([`Asked 100% of ${run}`]);
    expect(await find('10_%')).toEqual([]);
  });

  it('pages without repeating or skipping a line', async () => {
    const seen: string[] = [];
    let cursor = '';

    do {
      const page = await read<{ items: LogLineView[]; nextCursor?: string }>(
        `?${mine}&limit=2${cursor}`,
      );

      seen.push(...page.items.map((line) => line.message));
      cursor = page.nextCursor === undefined ? '' : `&cursor=${page.nextCursor}`;
    } while (cursor !== '');

    expect(seen).toEqual([
      'Went on',
      'The device refused',
      'Asked for it',
      `Asked 100% of ${run}`,
      'Socket did not open now',
      'Socket did not open',
    ]);
  });

  it('is a file too, oldest first', async () => {
    const response = await server.inject({
      method: 'GET',
      url: `/api/v1/logs.txt?${mine}&levels=error,warning`,
      headers: { authorization: await bearer('logs:read') },
    });
    const lines = response.body.trimEnd().split('\n');

    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain(`[${vendor}][ERROR] Socket did not open`);
    expect(lines[2]).toContain('No state in the answer');
  });
});

describe('GET /logs/problems/:fingerprint', () => {
  it('says why, what led to it, and who asked, to who may know', async () => {
    const detail = await read<LogProblemDetail>(`/problems/${refused}`, 'audit:read');

    expect(detail).toMatchObject({ reason: 'No state in the answer', stepsKind: 'trace' });
    expect(detail.steps.map((step) => step.message)).toEqual([
      'Asked for it',
      'The device refused',
      'Went on',
    ]);
    expect(detail.startedBy?.actor.name).toBe(run);
    expect((await read<LogProblemDetail>(`/problems/${refused}`)).startedBy).toBeNull();
  });

  it('says what the source wrote just before, when nothing ties the lines together', async () => {
    const detail = await read<LogProblemDetail>(`/problems/${socket}`);

    expect(detail.stepsKind).toBe('before');
    expect(detail.steps.at(-1)?.message).toBe('Socket did not open now');
  });

  it('is the occurrence asked for, when it happened again since', async () => {
    const until = new Date(Date.now() - 3_600_000).toISOString();
    const detail = await read<LogProblemDetail>(`/problems/${socket}?until=${until}`);

    expect(detail.line.message).toBe('Socket did not open');
  });

  it('answers 404 for a problem no line is kept of', async () => {
    const response = await server.inject({
      method: 'GET',
      url: `/api/v1/logs/problems/${'0'.repeat(32)}`,
      headers: { authorization: await bearer('logs:read') },
    });

    expect(response.statusCode).toBe(404);
  });
});

it('tells who asked to nobody the audit trail is closed to, in any of the ways to read a line', async () => {
  await write({
    secondsAgo: 100,
    message: 'Handled',
    traceId: `${run}-who`,
    context: { userId: 'u-1', status: 204 },
  });

  const who = `${mine}&trace=${run}-who`;
  const line = async (...permissions: string[]) =>
    (await read<{ items: LogLineView[] }>(`?${who}`, ...permissions)).items[0]?.context;

  expect(await line('audit:read')).toEqual({ userId: 'u-1', status: 204 });
  expect(await line()).toEqual({ status: 204 });

  const file = await server.inject({
    method: 'GET',
    url: `/api/v1/logs.txt?${who}`,
    headers: { authorization: await bearer('logs:read') },
  });

  expect(file.body).toContain('Handled');
  expect(file.body).not.toContain('u-1');
});

it('refuses a cursor nobody was given', async () => {
  const cursor = Buffer.from('{"key":"x"}').toString('base64url');

  for (const url of [
    `/logs?cursor=${cursor}`,
    `/logs/tail?since=${cursor}`,
    `/audit?cursor=${cursor}`,
  ]) {
    const response = await server.inject({
      method: 'GET',
      url: `/api/v1${url}`,
      headers: { authorization: await bearer('logs:read', 'audit:read') },
    });

    expect(response.statusCode, url).toBe(400);
  }
});

describe('GET /logs/tail', () => {
  it('goes on from its cursor, and leaves out a line too young to be in its place', async () => {
    const first = await read<LogTailReply>(`/tail?${mine}&tail=2`);

    expect(first.lines.map((line) => saidIn(line.text))).toEqual(['The device refused', 'Went on']);
    await write({ secondsAgo: 30, message: 'Later' }, { secondsAgo: 0, message: 'Just now' });

    const next = await read<LogTailReply>(`/tail?${mine}&since=${first.cursor ?? ''}`);

    expect(next.lines.map((line) => saidIn(line.text))).toEqual(['Later']);
    expect(next.lines[0]?.source).toEqual({ kind: 'integration', id: vendor });
  });
});

describe('the recording', () => {
  it('starts, is told in the summary, and stops, for who may change settings', async () => {
    const ask = async (method: 'POST' | 'DELETE', permission: string) =>
      server.inject({
        method,
        url: '/api/v1/logs/recording',
        headers: { authorization: await bearer(permission) },
        ...(method === 'POST' ? { payload: { kind: 'integration', id: vendor } } : {}),
      });

    expect((await ask('POST', 'logs:read')).statusCode).toBe(403);
    expect((await ask('POST', 'settings:write')).statusCode).toBe(201);
    expect((await read<LogSummary>(`/summary?${mine}`)).recording).toMatchObject({ id: vendor });
    expect((await ask('DELETE', 'settings:write')).statusCode).toBe(200);
    expect((await read<LogSummary>(`/summary?${mine}`)).recording).toBeNull();
  });
});

describe('how long lines are kept', () => {
  it("is the database's to apply from the moment it is saved", async () => {
    const days = async (): Promise<string | undefined> =>
      (
        await database.db.execute<{ [key: string]: unknown; after: string }>(sql`
          SELECT config ->> 'drop_after' AS after FROM timescaledb_information.jobs
          WHERE proc_name = 'policy_retention' AND hypertable_name = 'logs'
        `)
      )[0]?.after;
    const [row] = await database.db.execute<{ [key: string]: unknown; value: unknown }>(
      sql`SELECT value FROM system.settings WHERE key = 'history.logs.retention_days'`,
    );

    retentionBefore = row?.value;

    await writeSettings(asService.db, new Map([['history.logs.retention_days', 21]]), null);
    expect(await days()).toBe('21 days');
  });
});

it('takes what went wrong in a browser from whoever is signed in, and ten a minute at most', async () => {
  const say = async (authorization?: string): Promise<number> =>
    (
      await server.inject({
        method: 'POST',
        url: '/api/v1/logs/browser',
        ...(authorization === undefined ? {} : { headers: { authorization } }),
        payload: { message: 'TypeError: x is undefined', path: '/devices' },
      })
    ).statusCode;
  const someone = await bearer();

  expect(await say()).toBe(401);
  expect(await say(someone)).toBe(204);

  const rest = await Promise.all(Array.from({ length: 12 }, async () => say(someone)));

  expect(rest.filter((status) => status === 204).length).toBeLessThan(11);
  expect(rest).toContain(429);
});

it('knows a device by its public id, in the log and in the audit trail', async () => {
  expect(await readAuditName(asService.db, 'device', `${run}-lamp`)).toBe('Hall lamp');
});

it('is closed to who may not read it', async () => {
  for (const path of ['/logs', '/logs/summary', '/logs/tail', '/logs.txt']) {
    const response = await server.inject({
      method: 'GET',
      url: `/api/v1${path}`,
      headers: { authorization: await bearer('audit:read') },
    });

    expect(response.statusCode, path).toBe(403);
  }
});
