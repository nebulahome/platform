/**
 * Shared pure helpers, LDAP directory presets, and optional OIDC provider guides for the
 * owner-only Single Sign-On settings screens.
 *
 * Keeping protocol defaults and config conversion here ensures the Overview, Connection page,
 * Access page, and 4-step Setup Wizard agree on presets, URL formatting, and secret omission.
 */
import type {
  LdapAttributeMapping,
  LdapPresetId,
  SsoProviderConfig,
  SsoProviderConfigInput,
} from '@nebulahome/contracts';

import { defineMessage, type Message } from '@/i18n/messages';
import { isApiError } from '@/lib/api-error';

/** Identifier for the optional OIDC provider setup guides shown in Wizard Step 1. */
export type OidcGuideId =
  'authentik' | 'authelia' | 'keycloak' | 'zitadel' | 'kanidm' | 'pocket-id' | 'google' | 'entra';

/** One interactive step inside an optional OIDC provider guide. */
export type OidcGuideStep = {
  readonly id: string;
  readonly title: Message;
  readonly path: readonly string[];
  readonly highlight?: Message;
};

/** Metadata describing one optional OIDC provider guide. */
export type OidcGuide = {
  readonly id: OidcGuideId;
  readonly label: string;
  readonly noGroups: boolean;
  readonly steps: readonly OidcGuideStep[];
};

/** Metadata and default schema for one verified LDAP directory preset. */
export type LdapPreset = {
  readonly id: LdapPresetId;
  readonly label: string;
  readonly defaultPort: number;
  readonly userFilter: string;
  readonly groupFilter: string;
  readonly nestedGroups: boolean;
  readonly attributes: LdapAttributeMapping;
  readonly bindHint: Message;
  readonly caHint: Message;
};

