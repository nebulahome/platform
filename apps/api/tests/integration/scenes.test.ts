/**
 * Scenes against a real database: what a save refuses, and what applying one may command.
 *
 * Applying a scene sends the same commands a person would send one entity at a time, so it
 * answers to the same permission: holding `scene:apply` is not a way past what each entity
 * allows. Here one member sits on a device tagged for the caller and one does not, and the
 * fake `core` in the harness records what actually reached it.
 *
 * Needs the development stack: `pnpm infra:up` and
 * `pnpm db:migrate`. Every row is scoped to an id unique to the run and removed afterwards.
 */
import { randomUUID } from 'node:crypto';

import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  pageSchema,
  sceneOutcomeSchema,
  sceneRunSchema,
  sceneUsersSchema,
  sceneViewSchema,
} from '@nebulahome/contracts';
import { createDatabase, schema, type Database } from '@nebulahome/db';

import { bearerFor, buildTestServer, commanded, stopHub } from '@/testing/hub-harness.js';
import {
  eraseIntegrationDevices,
  integrationDevice,
  keyOf,
} from '@/testing/integration-devices.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

const suffix = randomUUID().slice(0, 8);
const slug = `scn_${suffix.replaceAll('-', '_')}`;

/** The two instances: one on a device tagged for the caller, one not. */
const porchInstance = `api-scenes-porch-${suffix}`;
const doorInstance = `api-scenes-door-${suffix}`;

const porchEntityId = `switch.${slug}_porch`;
const doorEntityId = `lock.${slug}_door`;
const tagKey = `exterior_${slug}`;

/** The user the scene is recorded as made by. */
const userId = randomUUID();

let database: ReturnType<typeof createDatabase>;

/** What `api` works with, as the role it has in a house; `database`, the superuser, does the rest. */
let asService: ReturnType<typeof createDatabase>;
let server: FastifyInstance;
let sceneId: string;

/**
 * Writes an instance, its device and its one entity with one capability.
 *
 * @param db - A connected database handle.
 * @param instanceId - The instance.
 * @param entityId - The entity.
 * @param capability - What it declares.
 * @returns The device's row id.
 */
async function insertDevice(
  db: Database,
  instanceId: string,
  entityId: string,
  capability: string,
): Promise<string> {
  const [device] = await db
    .insert(schema.registry.devices)
    .values(integrationDevice({ slug: instanceId, kind: 'bambu-lab/printer', transport: 'mqtt' }))
    .returning({ id: schema.registry.devices.id });

  if (device === undefined) {
    throw new Error('Could not insert the device');
  }

  const [entity] = await db
    .insert(schema.registry.entities)
    .values({
      entityId,
      deviceId: device.id,
      key: keyOf(entityId),
      source: 'adapter',
      name: entityId,
    })
    .returning({ id: schema.registry.entities.id });

  await db
    .insert(schema.registry.entityCapabilities)
    .values({ entityId: entity?.id ?? '', capability, params: {} });

  return device.id;
}

/**
 * Calls the API with a given set of grants.
 *
 * @param grants - What the caller holds, each with its scope.
 * @param method - The verb.
 * @param url - The path under `/api/v1`.
 * @param payload - The body, if any.
 * @returns The status and the parsed body.
 */
async function call(
  grants: readonly { key: string; scope: string }[],
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  payload?: Record<string, unknown>,
): Promise<{ status: number; body: unknown }> {
  const response = await server.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: await bearerFor(userId, ...grants) },
    ...(payload === undefined ? {} : { payload }),
  });

  return { status: response.statusCode, body: response.json() };
}

