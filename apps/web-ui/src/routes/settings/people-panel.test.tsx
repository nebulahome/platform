/**
 * Component tests for `people-panel.tsx` and live Settings tree badges inside `SettingsLayout`:
 * - Live `usePendingCount` badges on `Users` (warning count) and `Single sign-on` (danger dot)
 * - Approvals triage banner with `AvatarStack` and Review queue link
 * - Relink banner with match checkboxes, profile source toggle, and bulk link confirmation
 * - User cards showing SSO/hybrid/local/reverify/disabled/paused cues linking to detail page
 * - Declined link and enhanced Invite modal (auto-generated password + custom password mode)
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  RoleView,
  SsoOverviewResponse,
  SsoProviderOverview,
  UserView,
} from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { SettingsLayout } from '@/routes/settings/settings-layout';
import {
  applySsoRelink,
  createUser,
  fetchRoles,
  fetchSsoApprovals,
  fetchSsoOverview,
  fetchSsoRelink,
  fetchUsers,
} from '@/settings/api';

import { PeoplePanel } from './people-panel';

vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchUsers: vi.fn(),
  fetchRoles: vi.fn(),
  fetchSsoOverview: vi.fn(),
  fetchSsoApprovals: vi.fn(),
  fetchSsoRelink: vi.fn(),
  applySsoRelink: vi.fn(),
  createUser: vi.fn(),
}));

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const ANNA_ID = '00000000-0000-4000-8000-000000000002';
const MARCO_ID = '00000000-0000-4000-8000-000000000003';
const LUCA_ID = '00000000-0000-4000-8000-000000000004';
const NOW = new Date('2026-12-20T12:00:00Z');

const ROLES: RoleView[] = [
  {
    id: '00000000-0000-4000-8000-000000000101',
    key: 'owner',
    name: 'Owner',
    description: 'Full control',
    icon: null,
    isBuiltin: true,
    sortOrder: 0,
    permissions: [],
    userCount: 1,
  },
  {
    id: '00000000-0000-4000-8000-000000000102',
    key: 'member',
    name: 'Member',
    description: 'Resident access',
    icon: null,
    isBuiltin: true,
    sortOrder: 1,
    permissions: [],
    userCount: 3,
  },
];

const USERS: UserView[] = [
  {
    id: OWNER_ID,
    username: 'owner',
    email: 'owner@casa.lan',
    displayName: 'Casa Owner',
    role: 'owner',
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
  },
  {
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
    signIn: {
      source: 'sso',
      sso: {
        identityId: '00000000-0000-4000-8000-000000000201',
        externalUsername: 'anna.r',
        email: 'anna@casa.lan',
        groups: ['family'],
        status: 'reverify',
        profileFromDirectory: true,
        lastVerifiedAt: NOW,
      },
    },
  },
  {
    id: MARCO_ID,
    username: 'marco',
    email: 'marco@casa.lan',
    displayName: 'Marco Rossi',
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
    signIn: {
      source: 'both',
      sso: {
        identityId: '00000000-0000-4000-8000-000000000202',
        externalUsername: 'marco.r',
        email: 'marco@casa.lan',
        groups: ['family'],
        status: 'linked',
        profileFromDirectory: true,
        lastVerifiedAt: NOW,
      },
    },
  },
  {
    id: LUCA_ID,
    username: 'luca',
    email: 'luca@casa.lan',
    displayName: 'Luca Rossi',
    role: 'member',
    locale: 'en',
    timezone: 'UTC',
    isActive: false,
    isTwoFactorEnabled: false,
    mustChangePassword: false,
    avatarUrl: null,
    lastLoginAt: NOW,
    lockedUntil: null,
    createdAt: NOW,
    deactivatedBy: 'directory',
    pausedAutomationCount: 2,
    signIn: {
      source: 'sso',
      sso: {
        identityId: '00000000-0000-4000-8000-000000000203',
        externalUsername: 'luca.r',
        email: 'luca@casa.lan',
        groups: ['family'],
        status: 'disabled',
        profileFromDirectory: true,
        lastVerifiedAt: NOW,
      },
    },
  },
];

/**
 * Creates a sample active SSO overview payload.
 *
 * @param overrides - Partial count or health overrides.
 * @param overrides.counts - Optional counter overrides.
 * @param overrides.isReachable - Optional provider reachability flag.
 * @returns Overview response.
 */
