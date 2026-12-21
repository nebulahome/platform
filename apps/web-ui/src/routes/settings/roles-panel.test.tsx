/**
 * Verifies SSO mapping annotations, shared `ProgressBar` and `AvatarStack` reuse, preserved
 * 5-group / 45-permission expansion UX, and person-detail navigation links in {@link RolesPanel}.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoleView, SsoOverviewResponse, UserView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { PERMISSION_COUNT } from '@/lib/permission-labels';
import { fetchRoles, fetchSsoOverview, fetchUsers, updateRole } from '@/settings/api';

import { RolesPanel } from './roles-panel';

vi.mock('@/settings/api', () => ({
  fetchRoles: vi.fn(),
  fetchSsoOverview: vi.fn(),
  fetchUsers: vi.fn(),
  updateRole: vi.fn(),
  SETTINGS_QUERY_KEYS: {
    roles: ['settings', 'roles'],
    sso: ['settings', 'sso'],
    users: ['settings', 'users'],
  },
}));

vi.mock('@/routes/library/device-icon', () => ({
  useCatalogueIcons: () => new Map(),
}));

const CREATED = new Date('2026-10-01T12:00:00.000Z');
const ANNA_ID = '00000000-0000-4000-8000-0000000000a1';

const OWNER_ROLE: RoleView = {
  id: '00000000-0000-4000-8000-000000000101',
  key: 'owner',
  name: 'Owner',
  description: 'Full house control.',
  icon: null,
  isBuiltin: true,
  sortOrder: 0,
  permissions: [],
  userCount: 1,
  ssoGroups: [],
  isDefaultSsoRole: false,
};

const MEMBER_ROLE: RoleView = {
  id: '00000000-0000-4000-8000-000000000102',
  key: 'member',
  name: 'Member',
  description: 'Everyday control.',
  icon: null,
  isBuiltin: true,
  sortOrder: 2,
  permissions: [
    { key: 'entity:read', scope: '*', effect: 'allow' },
    { key: 'entity:control', scope: '*', effect: 'allow' },
  ],
  userCount: 4,
  ssoGroups: ['household', 'adults'],
  isDefaultSsoRole: true,
};

const SERVICE_ROLE: RoleView = {
  id: '00000000-0000-4000-8000-000000000103',
  key: 'service',
  name: 'Service',
  description: 'Scoped API accounts.',
  icon: null,
  isBuiltin: true,
  sortOrder: 4,
  permissions: [{ key: 'entity:read', scope: '*', effect: 'allow' }],
  userCount: 0,
  ssoGroups: [],
  isDefaultSsoRole: false,
};

const CUSTOM_ROLE: RoleView = {
  id: '00000000-0000-4000-8000-000000000104',
  key: 'kids',
  name: 'Kids',
  description: 'Bedroom lights only.',
  icon: null,
  isBuiltin: false,
  sortOrder: 5,
  permissions: [{ key: 'entity:read', scope: '*', effect: 'allow' }],
  userCount: 0,
  ssoGroups: [],
  isDefaultSsoRole: false,
};

const USERS: UserView[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    username: 'mattia',
    email: 'mattia@casa.lan',
    displayName: 'Mattia Carli',
    role: 'owner',
    locale: 'en',
    timezone: 'Europe/Rome',
    isActive: true,
    isTwoFactorEnabled: false,
    mustChangePassword: false,
    avatarUrl: null,
    lastLoginAt: CREATED,
    lockedUntil: null,
    createdAt: CREATED,
  },
  {
    id: ANNA_ID,
    username: 'anna',
    email: 'anna@casa.lan',
    displayName: 'Anna Rossi',
    role: 'member',
    locale: 'en',
    timezone: 'Europe/Rome',
    isActive: true,
    isTwoFactorEnabled: false,
    mustChangePassword: false,
    avatarUrl: null,
    lastLoginAt: CREATED,
    lockedUntil: null,
    createdAt: CREATED,
  },
  {
    id: '00000000-0000-4000-8000-0000000000a2',
    username: 'luca',
    email: 'luca@casa.lan',
    displayName: 'Luca Verdi',
    role: 'member',
    locale: 'en',
    timezone: 'Europe/Rome',
    isActive: true,
    isTwoFactorEnabled: false,
    mustChangePassword: false,
    avatarUrl: null,
    lastLoginAt: null,
    lockedUntil: null,
    createdAt: CREATED,
  },
  {
    id: '00000000-0000-4000-8000-0000000000a3',
    username: 'sara',
    email: 'sara@casa.lan',
    displayName: 'Sara Neri',
    role: 'member',
    locale: 'en',
    timezone: 'Europe/Rome',
    isActive: true,
    isTwoFactorEnabled: false,
    mustChangePassword: false,
    avatarUrl: null,
    lastLoginAt: null,
    lockedUntil: null,
    createdAt: CREATED,
  },
  {
    id: '00000000-0000-4000-8000-0000000000a4',
    username: 'teo',
    email: 'teo@casa.lan',
    displayName: 'Teo Bianchi',
    role: 'member',
    locale: 'en',
    timezone: 'Europe/Rome',
    isActive: true,
    isTwoFactorEnabled: false,
    mustChangePassword: false,
    avatarUrl: null,
    lastLoginAt: null,
    lockedUntil: null,
    createdAt: CREATED,
  },
];

/** Renders RolesPanel with owner permissions and fresh caches. */
function renderRoles(): void {
  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia Carli',
      role: 'owner',
      permissions: [
        { key: 'role:manage', scope: '*', effect: 'allow' },
        { key: 'user:manage', scope: '*', effect: 'allow' },
        { key: 'entity:read', scope: '*', effect: 'allow' },
      ],
      avatarUrl: null,
      locale: 'en',
      houseLocale: 'en',
      timezone: 'Europe/Rome',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
    },
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/settings/people/roles']}>
        <RolesPanel />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const ACTIVE_SSO_OVERVIEW: SsoOverviewResponse = {
  provider: {
    id: '00000000-0000-4000-8000-000000000301',
    kind: 'oidc',
    realm: 'https://sso.casa.lan',
    label: 'Casa SSO',
    isEnabled: true,
    publicUrl: 'https://nebula.casa.lan',
    defaultAccessPolicy: 'blocked',
    allowLocalCredentials: false,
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
    lastSyncAt: CREATED,
    lastSyncResult: null,
    updatedAt: CREATED,
  },
  counts: { linked: 1, pending: 0, conflicts: 0, declined: 0, relink: 0 },
};

