/**
 * Unit tests verifying all six LDAP directory presets match schema requirements.
 */
import { describe, expect, it } from 'vitest';

import { SSO_LDAP_PRESET_IDS } from '@nebulahome/contracts';

import { AD_NESTED_GROUP_OID, LDAP_PRESETS } from './presets.js';

describe('sso/presets', () => {
  it('defines all six verified directory presets with non-empty filters and attributes', () => {
    for (const presetId of SSO_LDAP_PRESET_IDS) {
      const preset = LDAP_PRESETS[presetId];

      expect(preset.id).toBe(presetId);
      expect(preset.ldapsPort).toBeGreaterThan(0);
      expect(preset.startTlsPort).toBeGreaterThan(0);
      expect(preset.userFilter.startsWith('(')).toBe(true);
      expect(preset.groupFilter.startsWith('(')).toBe(true);
      expect(preset.memberAttribute.length).toBeGreaterThan(0);
      expect(preset.attributes.externalId.length).toBeGreaterThan(0);
      expect(preset.attributes.username.length).toBeGreaterThan(0);
      expect(preset.attributes.email.length).toBeGreaterThan(0);
      expect(preset.attributes.displayName.length).toBeGreaterThan(0);
      expect(preset.attributes.groups.length).toBeGreaterThan(0);
    }
  });

  it('enables binary objectGUID and nested group OID only for Active Directory', () => {
    expect(LDAP_PRESETS.ad.binaryExternalId).toBe(true);
    expect(LDAP_PRESETS.ad.nestedGroups).toBe(true);
    expect(LDAP_PRESETS.ad.nestedGroupOid).toBe(AD_NESTED_GROUP_OID);
    expect(LDAP_PRESETS.ad.attributes.externalId).toBe('objectGUID');
    expect(LDAP_PRESETS.ad.attributes.username).toBe('sAMAccountName');

    for (const presetId of SSO_LDAP_PRESET_IDS) {
      if (presetId !== 'ad') {
        expect(LDAP_PRESETS[presetId].binaryExternalId).toBe(false);
        expect(LDAP_PRESETS[presetId].nestedGroups).toBe(false);
        expect(LDAP_PRESETS[presetId].nestedGroupOid).toBeNull();
      }
    }
  });

  it('matches documented ports and attributes for LLDAP, OpenLDAP, FreeIPA, Authentik, and Kanidm', () => {
    expect(LDAP_PRESETS.lldap.ldapsPort).toBe(6360);
    expect(LDAP_PRESETS.lldap.startTlsPort).toBe(3890);
    expect(LDAP_PRESETS.lldap.memberAttribute).toBe('uniqueMember');
    expect(LDAP_PRESETS.openldap.attributes.externalId).toBe('entryUUID');
    expect(LDAP_PRESETS.openldap.statusAttributes).toContain('pwdAccountLockedTime');
    expect(LDAP_PRESETS.freeipa.statusAttributes).toContain('nsAccountLock');
    expect(LDAP_PRESETS.authentik.attributes.avatar).toBeNull();
    expect(LDAP_PRESETS.authentik.statusAttributes).toContain('ak-active');
    expect(LDAP_PRESETS.kanidm.attributes.externalId).toBe('uuid');
    expect(LDAP_PRESETS.kanidm.attributes.avatar).toBeNull();
  });
});