function makeOverview(
  overrides: {
    readonly counts?: Partial<SsoOverviewResponse['counts']>;
    readonly isReachable?: boolean;
  } = {},
): SsoOverviewResponse {
  const counts = {
    linked: 3,
    pending: 2,
    conflicts: 1,
    declined: 2,
    relink: 0,
    ...overrides.counts,
  };
  const provider: SsoProviderOverview = {
    id: '00000000-0000-4000-8000-000000000301',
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
      status: overrides.isReachable === false ? 'down' : 'up',
      isReachable: overrides.isReachable !== false,
      unreachableSince: overrides.isReachable === false ? NOW : null,
      uptimePercent24h: 99,
      lastLatencyMs: 30,
      lastError: null,
      buckets: [],
    },
    unreachableSince: overrides.isReachable === false ? NOW : null,
    counts,
    lastSyncAt: NOW,
    lastSyncResult: null,
    updatedAt: NOW,
  };

  return { provider, counts };
}

/**
 * Signs in as the owner with optional active re-auth grace.
 *
 * @param reauthValidUntil - Grace expiration date.
 */
function signInOwner(reauthValidUntil: Date | null = null): void {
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
      reauthValidUntil,
    },
  });
}

/**
 * Renders `PeoplePanel` inside `SettingsLayout` with a fresh QueryClient.
 *
 * @param overview - Mocked SSO overview response.
 */
