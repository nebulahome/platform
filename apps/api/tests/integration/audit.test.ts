/**
 * The audit trail against a real database: what each view and each filter leaves in, the names
 * things have now, and pages that neither repeat an entry nor skip one.
 *
 * Needs the development stack: `pnpm infra:up` and `pnpm db:migrate`. Every row carries a trace id
 * unique to the run and is removed afterwards.
 */
import { randomUUID } from 'node:crypto';

import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { auditEntryViewSchema, type AuditEntryView } from '@nebulahome/contracts';
import { createDatabase, schema } from '@nebulahome/db';

import { bearer, buildTestServer, stopHub } from '@/testing/hub-harness.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

/** Unique to the run: in every entry's details, so a search finds this run's entries alone. */
const run = `run${randomUUID().slice(0, 8)}`;

let database: ReturnType<typeof createDatabase>;

/** What `api` works with, as the role it has in a house; `database`, the superuser, does the rest. */
let asService: ReturnType<typeof createDatabase>;
let server: FastifyInstance;
let tagId = '';

/** The moment every entry shares, microseconds included: only the id tells them apart. */
const SHARED_MOMENT = sql`date_trunc('second', now()) - interval '1 hour' + interval '123457 microseconds'`;

/**
 * Reads the audit trail as an administrator.
 *
 * @param query - The query string, beside the search for this run's entries.
 * @returns The page.
 */
async function read(query = ''): Promise<{ items: AuditEntryView[]; nextCursor?: string }> {
  const response = await server.inject({
    method: 'GET',
    url: `/api/v1/audit?q=${run}${query}`,
    headers: { authorization: await bearer('audit:read') },
  });

  expect(response.statusCode, response.body).toBe(200);

  const body = response.json<{ items: unknown[]; nextCursor?: string }>();

  return { ...body, items: body.items.map((item) => auditEntryViewSchema.parse(item)) };
}

beforeAll(async () => {
  database = createDatabase({ connectionString: DATABASE_URL, applicationName: 'api-audit-test' });
  asService = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_api',
    applicationName: 'api-audit-test',
  });

  const [tag] = await database.db
    .insert(schema.registry.tags)
    .values({ key: run, name: `Now ${run}`, color: 'red' })
    .returning({ id: schema.registry.tags.id });

  tagId = tag?.id ?? '';

  const entry = { actorType: 'user', actorLabel: 'marta', traceId: run, time: SHARED_MOMENT };

  await database.db.insert(schema.system.auditLog).values([
    {
      ...entry,
      action: 'tag.update',
      resourceType: 'tag',
      resourceId: tagId,
      result: 'success',
      ipAddress: '192.168.1.24',
      details: { changes: [{ field: 'name', from: 'Before', to: `Now ${run}` }] },
    },
    {
      ...entry,
      action: 'tag.delete',
      resourceType: 'tag',
      resourceId: randomUUID(),
      result: 'success',
      details: { name: `Gone ${run}`, password: 'never' },
    },
    { ...entry, action: 'scene.apply', result: 'success', details: { run } },
    {
      ...entry,
      action: 'auth.login',
      result: 'failure',
      actorLabel: 'admin',
      ipAddress: '203.0.113.24',
      details: { run },
    },
    {
      ...entry,
      actorType: 'system',
      actorLabel: 'system',
      action: 'package.update',
      resourceType: 'package',
      resourceId: 'music',
      result: 'success',
      details: { run, name: 'Music' },
    },
  ]);

  server = await buildTestServer(true, asService.db);
});

afterAll(async () => {
  stopHub();
  await server.close();
  await database.db.delete(schema.system.auditLog).where(eq(schema.system.auditLog.traceId, run));
  await database.db.delete(schema.registry.tags).where(inArray(schema.registry.tags.id, [tagId]));
  await asService.close();
  await database.close();
});

describe('the audit trail', () => {
  it('says what a thing is called now, or what it was called when it is gone', async () => {
    const { items } = await read();
    const renamed = items.find((item) => item.action === 'tag.update');
    const removed = items.find((item) => item.action === 'tag.delete');

    expect(items).toHaveLength(5);
    expect(renamed?.resource).toMatchObject({ name: `Now ${run}`, exists: true });
    expect(renamed?.changes).toEqual([{ field: 'name', from: 'Before', to: `Now ${run}` }]);
    expect(renamed?.isLocal).toBe(true);
    expect(removed?.resource).toMatchObject({ name: `Gone ${run}`, exists: false });
    expect(removed?.details).not.toHaveProperty('password');
  });

  it('leaves in what each view is about', async () => {
    const actionsOf = async (view: string): Promise<string[]> =>
      (await read(`&view=${view}`)).items.map((item) => item.action).sort();

    expect(await actionsOf('changes')).toEqual(['package.update', 'tag.delete', 'tag.update']);
    expect(await actionsOf('signins')).toEqual(['auth.login']);
    expect(await actionsOf('refused')).toEqual(['auth.login']);
  });

  it('narrows to Nebula itself, and to whoever never signed in', async () => {
    const actionsOf = async (actors: string): Promise<string[]> =>
      (await read(`&actors=${actors}`)).items.map((item) => item.action).sort();

    expect(await actionsOf('system')).toEqual(['package.update']);
    expect(await actionsOf('system,unknown')).toHaveLength(5);
    expect(await actionsOf(randomUUID())).toEqual([]);
  });

  it('finds an entry by the name of what it is about, and takes no wildcard', async () => {
    expect((await read(`%20now`)).items.map((item) => item.action)).toEqual(['tag.update']);
    expect((await read('%20%25_nothing')).items).toEqual([]);
  });

  it('pages through entries of the same microsecond without losing or repeating one', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;

    do {
      const page = await read(`&limit=2${cursor === undefined ? '' : `&cursor=${cursor}`}`);

      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    } while (cursor !== undefined);

    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
  });

  it('is only for who may read it, as a page, as people and as a file', async () => {
    for (const url of ['/audit', '/audit/actors', '/audit.csv']) {
      const refused = await server.inject({
        method: 'GET',
        url: `/api/v1${url}`,
        headers: { authorization: await bearer('logs:read') },
      });
      const allowed = await server.inject({
        method: 'GET',
        url: `/api/v1${url}`,
        headers: { authorization: await bearer('audit:read') },
      });

      expect(refused.statusCode, url).toBe(403);
      expect(allowed.statusCode, url).toBe(200);
    }
  });
});
