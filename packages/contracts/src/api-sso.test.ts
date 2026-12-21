import { describe, expect, it } from 'vitest';

import { authMethodsResponseSchema, sessionUserSchema } from './api-auth.js';
import { automationViewSchema } from './api-registry.js';
import {
  caCertificateInfoSchema,
  ldapProviderConfigInputSchema,
  oidcProviderConfigInputSchema,
  sealedSecretMaskSchema,
  ssoActivateRequestSchema,
  ssoActivityQuerySchema,
  ssoActivityResponseSchema,
  ssoApprovalsPageSchema,
  ssoApprovalsQuerySchema,
  ssoApproveIdentityRequestSchema,
  ssoBulkApprovalsRequestSchema,
  ssoCompleteRequestSchema,
  ssoCompleteResponseSchema,
  ssoDeclinedListResponseSchema,
  ssoHealthSampleSchema,
  ssoHybridUpdateSchema,
  ssoLdapPreviewRequestSchema,
  ssoLinkUserRequestSchema,
  ssoMatchPreviewRequestSchema,
  ssoMergePreviewRequestSchema,
  ssoMergeRequestSchema,
  ssoOverviewResponseSchema,
  ssoProviderConfigSchema,
  ssoProviderOverviewSchema,
  ssoPublicUrlSchema,
  ssoRelinkApplyRequestSchema,
  ssoStartRequestSchema,
  ssoSwitchRequestSchema,
  ssoTestConnectionRequestSchema,
  ssoTestConnectionResponseSchema,
  ssoTestSignInResultSchema,
  ssoTurnOffPreviewResponseSchema,
  ssoTurnOffResponseSchema,
  ssoUnlinkUserResponseSchema,
  updateSsoAccessSchema,
  updateSsoConnectionSchema,
  updateSsoRolesSchema,
} from './api-sso.js';
import {
  confirmPasswordBodySchema,
  resetPasswordResponseSchema,
  roleViewSchema,
  sessionViewSchema,
  setLocalPasswordRequestSchema,
  transferAutomationsRequestSchema,
  updateUserRequestSchema,
  userViewSchema,
} from './api-users.js';
import {
  AUTH_FAILURE_REASONS,
  AUTOMATION_PAUSED_REASONS,
  LDAP_FAILED_LOGIN_LIMIT,
  SESSION_AUTH_METHODS,
  SSO_ACCESS_POLICIES,
  SSO_COMPLETE_TTL_SECONDS,
  SSO_CONVERSION_PASSWORD_LENGTH,
  SSO_DEFAULT_ACCESS_POLICIES,
  SSO_FLOW_TTL_SECONDS,
  SSO_FRESH_LOGIN_SECONDS,
  SSO_HEALTH_BUCKET_SECONDS,
  SSO_HEALTH_RETENTION_HOURS,
  SSO_HEALTH_STATUSES,
  SSO_IDENTITY_STATUSES,
  SSO_PROBE_INTERVAL_SECONDS,
  SSO_PROVIDER_KINDS,
  SSO_REAUTH_GRACE_SECONDS,
  SSO_SYNC_INTERVAL_SECONDS,
  SSO_UNKNOWN_USER_LIMIT,
  SSO_UNKNOWN_USER_WINDOW_SECONDS,
  SSO_UNREACHABLE_GRACE_SECONDS,
  USER_DEACTIVATED_BY,
} from './auth.js';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const ISO_NOW = '2026-12-20T12:00:00Z';
const ONE_TIME_PASSWORD = 'aBcDeFgHiJkLmNoPqRsTuVwX';
const SHA256_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const baseLdapAttributes = {
  externalId: 'objectGUID',
  username: 'sAMAccountName',
  email: 'mail',
  displayName: 'displayName',
  groups: 'memberOf',
  avatar: 'thumbnailPhoto',
};

