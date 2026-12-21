/**
 * Unit tests for pure SSO access-policy evaluation, role-mapping precedence, input validation,
 * and discovered-group bookkeeping.
 */
import { getTableName, type Table } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '@nebulahome/contracts';

import {
  builtInForbiddenRoleIdsFrom,
  evaluateGroupAccess,
  recordSeenGroupNames,
  resolveMappedRole,
  upsertSeenGroups,
  validateAccessPolicyInput,
  validateRoleMappingsInput,
  type AccessGroupWriter,
  type RoleSummary,
} from './access.js';

const ROLE_OWNER: RoleSummary = { id: 'role-owner', key: 'owner', name: 'Owner', isBuiltin: true };
const ROLE_SERVICE: RoleSummary = {
  id: 'role-service',
  key: 'service',
  name: 'Service',
  isBuiltin: true,
};
const ROLE_ADMIN: RoleSummary = { id: 'role-admin', key: 'admin', name: 'Admin', isBuiltin: true };
const ROLE_MEMBER: RoleSummary = {
  id: 'role-member',
  key: 'member',
  name: 'Member',
  isBuiltin: true,
};
const ROLE_GUEST: RoleSummary = { id: 'role-guest', key: 'guest', name: 'Guest', isBuiltin: false };

const ROLES_BY_ID = new Map<string, RoleSummary>([
  [ROLE_OWNER.id, ROLE_OWNER],
  [ROLE_SERVICE.id, ROLE_SERVICE],
  [ROLE_ADMIN.id, ROLE_ADMIN],
  [ROLE_MEMBER.id, ROLE_MEMBER],
  [ROLE_GUEST.id, ROLE_GUEST],
]);

/**
 * Type guard distinguishing batch insert arrays from single-row insert objects.
 *
 * @param value - Value passed to `insert().values(...)`.
 * @returns True when `value` is a row array.
 */
function isRowArray(
  value: Record<string, unknown> | readonly Record<string, unknown>[],
): value is readonly Record<string, unknown>[] {
  return Array.isArray(value);
}

/**
 * Creates a minimal fake writer capturing inserts and updates against `auth.sso_access_groups`.
 *
 * @param existing - Pre-existing group rows returned by `select`.
 * @returns Mock writer plus captured insert and update payloads.
 */
function makeGroupWriter(existing: readonly { id: string; groupName: string }[]): {
  tx: AccessGroupWriter;
  inserted: Record<string, unknown>[];
  updated: Record<string, unknown>[];
} {
  const inserted: Record<string, unknown>[] = [];
  const updated: Record<string, unknown>[] = [];

  const makeSelectChain = () => {
    const chain = {
      from: (table: Table) => {
        expect(getTableName(table)).toBe('sso_access_groups');

        return chain;
      },
      where: () => Promise.resolve(existing),
    };

    return chain;
  };

  const makeInsertChain = () => ({
    values: (rows: Record<string, unknown> | readonly Record<string, unknown>[]) => {
      if (isRowArray(rows)) {
        inserted.push(...rows);
      } else {
        inserted.push(rows);
      }

      return { onConflictDoNothing: () => Promise.resolve() };
    },
  });

  const makeUpdateChain = () => ({
    set: (values: Record<string, unknown>) => {
      updated.push(values);

      return { where: () => Promise.resolve() };
    },
  });

  const tx = {
    select: () => makeSelectChain(),
    insert: () => makeInsertChain(),
    update: () => makeUpdateChain(),
  };

  return {
    tx: tx as unknown as AccessGroupWriter,
    inserted,
    updated,
  };
}