beforeAll(async () => {
  database = createDatabase({ connectionString: DATABASE_URL, applicationName: 'api-scenes-test' });
  asService = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_api',
    applicationName: 'api-scenes-test',
  });

  const [role] = await database.db
    .select({ id: schema.auth.roles.id })
    .from(schema.auth.roles)
    .where(eq(schema.auth.roles.key, 'member'));

  await database.db.insert(schema.auth.users).values({
    id: userId,
    username: `scenes-${suffix}`,
    displayName: 'Scene tester',
    passwordHash: 'not-a-hash',
    roleId: role?.id ?? '',
  });

  const porchDevice = await insertDevice(database.db, porchInstance, porchEntityId, 'on_off');

  await insertDevice(database.db, doorInstance, doorEntityId, 'lock');

  const [tag] = await database.db
    .insert(schema.registry.tags)
    .values({ key: tagKey, name: `Exterior ${suffix}`, color: 'green' })
    .returning({ id: schema.registry.tags.id });

  await database.db
    .insert(schema.registry.deviceTags)
    .values({ deviceId: porchDevice, tagId: tag?.id ?? '' });

  server = await buildTestServer(true, asService.db);
});

afterAll(async () => {
  stopHub();
  await server.close();

  await database.db
    .delete(schema.registry.scenes)
    .where(sql`${schema.registry.scenes.key} like ${`${slug}%`}`);
  await eraseIntegrationDevices(database.db, [porchInstance, doorInstance]);
  await database.db.delete(schema.registry.tags).where(eq(schema.registry.tags.key, tagKey));
  await database.db.delete(schema.auth.users).where(eq(schema.auth.users.id, userId));
  await asService.close();
  await database.close();
});

/** Commands for a switch and a lock. */
const ON = [{ capability: 'on_off', params: { command: 'turn_on' } }];
const OFF = [{ capability: 'on_off', params: { command: 'turn_off' } }];
const LOCK = [{ capability: 'lock', params: { command: 'lock' } }];

/**
 * A member that is one entity.
 *
 * @param entityId - The entity.
 * @param commands - What to set.
 * @returns The member.
 */
const one = (entityId: string, commands: readonly unknown[]) => ({
  target: { kind: 'entity', entityId },
  commands,
});

/** Everybody's right to write scenes. */
const WRITE = [{ key: 'scene:write', scope: '*' }];

describe('saving a scene', () => {
  it('refuses an entity listed twice, and commands a scene cannot send', async () => {
    const twice = await call(WRITE, 'POST', '/scenes', {
      key: `${slug}_twice`,
      name: 'Twice',
      members: [one(porchEntityId, ON), one(porchEntityId, OFF)],
    });
    const toggles = await call(WRITE, 'POST', '/scenes', {
      key: `${slug}_toggles`,
      name: 'Toggles',
      members: [one(porchEntityId, [{ capability: 'on_off', params: { command: 'toggle' } }])],
    });

    expect(twice.status).toBe(400);
    expect(JSON.stringify(twice.body)).toContain(porchEntityId);
    expect(toggles.status).toBe(400);
    expect(JSON.stringify(toggles.body)).toContain('toggle');
  });

  it('refuses what an entity cannot do at all', async () => {
    const { status, body } = await call(WRITE, 'POST', '/scenes', {
      key: `${slug}_cannot`,
      name: 'Cannot',
      members: [one(doorEntityId, ON)],
    });

    expect(status).toBe(400);
    expect(JSON.stringify(body)).toContain('on_off');
  });

  it('keeps an entity and a tag, and says how much it sets now', async () => {
    const { status, body } = await call(WRITE, 'POST', '/scenes', {
      key: `${slug}_evening`,
      name: 'Evening',
      members: [
        { target: { kind: 'tag', tagKey, domain: 'switch' }, commands: ON },
        one(doorEntityId, LOCK),
      ],
    });

    expect(status).toBe(201);

    const created = sceneViewSchema.parse(body);

    expect(created).toMatchObject({
      onFailure: 'partial',
      missing: { entities: [], areas: [], tags: [] },
      counts: [
        { domain: 'lock', count: 1 },
        { domain: 'switch', count: 1 },
      ],
      lastRun: null,
    });
    sceneId = created.id;
  });

  it('reads it back alone, and stores and updates onFailure', async () => {
    const updated = await call(WRITE, 'PATCH', `/scenes/${sceneId}`, { onFailure: 'rollback' });
    const read = await call([{ key: 'scene:read', scope: '*' }], 'GET', `/scenes/${sceneId}`);

    expect(updated.status).toBe(200);
    expect(sceneViewSchema.parse(read.body)).toEqual(sceneViewSchema.parse(updated.body));
    expect(sceneViewSchema.parse(read.body).onFailure).toBe('rollback');
    await call(WRITE, 'PATCH', `/scenes/${sceneId}`, { onFailure: 'partial' });
  });
});

