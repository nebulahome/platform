/**
 * The owner rule against a real database: an admin with `user:manage` cannot demote, deactivate
 * or delete an owner, and an owner can, with the owner rows locked by a statement Postgres runs.
 *
 * The last-owner refusal is not tried here: the development database holds the house's own owner,
 * who always remains. `src/services/owners.test.ts` covers it.
 *
 * Needs the development stack: `pnpm infra:up` and `pnpm db:migrate`. Every row is made for the
 * run and removed afterwards.
 */
import { randomUUID } from 'node:crypto';

import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase, schema } from '@nebulahome/db';

import { bearerFor, buildTestServer, stopHub } from '@/testing/hub-harness.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

/** Unique to the run, so two runs never see each other's rows. */
const slug = randomUUID().slice(0, 8);

/** Two owners and an admin-like member who holds `user:manage` in their token. */
const ownerA = randomUUID();
const ownerB = randomUUID();
const manager = randomUUID();

let database: ReturnType<typeof createDatabase>;
let server: FastifyInstance;

/**
 * Calls the API as one of the run's people, holding `user:manage`.
 *
 * @param caller - Who calls.
 * @param method - The verb.
 * @param userId - Whose account.
 * @param payload - The body, if any.
 * @returns The status.
 */
async function call(
  caller: string,
  method: 'PATCH' | 'DELETE',
  userId: string,
  payload?: Record<string, unknown>,
): Promise<number> {
  const response = await server.inject({
    method,
    url: `/api/v1/users/${userId}`,
    headers: { authorization: await bearerFor(caller, { key: 'user:manage', scope: '*' }) },
    ...(payload === undefined ? {} : { payload }),
  });

  return response.statusCode;
}

beforeAll(async () => {
  database = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_api',
    applicationName: 'api-owners-test',
  });
  server = await buildTestServer(true, database.db);

  const roles = await database.db
    .select({ id: schema.auth.roles.id, key: schema.auth.roles.key })
    .from(schema.auth.roles)
    .where(inArray(schema.auth.roles.key, ['owner', 'member']));
  const roleId = (key: string): string => roles.find((role) => role.key === key)?.id ?? '';

  await database.db.insert(schema.auth.users).values([
    {
      id: ownerA,
      username: `own-a-${slug}`,
      displayName: 'A',
      passwordHash: 'x',
      roleId: roleId('owner'),
    },
    {
      id: ownerB,
      username: `own-b-${slug}`,
      displayName: 'B',
      passwordHash: 'x',
      roleId: roleId('owner'),
    },
    {
      id: manager,
      username: `own-m-${slug}`,
      displayName: 'M',
      passwordHash: 'x',
      roleId: roleId('member'),
    },
  ]);
});

afterAll(async () => {
  stopHub();
  await server.close();

  await database.db
    .delete(schema.auth.users)
    .where(inArray(schema.auth.users.id, [ownerA, ownerB, manager]));
  await database.close();
});

describe('taking the owner role away', () => {
  it('is refused to someone who is not an owner, whatever their token holds', async () => {
    expect(await call(manager, 'PATCH', ownerA, { isActive: false })).toBe(403);
    expect(await call(manager, 'DELETE', ownerB)).toBe(403);
  });

  it('leaves the owners as they were after a refusal', async () => {
    const rows = await database.db
      .select({ isActive: schema.auth.users.isActive, deletedAt: schema.auth.users.deletedAt })
      .from(schema.auth.users)
      .where(inArray(schema.auth.users.id, [ownerA, ownerB]));

    expect(rows).toEqual([
      { isActive: true, deletedAt: null },
      { isActive: true, deletedAt: null },
    ]);
  });

  it('lets an owner change somebody who is not an owner', async () => {
    expect(await call(ownerA, 'PATCH', manager, { isActive: false })).toBe(200);
  });

  it('lets an owner deactivate and delete another owner while one remains', async () => {
    expect(await call(ownerA, 'PATCH', ownerB, { isActive: false })).toBe(200);
    expect(await call(ownerA, 'DELETE', ownerB)).toBe(204);

    const [row] = await database.db
      .select({ deletedAt: schema.auth.users.deletedAt })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, ownerB));

    expect(row?.deletedAt).not.toBeNull();
  });
});