/** Optional step-by-step setup guides for common OpenID Connect providers. */
export const OIDC_GUIDES: readonly OidcGuide[] = [
  {
    id: 'authentik',
    label: 'Authentik',
    noGroups: false,
    steps: [
      {
        id: 'client',
        title: defineMessage('settings.sso.guides.authentik.s1', 'Create OAuth2 / OpenID Provider'),
        path: ['Applications', 'Providers', 'Create'],
        highlight: defineMessage('settings.sso.guides.authentik.h1', 'Client type: Confidential'),
      },
      {
        id: 'redirect',
        title: defineMessage('settings.sso.guides.authentik.s2', 'Add Redirect URI'),
        path: ['Redirect URIs', 'Strict matching'],
        highlight: defineMessage(
          'settings.sso.guides.common.pasteRedirect',
          'Paste Redirect URI above',
        ),
      },
      {
        id: 'scopes',
        title: defineMessage(
          'settings.sso.guides.authentik.s3',
          'Verify scopes and groups mapping',
        ),
        path: ['Property mappings'],
      },
    ],
  },
  {
    id: 'authelia',
    label: 'Authelia',
    noGroups: false,
    steps: [
      {
        id: 'client',
        title: defineMessage('settings.sso.guides.authelia.s1', 'Declare confidential client'),
        path: ['identity_providers', 'oidc', 'clients'],
        highlight: defineMessage('settings.sso.guides.authelia.h1', 'public: false'),
      },
      {
        id: 'redirect',
        title: defineMessage('settings.sso.guides.authelia.s2', 'Add callback to redirect_uris'),
        path: ['redirect_uris'],
        highlight: defineMessage(
          'settings.sso.guides.common.pasteRedirect',
          'Paste Redirect URI above',
        ),
      },
      {
        id: 'scopes',
        title: defineMessage('settings.sso.guides.authelia.s3', 'Enable required scopes'),
        path: ['scopes'],
      },
    ],
  },
  {
    id: 'keycloak',
    label: 'Keycloak',
    noGroups: false,
    steps: [
      {
        id: 'client',
        title: defineMessage('settings.sso.guides.keycloak.s1', 'Create OpenID Connect client'),
        path: ['Clients', 'Create client'],
        highlight: defineMessage('settings.sso.guides.keycloak.h1', 'Client authentication: ON'),
      },
      {
        id: 'redirect',
        title: defineMessage('settings.sso.guides.keycloak.s2', 'Allow Nebula redirect URI'),
        path: ['Settings', 'Valid redirect URIs'],
        highlight: defineMessage(
          'settings.sso.guides.common.pasteRedirect',
          'Paste Redirect URI above',
        ),
      },
      {
        id: 'mapper',
        title: defineMessage(
          'settings.sso.guides.keycloak.s3',
          'Map groups claim and refresh token',
        ),
        path: ['Client scopes', 'Dedicated scope', 'Add mapper'],
        highlight: defineMessage('settings.sso.guides.keycloak.h3', 'Group Membership -> groups'),
      },
    ],
  },
  {
    id: 'zitadel',
    label: 'Zitadel',
    noGroups: false,
    steps: [
      {
        id: 'app',
        title: defineMessage('settings.sso.guides.zitadel.s1', 'Create Web application'),
        path: ['Projects', 'New Application', 'Web'],
        highlight: defineMessage('settings.sso.guides.zitadel.h1', 'Auth method: Code (PKCE)'),
      },
      {
        id: 'redirect',
        title: defineMessage(
          'settings.sso.guides.zitadel.s2',
          'Add Redirect URI and Refresh Token',
        ),
        path: ['Redirect URIs', 'Grant Types'],
        highlight: defineMessage('settings.sso.guides.zitadel.h2', 'Refresh Token: ON'),
      },
      {
        id: 'roles',
        title: defineMessage('settings.sso.guides.zitadel.s3', 'Include groups in token'),
        path: ['Project settings'],
        highlight: defineMessage(
          'settings.sso.guides.zitadel.h3',
          'Assert Roles on Authentication',
        ),
      },
    ],
  },
  {
    id: 'kanidm',
    label: 'Kanidm',
    noGroups: false,
    steps: [
      {
        id: 'create',
        title: defineMessage('settings.sso.guides.kanidm.s1', 'Create OAuth2 client'),
        path: ['kanidm system oauth2 create'],
      },
      {
        id: 'redirect',
        title: defineMessage('settings.sso.guides.kanidm.s2', 'Register redirect URL'),
        path: ['kanidm system oauth2 add-redirect-url'],
        highlight: defineMessage(
          'settings.sso.guides.common.pasteRedirect',
          'Paste Redirect URI above',
        ),
      },
      {
        id: 'scope',
        title: defineMessage('settings.sso.guides.kanidm.s3', 'Map Nebula groups scope'),
        path: ['kanidm system oauth2 update-scope-map'],
      },
    ],
  },
  {
    id: 'pocket-id',
    label: 'Pocket ID',
    noGroups: false,
    steps: [
      {
        id: 'client',
        title: defineMessage('settings.sso.guides.pocketId.s1', 'Add OIDC Client'),
        path: ['OIDC Clients', 'Add OIDC Client'],
        highlight: defineMessage('settings.sso.guides.pocketId.h1', 'Public Client: OFF'),
      },
      {
        id: 'redirect',
        title: defineMessage('settings.sso.guides.pocketId.s2', 'Register Callback URL'),
        path: ['Callback URLs'],
        highlight: defineMessage(
          'settings.sso.guides.common.pasteRedirect',
          'Paste Redirect URI above',
        ),
      },
      {
        id: 'refresh',
        title: defineMessage('settings.sso.guides.pocketId.s3', 'Refresh tokens and groups'),
        path: ['Built in'],
        highlight: defineMessage('settings.sso.guides.pocketId.h3', 'Enabled automatically'),
      },
    ],
  },
  {
    id: 'google',
    label: 'Google',
    noGroups: true,
    steps: [
      {
        id: 'client',
        title: defineMessage('settings.sso.guides.google.s1', 'Create OAuth client ID'),
        path: ['Cloud Console', 'APIs & Services', 'Credentials'],
        highlight: defineMessage('settings.sso.guides.google.h1', 'Type: Web application'),
      },
      {
        id: 'redirect',
        title: defineMessage('settings.sso.guides.google.s2', 'Add Authorized redirect URI'),
        path: ['Authorized redirect URIs'],
        highlight: defineMessage(
          'settings.sso.guides.common.pasteRedirect',
          'Paste Redirect URI above',
        ),
      },
      {
        id: 'offline',
        title: defineMessage('settings.sso.guides.google.s3', 'Offline refresh token'),
        path: ['Handled by Nebula'],
        highlight: defineMessage(
          'settings.sso.guides.google.h3',
          'Sends access_type=offline and prompt=consent',
        ),
      },
    ],
  },
  {
    id: 'entra',
    label: 'Entra ID',
    noGroups: false,
    steps: [
      {
        id: 'app',
        title: defineMessage(
          'settings.sso.guides.entra.s1',
          'Register app and create client secret',
        ),
        path: ['App registrations', 'New', 'Certificates & secrets'],
        highlight: defineMessage('settings.sso.guides.entra.h1', 'New client secret'),
      },
      {
        id: 'redirect',
        title: defineMessage('settings.sso.guides.entra.s2', 'Configure Web Redirect URI'),
        path: ['Authentication', 'Add platform', 'Web'],
        highlight: defineMessage(
          'settings.sso.guides.common.pasteRedirect',
          'Paste Redirect URI above',
        ),
      },
      {
        id: 'claims',
        title: defineMessage('settings.sso.guides.entra.s3', 'Add Graph scopes and groups claim'),
        path: ['API permissions', 'Token configuration'],
        highlight: defineMessage('settings.sso.guides.entra.h3', 'offline_access + Groups claim'),
      },
    ],
  },
];