describe('a scene that names something the house does not have', () => {
  it('is kept, says what, and is not applied', async () => {
    const created = await call(WRITE, 'POST', '/scenes', {
      key: `${slug}_imported`,
      name: 'Imported',
      members: [
        one(porchEntityId, ON),
        one('light.not_here', ON),
        { target: { kind: 'area', areaKey: `attic_${slug}`, domain: 'light' }, commands: ON },
      ],
    });

    expect(created.status).toBe(201);

    const scene = sceneViewSchema.parse(created.body);

    expect(scene.missing).toEqual({
      entities: ['light.not_here'],
      areas: [`attic_${slug}`],
      tags: [],
    });

    const applied = await call(
      [
        { key: 'scene:apply', scope: '*' },
        { key: 'entity:control', scope: '*' },
      ],
      'POST',
      `/scenes/${scene.id}/apply`,
    );

    expect(applied.status).toBe(409);
    expect(JSON.stringify(applied.body)).toContain('light.not_here');
  });
});

describe('applying a scene', () => {
  it('commands only the entities the caller may control, one reached through a tag too', async () => {
    commanded.length = 0;

    const { status, body } = await call(
      [
        { key: 'scene:apply', scope: '*' },
        { key: 'entity:control', scope: `tag.${tagKey}` },
      ],
      'POST',
      `/scenes/${sceneId}/apply`,
    );

    expect(status).toBe(200);

    // The porch switch falls under the tag through its device; the door does not.
    expect(sceneRunSchema.parse(body)).toMatchObject({
      result: 'partial',
      startedBy: { kind: 'manual', userId },
      startedByName: 'Scene tester',
      entities: [
        { entityId: porchEntityId, member: `tag:${tagKey}:switch`, result: 'ok' },
        {
          entityId: doorEntityId,
          member: doorEntityId,
          result: 'failed',
          error: 'You may not control this entity',
        },
      ],
    });
    expect(commanded).toEqual([
      { entityId: porchEntityId, capability: 'on_off', command: 'turn_on' },
    ]);
  });

  it('does not command an entity of a tag for somebody who may not control it', async () => {
    commanded.length = 0;

    const { status, body } = await call(
      [
        { key: 'scene:apply', scope: '*' },
        { key: 'entity:control', scope: `entity.${doorEntityId}` },
      ],
      'POST',
      `/scenes/${sceneId}/apply`,
    );

    expect(status).toBe(200);
    expect(sceneRunSchema.parse(body).entities[0]).toMatchObject({ result: 'failed' });
    expect(commanded).toEqual([{ entityId: doorEntityId, capability: 'lock', command: 'lock' }]);
  });

  it('records a lock it sends in the audit log, as a lock sent by hand is', async () => {
    const entries = await database.db
      .select({ details: schema.system.auditLog.details })
      .from(schema.system.auditLog)
      .where(
        and(
          eq(schema.system.auditLog.action, 'entity.command'),
          eq(schema.system.auditLog.resourceId, doorEntityId),
        ),
      );

    expect(entries.map((entry) => entry.details)).toEqual([
      { capability: 'lock', command: 'lock', sceneId },
    ]);
  });
});