const validLdapInput = {
  kind: 'ldap' as const,
  preset: 'ad' as const,
  serverUrl: 'ldaps://dc.home.internal:636',
  security: 'ldaps' as const,
  bindDn: 'cn=nebula,ou=service,dc=home,dc=internal',
  baseDn: 'dc=home,dc=internal',
  userFilter: '(&(objectClass=user)(!(objectClass=computer)))',
  groupFilter: '(objectClass=group)',
  attributes: baseLdapAttributes,
};

const validOidcInput = {
  kind: 'oidc' as const,
  issuer: 'https://id.home.internal/application/o/nebula/',
  clientId: 'nebula-web',
};

const validSessionUser = {
  id: UUID_1,
  username: 'alex',
  displayName: 'Alex',
  role: 'owner',
  permissions: [],
  avatarUrl: null,
  locale: 'en' as const,
  houseLocale: 'en' as const,
  timezone: 'UTC',
  isTwoFactorEnabled: false,
  mustChangePassword: false,
};

describe('SSO constants and shared enums', () => {
  it('pins the normative protocol timing and threshold constants', () => {
    expect(LDAP_FAILED_LOGIN_LIMIT).toBe(5);
    expect(SSO_UNKNOWN_USER_LIMIT).toBe(5);
    expect(SSO_UNKNOWN_USER_WINDOW_SECONDS).toBe(900);
    expect(SSO_SYNC_INTERVAL_SECONDS).toBe(900);
    expect(SSO_PROBE_INTERVAL_SECONDS).toBe(60);
    expect(SSO_UNREACHABLE_GRACE_SECONDS).toBe(300);
    expect(SSO_FLOW_TTL_SECONDS).toBe(600);
    expect(SSO_COMPLETE_TTL_SECONDS).toBe(120);
    expect(SSO_FRESH_LOGIN_SECONDS).toBe(600);
    expect(SSO_REAUTH_GRACE_SECONDS).toBe(300);
    expect(SSO_HEALTH_BUCKET_SECONDS).toBe(1_200);
    expect(SSO_HEALTH_RETENTION_HOURS).toBe(48);
    expect(SSO_CONVERSION_PASSWORD_LENGTH).toBe(24);
  });

  it('exposes the expected enum value tuples', () => {
    expect(SESSION_AUTH_METHODS).toEqual(['password', 'ldap', 'oidc']);
    expect(USER_DEACTIVATED_BY).toEqual(['admin', 'directory', 'sso_off']);
    expect(SSO_PROVIDER_KINDS).toEqual(['oidc', 'ldap']);
    expect(SSO_IDENTITY_STATUSES).toEqual([
      'linked',
      'pending',
      'conflict',
      'excluded',
      'disabled',
      'reverify',
      'relink',
    ]);
    expect(SSO_ACCESS_POLICIES).toEqual(['blocked', 'approve', 'auto']);
    expect(SSO_DEFAULT_ACCESS_POLICIES).toEqual(['blocked', 'approve']);
    expect(SSO_HEALTH_STATUSES).toEqual(['up', 'degraded', 'down']);
    expect(AUTOMATION_PAUSED_REASONS).toEqual(['creator_deactivated']);
    expect(AUTH_FAILURE_REASONS).toEqual([
      'pending_approval',
      'account_disabled',
      'not_authorized',
      'provider_unreachable',
      'sso_error',
      'must_change_password',
      'password_confirmation_required',
      'fresh_sso_login_required',
    ]);
  });
});

