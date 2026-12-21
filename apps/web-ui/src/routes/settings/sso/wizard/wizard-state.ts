/**
 * Shared state shape and pure config builders for the 4-step SSO Setup & Switch Wizard.
 */
import type {
  LdapAttributeMapping,
  LdapPresetId,
  LdapSecurityMode,
  SsoAccessPolicy,
  SsoDefaultAccessPolicy,
  SsoKnownGroup,
  SsoLdapPreviewResponse,
  SsoMatchPreviewResponse,
  SsoProviderConfigInput,
  SsoProviderKind,
  SsoTestConnectionResponse,
  SsoTestSignInResult,
} from '@nebulahome/contracts';

import type { AccessMatrixGroup } from '@/routes/settings/sso/sso-access-matrix';
import {
  DEFAULT_OIDC_SCOPES,
  defaultPublicUrl,
  getLdapPreset,
  GOOGLE_OIDC_SCOPES,
  parseScopes,
  type OidcGuideId,
} from '@/routes/settings/sso/sso-helpers';

/** Complete mutable state of the 4-step SSO setup/switch wizard. */
export type WizardState = {
  readonly kind: SsoProviderKind;
  readonly step: number;
  readonly oidcGuide: OidcGuideId | null;
  readonly guideChecks: Readonly<Record<string, boolean>>;
  readonly publicUrl: string;
  readonly label: string;
  readonly customCaPem: string | null;

  // OIDC settings
  readonly issuer: string;
  readonly allowInsecureHttp: boolean;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly scopes: string;
  readonly groupsClaim: string;

  // LDAP settings
  readonly ldapPreset: LdapPresetId;
  readonly serverUrl: string;
  readonly security: LdapSecurityMode;
  readonly bindDn: string;
  readonly bindPassword: string;
  readonly baseDn: string;
  readonly userSearchBase: string;
  readonly nestedGroups: boolean;
  readonly ldapHint: string;
  readonly ldapAttributes: LdapAttributeMapping;

  // Verification results
  readonly connectionTest: SsoTestConnectionResponse | null;
  readonly oidcTestResult: SsoTestSignInResult | null;
  readonly ldapPreview: SsoLdapPreviewResponse | null;
  readonly matchPreview: SsoMatchPreviewResponse | null;

  // Access matrix
  readonly defaultAccessPolicy: SsoDefaultAccessPolicy;
  readonly groups: readonly AccessMatrixGroup[];
};

/**
 * Creates a clean initial wizard state for the chosen protocol.
 *
 * @param kind - Initial protocol (`oidc` or `ldap`).
 * @returns Initial wizard state.
 */
export function createInitialWizardState(kind: SsoProviderKind): WizardState {
  const ad = getLdapPreset('ad');

  return {
    kind,
    step: 0,
    oidcGuide: null,
    guideChecks: {},
    publicUrl: defaultPublicUrl(),
    label: kind === 'oidc' ? '' : '',
    customCaPem: null,
    issuer: '',
    allowInsecureHttp: false,
    clientId: '',
    clientSecret: '',
    scopes: DEFAULT_OIDC_SCOPES,
    groupsClaim: 'groups',
    ldapPreset: 'ad',
    serverUrl: 'ldaps://',
    security: 'ldaps',
    bindDn: '',
    bindPassword: '',
    baseDn: '',
    userSearchBase: '',
    nestedGroups: ad.nestedGroups,
    ldapHint: '',
    ldapAttributes: { ...ad.attributes },
    connectionTest: null,
    oidcTestResult: null,
    ldapPreview: null,
    matchPreview: null,
    defaultAccessPolicy: 'blocked',
    groups: [],
  };
}

/**
 * Builds the API {@link SsoProviderConfigInput} from the current wizard draft.
 *
 * @param state - Active wizard state.
 * @returns Protocol configuration input payload.
 */
export function toWizardConfigInput(state: WizardState): SsoProviderConfigInput {
  if (state.kind === 'oidc') {
    const isGoogle = state.oidcGuide === 'google';
    const parsed = parseScopes(state.scopes);
    const defaultScopes = isGoogle
      ? parseScopes(GOOGLE_OIDC_SCOPES)
      : parseScopes(DEFAULT_OIDC_SCOPES);

    return {
      kind: 'oidc',
      issuer: state.issuer.trim(),
      clientId: state.clientId.trim(),
      ...(state.clientSecret.length > 0 ? { clientSecret: state.clientSecret } : {}),
      scopes: parsed.length > 0 ? parsed : defaultScopes,
      groupsClaim: state.groupsClaim.trim() || 'groups',
      customCaPem: state.customCaPem,
      allowInsecureHttp: state.allowInsecureHttp,
      isGoogleProvider: isGoogle,
    };
  }

  const preset = getLdapPreset(state.ldapPreset);

  return {
    kind: 'ldap',
    preset: state.ldapPreset,
    serverUrl: state.serverUrl.trim(),
    security: state.security,
    bindDn: state.bindDn.trim(),
    ...(state.bindPassword.length > 0 ? { bindPassword: state.bindPassword } : {}),
    baseDn: state.baseDn.trim(),
    userSearchBase: state.userSearchBase.trim() || null,
    userFilter: preset.userFilter,
    groupFilter: preset.groupFilter,
    nestedGroups: state.nestedGroups,
    attributes: { ...state.ldapAttributes },
    customCaPem: state.customCaPem,
    hint: state.ldapHint.trim() || null,
  };
}

/**
 * Merges newly discovered groups (from LDAP preview or OIDC test claims) into the wizard's
 * access policy list without overwriting choices the owner already made.
 *
 * @param existing - Current access rows.
 * @param discovered - Newly observed groups with optional member counts.
 * @returns Merged access rows preserving existing policies.
 */
export function mergeDiscoveredGroups(
  existing: readonly AccessMatrixGroup[],
  discovered: readonly SsoKnownGroup[],
): AccessMatrixGroup[] {
  const byLower = new Map<string, AccessMatrixGroup>(
    existing.map((group) => [group.groupName.toLowerCase(), group]),
  );

  for (const group of discovered) {
    const key = group.name.toLowerCase();
    const prior = byLower.get(key);
    const defaultPolicy: SsoAccessPolicy = 'approve';

    if (prior === undefined) {
      byLower.set(key, {
        groupName: group.name,
        policy: defaultPolicy,
        memberCount: group.memberCount,
      });
    } else if (group.memberCount > 0) {
      byLower.set(key, { ...prior, memberCount: group.memberCount });
    }
  }

  return [...byLower.values()];
}