function renderPanel(overview: SsoOverviewResponse = makeOverview()): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  vi.mocked(fetchUsers).mockResolvedValue(USERS);
  vi.mocked(fetchRoles).mockResolvedValue(ROLES);
  vi.mocked(fetchSsoOverview).mockResolvedValue(overview);
  vi.mocked(fetchSsoApprovals).mockResolvedValue({
    items: [
      {
        id: '00000000-0000-4000-8000-000000000401',
        providerId: '00000000-0000-4000-8000-000000000301',
        userId: null,
        externalId: 'ext-1',
        externalUsername: 'giulia',
        email: 'giulia@casa.lan',
        emailVerified: true,
        displayName: 'Giulia Verdi',
        groups: ['family'],
        status: 'pending',
        suggestedUsername: 'giulia',
        assignedRole: null,
        conflictUser: null,
        profileFromDirectory: true,
        lastVerifiedAt: NOW,
        lastSeenAt: NOW,
        createdAt: NOW,
      },
    ],
    counts: { total: 3, ready: 2, conflicts: 1 },
    groups: ['family'],
  });

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/settings/people/users']}>
        <Routes>
          <Route path="/settings" element={<SettingsLayout />}>
            <Route path="people/users" element={<PeoplePanel />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PeoplePanel and live SettingsLayout badges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signInOwner(new Date(Date.now() + 300_000));
  });

  it('shows live pending count and unreachable danger badge in SettingsLayout', async () => {
    renderPanel(makeOverview({ isReachable: false, counts: { pending: 2, conflicts: 1 } }));

    const usersLink = await screen.findByRole('link', { name: /Users\s*3/i });

    expect(usersLink).toBeTruthy();
    expect(screen.getByRole('link', { name: /^SSO/ }).textContent).toContain('!');
  });

  it('renders horizontal Users list, FilterSheet facets, active FilterChips, triage banner, and bottom Declined footer row', async () => {
    renderPanel();

    const triageLink = await screen.findByRole('link', { name: /3 people waiting for approval/i });

    expect(triageLink.getAttribute('href')).toBe('/settings/people/users/approvals');
    expect(triageLink.className).toContain('sso-triage-warn');
    expect(triageLink.textContent).toContain(' · ');

    const declinedLink = screen.getByRole('link', { name: /Declined\s*2/i });

    expect(declinedLink.getAttribute('href')).toBe('/settings/people/users/declined');
    const peopleList = await screen.findByRole('list', { name: 'People' });

    expect(declinedLink.closest('div')).toBe(peopleList.closest('div'));

    expect(await screen.findByRole('link', { name: /Anna Rossi/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Anna Rossi/i }).getAttribute('href')).toBe(
      `/settings/people/users/${ANNA_ID}`,
    );
    expect(screen.getByText('Re-verify needed')).toBeTruthy();
    expect(screen.getByText('Casa SSO + Password')).toBeTruthy();
    expect(screen.getByText('Turned off')).toBeTruthy();
    expect(screen.getByText('Paused automations')).toBeTruthy();

    // Open the FilterSheet and combine facets (Role, Two-factor, Status, Show only).
    fireEvent.click(screen.getByRole('button', { name: /Filter/i }));

    // Two-factor = Enabled narrows to Casa Owner without rendering chip tags under the search bar.
    fireEvent.click(screen.getByRole('radio', { name: 'Enabled' }));
    expect(screen.getByRole('link', { name: /Casa Owner/i })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Anna Rossi/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove Two-factor Enabled/i })).toBeNull();

    // Clear 2FA back to Any and filter by Paused automations (Luca Rossi).
    fireEvent.click(screen.getByRole('radio', { name: 'Any' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Paused automations' }));
    expect(screen.getByRole('link', { name: /Luca Rossi/i })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Casa Owner/i })).toBeNull();

    // Reset restores everyone.
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('link', { name: /Casa Owner/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Anna Rossi/i })).toBeTruthy();
  });

  it('renders relink banner and commits selected accounts with profile choice', async () => {
    vi.mocked(fetchSsoRelink).mockResolvedValue({
      total: 2,
      items: [
        {
          identityId: '00000000-0000-4000-8000-000000000501',
          externalId: 'sub-anna',
          externalUsername: 'anna.new',
          email: 'anna@casa.lan',
          displayName: 'Anna Rossi',
          groups: ['family'],
          matchedUser: {
            id: ANNA_ID,
            username: 'anna',
            displayName: 'Anna Rossi',
            email: 'anna@casa.lan',
            role: 'member',
          },
          matchBy: 'email',
        },
        {
          identityId: '00000000-0000-4000-8000-000000000502',
          externalId: 'sub-other',
          externalUsername: 'other',
          email: 'other@casa.lan',
          displayName: 'Other Person',
          groups: ['guests'],
          matchedUser: null,
          matchBy: null,
        },
      ],
    });
    vi.mocked(applySsoRelink).mockResolvedValue(undefined);

    renderPanel(makeOverview({ counts: { relink: 2, pending: 0, conflicts: 0 } }));

    expect(await screen.findByText('2 accounts need linking to Casa SSO')).toBeTruthy();
    expect(screen.getByText('No match')).toBeTruthy();
    expect(screen.getAllByText('Needs linking').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('radio', { name: 'Local accounts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Link 1 account' }));

    await waitFor(() => {
      expect(applySsoRelink).toHaveBeenCalledWith({
        links: [
          {
            identityId: '00000000-0000-4000-8000-000000000501',
            userId: ANNA_ID,
          },
        ],
        keepProfile: false,
      });
    });
  });

  it('opens enhanced Invite modal with auto-generated password and submits new account', async () => {
    const ownerFixture = USERS[0];

    if (ownerFixture === undefined) {
      throw new Error('Missing owner fixture');
    }

    vi.mocked(createUser).mockResolvedValue(ownerFixture);
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Invite user' }));
    fireEvent.change(screen.getByLabelText(/Display name/i), { target: { value: 'Matteo' } });
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: 'matteo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(createUser).toHaveBeenCalledTimes(1);
    });

    const submitted = vi.mocked(createUser).mock.calls[0]?.[0];

    expect(submitted?.username).toBe('matteo');
    expect(submitted?.displayName).toBe('Matteo');
    expect(submitted?.mustChangePassword).toBe(true);
    expect((submitted?.password ?? '').length).toBeGreaterThanOrEqual(24);
  });
});