describe('evaluateGroupAccess (D2)', () => {
  it('returns auto if any user group matches an auto rule case-insensitively', () => {
    const decision = evaluateGroupAccess({
      providerKind: 'ldap',
      defaultAccessPolicy: 'blocked',
      accessGroups: [
        { groupName: 'Guests', policy: 'blocked' },
        { groupName: 'Family', policy: 'approve' },
        { groupName: 'Core-Home', policy: 'auto' },
      ],
      userGroups: ['guests', '  core-home  ', 'family'],
    });

    expect(decision).toBe('auto');
  });

  it('returns approve when no auto rule matches but at least one approve rule matches', () => {
    const decision = evaluateGroupAccess({
      providerKind: 'oidc',
      defaultAccessPolicy: 'blocked',
      accessGroups: [
        { groupName: 'Contractors', policy: 'blocked' },
        { groupName: 'Family', policy: 'approve' },
      ],
      userGroups: ['contractors', 'FAMILY'],
    });

    expect(decision).toBe('approve');
  });

  it('falls back to approve for OIDC with defaultAccessPolicy approve and empty group rules', () => {
    const decision = evaluateGroupAccess({
      providerKind: 'oidc',
      defaultAccessPolicy: 'approve',
      accessGroups: [],
      userGroups: [],
    });

    expect(decision).toBe('approve');
  });

  it('always returns blocked for unmatched LDAP users even if defaultAccessPolicy were approve', () => {
    const decision = evaluateGroupAccess({
      providerKind: 'ldap',
      defaultAccessPolicy: 'approve',
      accessGroups: [{ groupName: 'Family', policy: 'auto' }],
      userGroups: ['Random'],
    });

    expect(decision).toBe('blocked');
  });

  it('blocks users whose only matching rule is blocked and OIDC default is blocked', () => {
    const decision = evaluateGroupAccess({
      providerKind: 'oidc',
      defaultAccessPolicy: 'blocked',
      accessGroups: [{ groupName: 'Disabled', policy: 'blocked' }],
      userGroups: ['disabled'],
    });

    expect(decision).toBe('blocked');
  });
});

describe('resolveMappedRole (D3)', () => {
  const forbiddenIds = builtInForbiddenRoleIdsFrom(ROLES_BY_ID);

  it('picks the matching mapping with lowest sortOrder case-insensitively', () => {
    const result = resolveMappedRole({
      mappings: [
        { groupName: 'Guests', roleId: ROLE_GUEST.id, sortOrder: 20 },
        { groupName: 'Admins', roleId: ROLE_ADMIN.id, sortOrder: 5 },
        { groupName: 'Members', roleId: ROLE_MEMBER.id, sortOrder: 10 },
      ],
      userGroups: ['guests', 'ADMINS', 'members'],
      defaultRoleId: ROLE_MEMBER.id,
      builtInForbiddenRoleIds: forbiddenIds,
    });

    expect(result).toEqual({ roleId: ROLE_ADMIN.id, matchedGroup: 'Admins' });
  });

  it('skips forbidden owner and service mappings defensively', () => {
    const result = resolveMappedRole({
      mappings: [
        { groupName: 'All', roleId: ROLE_OWNER.id, sortOrder: 0 },
        { groupName: 'All-Svc', roleId: ROLE_SERVICE.id, sortOrder: 1 },
        { groupName: 'Family', roleId: ROLE_GUEST.id, sortOrder: 2 },
      ],
      userGroups: ['all', 'all-svc', 'family'],
      defaultRoleId: ROLE_MEMBER.id,
      builtInForbiddenRoleIds: forbiddenIds,
    });

    expect(result).toEqual({ roleId: ROLE_GUEST.id, matchedGroup: 'Family' });
  });

  it('never alters an existing owner user role', () => {
    const result = resolveMappedRole({
      mappings: [{ groupName: 'Guests', roleId: ROLE_GUEST.id, sortOrder: 0 }],
      userGroups: ['guests'],
      defaultRoleId: ROLE_MEMBER.id,
      currentRoleKey: 'owner',
      currentRoleId: ROLE_OWNER.id,
      builtInForbiddenRoleIds: forbiddenIds,
    });

    expect(result).toEqual({ roleId: ROLE_OWNER.id, matchedGroup: null });
  });

  it('falls back to defaultRoleId when no mapping matches', () => {
    const result = resolveMappedRole({
      mappings: [{ groupName: 'Admins', roleId: ROLE_ADMIN.id, sortOrder: 0 }],
      userGroups: ['unmapped'],
      defaultRoleId: ROLE_MEMBER.id,
      builtInForbiddenRoleIds: forbiddenIds,
    });

    expect(result).toEqual({ roleId: ROLE_MEMBER.id, matchedGroup: null });
  });

  it('refuses a forbidden defaultRoleId for non-owner users', () => {
    expect(() =>
      resolveMappedRole({
        mappings: [],
        userGroups: [],
        defaultRoleId: ROLE_OWNER.id,
        builtInForbiddenRoleIds: forbiddenIds,
      }),
    ).toThrow(ValidationError);
  });
});

