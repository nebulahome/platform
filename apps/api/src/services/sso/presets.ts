/**
 * Verified LDAP directory presets for the six supported server families.
 *
 * Attribute names, object classes, default ports, binary identifier flags, and nested-group
 * matching rules reflect each directory's official LDAP schema documentation.
 */
import type { LdapAttributeMapping, LdapPresetId, LdapSecurityMode } from '@nebulahome/contracts';

/** Matching-rule OID used by Active Directory for transitive nested group membership queries. */
export const AD_NESTED_GROUP_OID = '1.2.840.113556.1.4.1941';

/** Default attribute, filter, transport, and capability bundle for one LDAP server type. */
export type LdapPreset = {
  /** Stable preset identifier matching `@nebulahome/contracts`. */
  readonly id: LdapPresetId;

  /** Human-readable directory name shown in diagnostics and wizard copy. */
  readonly displayName: string;

  /** Default encrypted transport mode (`ldaps` or `starttls`). */
  readonly defaultSecurity: LdapSecurityMode;

  /** Default TCP port for LDAPS (`ldaps://`). */
  readonly ldapsPort: number;

  /** Default TCP port for LDAP with mandatory StartTLS (`ldap://`). */
  readonly startTlsPort: number;

  /** Default RFC 4515 filter matching user entries. */
  readonly userFilter: string;

  /** Default RFC 4515 filter matching group entries. */
  readonly groupFilter: string;

  /** Attribute on group entries listing member DNs. */
  readonly memberAttribute: string;

  /** Whether transitive nested group lookup is enabled by default. */
  readonly nestedGroups: boolean;

  /** Optional LDAP matching-rule OID for transitive group lookups. */
  readonly nestedGroupOid: string | null;

  /** Whether `attributes.externalId` stores raw binary bytes (such as AD `objectGUID`). */
  readonly binaryExternalId: boolean;

  /** Default mapping from LDAP entry attributes to NebulaHome identity fields. */
  readonly attributes: LdapAttributeMapping;

  /** Directory-specific account status attributes requested during user searches. */
  readonly statusAttributes: readonly string[];
};

/** Verified presets keyed by {@link LdapPresetId}. */
export const LDAP_PRESETS: Readonly<Record<LdapPresetId, LdapPreset>> = {
  ad: {
    id: 'ad',
    displayName: 'Active Directory',
    defaultSecurity: 'ldaps',
    ldapsPort: 636,
    startTlsPort: 389,
    userFilter: '(&(objectClass=user)(objectCategory=person))',
    groupFilter: '(objectClass=group)',
    memberAttribute: 'member',
    nestedGroups: true,
    nestedGroupOid: AD_NESTED_GROUP_OID,
    binaryExternalId: true,
    attributes: {
      externalId: 'objectGUID',
      username: 'sAMAccountName',
      email: 'mail',
      displayName: 'displayName',
      groups: 'memberOf',
      avatar: 'thumbnailPhoto',
    },
    statusAttributes: ['userAccountControl', 'lockoutTime', 'accountExpires'],
  },
  openldap: {
    id: 'openldap',
    displayName: 'OpenLDAP',
    defaultSecurity: 'starttls',
    ldapsPort: 636,
    startTlsPort: 389,
    userFilter: '(objectClass=inetOrgPerson)',
    groupFilter: '(objectClass=groupOfNames)',
    memberAttribute: 'member',
    nestedGroups: false,
    nestedGroupOid: null,
    binaryExternalId: false,
    attributes: {
      externalId: 'entryUUID',
      username: 'uid',
      email: 'mail',
      displayName: 'cn',
      groups: 'memberOf',
      avatar: 'jpegPhoto',
    },
    statusAttributes: ['pwdAccountLockedTime'],
  },
  freeipa: {
    id: 'freeipa',
    displayName: 'FreeIPA',
    defaultSecurity: 'ldaps',
    ldapsPort: 636,
    startTlsPort: 389,
    userFilter: '(&(objectClass=inetOrgPerson)(objectClass=ipaObject))',
    groupFilter: '(objectClass=ipausergroup)',
    memberAttribute: 'member',
    nestedGroups: false,
    nestedGroupOid: null,
    binaryExternalId: false,
    attributes: {
      externalId: 'ipaUniqueID',
      username: 'uid',
      email: 'mail',
      displayName: 'displayName',
      groups: 'memberOf',
      avatar: 'jpegPhoto',
    },
    statusAttributes: ['nsAccountLock'],
  },
  lldap: {
    id: 'lldap',
    displayName: 'LLDAP',
    defaultSecurity: 'ldaps',
    ldapsPort: 6360,
    startTlsPort: 3890,
    userFilter: '(objectClass=person)',
    groupFilter: '(objectClass=groupOfUniqueNames)',
    memberAttribute: 'uniqueMember',
    nestedGroups: false,
    nestedGroupOid: null,
    binaryExternalId: false,
    attributes: {
      externalId: 'entryUUID',
      username: 'uid',
      email: 'mail',
      displayName: 'cn',
      groups: 'memberOf',
      avatar: 'jpegPhoto',
    },
    statusAttributes: [],
  },
  authentik: {
    id: 'authentik',
    displayName: 'Authentik LDAP',
    defaultSecurity: 'ldaps',
    ldapsPort: 636,
    startTlsPort: 389,
    userFilter: '(objectClass=user)',
    groupFilter: '(objectClass=group)',
    memberAttribute: 'member',
    nestedGroups: false,
    nestedGroupOid: null,
    binaryExternalId: false,
    attributes: {
      externalId: 'uid',
      username: 'cn',
      email: 'mail',
      displayName: 'name',
      groups: 'memberOf',
      avatar: null,
    },
    statusAttributes: ['ak-active'],
  },
  kanidm: {
    id: 'kanidm',
    displayName: 'Kanidm',
    defaultSecurity: 'ldaps',
    ldapsPort: 636,
    startTlsPort: 389,
    userFilter: '(objectClass=person)',
    groupFilter: '(objectClass=group)',
    memberAttribute: 'member',
    nestedGroups: false,
    nestedGroupOid: null,
    binaryExternalId: false,
    attributes: {
      externalId: 'uuid',
      username: 'name',
      email: 'mail',
      displayName: 'displayname',
      groups: 'memberof',
      avatar: null,
    },
    statusAttributes: [],
  },
};