beforeEach(() => {
  vi.mocked(fetchRoles).mockResolvedValue([OWNER_ROLE, MEMBER_ROLE, SERVICE_ROLE, CUSTOM_ROLE]);
  vi.mocked(fetchSsoOverview).mockResolvedValue(ACTIVE_SSO_OVERVIEW);
  vi.mocked(fetchUsers).mockResolvedValue(USERS);
  vi.mocked(updateRole).mockResolvedValue(CUSTOM_ROLE);
});

afterEach(() => {
  cleanup();
});

describe('RolesPanel', () => {
  it('renders column header, inline SSO chips, Local only pill, owner ring, progress bars, and Configure link', async () => {
    renderRoles();

    const ownerBtn = await screen.findByRole('button', { name: /Owner/i });
    const memberBtn = screen.getByRole('button', { name: /Member/i });
    const rolesCard = ownerBtn.parentElement?.parentElement;

    expect(rolesCard).toBeTruthy();

    if (rolesCard !== null && rolesCard !== undefined) {
      expect(within(rolesCard).getByText('Role')).toBeTruthy();
      expect(within(rolesCard).getByText('Permissions')).toBeTruthy();
      expect(within(rolesCard).getByText('People')).toBeTruthy();
    }

    expect(screen.getByRole('button', { name: 'New role' })).toBeTruthy();

    expect(within(ownerBtn).getByText('MC').className).toContain('avatar-owner');
    expect(within(memberBtn).getByText('household')).toBeTruthy();
    expect(within(memberBtn).getByText('adults')).toBeTruthy();
    expect(within(memberBtn).getByText('Default')).toBeTruthy();
    expect(within(memberBtn).getByText('+1')).toBeTruthy();
    expect(within(memberBtn).getByRole('progressbar').getAttribute('aria-valuemax')).toBe('100');
    expect(screen.getAllByText('Local only')).toHaveLength(2);

    fireEvent.click(memberBtn);
    const configureLink = await screen.findByRole('link', { name: /Configure in SSO/i });

    expect(configureLink.getAttribute('href')).toBe('/settings/people/sso/roles');
  });

  it('hides Local only and Configure link when SSO is disabled and no role has SSO mappings', async () => {
    vi.mocked(fetchSsoOverview).mockResolvedValue({
      provider: null,
      counts: { linked: 0, pending: 0, conflicts: 0, declined: 0, relink: 0 },
    });
    vi.mocked(fetchRoles).mockResolvedValue([
      OWNER_ROLE,
      { ...MEMBER_ROLE, ssoGroups: [], isDefaultSsoRole: false },
      SERVICE_ROLE,
    ]);

    renderRoles();

    const memberBtn = await screen.findByRole('button', { name: /Member/i });

    expect(screen.queryByText('Local only')).toBeNull();
    fireEvent.click(memberBtn);
    expect(screen.queryByRole('link', { name: /Configure in SSO/i })).toBeNull();
  });

  it('preserves Duplicate, Edit details, Delete, permission matrix, and links people to their detail page', async () => {
    renderRoles();

    const memberBtn = await screen.findByRole('button', { name: /Member/i });

    fireEvent.click(memberBtn);

    expect(screen.getByRole('button', { name: 'Duplicate' })).toBeTruthy();
    expect(screen.getByText(`Permissions · 2 of ${String(PERMISSION_COUNT)}`)).toBeTruthy();

    const annaChip = screen.getByRole('link', { name: 'Anna Rossi' });

    expect(annaChip.getAttribute('href')).toBe(`/settings/people/users/${ANNA_ID}`);

    const kidsBtn = screen.getByRole('button', { name: /Kids/i });

    fireEvent.click(kidsBtn);

    expect(screen.getByRole('button', { name: 'Edit details' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });
});
