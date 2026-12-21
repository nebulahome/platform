/**
 * The people routes against a database that answers in turn: nobody hands out a role granting
 * more than they hold, a second factor already on is not quietly replaced, and a personal access
 * token does not change how its own account signs in.
 */
import { getTableName, type Table } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { bearer, buildTestServer, databaseAnswering, stopHub } from '../testing/hub-harness.js';

/** Somebody else's account. */
const OTHER_USER = '00000000-0000-4000-8000-0000000000aa';

let server: FastifyInstance | undefined;

afterEach(async () => {
  stopHub();
  await server?.close();
  server = undefined;
});

/**
 * Asks to give somebody a role.
 *
 * @param grants - What the role grants.
 * @param held - What the caller holds.
 * @returns The status.
 */
async function giveRole(grants: readonly string[], held: readonly string[]): Promise<number> {
  server = await buildTestServer(
    true,
    databaseAnswering(
      [{ id: '00000000-0000-4000-8000-0000000000bb' }],
      grants.map((key) => ({ key, scope: '*' })),
    ),
  );

  const response = await server.inject({
    method: 'PATCH',
    url: `/api/v1/users/${OTHER_USER}`,
    headers: { authorization: await bearer(...held) },
    payload: { role: 'owner' },
  });

  return response.statusCode;
}

describe('giving somebody a role', () => {
  it('is refused when the role grants what the caller does not hold', async () => {
    expect(await giveRole(['user:manage', 'role:manage'], ['user:manage'])).toBe(403);
  });

  it('goes on when the caller holds everything the role grants', async () => {
    // 404: past the check, to the update, which finds nobody in this database.
    expect(await giveRole(['user:manage', 'entity:read'], ['user:manage', 'entity:read'])).toBe(
      404,
    );
  });
});

describe('starting two-factor enrolment', () => {
  it('is refused while a confirmed second factor is on, which it would turn off', async () => {
    server = await buildTestServer(true, databaseAnswering([]));

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/users/me/two-factor',
      headers: { authorization: await bearer() },
    });

    expect(response.statusCode).toBe(409);
  });

  it('hands back a secret when there is none, or one never confirmed', async () => {
    server = await buildTestServer(
      true,
      databaseAnswering([{ userId: '00000000-0000-4000-8000-000000000001' }]),
    );

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/users/me/two-factor',
      headers: { authorization: await bearer() },
    });

    expect(response.statusCode).toBe(200);
  });
});

describe('a personal access token', () => {
  it('does not mint another token', async () => {
    server = await buildTestServer(
      true,
      databaseAnswering(
        [
          {
            id: '00000000-0000-4000-8000-0000000000cc',
            userId: '00000000-0000-4000-8000-000000000001',
            name: 'Script',
            expiresAt: null,
            revokedAt: null,
          },
        ],
        [{ id: '00000000-0000-4000-8000-000000000001', username: 'ada', isActive: true }],
      ),
    );

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/users/me/tokens',
      headers: { authorization: 'Bearer nbh_a-scripts-token' },
      payload: { name: 'Another', permissions: [{ key: 'entity:read', scope: '*' }] },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: { message: 'This needs a signed-in session, not an access token' },
    });
  });
});