/** Active Directory preset exported separately so {@link getLdapPreset} has a guaranteed fallback. */
const DEFAULT_LDAP_PRESET: LdapPreset = {
  id: 'ad',
  label: 'Active Directory',
  defaultPort: 636,
  userFilter:
    '(&(objectCategory=person)(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2)))',
  groupFilter: '(objectClass=group)',
  nestedGroups: true,
  attributes: {
    externalId: 'objectGUID',
    username: 'sAMAccountName',
    email: 'mail',
    displayName: 'displayName',
    groups: 'memberOf',
    avatar: 'thumbnailPhoto',
  },
  bindHint: defineMessage(
    'settings.sso.presets.ad.bindHint',
    'Standard domain user with read-only permissions',
  ),
  caHint: defineMessage(
    'settings.sso.presets.ad.caHint',
    'AD CS Root CA exported as Base-64 X.509 (.pem)',
  ),
};

/** Verified LDAP directory presets matching server-side `API/services/sso/presets.ts`. */
export const LDAP_PRESETS: readonly LdapPreset[] = [
  DEFAULT_LDAP_PRESET,
  {
    id: 'openldap',
    label: 'OpenLDAP',
    defaultPort: 636,
    userFilter: '(objectClass=inetOrgPerson)',
    groupFilter: '(objectClass=groupOfNames)',
    nestedGroups: false,
    attributes: {
      externalId: 'entryUUID',
      username: 'uid',
      email: 'mail',
      displayName: 'cn',
      groups: 'memberOf',
      avatar: 'jpegPhoto',
    },
    bindHint: defineMessage(
      'settings.sso.presets.openldap.bindHint',
      'Read-only bind DN (for example cn=nebula,ou=services)',
    ),
    caHint: defineMessage(
      'settings.sso.presets.openldap.caHint',
      'CA certificate that signed slapd TLS (.pem)',
    ),
  },
  {
    id: 'freeipa',
    label: 'FreeIPA',
    defaultPort: 636,
    userFilter: '(objectClass=person)',
    groupFilter: '(objectClass=groupOfNames)',
    nestedGroups: false,
    attributes: {
      externalId: 'ipaUniqueID',
      username: 'uid',
      email: 'mail',
      displayName: 'displayName',
      groups: 'memberOf',
      avatar: 'jpegPhoto',
    },
    bindHint: defineMessage(
      'settings.sso.presets.freeipa.bindHint',
      'System account under cn=sysaccounts,cn=etc',
    ),
    caHint: defineMessage(
      'settings.sso.presets.freeipa.caHint',
      'IPA CA exported from /ipa/config/ca.crt',
    ),
  },
  {
    id: 'lldap',
    label: 'LLDAP',
    defaultPort: 6360,
    userFilter: '(objectClass=person)',
    groupFilter: '(objectClass=groupOfUniqueNames)',
    nestedGroups: false,
    attributes: {
      externalId: 'uuid',
      username: 'uid',
      email: 'mail',
      displayName: 'displayName',
      groups: 'memberOf',
      avatar: 'jpegPhoto',
    },
    bindHint: defineMessage(
      'settings.sso.presets.lldap.bindHint',
      'User in the lldap_strict_readonly group',
    ),
    caHint: defineMessage(
      'settings.sso.presets.lldap.caHint',
      'Private CA certificate if ldaps_options uses a self-signed cert',
    ),
  },
  {
    id: 'authentik',
    label: 'Authentik LDAP',
    defaultPort: 6636,
    userFilter: '(objectClass=user)',
    groupFilter: '(objectClass=group)',
    nestedGroups: false,
    attributes: {
      externalId: 'uid',
      username: 'uid',
      email: 'mail',
      displayName: 'name',
      groups: 'memberOf',
      avatar: null,
    },
    bindHint: defineMessage(
      'settings.sso.presets.authentik.bindHint',
      'Service account with Search permission on the LDAP Outpost',
    ),
    caHint: defineMessage(
      'settings.sso.presets.authentik.caHint',
      'Authentik Outpost CA certificate (.pem)',
    ),
  },
  {
    id: 'kanidm',
    label: 'Kanidm',
    defaultPort: 636,
    userFilter: '(objectClass=person)',
    groupFilter: '(objectClass=group)',
    nestedGroups: false,
    attributes: {
      externalId: 'spn',
      username: 'name',
      email: 'mail',
      displayName: 'displayName',
      groups: 'memberOf',
      avatar: null,
    },
    bindHint: defineMessage(
      'settings.sso.presets.kanidm.bindHint',
      'Read-only Kanidm service account allowed to bind over LDAP',
    ),
    caHint: defineMessage(
      'settings.sso.presets.kanidm.caHint',
      'Kanidm TLS CA certificate if self-signed',
    ),
  },
];