describe('secret mask, certificates, and provider configs', () => {
  it('accepts only the masked secret marker shape', () => {
    expect(sealedSecretMaskSchema.parse({ $sealed: true })).toEqual({ $sealed: true });
    expect(sealedSecretMaskSchema.safeParse({ $sealed: 'v1:ciphertext' }).success).toBe(false);
    expect(sealedSecretMaskSchema.safeParse({ $sealed: false }).success).toBe(false);
    expect(sealedSecretMaskSchema.safeParse({ $sealed: true, extra: 1 }).success).toBe(false);
  });

  it('validates custom CA certificate metadata', () => {
    const parsed = caCertificateInfoSchema.parse({
      subject: 'CN=Home Root CA',
      issuer: 'CN=Home Root CA',
      validFrom: ISO_NOW,
      validTo: '2030-12-20T12:00:00Z',
      fingerprintSha256: 'AA:BB:CC',
    });

    expect(parsed.validFrom).toBeInstanceOf(Date);
    expect(parsed.validTo).toBeInstanceOf(Date);
  });

  it('validates OIDC config input and enforces HTTPS-only issuers without credentials', () => {
    expect(oidcProviderConfigInputSchema.parse(validOidcInput)).toEqual(validOidcInput);
    expect(
      oidcProviderConfigInputSchema.safeParse({
        ...validOidcInput,
        issuer: 'http://id.home.internal/',
      }).success,
    ).toBe(false);
    expect(
      oidcProviderConfigInputSchema.safeParse({
        ...validOidcInput,
        issuer: 'http://id.home.internal/',
        allowInsecureHttp: true,
      }).success,
    ).toBe(true);
    expect(
      oidcProviderConfigInputSchema.safeParse({
        ...validOidcInput,
        issuer: 'https://user:pass@id.home.internal/',
      }).success,
    ).toBe(false);
    expect(
      oidcProviderConfigInputSchema.safeParse({
        ...validOidcInput,
        clientSecret: { $sealed: true },
      }).success,
    ).toBe(false);
  });

  it('validates LDAP transport matching and rejects empty bind passwords', () => {
    expect(ldapProviderConfigInputSchema.parse(validLdapInput).preset).toBe('ad');
    expect(
      ldapProviderConfigInputSchema.safeParse({
        ...validLdapInput,
        serverUrl: 'ldap://dc.home.internal:389',
        security: 'starttls',
      }).success,
    ).toBe(true);
    expect(
      ldapProviderConfigInputSchema.safeParse({
        ...validLdapInput,
        serverUrl: 'ldap://dc.home.internal:389',
        security: 'ldaps',
      }).success,
    ).toBe(false);
    expect(
      ldapProviderConfigInputSchema.safeParse({
        ...validLdapInput,
        serverUrl: 'ldaps://dc.home.internal:636',
        security: 'starttls',
      }).success,
    ).toBe(false);
    expect(
      ldapProviderConfigInputSchema.safeParse({
        ...validLdapInput,
        bindPassword: '',
      }).success,
    ).toBe(false);
  });

  it('validates publicUrl without query strings, fragments, or userinfo', () => {
    expect(ssoPublicUrlSchema.safeParse('https://nebula.home.internal').success).toBe(true);
    expect(ssoPublicUrlSchema.safeParse('http://localhost:5173').success).toBe(true);
    expect(ssoPublicUrlSchema.safeParse('https://nebula.home.internal?x=1').success).toBe(false);
    expect(ssoPublicUrlSchema.safeParse('https://nebula.home.internal#top').success).toBe(false);
    expect(ssoPublicUrlSchema.safeParse('https://user:pw@nebula.home.internal').success).toBe(
      false,
    );
  });

  it('parses masked provider config union responses with defaults', () => {
    const oidc = ssoProviderConfigSchema.parse({
      kind: 'oidc',
      issuer: 'https://id.home.internal/',
      clientId: 'nebula',
      clientSecret: { $sealed: true },
      scopes: ['openid', 'profile', 'email', 'offline_access'],
    });

    expect(oidc.kind).toBe('oidc');
    if (oidc.kind === 'oidc') {
      expect(oidc.pkceMethod).toBe('S256');
      expect(oidc.groupsClaim).toBe('groups');
      expect(oidc.customCaPem).toBeNull();
    }
  });
});