describe('validateAccessPolicyInput & validateRoleMappingsInput', () => {
  it('accepts OIDC with default approve and empty groups', () => {
    expect(() => {
      validateAccessPolicyInput({
        kind: 'oidc',
        defaultAccessPolicy: 'approve',
        groups: [],
      });
    }).not.toThrow();
  });

  it('rejects LDAP when defaultAccessPolicy is not blocked or no group allows access', () => {
    expect(() => {
      validateAccessPolicyInput({
        kind: 'ldap',
        defaultAccessPolicy: 'approve',
        groups: [{ groupName: 'Family', policy: 'auto' }],
      });
    }).toThrow(ValidationError);

    expect(() => {
      validateAccessPolicyInput({
        kind: 'ldap',
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'Family', policy: 'blocked' }],
      });
    }).toThrow(ValidationError);
  });

  it('rejects duplicate group names ignoring case and whitespace', () => {
    expect(() => {
      validateAccessPolicyInput({
        kind: 'oidc',
        defaultAccessPolicy: 'blocked',
        groups: [
          { groupName: 'Family', policy: 'approve' },
          { groupName: ' family ', policy: 'auto' },
        ],
      });
    }).toThrow(ValidationError);
  });

  it('rejects owner, service, and admin as defaultRoleId but allows admin in mappings', () => {
    for (const forbidden of [ROLE_OWNER, ROLE_SERVICE, ROLE_ADMIN]) {
      expect(() => {
        validateRoleMappingsInput({
          defaultRoleId: forbidden.id,
          mappings: [],
          rolesById: ROLES_BY_ID,
        });
      }).toThrow(ValidationError);
    }

    expect(() => {
      validateRoleMappingsInput({
        defaultRoleId: ROLE_MEMBER.id,
        mappings: [{ groupName: 'HomeAdmins', roleId: ROLE_ADMIN.id, sortOrder: 0 }],
        rolesById: ROLES_BY_ID,
      });
    }).not.toThrow();
  });

  it('rejects owner/service in mappings and duplicate mapped groups', () => {
    expect(() => {
      validateRoleMappingsInput({
        defaultRoleId: ROLE_MEMBER.id,
        mappings: [{ groupName: 'Root', roleId: ROLE_OWNER.id, sortOrder: 0 }],
        rolesById: ROLES_BY_ID,
      });
    }).toThrow(ValidationError);

    expect(() => {
      validateRoleMappingsInput({
        defaultRoleId: ROLE_MEMBER.id,
        mappings: [{ groupName: 'Bots', roleId: ROLE_SERVICE.id, sortOrder: 0 }],
        rolesById: ROLES_BY_ID,
      });
    }).toThrow(ValidationError);

    expect(() => {
      validateRoleMappingsInput({
        defaultRoleId: ROLE_MEMBER.id,
        mappings: [
          { groupName: 'Family', roleId: ROLE_MEMBER.id, sortOrder: 0 },
          { groupName: 'family', roleId: ROLE_GUEST.id, sortOrder: 1 },
        ],
        rolesById: ROLES_BY_ID,
      });
    }).toThrow(ValidationError);
  });
});

describe('upsertSeenGroups & recordSeenGroupNames', () => {
  it('updates counts for existing groups without touching policy and inserts new groups as blocked', async () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const mock = makeGroupWriter([{ id: 'g-1', groupName: 'Family' }]);

    await upsertSeenGroups(
      mock.tx,
      'prov-1',
      new Map([
        ['family', 7],
        ['Contractors', 3],
        ['   ', 5],
      ]),
      now,
    );

    expect(mock.updated).toEqual([{ seenMemberCount: 7, lastSeenAt: now, updatedAt: now }]);
    expect(mock.inserted).toEqual([
      {
        providerId: 'prov-1',
        groupName: 'Contractors',
        policy: 'blocked',
        seenMemberCount: 3,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ]);
  });

  it('inserts only unknown group names as blocked with zero count without overwriting counts', async () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const mock = makeGroupWriter([{ id: 'g-1', groupName: 'Family' }]);

    await recordSeenGroupNames(mock.tx, 'prov-1', ['family', 'Guests', 'guests'], now);

    expect(mock.updated).toHaveLength(0);
    expect(mock.inserted).toEqual([
      {
        providerId: 'prov-1',
        groupName: 'Guests',
        policy: 'blocked',
        seenMemberCount: 0,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ]);
  });
});
