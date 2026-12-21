/**
 * Component tests for `sso-access-page.tsx`:
 * - Multi-group policy matrix (`Blocked` / `Approve` / `Auto-create`)
 * - OIDC unlisted-group toggle switching to manual approval note
 * - Inline `+ Add group`
 * - LDAP enforcing at least one allowed group
 * - Re-auth retry when server replies with `password_confirmation_required`
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SsoAccessView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { ApiError } from '@/lib/api-error';
import { fetchSsoAccess, updateSsoAccess } from '@/settings/api';

import { SsoAccessPage } from './sso-access-page';

vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchSsoAccess: vi.fn(),
  updateSsoAccess: vi.fn(),
}));

/**
 * Signs in as the owner with an active 5-min grace timestamp.
 */
function signInOwnerWithGrace(): void {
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
}

/**
 * Renders the Access page against a mocked server response.
 *
 * @param view - Mocked access view.
 */
function renderAccess(view: SsoAccessView): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  vi.mocked(fetchSsoAccess).mockResolvedValue(view);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SsoAccessPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SsoAccessPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signInOwnerWithGrace();
  });

  it('switches OIDC to manual approval when group filtering is turned off', async () => {
    renderAccess({
      kind: 'oidc',
      defaultAccessPolicy: 'blocked',
      groups: [{ groupName: 'family', policy: 'auto', seenMemberCount: 4, lastSeenAt: null }],
      knownGroups: [],
    });

    const toggle = await screen.findByRole('switch', { name: 'Restrict sign-in by group' });

    expect(screen.queryByText('Unlisted groups')).toBeNull();
    expect(screen.getByText(/4 allowed \(4 auto-create, 0 approve\)/i)).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.getByText('Manual approval active for everyone.')).toBeTruthy();
  });

  it('adds a new group inline and saves it', async () => {
    const view: SsoAccessView = {
      kind: 'oidc',
      defaultAccessPolicy: 'blocked',
      groups: [{ groupName: 'family', policy: 'auto', seenMemberCount: 4, lastSeenAt: null }],
      knownGroups: [],
    };

    vi.mocked(updateSsoAccess).mockResolvedValue({
      ...view,
      groups: [
        ...view.groups,
        { groupName: 'guests', policy: 'approve', seenMemberCount: 0, lastSeenAt: null },
      ],
    });
    renderAccess(view);

    fireEvent.click(await screen.findByRole('button', { name: 'Add group' }));
    fireEvent.change(screen.getByPlaceholderText('group-name'), { target: { value: 'guests' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateSsoAccess).toHaveBeenCalledWith({
        defaultAccessPolicy: 'blocked',
        groups: [
          { groupName: 'family', policy: 'auto' },
          { groupName: 'guests', policy: 'approve' },
        ],
      });
    });
  });

  it('disables Save when LDAP has zero allowed groups', async () => {
    renderAccess({
      kind: 'ldap',
      defaultAccessPolicy: 'blocked',
      groups: [{ groupName: 'family', policy: 'approve', seenMemberCount: 3, lastSeenAt: null }],
      knownGroups: [],
    });

    const blockedRadio = await screen.findByRole('radio', { name: 'Blocked' });

    fireEvent.click(blockedRadio);

    expect(
      screen.getByText('Allow at least one group (Approve or Auto-create) for LDAP sign-in.'),
    ).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
  });

  it('opens password confirmation modal when server returns password_confirmation_required', async () => {
    const view: SsoAccessView = {
      kind: 'oidc',
      defaultAccessPolicy: 'blocked',
      groups: [{ groupName: 'family', policy: 'approve', seenMemberCount: 2, lastSeenAt: null }],
      knownGroups: [],
    };

    vi.mocked(updateSsoAccess)
      .mockRejectedValueOnce(
        new ApiError({
          code: 'PERMISSION',
          status: 403,
          message: 'Password required',
          details: { reason: 'password_confirmation_required' },
        }),
      )
      .mockResolvedValueOnce(view);

    renderAccess(view);
    fireEvent.click(await screen.findByRole('radio', { name: 'Auto-create' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const pwInput = await screen.findByLabelText('Owner password');

    fireEvent.change(pwInput, { target: { value: 'owner-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(updateSsoAccess).toHaveBeenCalledTimes(2);
      expect(updateSsoAccess).toHaveBeenLastCalledWith({
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'family', policy: 'auto' }],
        confirmPassword: 'owner-secret',
      });
    });
  });
});
