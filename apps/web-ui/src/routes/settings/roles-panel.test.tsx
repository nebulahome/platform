/**
 * Verifies SSO mapping annotations, shared `ProgressBar` and `AvatarStack` reuse, preserved
 * 5-group / 45-permission expansion UX, and person-detail navigation links in {@link RolesPanel}.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoleView, UserView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { PERMISSION_COUNT } from '@/lib/permission-labels';
import { fetchRoles, fetchUsers, updateRole } from '@/settings/api';

import { RolesPanel } from './roles-panel';

vi.mock('@/settings/api', () => ({
  fetchRoles: vi.fn(),
  fetchUsers: vi.fn(),
  updateRole: vi.fn(),
  SETTINGS_QUERY_KEYS: {
    roles: ['settings', 'roles'],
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

beforeEach(() => {
  vi.mocked(fetchRoles).mockResolvedValue([OWNER_ROLE, MEMBER_ROLE, SERVICE_ROLE, CUSTOM_ROLE]);
  vi.mocked(fetchUsers).mockResolvedValue(USERS);
  vi.mocked(updateRole).mockResolvedValue(CUSTOM_ROLE);
});

afterEach(() => {
  cleanup();
});

describe('RolesPanel', () => {
  it('renders SSO group chips, Default pill, protected role micro-notes, progress bars, and avatar overflow', async () => {
    renderRoles();

    const memberBtn = await screen.findByRole('button', { name: /Member/i });

    expect(within(memberBtn).getByText('From SSO:')).toBeTruthy();
    expect(within(memberBtn).getByText('household')).toBeTruthy();
    expect(within(memberBtn).getByText('adults')).toBeTruthy();
    expect(within(memberBtn).getByText('Default')).toBeTruthy();
    expect(within(memberBtn).getByText('+1')).toBeTruthy();
    expect(within(memberBtn).getByRole('progressbar').getAttribute('aria-valuemax')).toBe('100');

    expect(screen.getAllByText('Never assigned by SSO')).toHaveLength(2);
  });

  it('hides Never assigned by SSO when no role has SSO mappings or default', async () => {
    vi.mocked(fetchRoles).mockResolvedValue([
      OWNER_ROLE,
      { ...MEMBER_ROLE, ssoGroups: [], isDefaultSsoRole: false },
      SERVICE_ROLE,
    ]);

    renderRoles();

    await screen.findByRole('button', { name: /Member/i });

    expect(screen.queryByText('Never assigned by SSO')).toBeNull();
    expect(screen.queryByText('From SSO:')).toBeNull();
  });

  it('preserves Duplicate, Edit details, Delete, permission matrix, and links people to their detail page', async () => {
    renderRoles();

    const memberBtn = await screen.findByRole('button', { name: /Member/i });

    fireEvent.click(memberBtn);

    expect(screen.getByRole('button', { name: 'Duplicate' })).toBeTruthy();
    expect(screen.getByText(`Permissions · 2 of ${String(PERMISSION_COUNT)}`)).toBeTruthy();

    const editAnna = screen.getByRole('link', { name: 'Edit Anna Rossi' });

    expect(editAnna.getAttribute('href')).toBe(`/settings/people/users/${ANNA_ID}`);

    const kidsBtn = screen.getByRole('button', { name: /Kids/i });

    fireEvent.click(kidsBtn);

    expect(screen.getByRole('button', { name: 'Edit details' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });
});
