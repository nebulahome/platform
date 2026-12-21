/**
 * Component tests for `person-detail-page.tsx`:
 * - Hero card + active Sign-in factor rows (SSO, Password, Two-factor)
 * - Unlink displaying a one-time password once (D4)
 * - Directory-disabled lock keeping Can sign in disabled (D9)
 * - Paused automations card + Transfer automations modal
 * - Merge account preview and confirm available on both SSO and local accounts (D12)
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoleView, SsoOverviewResponse, UserView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  fetchRoles,
  fetchSessions,
  fetchSsoOverview,
  fetchSsoRoles,
  fetchUser,
  fetchUsers,
  mergeUsers,
  previewUserMerge,
  transferUserAutomations,
  unlinkUserSso,
} from '@/settings/api';

import { PersonDetailPage } from './person-detail-page';

vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchUser: vi.fn(),
  fetchUsers: vi.fn(),
  fetchRoles: vi.fn(),
  fetchSessions: vi.fn(),
  fetchSsoOverview: vi.fn(),
  fetchSsoRoles: vi.fn(),
  unlinkUserSso: vi.fn(),
  transferUserAutomations: vi.fn(),
  previewUserMerge: vi.fn(),
  mergeUsers: vi.fn(),
}));

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const ANNA_ID = '00000000-0000-4000-8000-000000000002';
const MARCO_ID = '00000000-0000-4000-8000-000000000003';
const PROVIDER_ID = '00000000-0000-4000-8000-000000000301';
const NOW = new Date('2026-12-20T12:00:00Z');

const ROLES: RoleView[] = [
  {
    id: '00000000-0000-4000-8000-000000000102',
    key: 'member',
    name: 'Member',
    description: 'Resident access',
    icon: null,
    isBuiltin: true,
    sortOrder: 1,
    permissions: [],
    userCount: 2,
  },
];

const SSO_USER: UserView = {
  id: ANNA_ID,
  username: 'anna',
  email: 'anna@casa.lan',
  displayName: 'Anna Rossi',
  role: 'member',
  locale: 'en',
  timezone: 'UTC',
  isActive: true,
  isTwoFactorEnabled: false,
  mustChangePassword: false,
  avatarUrl: null,
  lastLoginAt: NOW,
  lockedUntil: null,
  createdAt: NOW,
  pausedAutomationCount: 0,
  activeAutomationCount: 3,
  signIn: {
    source: 'sso',
    sso: {
      identityId: '00000000-0000-4000-8000-000000000201',
      externalUsername: 'anna.r',
      email: 'anna@casa.lan',
      groups: ['family'],
      status: 'linked',
      profileFromDirectory: true,
      lastVerifiedAt: NOW,
    },
  },
};

const LOCAL_USER: UserView = {
  id: MARCO_ID,
  username: 'marco',
  email: 'marco@casa.lan',
  displayName: 'Marco Rossi',
  role: 'member',
  locale: 'en',
  timezone: 'UTC',
  isActive: true,
  isTwoFactorEnabled: true,
  mustChangePassword: false,
  avatarUrl: null,
  lastLoginAt: NOW,
  lockedUntil: null,
  createdAt: NOW,
  signIn: { source: 'local', sso: null },
};

const OVERVIEW: SsoOverviewResponse = {
  provider: {
    id: PROVIDER_ID,
    kind: 'oidc',
    realm: 'https://sso.casa.lan',
    label: 'Casa SSO',
    isEnabled: true,
    publicUrl: 'https://nebula.casa.lan',
    defaultAccessPolicy: 'blocked',
    allowLocalCredentials: true,
    config: {
      kind: 'oidc',
      issuer: 'https://sso.casa.lan',
      clientId: 'nebula-home',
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
    lastSyncAt: NOW,
    lastSyncResult: null,
    updatedAt: NOW,
  },
  counts: { linked: 1, pending: 0, conflicts: 0, declined: 0, relink: 0 },
};

/**
 * Signs in as the owner with active 5-minute grace.
 */
function signInOwner(): void {
  useSession.setState({
    status: 'signed-in',
    refreshUser: vi.fn().mockResolvedValue(undefined),
    can: () => true,
    user: {
      id: OWNER_ID,
      username: 'owner',
      displayName: 'Casa Owner',
      role: 'owner',
      permissions: [
        { key: 'user:read', scope: '*', effect: 'allow' },
        { key: 'user:manage', scope: '*', effect: 'allow' },
      ],
      avatarUrl: null,
      locale: 'en',
      houseLocale: 'en',
      timezone: 'UTC',
      isTwoFactorEnabled: true,
      mustChangePassword: false,
      reauthValidUntil: new Date(Date.now() + 300_000),
    },
  });
}

/**
 * Renders `PersonDetailPage` at `/settings/people/users/:userId`.
 *
 * @param user - Target user returned by `fetchUser`.
 */
