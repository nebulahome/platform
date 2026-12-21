/**
 * Component tests for `sso-roles-page.tsx`:
 * - Excludes `owner` and `service`, includes custom roles
 * - Default role selector excludes `owner`, `service`, and `admin`, includes custom roles
 * - `SsoGroupPicker` search, disabled already-mapped rows, `"Add ..."` custom entry + Enter
 * - Overlap priority buttons visible only when >=2 roles hold groups
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SsoRolesView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { fetchRoles, fetchSsoOverview, fetchSsoRoles, updateSsoRoles } from '@/settings/api';

import { SsoRolesPage } from './sso-roles-page';

vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchRoles: vi.fn(),
  fetchSsoRoles: vi.fn(),
  fetchSsoOverview: vi.fn(),
  updateSsoRoles: vi.fn(),
}));

const ADMIN_ID = '00000000-0000-4000-8000-000000000010';
const MEMBER_ID = '00000000-0000-4000-8000-000000000011';
const CUSTOM_ID = '00000000-0000-4000-8000-000000000012';
const OWNER_ID = '00000000-0000-4000-8000-000000000013';
const SERVICE_ID = '00000000-0000-4000-8000-000000000014';

const SAMPLE_VIEW: SsoRolesView = {
  defaultRoleId: MEMBER_ID,
  mappings: [
    { groupName: 'admins', roleId: ADMIN_ID, sortOrder: 0 },
    { groupName: 'family', roleId: MEMBER_ID, sortOrder: 1 },
  ],
  knownGroups: [
    { name: 'admins', memberCount: 1, lastSeenAt: null },
    { name: 'family', memberCount: 4, lastSeenAt: null },
    { name: 'babysitters', memberCount: 2, lastSeenAt: null },
  ],
  eligibleRoles: [
    { id: OWNER_ID, key: 'owner', name: 'Owner', isBuiltin: true, canBeDefault: false },
    { id: SERVICE_ID, key: 'service', name: 'Service', isBuiltin: true, canBeDefault: false },
    { id: ADMIN_ID, key: 'admin', name: 'Admin', isBuiltin: true, canBeDefault: false },
    { id: MEMBER_ID, key: 'member', name: 'Member', isBuiltin: true, canBeDefault: true },
    { id: CUSTOM_ID, key: 'kids', name: 'Kids', isBuiltin: false, canBeDefault: true },
  ],
};

/**
 * Renders the Roles mapping page with mocked API data.
 *
 * @param view - Mocked roles view.
 */
function renderRoles(view: SsoRolesView = SAMPLE_VIEW): void {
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
  vi.mocked(fetchRoles).mockResolvedValue([]);
  vi.mocked(fetchSsoRoles).mockResolvedValue(view);
  vi.mocked(fetchSsoOverview).mockResolvedValue({
    provider: {
      id: '00000000-0000-4000-8000-000000000101',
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
        scopes: ['openid', 'profile', 'email', 'offline_access', 'groups'],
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
        lastLatencyMs: 30,
        lastError: null,
        buckets: [],
      },
      unreachableSince: null,
      counts: { linked: 2, pending: 0, conflicts: 0, declined: 0, relink: 0 },
      lastSyncAt: null,
      lastSyncResult: null,
      updatedAt: new Date('2026-12-20T12:00:00Z'),
    },
    counts: { linked: 2, pending: 0, conflicts: 0, declined: 0, relink: 0 },
  });

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SsoRolesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SsoRolesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('excludes Owner and Service rows while keeping custom roles', async () => {
    renderRoles();

    expect(await screen.findByRole('button', { name: 'Add group for Kids' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add group for Admin' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add group for Member' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add group for Owner' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add group for Service' })).toBeNull();
  });

  it('allows selecting custom roles as default while excluding Admin, Owner, and Service', async () => {
    renderRoles();

    const defaultSelect = await screen.findByRole('combobox', { name: /Default role/i });

    fireEvent.click(defaultSelect);

    expect(screen.getByRole('option', { name: 'Kids' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Member' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Admin' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Owner' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Service' })).toBeNull();
  });

  it('supports SsoGroupPicker search, already-mapped disabled rows, and Enter to add custom group', async () => {
    vi.mocked(updateSsoRoles).mockResolvedValue(SAMPLE_VIEW);
    renderRoles();

    fireEvent.click(await screen.findByRole('button', { name: 'Add group for Kids' }));
    const search = screen.getByRole('searchbox', { name: 'Search groups' });

    fireEvent.change(search, { target: { value: 'admins' } });
    expect(screen.getByText('Already mapped')).toBeTruthy();
    const mappedButton = screen.getByRole<HTMLButtonElement>('button', { name: /admins\s+Admin/i });

    expect(mappedButton.disabled).toBe(true);

    fireEvent.change(search, { target: { value: 'weekend-care' } });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(updateSsoRoles).toHaveBeenCalledTimes(1);
    });

    const submitted = vi.mocked(updateSsoRoles).mock.calls[0]?.[0];

    expect(submitted?.defaultRoleId).toBe(MEMBER_ID);
    expect(submitted?.mappings).toContainEqual({
      groupName: 'weekend-care',
      roleId: CUSTOM_ID,
      sortOrder: 2,
    });
  });

  it('shows overlap controls only when at least two roles have mapped groups', async () => {
    renderRoles({
      ...SAMPLE_VIEW,
      mappings: [{ groupName: 'admins', roleId: ADMIN_ID, sortOrder: 0 }],
    });

    await screen.findByText('Admin');
    expect(screen.queryByRole('button', { name: 'Move Admin down' })).toBeNull();
  });
});
