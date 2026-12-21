/**
 * Security unit tests for the LDAP protocol engine (`LdapClientService`, escaping, status parsing,
 * binary `objectGUID` conversion, and `UnknownUsernameLimiter`).
 *
 * Exercises every attack vector from HANDOFF_SSO.md section 6.2 without contacting real directories.
 */
import {
  InvalidCredentialsError,
  type ClientOptions,
  type SearchOptions,
  type SearchResult,
} from 'ldapts';
import { describe, expect, it } from 'vitest';

import {
  AVATAR_MAXIMUM_BYTES,
  AuthenticationError,
  UpstreamError,
  ValidationError,
} from '@nebulahome/contracts';

import {
  LdapClientService,
  UnknownUsernameLimiter,
  escapeLdapBinaryFilter,
  escapeLdapDnValue,
  escapeLdapFilterValue,
  formatAdObjectGuid,
  parseAdObjectGuid,
  parseDirectoryAccountStatus,
  type LdapClientLike,
  type LdapRuntimeConfig,
} from './ldap.js';
import { AD_NESTED_GROUP_OID, LDAP_PRESETS } from './presets.js';

const BASE_AD_CONFIG: LdapRuntimeConfig = {
  preset: 'ad',
  serverUrl: 'ldaps://ad.example.internal:636',
  security: 'ldaps',
  bindDn: 'CN=svc-nebula,OU=Service,DC=example,DC=internal',
  bindPassword: 'service-bind-secret-value',
  baseDn: 'DC=example,DC=internal',
  userFilter: LDAP_PRESETS.ad.userFilter,
  groupFilter: LDAP_PRESETS.ad.groupFilter,
  nestedGroups: true,
  attributes: LDAP_PRESETS.ad.attributes,
};

type FakeCall = {
  clientId: number;
  method: 'startTLS' | 'bind' | 'search' | 'unbind';
  args: readonly unknown[];
  options: ClientOptions;
};

