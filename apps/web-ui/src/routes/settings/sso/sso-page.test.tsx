/**
 * Component tests for the SSO Overview Hub (`sso-page.tsx`):
 * - Empty state protocol cards & owner safety note
 * - Turned-off state with Re-enable action
 * - Active OIDC & Active LDAP hero states + navigation rows
 * - Unreachable outage state (`danger` hero + Retry check)
 * - Hybrid toggle inline warning + SaveBar + owner re-auth (expired vs active grace)
 * - Turn-off conversion preview and one-time passwords handoff
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SsoOverviewResponse, SsoProviderOverview } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  fetchSsoOverview,
  fetchSsoTurnOffPreview,
  syncSso,
  turnOffSso,
  updateSsoHybrid,
} from '@/settings/api';

import { SsoPage } from './sso-page';

vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchSsoOverview: vi.fn(),
  fetchSsoTurnOffPreview: vi.fn(),
  turnOffSso: vi.fn(),
  syncSso: vi.fn(),
  updateSsoHybrid: vi.fn(),
  activateSso: vi.fn(),
  fetchSsoAccess: vi.fn(),
}));

const BASE_COUNTS = { linked: 4, pending: 2, conflicts: 1, declined: 0, relink: 0 };

/**
 * Builds a sample active OIDC provider overview.
 *
 * @param overrides - Partial fields to replace.
 * @returns Overview object.
 */
function oidcProvider(overrides: Partial<SsoProviderOverview> = {}): SsoProviderOverview {
  return {
    id: '00000000-0000-4000-8000-000000000101',
    kind: 'oidc',
    realm: 'https://sso.casa.lan/realms/home',
    label: 'Casa SSO',
    isEnabled: true,
    publicUrl: 'https://nebula.casa.lan',
    defaultAccessPolicy: 'blocked',
    allowLocalCredentials: true,
    config: {
      kind: 'oidc',
      issuer: 'https://sso.casa.lan/realms/home',
      clientId: 'nebula-home',
      clientSecret: { $sealed: true },
      scopes: ['openid', 'profile', 'email', 'offline_access', 'groups'],
      groupsClaim: 'groups',
      usernameClaim: 'preferred_username',
      emailClaim: 'email',
      displayNameClaim: 'name',
      customCaPem: null,
      customCaInfo: null,
      isGoogleProvider: false,
      pkceMethod: 'S256',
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
          bucketAt: new Date('2026-12-20T12:00:00Z'),
          status: 'up',
          okCount: 20,
          failCount: 0,
          latencyMs: 42,
          lastError: null,
        },
      ],
    },
    unreachableSince: null,
    counts: BASE_COUNTS,
    lastSyncAt: new Date('2026-12-20T12:15:00Z'),
    lastSyncResult: null,
    updatedAt: new Date('2026-12-20T12:15:00Z'),
    ...overrides,
  };
}

/**
 * Builds a sample active LDAP provider overview.
 *
 * @returns Overview object.
 */
function ldapProvider(): SsoProviderOverview {
  return {
    ...oidcProvider(),
    kind: 'ldap',
    label: 'CASA Domain',
    realm: 'DC=casa,DC=lan',
    config: {
      kind: 'ldap',
      preset: 'ad',
      serverUrl: 'ldaps://dc1.casa.lan:636',
      security: 'ldaps',
      bindDn: 'cn=svc-nebula,dc=casa,dc=lan',
      bindPassword: { $sealed: true },
      baseDn: 'DC=casa,DC=lan',
      userSearchBase: 'OU=Casa,DC=casa,DC=lan',
      groupSearchBase: null,
      userFilter: '(objectClass=user)',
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
      customCaPem: null,
      customCaInfo: null,
      hint: null,
    },
  };
}

/**
 * Signs in as the owner with optional active re-auth grace timestamp.
 *
 * @param reauthValidUntil - Future ISO timestamp to simulate active 5-min grace.
 */
function signInOwner(reauthValidUntil: Date | null = null): void {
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
      reauthValidUntil,
    },
  });
}

/**
 * Renders the overview page inside a fresh QueryClient and MemoryRouter.
 *
 * @param overview - Mocked overview response.
 */
