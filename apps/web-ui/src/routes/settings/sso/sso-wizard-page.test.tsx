/**
 * Component tests for the 4-step SSO Setup & Switch Provider Wizard (`sso-wizard-page.tsx`).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SsoOverviewResponse, SsoProviderOverview } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  activateSso,
  fetchSsoOverview,
  previewSsoLdap,
  switchSsoProvider,
  testSsoConnection,
} from '@/settings/api';

import { SsoWizardPage } from './wizard/sso-wizard-page';
import type * as StepVerifyModule from './wizard/step-verify';

// The OIDC test sign-in opens the provider in a window; here it has just passed, refresh token
// included, so the wizard lets the owner go on. The LDAP directory step stays the real one.
vi.mock('@/routes/settings/sso/wizard/step-verify', async (importOriginal) => {
  const real = await importOriginal<typeof StepVerifyModule>();
  const { createElement, useEffect } = await import('react');

  return {
    /**
     * Draws the real step and reports a passed OIDC test once.
     *
     * @param props - The step's props.
     * @returns The step.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention -- a component's export
    StepVerify: (props: Parameters<typeof real.StepVerify>[0]) => {
      const { state, onChange } = props;

      useEffect(() => {
        if (state.kind === 'oidc' && state.oidcTestResult === null) {
          onChange({
            oidcTestResult: {
              status: 'passed',
              sub: 'sub-1',
              email: null,
              emailVerified: null,
              groups: [],
              hasRefreshToken: true,
              signingAlg: 'RS256',
              kid: null,
              latencyMs: 10,
              error: null,
            },
          });
        }
      }, [state, onChange]);

      return createElement(real.StepVerify, props);
    },
  };
});

vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  activateSso: vi.fn(),
  switchSsoProvider: vi.fn(),
  fetchSsoOverview: vi.fn(),
  testSsoConnection: vi.fn(),
  previewSsoLdap: vi.fn(),
  previewSsoMatches: vi.fn(),
}));

const MOCK_ACTIVE_PROVIDER: SsoProviderOverview = {
  id: '00000000-0000-4000-8000-000000000101',
  kind: 'oidc',
  realm: 'https://old.casa.lan',
  label: 'Old SSO',
  isEnabled: true,
  publicUrl: 'https://nebula.casa.lan',
  defaultAccessPolicy: 'blocked',
  allowLocalCredentials: false,
  config: {
    kind: 'oidc',
    issuer: 'https://old.casa.lan',
    clientId: 'nebula-old',
    clientSecret: { $sealed: true },
    scopes: ['openid', 'profile', 'email', 'offline_access'],
    groupsClaim: 'groups',
    usernameClaim: 'preferred_username',
    emailClaim: 'email',
    displayNameClaim: 'name',
    customCaPem: null,
    customCaInfo: null,
    allowInsecureHttp: false,
    isGoogleProvider: false,
    pkceMethod: 'S256',
  },
  health: {
    status: 'up',
    isReachable: true,
    unreachableSince: null,
    uptimePercent24h: 100,
    lastLatencyMs: 25,
    lastError: null,
    buckets: [],
  },
  unreachableSince: null,
  counts: { linked: 1, pending: 0, conflicts: 0, declined: 0, relink: 0 },
  lastSyncAt: null,
  lastSyncResult: null,
  updatedAt: new Date('2026-12-20T12:00:00Z'),
};

const MOCK_OVERVIEW: SsoOverviewResponse = {
  provider: MOCK_ACTIVE_PROVIDER,
  counts: { linked: 1, pending: 0, conflicts: 0, declined: 0, relink: 0 },
};

/**
 * Renders the wizard at a given query string.
 *
 * @param search - Router query string (for example `?kind=ldap` or `?mode=switch`).
 */