describe('overview, connection, diagnostics, and policy rules', () => {
  it('parses provider overview and empty overview response', () => {
    const counts = { linked: 3, pending: 1, conflicts: 1, declined: 0, relink: 0 };
    const overview = ssoProviderOverviewSchema.parse({
      id: UUID_1,
      kind: 'oidc',
      realm: 'https://id.home.internal/',
      label: 'Authentik',
      isEnabled: true,
      publicUrl: 'https://nebula.home.internal',
      defaultAccessPolicy: 'blocked',
      allowLocalCredentials: true,
      config: {
        kind: 'oidc',
        issuer: 'https://id.home.internal/',
        clientId: 'nebula',
        clientSecret: { $sealed: true },
        scopes: ['openid', 'offline_access'],
      },
      health: {
        status: 'up',
        isReachable: true,
        unreachableSince: null,
        uptimePercent24h: 99.8,
        lastLatencyMs: 42,
        lastError: null,
        buckets: [
          {
            bucketAt: ISO_NOW,
            status: 'up',
            okCount: 20,
            failCount: 0,
            latencyMs: 42,
            lastError: null,
          },
        ],
      },
      unreachableSince: null,
      counts,
      lastSyncAt: ISO_NOW,
      lastSyncResult: {
        outcome: 'ok',
        finishedAt: ISO_NOW,
        usersSeen: 3,
      },
      updatedAt: ISO_NOW,
    });

    expect(overview.counts.pending).toBe(1);
    expect(ssoOverviewResponseSchema.parse({ provider: null, counts }).provider).toBeNull();
  });

  it('rejects empty connection updates containing only confirmPassword', () => {
    expect(updateSsoConnectionSchema.safeParse({ confirmPassword: 'secret-value' }).success).toBe(
      false,
    );
    expect(
      updateSsoConnectionSchema.safeParse({ label: 'Home SSO', confirmPassword: 'secret-value' })
        .success,
    ).toBe(true);
  });

  it('validates discriminated test-connection and test-sign-in payloads', () => {
    const oidcResult = ssoTestConnectionResponseSchema.parse({
      ok: true,
      kind: 'oidc',
      latencyMs: 35,
      discovery: {
        issuer: 'https://id.home.internal/',
        authorizationEndpoint: 'https://id.home.internal/auth',
        tokenEndpoint: 'https://id.home.internal/token',
        userinfoEndpoint: 'https://id.home.internal/userinfo',
        jwksUri: 'https://id.home.internal/jwks',
        supportedAlgs: ['RS256', 'ES256'],
        supportsOfflineAccess: true,
        certificate: null,
      },
      error: null,
    });

    expect(oidcResult.kind).toBe('oidc');
    expect(
      ssoTestConnectionResponseSchema.safeParse({
        ok: true,
        kind: 'ldap',
        latencyMs: 12,
        discovery: null,
        error: null,
      }).success,
    ).toBe(false);

    const signIn = ssoTestSignInResultSchema.parse({
      status: 'passed',
      sub: 'user-123',
      email: 'alex@example.com',
      emailVerified: true,
      groups: ['family'],
      hasRefreshToken: true,
      signingAlg: 'RS256',
      kid: 'key-1',
      latencyMs: 180,
      error: null,
    });

    expect(signIn.hasRefreshToken).toBe(true);
  });

  it('enforces unique group names case-insensitively in access and role updates', () => {
    expect(
      updateSsoAccessSchema.safeParse({
        defaultAccessPolicy: 'blocked',
        groups: [
          { groupName: 'Family', policy: 'auto' },
          { groupName: 'family', policy: 'approve' },
        ],
      }).success,
    ).toBe(false);

    expect(
      updateSsoRolesSchema.safeParse({
        defaultRoleId: UUID_1,
        mappings: [
          { groupName: 'Admins', roleId: UUID_2, sortOrder: 0 },
          { groupName: 'admins', roleId: UUID_3, sortOrder: 1 },
        ],
      }).success,
    ).toBe(false);
  });

  it('enforces D2 access-policy invariants on activate and switch', () => {
    expect(
      ssoActivateRequestSchema.safeParse({
        label: 'Google',
        config: validOidcInput,
        defaultAccessPolicy: 'approve',
        groups: [],
      }).success,
    ).toBe(true);

    expect(
      ssoActivateRequestSchema.safeParse({
        label: 'AD',
        config: validLdapInput,
        defaultAccessPolicy: 'approve',
        groups: [{ groupName: 'family', policy: 'auto' }],
      }).success,
    ).toBe(false);

    expect(
      ssoActivateRequestSchema.safeParse({
        label: 'AD',
        config: validLdapInput,
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'contractors', policy: 'blocked' }],
      }).success,
    ).toBe(false);

    expect(
      ssoSwitchRequestSchema.safeParse({
        label: 'AD',
        config: validLdapInput,
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'family', policy: 'approve' }],
      }).success,
    ).toBe(true);
  });

  it('validates hybrid update schema', () => {
    expect(ssoHybridUpdateSchema.parse({ allowLocalCredentials: true })).toEqual({
      allowLocalCredentials: true,
    });
  });

  it('defaults useStoredSecrets to false across test and preview schemas', () => {
    expect(ssoTestConnectionRequestSchema.parse({ config: validOidcInput }).useStoredSecrets).toBe(
      false,
    );
    expect(ssoTestConnectionRequestSchema.parse({ config: validLdapInput }).useStoredSecrets).toBe(
      false,
    );
    expect(ssoLdapPreviewRequestSchema.parse({ config: validLdapInput }).useStoredSecrets).toBe(
      false,
    );
    expect(ssoMatchPreviewRequestSchema.parse({ config: validLdapInput }).useStoredSecrets).toBe(
      false,
    );
    expect(
      ssoTestConnectionRequestSchema.parse({ config: validLdapInput, useStoredSecrets: true })
        .useStoredSecrets,
    ).toBe(true);
  });
});