describe('sso/ldap', () => {
  it('escapes RFC 4515 filter injection payloads, RFC 4514 DN values, and binary objectGUIDs', () => {
    const payload = '*)(uid=*))(|(uid=*\\test\0';
    const escaped = escapeLdapFilterValue(payload);

    expect(escaped).not.toContain('*');
    expect(escaped).not.toContain('(');
    expect(escaped).not.toContain(')');
    expect(escaped).toContain('\\2a');
    expect(escaped).toContain('\\28');
    expect(escaped).toContain('\\29');
    expect(escaped).toContain('\\5c');
    expect(escaped).toContain('\\00');

    expect(escapeLdapDnValue(' #Doe, Jane+Admin="1"<>;\\ ')).toBe(
      '\\ #Doe\\, Jane\\+Admin\\=\\"1\\"\\<\\>\\;\\\\\\ ',
    );
    expect(escapeLdapDnValue(' ')).toBe('\\ ');
    expect(escapeLdapDnValue('#leading')).toBe('\\#leading');
    expect(escapeLdapDnValue('line1\r\nline2\0')).toBe('line1\\0d\\0aline2\\00');

    const uuid = '12345678-9abc-def0-1234-56789abcdef0';
    const rawGuid = parseAdObjectGuid(uuid);
    expect(rawGuid).toHaveLength(16);
    expect(formatAdObjectGuid(rawGuid)).toBe(uuid);
    expect(escapeLdapBinaryFilter(rawGuid)).toBe(
      '\\78\\56\\34\\12\\bc\\9a\\f0\\de\\12\\34\\56\\78\\9a\\bc\\de\\f0',
    );
    expect(() => formatAdObjectGuid(Buffer.alloc(15))).toThrow(ValidationError);
    expect(() => parseAdObjectGuid('not-a-guid')).toThrow(ValidationError);
  });

  it('rejects empty or whitespace-only passwords BEFORE opening any LDAP connection', async () => {
    let connectionsOpened = 0;
    const service = new LdapClientService({
      clientFactory: () => {
        connectionsOpened += 1;
        return {
          startTLS: () => Promise.resolve(),
          bind: () => Promise.resolve(),
          search: () => Promise.resolve({ searchEntries: [], searchReferences: [] }),
          unbind: () => Promise.resolve(),
        };
      },
    });

    await expect(
      service.verifyUserCredentials(BASE_AD_CONFIG, { by: 'username', value: 'alice' }, ''),
    ).rejects.toThrow(AuthenticationError);
    await expect(
      service.verifyUserCredentials(BASE_AD_CONFIG, { by: 'username', value: 'alice' }, '   \t '),
    ).rejects.toThrow(AuthenticationError);
    await expect(
      service.listDirectoryUsers({ ...BASE_AD_CONFIG, bindPassword: '' }),
    ).rejects.toThrow(ValidationError);

    expect(connectionsOpened).toBe(0);
  });

  it('enforces ldaps/starttls matching, rejectUnauthorized: true, separate bind connections, escaped filters, nested AD groups, and avatar checks', async () => {
    const calls: FakeCall[] = [];
    let nextClientId = 1;
    const guid = parseAdObjectGuid('00112233-4455-6677-8899-aabbccddeeff');
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
    const svgAvatar = Buffer.from('<svg onload="alert(1)"></svg>', 'utf8');

    const service = new LdapClientService({
      clientFactory: (options): LdapClientLike => {
        const clientId = nextClientId;
        nextClientId += 1;
        return {
          startTLS: (tlsOpts) => {
            calls.push({ clientId, method: 'startTLS', args: [tlsOpts], options });
            return Promise.resolve();
          },
          bind: (dn, password) => {
            calls.push({ clientId, method: 'bind', args: [dn, password], options });
            if (clientId === 2 && password !== 'correct-user-password') {
              return Promise.reject(new InvalidCredentialsError('bad password'));
            }
            return Promise.resolve();
          },
          search: (baseDn, searchOptions?: SearchOptions): Promise<SearchResult> => {
            calls.push({ clientId, method: 'search', args: [searchOptions, baseDn], options });
            if (searchOptions?.filter?.toString().includes(AD_NESTED_GROUP_OID)) {
              return Promise.resolve({
                searchEntries: [
                  { dn: 'CN=Household,OU=Groups,DC=example,DC=internal', cn: 'Household' },
                ],
                searchReferences: ['ldaps://evil-referral.example/dc=evil'],
              });
            }
            return Promise.resolve({
              searchEntries: [
                {
                  dn: 'CN=Alice,OU=People,DC=example,DC=internal',
                  objectGUID: guid,
                  sAMAccountName: 'alice',
                  mail: 'alice@example.org',
                  displayName: 'Alice',
                  memberOf: ['CN=DirectGroup,OU=Groups,DC=example,DC=internal'],
                  userAccountControl: '512',
                  thumbnailPhoto: validPng,
                },
              ],
              searchReferences: ['ldaps://evil-referral.example/dc=evil'],
            });
          },
          unbind: () => {
            calls.push({ clientId, method: 'unbind', args: [], options });
            return Promise.resolve();
          },
        };
      },
    });

    // Transport mismatch must be rejected before opening any socket.
    await expect(
      service.listDirectoryUsers({
        ...BASE_AD_CONFIG,
        serverUrl: 'ldap://ad.example.internal:389',
      }),
    ).rejects.toThrow(ValidationError);

    const check = await service.verifyUserCredentials(
      BASE_AD_CONFIG,
      { by: 'username', value: '*)(uid=*))(|(uid=*' },
      'correct-user-password',
    );

    expect(check.ok).toBe(true);
    if (check.ok) {
      expect(check.user.externalId).toBe('00112233-4455-6677-8899-aabbccddeeff');
      expect(check.user.groups).toEqual(expect.arrayContaining(['Household', 'DirectGroup']));
      expect(check.user.avatar?.mime).toBe('image/png');
    }

    // Separate connections for service lookup (1) vs user bind (2), both with rejectUnauthorized: true.
    const bindCalls = calls.filter((call) => call.method === 'bind');
    expect(bindCalls).toHaveLength(2);
    expect(bindCalls[0]?.clientId).toBe(1);
    expect(bindCalls[1]?.clientId).toBe(2);
    expect(bindCalls[1]?.args[0]).toBe('CN=Alice,OU=People,DC=example,DC=internal');
    expect(bindCalls[0]?.options.tlsOptions?.rejectUnauthorized).toBe(true);
    expect(bindCalls[1]?.options.tlsOptions?.rejectUnauthorized).toBe(true);
    expect(bindCalls[0]?.options.autoRebind).toBe(false);

    // Search filter must escape the injection attempt and request paged search.
    const userSearch = calls.find((call) => call.method === 'search')?.args[0] as SearchOptions;
    expect(userSearch.filter).toContain('\\2a\\29\\28uid=\\2a\\29\\29\\28|\\28uid=\\2a');
    expect(userSearch.paged).toEqual({ pageSize: 500 });
    expect(userSearch.derefAliases).toBe('never');

    // StartTLS must execute startTLS BEFORE bind.
    calls.length = 0;
    const startTlsService = new LdapClientService({
      clientFactory: (options): LdapClientLike => {
        const clientId = nextClientId;
        nextClientId += 1;
        return {
          startTLS: (tlsOpts) => {
            calls.push({ clientId, method: 'startTLS', args: [tlsOpts], options });
            return Promise.resolve();
          },
          bind: (dn, password) => {
            calls.push({ clientId, method: 'bind', args: [dn, password], options });
            return Promise.resolve();
          },
          search: () =>
            Promise.resolve({
              searchEntries: [
                {
                  dn: 'uid=bob,ou=users,dc=example,dc=org',
                  entryUUID: 'uuid-bob',
                  uid: 'bob',
                  jpegPhoto: svgAvatar,
                },
              ],
              searchReferences: [],
            }),
          unbind: () => Promise.resolve(),
        };
      },
    });

    const users = await startTlsService.listDirectoryUsers({
      preset: 'openldap',
      serverUrl: 'ldap://ldap.example.org:389',
      security: 'starttls',
      bindDn: 'cn=readonly,dc=example,dc=org',
      bindPassword: 'secret',
      baseDn: 'dc=example,dc=org',
      userFilter: LDAP_PRESETS.openldap.userFilter,
      groupFilter: LDAP_PRESETS.openldap.groupFilter,
      attributes: LDAP_PRESETS.openldap.attributes,
    });

    expect(calls[0]?.method).toBe('startTLS');
    expect(calls[1]?.method).toBe('bind');
    expect(users[0]?.avatar).toBeNull();

    // Oversized avatar must also be rejected.
    const oversizedService = new LdapClientService({
      clientFactory: (): LdapClientLike => ({
        startTLS: () => Promise.resolve(),
        bind: () => Promise.resolve(),
        search: () =>
          Promise.resolve({
            searchEntries: [
              {
                dn: 'uid=big,ou=users,dc=example,dc=org',
                entryUUID: 'uuid-big',
                uid: 'big',
                jpegPhoto: Buffer.concat([validPng, Buffer.alloc(AVATAR_MAXIMUM_BYTES)]),
              },
            ],
            searchReferences: [],
          }),
        unbind: () => Promise.resolve(),
      }),
    });
    const bigUsers = await oversizedService.listDirectoryUsers({
      preset: 'openldap',
      serverUrl: 'ldaps://ldap.example.org:636',
      security: 'ldaps',
      bindDn: 'cn=readonly,dc=example,dc=org',
      bindPassword: 'secret',
      baseDn: 'dc=example,dc=org',
      userFilter: LDAP_PRESETS.openldap.userFilter,
      groupFilter: LDAP_PRESETS.openldap.groupFilter,
      attributes: LDAP_PRESETS.openldap.attributes,
    });
    expect(bigUsers[0]?.avatar).toBeNull();
  });

  it('throws UpstreamError on failed directory search so sync never treats errors as zero users', async () => {
    const service = new LdapClientService({
      clientFactory: (): LdapClientLike => ({
        startTLS: () => Promise.resolve(),
        bind: () => Promise.resolve(),
        search: () => Promise.reject(new Error('connection reset')),
        unbind: () => Promise.resolve(),
      }),
    });

    await expect(service.listDirectoryUsers(BASE_AD_CONFIG)).rejects.toThrow(UpstreamError);
  });

  it('detects disabled, expired, and locked accounts across AD, OpenLDAP, FreeIPA, and Authentik', () => {
    const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);
    const pastFiletime = String((BigInt(nowMs - 86_400_000) + 11_644_473_600_000n) * 10_000n);
    const futureFiletime = String((BigInt(nowMs + 86_400_000) + 11_644_473_600_000n) * 10_000n);

    expect(
      parseDirectoryAccountStatus({ dn: 'CN=a', userAccountControl: '514' }, 'ad', nowMs)
        .isDisabled,
    ).toBe(true);
    expect(
      parseDirectoryAccountStatus({ dn: 'CN=a', userAccountControl: '528' }, 'ad', nowMs)
        .isTemporarilyLocked,
    ).toBe(true);
    expect(
      parseDirectoryAccountStatus({ dn: 'CN=a', lockoutTime: '133400000000000000' }, 'ad', nowMs)
        .isTemporarilyLocked,
    ).toBe(true);
    expect(
      parseDirectoryAccountStatus({ dn: 'CN=a', accountExpires: pastFiletime }, 'ad', nowMs)
        .isDisabled,
    ).toBe(true);
    expect(
      parseDirectoryAccountStatus({ dn: 'CN=a', accountExpires: futureFiletime }, 'ad', nowMs)
        .isDisabled,
    ).toBe(false);
    expect(
      parseDirectoryAccountStatus(
        { dn: 'CN=a', accountExpires: '9223372036854775807' },
        'ad',
        nowMs,
      ).isDisabled,
    ).toBe(false);
    expect(
      parseDirectoryAccountStatus(
        { dn: 'uid=a', pwdAccountLockedTime: '000001010000Z' },
        'openldap',
      ).isDisabled,
    ).toBe(true);
    expect(
      parseDirectoryAccountStatus({ dn: 'uid=a', nsAccountLock: 'TRUE' }, 'freeipa').isDisabled,
    ).toBe(true);
    expect(
      parseDirectoryAccountStatus({ dn: 'cn=a', 'ak-active': 'false' }, 'authentik').isDisabled,
    ).toBe(true);
  });

  it('scrubs bindPassword from testBind errors and returns preview OUs/users/groups', async () => {
    const failingService = new LdapClientService({
      clientFactory: (): LdapClientLike => ({
        startTLS: () => Promise.resolve(),
        bind: () => Promise.reject(new Error(`Rejected password ${BASE_AD_CONFIG.bindPassword}`)),
        search: () => Promise.resolve({ searchEntries: [], searchReferences: [] }),
        unbind: () => Promise.resolve(),
      }),
    });

    const failTest = await failingService.testBind(BASE_AD_CONFIG);
    expect(failTest.ok).toBe(false);
    expect(failTest.error).not.toContain(BASE_AD_CONFIG.bindPassword);

    const previewService = new LdapClientService({
      clientFactory: (): LdapClientLike => ({
        startTLS: () => Promise.resolve(),
        bind: () => Promise.resolve(),
        search: (baseDn, options?: SearchOptions) => {
          const filter = `${String(options?.filter ?? '')}:${baseDn}`;
          if (filter.includes('organizationalUnit')) {
            return Promise.resolve({
              searchEntries: [{ dn: 'OU=Family,DC=example,DC=internal', ou: 'Family' }],
              searchReferences: [],
            });
          }
          if (filter.includes('objectClass=group')) {
            return Promise.resolve({
              searchEntries: [
                {
                  dn: 'CN=Home,OU=Groups,DC=example,DC=internal',
                  cn: 'Home',
                  member: ['CN=Alice,DC=example,DC=internal', 'CN=Bob,DC=example,DC=internal'],
                },
              ],
              searchReferences: [],
            });
          }
          return Promise.resolve({
            searchEntries: [
              {
                dn: 'CN=Alice,OU=Family,DC=example,DC=internal',
                objectGUID: parseAdObjectGuid('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'),
                sAMAccountName: 'alice',
                mail: 'alice@example.org',
                displayName: 'Alice',
                memberOf: ['CN=Home,OU=Groups,DC=example,DC=internal'],
              },
            ],
            searchReferences: [],
          });
        },
        unbind: () => Promise.resolve(),
      }),
    });

    const preview = await previewService.previewDirectory(BASE_AD_CONFIG, 25);
    expect(preview.ous).toEqual([
      { dn: 'OU=Family,DC=example,DC=internal', name: 'Family', userCount: null },
    ]);
    expect(preview.users[0]?.username).toBe('alice');
    expect(preview.detectedGroups[0]).toEqual({ name: 'Home', memberCount: 2, lastSeenAt: null });
    expect(preview.truncated).toBe(false);
  });

  it('blocks unknown usernames after 5 attempts and bounds tracked map size', () => {
    let nowMs = 10_000;
    const limiter = new UnknownUsernameLimiter({
      limit: 5,
      windowSeconds: 900,
      maxEntries: 3,
      now: () => nowMs,
    });

    for (let index = 0; index < 4; index += 1) {
      expect(limiter.recordFailure('Ghost').blocked).toBe(false);
    }

    const fifth = limiter.recordFailure('ghost');
    expect(fifth.blocked).toBe(true);
    expect(fifth.count).toBe(5);
    expect(limiter.isBlocked('GHOST')).toBe(true);

    limiter.recordFailure('u2');
    limiter.recordFailure('u3');
    limiter.recordFailure('u4');
    expect(limiter.size).toBe(3);
    expect(limiter.isBlocked('ghost')).toBe(false);

    nowMs += 901_000;
    expect(limiter.isBlocked('u4')).toBe(false);
  });

  it('looks up a single AD user by escaped binary objectGUID without scanning the directory', async () => {
    const uuid = '00112233-4455-6677-8899-aabbccddeeff';
    const rawGuid = parseAdObjectGuid(uuid);
    const seenOptions: (SearchOptions | undefined)[] = [];
    const seenBaseDns: string[] = [];

    const service = new LdapClientService({
      clientFactory: (): LdapClientLike => ({
        startTLS: () => Promise.resolve(),
        bind: () => Promise.resolve(),
        search: (baseDn, options?: SearchOptions): Promise<SearchResult> => {
          seenBaseDns.push(baseDn);
          seenOptions.push(options);
          if (String(options?.filter ?? '').includes(AD_NESTED_GROUP_OID)) {
            return Promise.resolve({
              searchEntries: [{ dn: 'CN=Family,OU=Groups,DC=example,DC=internal', cn: 'Family' }],
              searchReferences: [],
            });
          }
          return Promise.resolve({
            searchEntries: [
              {
                dn: 'CN=Alice,OU=People,DC=example,DC=internal',
                objectGUID: rawGuid,
                sAMAccountName: 'alice',
                mail: 'alice@example.org',
                displayName: 'Alice',
                memberOf: [],
                userAccountControl: '512',
              },
            ],
            searchReferences: [],
          });
        },
        unbind: () => Promise.resolve(),
      }),
    });

    const user = await service.lookupDirectoryUserByExternalId(BASE_AD_CONFIG, uuid);
    expect(user?.externalId).toBe(uuid);
    expect(user?.username).toBe('alice');
    expect(user?.groups).toEqual(['Family']);
    expect(seenBaseDns[0]).toBe(BASE_AD_CONFIG.baseDn);
    expect(seenOptions[0]?.sizeLimit).toBe(2);
    expect(String(seenOptions[0]?.filter ?? '')).toContain(escapeLdapBinaryFilter(rawGuid));

    const failing = new LdapClientService({
      clientFactory: (): LdapClientLike => ({
        startTLS: () => Promise.resolve(),
        bind: () => Promise.reject(new Error(`boom ${BASE_AD_CONFIG.bindPassword}`)),
        search: () => Promise.resolve({ searchEntries: [], searchReferences: [] }),
        unbind: () => Promise.resolve(),
      }),
    });

    await expect(failing.lookupDirectoryUserByExternalId(BASE_AD_CONFIG, uuid)).rejects.toThrow(
      UpstreamError,
    );
  });
});