function renderWizard(search = '?kind=oidc'): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  useSession.setState({
    status: 'signed-in',
    refreshUser: vi.fn().mockResolvedValue(undefined),
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'owner',
      displayName: 'Owner',
      role: 'owner',
      permissions: [],
      avatarUrl: null,
      locale: 'en',
      houseLocale: 'en',
      timezone: 'UTC',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
      reauthValidUntil: new Date(Date.now() + 300_000),
    },
  });
  vi.mocked(fetchSsoOverview).mockResolvedValue(MOCK_OVERVIEW);

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/settings/people/sso/setup${search}`]}>
        <SsoWizardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SsoWizardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('walks through OIDC setup with Google auto-approval and hides Change protocol', async () => {
    vi.mocked(activateSso).mockResolvedValue(MOCK_ACTIVE_PROVIDER);
    renderWizard('?kind=oidc');

    expect(screen.queryByRole('button', { name: 'Change protocol' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Google' }));
    expect(screen.getByText('Offline handled automatically')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to connect' }));

    fireEvent.change(screen.getByLabelText('Issuer URL'), {
      target: { value: 'https://accounts.google.com' },
    });
    fireEvent.change(screen.getByLabelText('Client ID'), {
      target: { value: 'google-client-id' },
    });
    fireEvent.change(screen.getByLabelText('Name on the sign-in button'), {
      target: { value: 'Google' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Test sign-in' }));

    // Step 3 (Test sign-in) -> Step 4 (Access)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('You approve every first-time sign-in')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Turn on SSO' }));
    await waitFor(() => {
      expect(activateSso).toHaveBeenCalledTimes(1);
    });

    const submitted = vi.mocked(activateSso).mock.calls[0]?.[0];

    expect(submitted?.label).toBe('Google');
    expect(submitted?.defaultAccessPolicy).toBe('approve');
    expect(submitted?.config.kind).toBe('oidc');
    if (submitted?.config.kind === 'oidc') {
      expect(submitted.config.issuer).toBe('https://accounts.google.com');
      expect(submitted.config.clientId).toBe('google-client-id');
      expect(submitted.config.isGoogleProvider).toBe(true);
    }
  });

  it('keeps the current provider live in switch mode and calls switchSsoProvider', async () => {
    vi.mocked(switchSsoProvider).mockResolvedValue(MOCK_ACTIVE_PROVIDER);
    vi.mocked(testSsoConnection).mockResolvedValue({
      ok: true,
      kind: 'oidc',
      latencyMs: 55,
      discovery: null,
      error: null,
    });
    renderWizard('?mode=switch');

    expect(
      await screen.findByText(
        /Old SSO stays live and serving users until you click Activate & switch/i,
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Continue to connect' }));
    fireEvent.change(screen.getByLabelText('Issuer URL'), {
      target: { value: 'https://new.casa.lan/realms/home' },
    });
    fireEvent.change(screen.getByLabelText('Client ID'), {
      target: { value: 'nebula-new' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Test sign-in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('switch', { name: 'Restrict sign-in by group' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Activate & switch' }));

    await waitFor(() => {
      expect(switchSsoProvider).toHaveBeenCalledTimes(1);
    });

    const submitted = vi.mocked(switchSsoProvider).mock.calls[0]?.[0];

    expect(submitted?.config.kind).toBe('oidc');
    if (submitted?.config.kind === 'oidc') {
      expect(submitted.config.issuer).toBe('https://new.casa.lan/realms/home');
    }
    // The house's choice on local passwords goes along with the switch.
    expect(submitted?.allowLocalCredentials).toBe(MOCK_ACTIVE_PROVIDER.allowLocalCredentials);
  });

  it('lets the owner switch to the other protocol', async () => {
    renderWizard('?mode=switch&kind=oidc');

    fireEvent.click(await screen.findByRole('radio', { name: 'LDAP / Active Directory' }));

    fireEvent.click(screen.getByRole('button', { name: 'Continue to connect' }));
    expect(screen.getByRole('button', { name: 'Choose directory' })).toBeTruthy();
  });

  it('supports LDAP preset selection, directory preview, and hides Change protocol', async () => {
    vi.mocked(previewSsoLdap).mockResolvedValue({
      ous: [{ dn: 'OU=Casa,DC=casa,DC=lan', name: 'OU=Casa', userCount: 4 }],
      users: [
        {
          dn: 'CN=Anna,OU=Casa,DC=casa,DC=lan',
          externalId: 'guid-1',
          username: 'anna',
          email: 'anna@casa.lan',
          displayName: 'Anna Rossi',
          groups: ['family'],
          isDisabled: false,
        },
      ],
      detectedGroups: [{ name: 'family', memberCount: 4, lastSeenAt: null }],
      totalUsersEstimate: 4,
      truncated: false,
    });

    renderWizard('?kind=ldap');

    expect(screen.queryByRole('button', { name: 'Change protocol' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'OpenLDAP' }));
    expect(screen.getByText('uid')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to connect' }));

    fireEvent.change(screen.getByLabelText('Server URL'), {
      target: { value: 'ldaps://ldap.casa.lan:636' },
    });
    fireEvent.change(screen.getByLabelText('Service account DN'), {
      target: { value: 'cn=svc,dc=casa,dc=lan' },
    });
    fireEvent.change(screen.getByLabelText('Base DN'), {
      target: { value: 'dc=casa,dc=lan' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Choose directory' }));

    fireEvent.click(screen.getByRole('button', { name: 'Preview directory' }));
    expect(await screen.findByText('Anna Rossi')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('family')).toBeTruthy();

    const blockedRadio = screen.getByRole('radio', { name: 'Blocked' });

    fireEvent.click(blockedRadio);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Turn on LDAP' }).disabled).toBe(
      true,
    );
  });
});