describe('approvals, declined, relink, turn-off, unlink, and merge schemas', () => {
  it('parses approvals query defaults, pages, approve overrides, and bulk requests', () => {
    const query = ssoApprovalsQuerySchema.parse({ limit: '25', status: 'conflicts', q: 'alex' });

    expect(query.limit).toBe(25);
    expect(query.status).toBe('conflicts');

    const page = ssoApprovalsPageSchema.parse({
      items: [],
      counts: { total: 0, ready: 0, conflicts: 0 },
      groups: ['family'],
    });

    expect(page.nextCursor).toBeUndefined();

    expect(
      ssoApproveIdentityRequestSchema.safeParse({
        username: 'alex.smith',
        conflictResolution: 'link',
        linkUserId: UUID_1,
      }).success,
    ).toBe(true);
    expect(
      ssoApproveIdentityRequestSchema.safeParse({
        username: 'INVALID USERNAME',
      }).success,
    ).toBe(false);

    expect(
      ssoBulkApprovalsRequestSchema.safeParse({
        action: 'approve',
        identityIds: [UUID_1, UUID_2],
      }).success,
    ).toBe(true);
    expect(
      ssoBulkApprovalsRequestSchema.safeParse({
        action: 'approve',
        identityIds: [],
      }).success,
    ).toBe(false);
  });

  it('parses declined and relink schemas', () => {
    expect(
      ssoDeclinedListResponseSchema.parse({
        items: [
          {
            id: UUID_1,
            externalId: 'sub-1',
            externalUsername: 'guest1',
            email: 'guest1@example.com',
            displayName: 'Guest One',
            groups: [],
            excludedReason: 'rejected',
            excludedBy: null,
            updatedAt: ISO_NOW,
          },
        ],
      }).items,
    ).toHaveLength(1);

    expect(
      ssoRelinkApplyRequestSchema.parse({
        links: [{ identityId: UUID_1, userId: UUID_2 }],
      }).keepProfile,
    ).toBe(true);
  });

  it('validates turn-off preview, response, unlink invariant, and link request', () => {
    expect(
      ssoTurnOffPreviewResponseSchema.parse({
        kind: 'ldap',
        label: 'Home AD',
        users: [
          {
            userId: UUID_1,
            username: 'alex',
            displayName: 'Alex',
            email: 'alex@example.com',
            role: 'member',
            conversionSource: 'directory_password',
            hasHybridPassword: false,
            hasCachedDirectoryPassword: true,
          },
        ],
        counts: {
          total: 1,
          directoryPassword: 1,
          existingHybridPassword: 0,
          oneTimePassword: 0,
        },
      }).counts.directoryPassword,
    ).toBe(1);

    expect(
      ssoTurnOffResponseSchema.parse({
        keptUserCount: 1,
        deactivatedUserCount: 0,
        oneTimePasswords: [{ userId: UUID_1, username: 'alex', password: ONE_TIME_PASSWORD }],
      }).oneTimePasswords,
    ).toHaveLength(1);

    expect(
      ssoUnlinkUserResponseSchema.safeParse({
        userId: UUID_1,
        username: 'alex',
        convertedWith: 'one_time_password',
      }).success,
    ).toBe(false);
    expect(
      ssoUnlinkUserResponseSchema.safeParse({
        userId: UUID_1,
        username: 'alex',
        convertedWith: 'one_time_password',
        oneTimePassword: ONE_TIME_PASSWORD,
      }).success,
    ).toBe(true);
    expect(
      ssoUnlinkUserResponseSchema.safeParse({
        userId: UUID_1,
        username: 'alex',
        convertedWith: 'existing_hybrid_password',
        oneTimePassword: ONE_TIME_PASSWORD,
      }).success,
    ).toBe(false);
    expect(
      ssoUnlinkUserResponseSchema.safeParse({
        userId: UUID_1,
        username: 'alex',
        convertedWith: 'existing_hybrid_password',
      }).success,
    ).toBe(true);

    expect(ssoLinkUserRequestSchema.parse({ identityId: UUID_2 }).profileFromDirectory).toBe(true);
  });

  it('rejects self-merge requests', () => {
    expect(
      ssoMergePreviewRequestSchema.safeParse({
        ssoUserId: UUID_1,
        localUserId: UUID_1,
      }).success,
    ).toBe(false);
    expect(
      ssoMergeRequestSchema.safeParse({
        ssoUserId: UUID_1,
        localUserId: UUID_1,
        winner: 'sso',
      }).success,
    ).toBe(false);
    expect(
      ssoMergeRequestSchema.safeParse({
        ssoUserId: UUID_1,
        localUserId: UUID_2,
        winner: 'local',
      }).success,
    ).toBe(true);
  });
});