function renderPerson(user: UserView): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  vi.mocked(fetchUser).mockResolvedValue(user);
  vi.mocked(fetchUsers).mockResolvedValue([SSO_USER, LOCAL_USER]);
  vi.mocked(fetchRoles).mockResolvedValue(ROLES);
  vi.mocked(fetchSessions).mockResolvedValue([
    {
      id: '00000000-0000-4000-8000-000000000901',
      ipAddress: '127.0.0.1',
      userAgent: 'Mozilla/5.0 Chrome/141',
      createdAt: NOW,
      lastSeenAt: NOW,
      expiresAt: NOW,
      isCurrent: true,
      trusted: true,
      authMethod: 'password',
    },
  ]);
  vi.mocked(fetchSsoOverview).mockResolvedValue(OVERVIEW);
  vi.mocked(fetchSsoRoles).mockResolvedValue({
    defaultRoleId: ROLES[0]?.id ?? '00000000-0000-4000-8000-000000000102',
    mappings: [],
    knownGroups: [],
    eligibleRoles: [],
  });

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/settings/people/users/${user.id}`]}>
        <Routes>
          <Route path="/settings/people/users/:userId" element={<PersonDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PersonDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signInOwner();
  });

  it('unlinks an SSO user and shows the generated one-time password once', async () => {
    vi.mocked(unlinkUserSso).mockResolvedValue({
      userId: ANNA_ID,
      username: 'anna',
      convertedWith: 'one_time_password',
      oneTimePassword: 'Unlink-OneTime-Password-2026!',
    });
    renderPerson(SSO_USER);

    expect(await screen.findByRole('button', { name: 'Unlink…' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Anna Rossi' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Danger zone' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Unlink…' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Convert to local' }));

    expect(await screen.findByText('One-time password generated')).toBeTruthy();
    expect(screen.getByText('Unlink-OneTime-Password-2026!')).toBeTruthy();
    expect(unlinkUserSso).toHaveBeenCalledWith(ANNA_ID, {});
  });

  it('locks Can sign in when deactivated by directory and transfers paused automations', async () => {
    const dirDisabled: UserView = {
      ...SSO_USER,
      isActive: false,
      deactivatedBy: 'directory',
      pausedAutomationCount: 2,
      activeAutomationCount: 0,
    };

    vi.mocked(transferUserAutomations).mockResolvedValue({
      fromUserId: ANNA_ID,
      targetUserId: MARCO_ID,
      transferredCount: 2,
      automationIds: [
        '00000000-0000-4000-8000-000000000601',
        '00000000-0000-4000-8000-000000000602',
      ],
    });
    renderPerson(dirDisabled);

    expect(await screen.findByText('2 paused automations')).toBeTruthy();
    const allowedRadio = screen.getByRole<HTMLInputElement>('radio', { name: 'Allowed' });

    expect(allowedRadio.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Transfer automations…' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Transfer 2 automations' }));

    await waitFor(() => {
      expect(transferUserAutomations).toHaveBeenCalledWith(ANNA_ID, {
        targetUserId: MARCO_ID,
        scope: 'paused',
      });
    });
  });

  it('offers Merge account on local accounts, displays resource preview, and executes merge', async () => {
    vi.mocked(previewUserMerge).mockResolvedValue({
      ssoUser: {
        id: ANNA_ID,
        username: 'anna',
        displayName: 'Anna Rossi',
        email: 'anna@casa.lan',
        role: 'member',
        isActive: true,
        hasLocalPassword: false,
        hasSsoIdentity: true,
      },
      localUser: {
        id: MARCO_ID,
        username: 'marco',
        displayName: 'Marco Rossi',
        email: 'marco@casa.lan',
        role: 'member',
        isActive: true,
        hasLocalPassword: true,
        hasSsoIdentity: false,
      },
      winner: 'local',
      loserResources: {
        automations: 4,
        scenes: 2,
        aliases: 1,
        dashboards: 3,
        dashboardShares: 0,
        calendars: 1,
        accessTokens: 2,
        firewallRules: 5,
        packages: 0,
        backups: 0,
        renamedCalendars: [],
        renamedAccessTokens: [],
      },
      deduplicatesPersonalCalendar: true,
    });
    vi.mocked(mergeUsers).mockResolvedValue({
      winnerUserId: MARCO_ID,
      loserUserId: ANNA_ID,
      movedResources: {
        automations: 4,
        scenes: 2,
        aliases: 1,
        dashboards: 3,
        dashboardShares: 0,
        calendars: 1,
        accessTokens: 2,
        firewallRules: 5,
        packages: 0,
        backups: 0,
        renamedCalendars: [],
        renamedAccessTokens: [],
      },
    });

    renderPerson(LOCAL_USER);

    fireEvent.click(await screen.findByRole('button', { name: 'Merge account…' }));
    expect(
      await screen.findByText(
        /4 automations, 1 calendars, 3 dashboards, 2 access tokens, 5 firewall rules, 2 scenes, 1 aliases/i,
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Merge accounts' }));

    await waitFor(() => {
      expect(mergeUsers).toHaveBeenCalledWith({
        ssoUserId: ANNA_ID,
        localUserId: MARCO_ID,
        winner: 'local',
      });
    });
  });

  it('hides local profile picker on owner self view and renders Access + Sessions & items', async () => {
    const ownerSelf: UserView = {
      ...LOCAL_USER,
      id: OWNER_ID,
      username: 'owner',
      displayName: 'Casa Owner',
      role: 'owner',
      isTwoFactorEnabled: false,
      activeAutomationCount: 2,
    };

    renderPerson(ownerSelf);

    expect(await screen.findByRole('heading', { name: 'Access' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sessions & items' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Refused' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change…' })).toBeTruthy();
    expect(screen.getByText('2 automations')).toBeTruthy();
    expect(screen.queryByText('Choose a picture')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save profile' })).toBeNull();
  });
});