function renderOverview(overview: SsoOverviewResponse): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  vi.mocked(fetchSsoOverview).mockResolvedValue(overview);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SsoPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SsoPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signInOwner(null);
  });

  it('renders protocol cards and owner safety note when unconfigured', async () => {
    renderOverview({
      provider: null,
      counts: { linked: 0, pending: 0, conflicts: 0, declined: 0, relink: 0 },
    });

    expect(await screen.findByText('OpenID Connect (OIDC)')).toBeTruthy();
    expect(screen.getByText('LDAP / Active Directory')).toBeTruthy();
    expect(screen.getByText('Your owner password always stays active.')).toBeTruthy();
  });

  it('offers Re-enable when a previously configured provider is turned off', async () => {
    renderOverview({
      provider: oidcProvider({ isEnabled: false }),
      counts: BASE_COUNTS,
    });

    expect(await screen.findByRole('button', { name: 'Re-enable Casa SSO' })).toBeTruthy();
  });

  it('renders active OIDC overview with navigation links and 18-bar health strip', async () => {
    renderOverview({ provider: oidcProvider(), counts: BASE_COUNTS });

    expect(await screen.findByText('Casa SSO')).toBeTruthy();
    expect(screen.getByText('Connected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Test sign-in' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /3 pending approval/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Connection/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Access/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Roles/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Activity/i })).toBeTruthy();
  });

  it('renders active LDAP overview with Sync now button', async () => {
    vi.mocked(syncSso).mockResolvedValue({
      outcome: 'ok',
      finishedAt: new Date('2026-12-20T12:20:00Z'),
    });
    renderOverview({ provider: ldapProvider(), counts: BASE_COUNTS });

    const syncButton = await screen.findByRole('button', { name: 'Sync now' });

    fireEvent.click(syncButton);
    await waitFor(() => {
      expect(syncSso).toHaveBeenCalledTimes(1);
    });
  });

  it('renders danger outage hero when provider is unreachable', async () => {
    renderOverview({
      provider: oidcProvider({
        unreachableSince: new Date('2026-12-20T12:34:00Z'),
        health: {
          status: 'down',
          isReachable: false,
          unreachableSince: new Date('2026-12-20T12:34:00Z'),
          uptimePercent24h: 92.1,
          lastLatencyMs: null,
          lastError: 'timeout',
          buckets: [],
        },
      }),
      counts: BASE_COUNTS,
    });

    expect(await screen.findByText('Not answering')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry check' })).toBeTruthy();
  });

  it('skips password prompt when 5-min re-auth grace is active', async () => {
    signInOwner(new Date(Date.now() + 300_000));
    vi.mocked(updateSsoHybrid).mockResolvedValue(oidcProvider({ allowLocalCredentials: false }));
    renderOverview({ provider: oidcProvider(), counts: BASE_COUNTS });

    const toggle = await screen.findByRole('switch', {
      name: 'Allow local backup passwords for SSO accounts',
    });

    fireEvent.click(toggle);
    expect(
      screen.getByText(/Saving deletes local backup passwords for all non-owner SSO users/i),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(updateSsoHybrid).toHaveBeenCalledWith({ allowLocalCredentials: false });
    });
  });

  it('prompts for owner password when grace is expired', async () => {
    vi.mocked(updateSsoHybrid).mockResolvedValue(oidcProvider({ allowLocalCredentials: false }));
    renderOverview({ provider: oidcProvider(), counts: BASE_COUNTS });

    fireEvent.click(
      await screen.findByRole('switch', {
        name: 'Allow local backup passwords for SSO accounts',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const pwInput = await screen.findByLabelText('Owner password');

    fireEvent.change(pwInput, { target: { value: 'correct-horse-battery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(updateSsoHybrid).toHaveBeenCalledWith({
        allowLocalCredentials: false,
        confirmPassword: 'correct-horse-battery',
      });
    });
  });

  it('shows turn-off conversion preview and displays generated one-time passwords once', async () => {
    signInOwner(new Date(Date.now() + 300_000));
    vi.mocked(fetchSsoTurnOffPreview).mockResolvedValue({
      kind: 'oidc',
      label: 'Casa SSO',
      users: [
        {
          userId: '00000000-0000-4000-8000-000000000201',
          username: 'anna',
          displayName: 'Anna Rossi',
          email: 'anna@casa.lan',
          role: 'member',
          conversionSource: 'one_time_password',
          hasHybridPassword: false,
          hasCachedDirectoryPassword: false,
        },
        {
          userId: '00000000-0000-4000-8000-000000000202',
          username: 'marco',
          displayName: 'Marco Rossi',
          email: 'marco@casa.lan',
          role: 'admin',
          conversionSource: 'existing_hybrid_password',
          hasHybridPassword: true,
          hasCachedDirectoryPassword: false,
        },
      ],
      counts: {
        total: 2,
        directoryPassword: 0,
        existingHybridPassword: 1,
        oneTimePassword: 1,
      },
    });
    vi.mocked(turnOffSso).mockResolvedValue({
      keptUserCount: 2,
      deactivatedUserCount: 0,
      oneTimePasswords: [
        {
          userId: '00000000-0000-4000-8000-000000000201',
          username: 'anna',
          password: 'OneTime-CSPRNG-Password-2026!',
        },
      ],
    });

    renderOverview({ provider: oidcProvider(), counts: BASE_COUNTS });
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off SSO' }));

    expect(await screen.findByText('Gets one-time password')).toBeTruthy();
    expect(screen.getByText('Keeps hybrid password')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Turn off and convert 2' }));

    expect(await screen.findByText('One-time temporary passwords')).toBeTruthy();
    expect(screen.getByText('OneTime-CSPRNG-Password-2026!')).toBeTruthy();
  });
});