describe('trying part of a scene being edited', () => {
  const members = [
    { target: { kind: 'tag', tagKey, domain: 'switch' }, commands: OFF },
    one(porchEntityId, ON),
  ];
  const control = { key: 'entity:control', scope: '*' };
  const apply = { key: 'scene:apply', scope: '*' };

  it('takes the right to write scenes and the right to apply them', async () => {
    const payload = { members, only: [porchEntityId] };

    expect((await call([apply, control], 'POST', '/scenes/try', payload)).status).toBe(403);
    expect((await call([...WRITE, control], 'POST', '/scenes/try', payload)).status).toBe(403);
  });

  it('sends an entity what its closest member says, and saves nothing', async () => {
    commanded.length = 0;

    const { status, body } = await call([...WRITE, apply, control], 'POST', '/scenes/try', {
      members,
      only: [porchEntityId],
    });

    expect(status).toBe(200);
    expect(sceneOutcomeSchema.parse(body).result).toBe('applied');
    expect(commanded).toEqual([
      { entityId: porchEntityId, capability: 'on_off', command: 'turn_on' },
    ]);
  });
});

describe('what applies a scene', () => {
  it('names an automation that does deep inside, to who may read automations', async () => {
    const { automations } = schema.registry;
    const [automation] = await database.db
      .insert(automations)
      .values({
        key: `${slug}_dusk`,
        name: 'Dusk',
        definition: {
          triggers: [{ type: 'time', at: { kind: 'clock', time: '20:00' } }],
          if: [],
          then: [
            {
              type: 'if',
              if: [],
              then: [{ type: 'scene', sceneKey: `${slug}_evening` }],
              else: [],
            },
          ],
        },
      })
      .returning({ id: automations.id });
    const read = [{ key: 'scene:read', scope: '*' }];
    const all = [
      ...read,
      { key: 'automation:read', scope: '*' },
      { key: 'alias:read', scope: '*' },
    ];
    const url = `/scenes/${sceneId}/users`;

    expect(sceneUsersSchema.parse((await call(all, 'GET', url)).body)).toEqual({
      automations: ['Dusk'],
      aliases: [],
    });
    expect(sceneUsersSchema.parse((await call(read, 'GET', url)).body).automations).toEqual([]);

    await database.db.delete(automations).where(eq(automations.id, automation?.id ?? ''));
  });
});

describe('the times a scene was applied', () => {
  it('are read newest first, a page at a time, each with who applied it', async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 20, minute));

    await database.db.insert(schema.history.sceneRuns).values(
      [1, 2, 3].map((minute) => ({
        time: at(minute),
        sceneId,
        startedBy:
          minute === 2
            ? { kind: 'automation', automationId: randomUUID() }
            : { kind: 'manual', userId },
        result: 'applied',
        durationMs: 800,
      })),
    );

    const read = [
      { key: 'scene:read', scope: '*' },
      { key: 'history:read', scope: '*' },
    ];
    const page = pageSchema(sceneRunSchema);
    const first = page.parse((await call(read, 'GET', `/scenes/${sceneId}/runs?limit=2`)).body);
    const next = page.parse(
      (await call(read, 'GET', `/scenes/${sceneId}/runs?limit=2&cursor=${first.nextCursor ?? ''}`))
        .body,
    );
    const view = await call(read, 'GET', `/scenes/${sceneId}`);

    // A guest applies scenes and reads no history.
    expect(
      (await call([{ key: 'scene:read', scope: '*' }], 'GET', `/scenes/${sceneId}/runs`)).status,
    ).toBe(403);

    expect(first.items.map((run) => [run.time, run.startedByName])).toEqual([
      [at(3), 'Scene tester'],
      [at(2), null],
    ]);
    expect(next.items.map((run) => run.time)).toEqual([at(1)]);
    expect(sceneViewSchema.parse(view.body).lastRun?.time).toEqual(at(3));

    await database.db
      .delete(schema.history.sceneRuns)
      .where(eq(schema.history.sceneRuns.sceneId, sceneId));
  });
});