describe('activity, health cap, and public OIDC flow schemas', () => {
  it('enforces the 72-bucket cap and parses activity filters', () => {
    const query = ssoActivityQuerySchema.parse({ filter: 'problems' });

    expect(query.filter).toBe('problems');
    expect(query.limit).toBe(50);

    const sample = ssoHealthSampleSchema.parse({
      bucketAt: ISO_NOW,
      status: 'up',
      okCount: 20,
      failCount: 0,
      latencyMs: 25,
      lastError: null,
    });

    expect(
      ssoActivityResponseSchema.safeParse({
        buckets: Array.from({ length: 72 }, () => sample),
        signIns: [{ day: '2026-12-21', succeeded: 3, failed: 1 }],
        uptimePercent24h: 100,
        unreachableSince: null,
        items: [],
      }).success,
    ).toBe(true);
    expect(
      ssoActivityResponseSchema.safeParse({
        buckets: Array.from({ length: 73 }, () => sample),
        signIns: [],
        uptimePercent24h: 100,
        unreachableSince: null,
        items: [],
      }).success,
    ).toBe(false);
  });

  it('validates public OIDC start and complete discriminated unions', () => {
    expect(ssoStartRequestSchema.safeParse({ browserTokenHash: SHA256_HEX }).success).toBe(true);
    expect(
      ssoStartRequestSchema.safeParse({ browserTokenHash: SHA256_HEX.toUpperCase() }).success,
    ).toBe(false);
    expect(
      ssoCompleteRequestSchema.safeParse({
        flowId: 'flow-abc',
        browserToken: 'a'.repeat(43),
      }).success,
    ).toBe(true);

    const authComplete = ssoCompleteResponseSchema.parse({
      status: 'authenticated',
      tokens: {
        accessToken: 'jwt',
        tokenType: 'Bearer',
        expiresIn: 900,
        refreshToken: 'refresh',
      },
      user: validSessionUser,
      returnTo: '/home',
    });

    expect(authComplete.status).toBe('authenticated');

    const outcomeComplete = ssoCompleteResponseSchema.parse({
      status: 'outcome',
      reason: 'pending_approval',
    });

    expect(outcomeComplete.status).toBe('outcome');
    expect(
      ssoCompleteResponseSchema.safeParse({
        status: 'outcome',
        reason: 'must_change_password',
      }).success,
    ).toBe(false);
  });
});