describe('listing personal access tokens', () => {
  it('filters access_token_permissions to the caller token ids', async () => {
    const tokenId = '00000000-0000-4000-8000-0000000000d1';
    const seenWheres: unknown[] = [];
    const answers: readonly (readonly unknown[])[] = [
      [
        {
          id: tokenId,
          name: 'CLI',
          tokenPrefix: 'nbh_abcdef',
          lastUsedAt: null,
          expiresAt: null,
          createdAt: new Date('2026-01-01T00:00:00Z'),
          trusted: false,
        },
      ],
      [{ accessTokenId: tokenId, key: 'entity:read', scope: '*' }],
    ];
    let cursor = 0;
    const next = (): readonly unknown[] => {
      const answer = answers[cursor] ?? [];
      cursor += 1;

      return answer;
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      from: () => chain,
      innerJoin: () => chain,
      orderBy: () => Promise.resolve(next()),
      where: (condition: unknown) => {
        seenWheres.push(condition);

        return chain;
      },
      then: (resolve: (value: readonly unknown[]) => unknown) =>
        Promise.resolve(next()).then(resolve),
    };

    server = await buildTestServer(true, chain as unknown as Parameters<typeof buildTestServer>[1]);

    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/users/me/tokens',
      headers: { authorization: await bearer() },
    });

    expect(response.statusCode).toBe(200);
    // Both the access_tokens query and the access_token_permissions query must apply a WHERE clause.
    expect(seenWheres).toHaveLength(2);
    expect(response.json()).toMatchObject({
      items: [{ id: tokenId, permissions: [{ key: 'entity:read', scope: '*' }] }],
    });
  });

  it('skips querying access_token_permissions when the caller has no tokens', async () => {
    let selects = 0;
    const chain: Record<string, unknown> = {
      select: () => {
        selects += 1;

        return chain;
      },
      from: () => chain,
      where: () => chain,
      orderBy: () => Promise.resolve([]),
    };

    server = await buildTestServer(true, chain as unknown as Parameters<typeof buildTestServer>[1]);

    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/users/me/tokens',
      headers: { authorization: await bearer() },
    });

    expect(response.statusCode).toBe(200);
    expect(selects).toBe(1);
    expect(response.json()).toEqual({ items: [] });
  });
});