/** Default OIDC scopes requested during initial setup. */
export const DEFAULT_OIDC_SCOPES = 'openid profile email offline_access groups';

/** Default OIDC scopes requested for Google OIDC (offline token handled via query params). */
export const GOOGLE_OIDC_SCOPES = 'openid profile email';

/**
 * Looks up an LDAP preset by id, falling back to Active Directory.
 *
 * @param id - Preset identifier.
 * @returns Matching preset metadata.
 */
export function getLdapPreset(id: LdapPresetId): LdapPreset {
  return LDAP_PRESETS.find((preset) => preset.id === id) ?? DEFAULT_LDAP_PRESET;
}

/**
 * Converts a masked API provider configuration into a write payload, omitting secrets so the
 * server preserves the sealed credential unless the owner explicitly enters a replacement.
 *
 * @param config - Masked configuration returned by the API.
 * @returns Write payload matching {@link SsoProviderConfigInput}.
 */
export function toProviderConfigInput(config: SsoProviderConfig): SsoProviderConfigInput {
  if (config.kind === 'oidc') {
    return {
      kind: 'oidc',
      issuer: config.issuer,
      clientId: config.clientId,
      scopes: [...config.scopes],
      groupsClaim: config.groupsClaim,
      usernameClaim: config.usernameClaim,
      emailClaim: config.emailClaim,
      displayNameClaim: config.displayNameClaim,
      customCaPem: config.customCaPem,
      allowInsecureHttp: config.allowInsecureHttp,
      isGoogleProvider: config.isGoogleProvider,
    };
  }

  return {
    kind: 'ldap',
    preset: config.preset,
    serverUrl: config.serverUrl,
    security: config.security,
    bindDn: config.bindDn,
    baseDn: config.baseDn,
    userSearchBase: config.userSearchBase,
    groupSearchBase: config.groupSearchBase,
    userFilter: config.userFilter,
    groupFilter: config.groupFilter,
    nestedGroups: config.nestedGroups,
    attributes: { ...config.attributes },
    customCaPem: config.customCaPem,
    hint: config.hint,
  };
}