describe('backward-compatible extensions to existing auth, user, and registry schemas', () => {
  it('parses auth methods and extended session user fields', () => {
    const methods = authMethodsResponseSchema.parse({
      local: true,
      sso: {
        kind: 'oidc',
        label: 'Authentik',
        isReachable: true,
        buttonVisible: true,
      },
    });

    expect(methods.sso?.label).toBe('Authentik');
    expect(sessionUserSchema.safeParse(validSessionUser).success).toBe(true);
    expect(
      sessionUserSchema.parse({
        ...validSessionUser,
        email: 'alex@example.com',
        authMethod: 'oidc',
        hasLocalPassword: false,
        sso: {
          providerLabel: 'Authentik',
          kind: 'oidc',
          status: 'linked',
          profileFromDirectory: true,
          allowLocalCredentials: false,
        },
        reauthValidUntil: ISO_NOW,
      }).authMethod,
    ).toBe('oidc');
  });

  it('keeps existing user, role, session, and automation views valid while supporting new fields', () => {
    expect(
      userViewSchema.safeParse({
        id: UUID_1,
        username: 'alex',
        email: null,
        displayName: 'Alex',
        role: 'member',
        locale: null,
        timezone: 'UTC',
        isActive: true,
        isTwoFactorEnabled: false,
        mustChangePassword: false,
        avatarUrl: null,
        lastLoginAt: null,
        lockedUntil: null,
        createdAt: ISO_NOW,
      }).success,
    ).toBe(true);

    expect(
      updateUserRequestSchema.parse({ profileFromDirectory: false }).profileFromDirectory,
    ).toBe(false);

    expect(
      roleViewSchema.parse({
        id: UUID_1,
        key: 'member',
        name: 'Member',
        description: '',
        icon: null,
        isBuiltin: true,
        sortOrder: 1,
        permissions: [],
        userCount: 2,
        ssoGroups: ['family'],
        isDefaultSsoRole: true,
        ssoPriority: 0,
      }).ssoGroups,
    ).toEqual(['family']);

    expect(
      sessionViewSchema.parse({
        id: UUID_1,
        ipAddress: '127.0.0.1',
        userAgent: 'Test',
        createdAt: ISO_NOW,
        lastSeenAt: ISO_NOW,
        expiresAt: ISO_NOW,
        isCurrent: true,
        authMethod: 'ldap',
      }).authMethod,
    ).toBe('ldap');

    expect(confirmPasswordBodySchema.safeParse({}).success).toBe(true);
    expect(
      resetPasswordResponseSchema.safeParse({
        userId: UUID_1,
        username: 'alex',
        oneTimePassword: ONE_TIME_PASSWORD,
        mustChangePassword: true,
      }).success,
    ).toBe(true);
    expect(transferAutomationsRequestSchema.parse({ targetUserId: UUID_2 }).scope).toBe('all');
    expect(
      setLocalPasswordRequestSchema.safeParse({ newPassword: 'correct-horse-battery' }).success,
    ).toBe(true);

    expect(
      automationViewSchema.parse({
        id: UUID_1,
        key: 'morning_lights',
        name: 'Morning lights',
        description: '',
        icon: null,
        definition: {},
        mode: 'single',
        maxRuntimeMs: 30_000,
        isEnabled: false,
        lastTriggeredAt: null,
        lastRun: null,
        recentRuns: [],
        missing: { entities: [], areas: [], tags: [] },
        createdBy: {
          id: UUID_2,
          displayName: 'Sam',
          username: 'sam',
          isActive: false,
        },
        pausedReason: 'creator_deactivated',
      }).pausedReason,
    ).toBe('creator_deactivated');
  });
});