describe('SSO and owner lifecycle user endpoints', () => {
  it('refuses POST /users/me/local-password without a fresh SSO session', async () => {
    server = await buildTestServer(
      true,
      databaseAnswering(
        // loadSsoProvider
        [
          {
            id: '00000000-0000-4000-8000-000000000301',
            kind: 'oidc',
            realm: 'https://idp.example.test',
            label: 'Authelia',
            isEnabled: true,
            config: {},
            publicUrl: 'https://home.example.test',
            defaultAccessPolicy: 'approve',
            defaultRoleId: '00000000-0000-4000-8000-000000000302',
            allowLocalCredentials: true,
            lastSyncAt: null,
            lastSyncResult: null,
            unreachableSince: null,
            updatedAt: new Date('2026-12-20T10:00:00Z'),
          },
        ],
        // linked sso_identities check
        [{ id: '00000000-0000-4000-8000-000000000303' }],
        // findSessionSummary (password login)
        [{ authMethod: 'password', createdAt: new Date() }],
      ),
    );

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/users/me/local-password',
      headers: { authorization: await bearer() },
      payload: { newPassword: 'a-very-strong-local-backup' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: {
        code: 'PERMISSION',
        details: { reason: 'fresh_sso_login_required' },
      },
    });
  });

  it('requires password confirmation on DELETE /users/:userId/local-password', async () => {
    server = await buildTestServer(true, databaseAnswering([]));

    const response = await server.inject({
      method: 'DELETE',
      url: `/api/v1/users/${OTHER_USER}/local-password`,
      headers: { authorization: await bearer('user:manage') },
      payload: {},
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: {
        code: 'PERMISSION',
        details: { reason: 'password_confirmation_required' },
      },
    });
  });

  it('rejects non-owner PAT calls on owner-only user SSO actions', async () => {
    server = await buildTestServer(
      true,
      databaseAnswering(
        [
          {
            id: '00000000-0000-4000-8000-0000000000cc',
            userId: '00000000-0000-4000-8000-000000000001',
            name: 'Admin PAT',
            expiresAt: null,
            revokedAt: null,
          },
        ],
        [{ id: '00000000-0000-4000-8000-000000000001', username: 'admin', isActive: true }],
        [{ key: 'user:manage', scope: '*' }],
      ),
    );

    const response = await server.inject({
      method: 'POST',
      url: `/api/v1/users/${OTHER_USER}/unlink-sso`,
      headers: { authorization: 'Bearer nbh_admin-token' },
      payload: {},
    });

    expect(response.statusCode).toBe(401);
  });

  it('refuses changing role on an SSO-mapped non-owner user but allows keeping the current role', async () => {
    const memberRoleId = '00000000-0000-4000-8000-0000000000bb';
    const adminRoleId = '00000000-0000-4000-8000-0000000000bc';
    const providerId = '00000000-0000-4000-8000-000000000301';

    server = await buildTestServer(
      true,
      databaseAnswering(
        [{ id: adminRoleId }], // requireAssignableRoleId
        [{ key: 'entity:read', scope: '*' }], // role permissions
        [{ providerId, roleId: memberRoleId, roleKey: 'member' }], // ssoLinkRows
        [{ id: '00000000-0000-4000-8000-000000000305' }], // ssoRoleMappings
      ),
    );

    const refused = await server.inject({
      method: 'PATCH',
      url: `/api/v1/users/${OTHER_USER}`,
      headers: { authorization: await bearer('user:manage', 'entity:read') },
      payload: { role: 'admin' },
    });

    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      error: {
        code: 'CONFLICT',
        details: { reason: 'role_managed_by_sso' },
      },
    });

    await server.close();
    server = await buildTestServer(
      true,
      databaseAnswering(
        [{ id: memberRoleId }], // requireAssignableRoleId
        [{ key: 'entity:read', scope: '*' }], // role permissions
        [{ providerId, roleId: memberRoleId, roleKey: 'member' }], // ssoLinkRows (unchanged roleId)
        [], // update users returning (none -> 404 past SSO conflict check)
      ),
    );

    const unchanged = await server.inject({
      method: 'PATCH',
      url: `/api/v1/users/${OTHER_USER}`,
      headers: { authorization: await bearer('user:manage', 'entity:read') },
      payload: { displayName: 'Same Role', role: 'member' },
    });

    expect(unchanged.statusCode).toBe(404);
  });

  it('pauses enabled automations created by a deleted user with creator_deactivated', async () => {
    const updates: { readonly table: string; readonly values: Record<string, unknown> }[] = [];
    const autoId = '00000000-0000-4000-8000-000000000401';
    const makeTx = () => ({
      select: () => {
        const chain: Record<string, unknown> = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => chain,
          for: () => Promise.resolve([]),
          limit: () => Promise.resolve([]),
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
        };

        return chain;
      },
      update: (table: Table) => {
        const tableName = getTableName(table);

        return {
          set: (values: Record<string, unknown>) => {
            updates.push({ table: tableName, values });
            const chain: Record<string, unknown> = {
              where: () => chain,
              returning: () => {
                if (tableName === 'users') {
                  return Promise.resolve([{ id: OTHER_USER, username: 'alice' }]);
                }

                if (tableName === 'automations') {
                  return Promise.resolve([{ id: autoId }]);
                }

                return Promise.resolve([]);
              },
              then: (resolve: (value: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
            };

            return chain;
          },
        };
      },
      insert: () => ({
        values: () => ({
          returning: () => Promise.resolve([]),
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
        }),
      }),
      delete: () => {
        const chain: Record<string, unknown> = {
          where: () => chain,
          returning: () => Promise.resolve([]),
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
        };

        return chain;
      },
    });
    const tx = makeTx();
    const db = {
      ...tx,
      transaction: async <T>(work: (handle: typeof tx) => Promise<T>): Promise<T> => work(tx),
    };

    server = await buildTestServer(true, db as unknown as Parameters<typeof buildTestServer>[1]);

    const response = await server.inject({
      method: 'DELETE',
      url: `/api/v1/users/${OTHER_USER}`,
      headers: { authorization: await bearer('user:manage') },
    });

    expect(response.statusCode).toBe(204);
    expect(
      updates.some(
        (entry) =>
          entry.table === 'automations' &&
          entry.values['isEnabled'] === false &&
          entry.values['pausedReason'] === 'creator_deactivated',
      ),
    ).toBe(true);
  });

  it('rate-limits confirmPassword-protected user routes', async () => {
    server = await buildTestServer(true, databaseAnswering(Array.from({ length: 12 }, () => [])));
    const authHeader = await bearer('user:manage');
    const statuses: number[] = [];

    for (let i = 0; i < 11; i += 1) {
      const response = await server.inject({
        method: 'DELETE',
        url: `/api/v1/users/${OTHER_USER}/local-password`,
        headers: { authorization: authHeader },
        payload: {},
      });
      statuses.push(response.statusCode);
    }

    expect(statuses.slice(0, 10).every((status) => status === 403)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