/**
 * Extracts a short host label from an OIDC issuer or LDAP server URL.
 *
 * @param config - Active provider configuration.
 * @returns Host and optional port, or the raw string when parsing fails.
 */
export function providerHostOf(config: SsoProviderConfig): string {
  const raw = config.kind === 'oidc' ? config.issuer : config.serverUrl;

  try {
    const parsed = new URL(raw);

    return parsed.host;
  } catch {
    return raw;
  }
}

/**
 * Computes the OIDC redirect URI for a canonical Nebula base URL.
 *
 * @param publicUrl - Base URL configured for Nebula.
 * @returns Full callback URI ending in `/api/v1/auth/sso/callback`.
 */
export function callbackUrlFor(publicUrl: string): string {
  const trimmed = publicUrl.trim().replace(/\/+$/u, '');

  return `${trimmed}/api/v1/auth/sso/callback`;
}

/**
 * Parses a space- or comma-separated scopes input into a deduplicated list.
 *
 * @param raw - User-entered scopes string.
 * @returns Non-empty scope tokens in order.
 */
export function parseScopes(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of raw.split(/[\s,]+/u)) {
    const token = part.trim();

    if (token.length > 0 && !seen.has(token)) {
      seen.add(token);
      result.push(token);
    }
  }

  return result;
}

/**
 * Normalizes a group name typed by the owner before adding it to access or role lists.
 *
 * @param raw - Raw group input.
 * @returns Trimmed group name.
 */
export function normalizeGroupName(raw: string): string {
  return raw.trim();
}

/**
 * Validates that a pasted or dropped string looks like an X.509 PEM certificate bundle.
 *
 * @param pem - Candidate PEM text.
 * @returns True when it contains matching BEGIN/END CERTIFICATE markers.
 */
export function hasPemCertificateBlock(pem: string): boolean {
  const trimmed = pem.trim();

  return (
    trimmed.includes('-----BEGIN CERTIFICATE-----') &&
    trimmed.includes('-----END CERTIFICATE-----') &&
    trimmed.indexOf('-----BEGIN CERTIFICATE-----') < trimmed.indexOf('-----END CERTIFICATE-----')
  );
}

/**
 * Checks whether the owner's 5-minute password-confirmation grace window is still valid.
 *
 * @param reauthValidUntil - Timestamp from `session.user.reauthValidUntil`.
 * @returns True when the grace timestamp is strictly in the future.
 */
export function isReauthGraceActive(reauthValidUntil: Date | string | null | undefined): boolean {
  if (reauthValidUntil === null || reauthValidUntil === undefined) {
    return false;
  }

  const expiresAt =
    reauthValidUntil instanceof Date ? reauthValidUntil.getTime() : Date.parse(reauthValidUntil);

  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

/**
 * Detects whether an API refusal requires prompting the owner for their password.
 *
 * @param error - Unknown thrown error from an API mutation.
 * @returns True when `details.reason === 'password_confirmation_required'`.
 */
export function isPasswordConfirmRequired(error: unknown): boolean {
  return isApiError(error) && error.details['reason'] === 'password_confirmation_required';
}

/**
 * Formats a timestamp into a concise local clock time (HH:MM).
 *
 * @param value - Date instance or ISO timestamp string.
 * @param locale - Active BCP-47 locale.
 * @returns Formatted clock time.
 */
export function formatShortTime(value: Date | string, locale: string): string {
  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value : value.toISOString();
  }

  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Formats a timestamp into a concise local date string.
 *
 * @param value - Date instance or ISO timestamp string.
 * @param locale - Active BCP-47 locale.
 * @returns Formatted date string.
 */
export function formatShortDate(value: Date | string, locale: string): string {
  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value : value.toISOString();
  }

  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Returns the browser's current origin as a sensible default public URL for Wizard Step 1.
 *
 * @returns Origin string or `https://nebula.local` when unavailable.
 */
export function defaultPublicUrl(): string {
  if (typeof globalThis.location === 'object' && globalThis.location.origin.startsWith('http')) {
    return globalThis.location.origin;
  }

  return 'https://nebula.local';
}
