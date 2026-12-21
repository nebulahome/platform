/**
 * Verifies Account & security SSO, hybrid backup password, directory-managed profile lock,
 * OIDC vs LDAP two-factor copy + QR enrolment, and session auth-method chips.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionUser, SessionView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { apiRequest } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { beginTwoFactorEnrolment, fetchSessions } from '@/settings/api';

import { AccountPanel } from './account-panel';
import { SessionsPanel } from './sessions-panel';

vi.mock('@/lib/api-client', () => ({
  apiRequest: vi.fn(),
  connectSession: vi.fn(),
  collectionSchema: vi.fn(),
}));

vi.mock('@/settings/api', () => ({
  beginTwoFactorEnrolment: vi.fn(),
  changePassword: vi.fn(),
  confirmTwoFactorEnrolment: vi.fn(),
  disableTwoFactor: vi.fn(),
  fetchSessions: vi.fn(),
  removeAvatar: vi.fn(),
  revokeSession: vi.fn(),
  setAvatar: vi.fn(),
  updateUser: vi.fn(),
  SETTINGS_QUERY_KEYS: {
    sessions: ['settings', 'sessions'],
  },
}));

const BASE_USER: SessionUser = {
  id: '00000000-0000-4000-8000-0000000000a1',
  username: 'anna',
  email: 'anna@casa.lan',
  displayName: 'Anna Rossi',
  role: 'member',
  permissions: [],
  avatarUrl: null,
  locale: 'en',
  houseLocale: 'en',
  timezone: 'Europe/Rome',
  isTwoFactorEnabled: false,
  mustChangePassword: false,
};

const NOW = new Date('2026-12-20T12:00:00.000Z');

const SESSIONS: SessionView[] = [
  {
    id: '00000000-0000-4000-8000-000000000201',
    ipAddress: '10.0.0.10',
    userAgent: 'Mozilla/5.0 Chrome/130.0',
    createdAt: NOW,
    lastSeenAt: NOW,
    expiresAt: NOW,
    isCurrent: true,
    trusted: false,
    authMethod: 'oidc',
  },
  {
    id: '00000000-0000-4000-8000-000000000202',
    ipAddress: '10.0.0.12',
    userAgent: 'Mozilla/5.0 Firefox/130.0',
    createdAt: NOW,
    lastSeenAt: NOW,
    expiresAt: NOW,
    isCurrent: false,
    trusted: true,
    authMethod: 'password',
  },
];

/**
 * Renders AccountPanel (and optionally SessionsPanel) with the supplied session user.
 *
 * @param user - Signed-in user snapshot.
 * @param withSessions - Whether to mount SessionsPanel below AccountPanel.
 * @returns Spy for `refreshUser`.
 */
function renderAccount(user: SessionUser, withSessions = false) {
  const refreshUser = vi.fn().mockResolvedValue(undefined);

  useSession.setState({
    status: 'signed-in',
    user,
    refreshUser,
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/settings/account']}>
        <AccountPanel />
        {withSessions ? <SessionsPanel /> : null}
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { refreshUser };
}

beforeEach(() => {
  vi.mocked(apiRequest).mockReset();
  vi.mocked(fetchSessions).mockResolvedValue(SESSIONS);
  vi.mocked(beginTwoFactorEnrolment).mockResolvedValue({
    secret: 'JBSWY3DPEHPK3PXP',
    uri: 'otpauth://totp/NebulaHome:anna?secret=JBSWY3DPEHPK3PXP&issuer=NebulaHome',
  });
});

afterEach(() => {
  cleanup();
});

describe('AccountPanel', () => {
  it('shows email, linked SSO chip, locks directory-managed fields, delegates OIDC 2FA, and renders no self-unlink button', () => {
    renderAccount({
      ...BASE_USER,
      hasLocalPassword: false,
      sso: {
        providerLabel: 'Authentik',
        kind: 'oidc',
        status: 'linked',
        profileFromDirectory: true,
        allowLocalCredentials: true,
      },
    });

    expect(screen.getByText('anna@casa.lan')).toBeTruthy();
    expect(screen.getByText('Linked to Authentik')).toBeTruthy();
    expect(screen.getByText('Single sign-on')).toBeTruthy();
    expect(screen.getByText('Linked')).toBeTruthy();
    expect(screen.getByText(/Linked by the house owner/u)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /unlink/iu })).toBeNull();
    expect(screen.getByText('Via Authentik')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set up' })).toBeNull();

    const securitySection = screen.getByRole('heading', { name: 'Security' }).closest('section');

    expect(securitySection?.querySelectorAll('.size-9')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));

    expect(
      screen.getByText('Your name and email are managed by Authentik and synced automatically.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Display name').hasAttribute('disabled')).toBe(true);
    expect(screen.getByLabelText('Email').hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Choose a picture' })).toBeTruthy();
  });

  it('shows Re-verify needed warning pill when SSO status is reverify', () => {
    renderAccount({
      ...BASE_USER,
      hasLocalPassword: false,
      sso: {
        providerLabel: 'Authentik',
        kind: 'oidc',
        status: 'reverify',
        profileFromDirectory: false,
        allowLocalCredentials: true,
      },
    });

    expect(screen.getByText('Re-verify needed')).toBeTruthy();
  });

  it('says the provider manages the password when the house keeps no local passwords', () => {
    renderAccount({
      ...BASE_USER,
      hasLocalPassword: false,
      sso: {
        providerLabel: 'Authentik',
        kind: 'oidc',
        status: 'linked',
        profileFromDirectory: false,
        allowLocalCredentials: false,
      },
    });

    expect(
      screen.getByText(
        'Managed by Authentik. Local backup passwords are turned off by the house owner.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change password' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set local password' })).toBeNull();
  });

  it('shows a waiting pill while the owner has to link the account again', () => {
    renderAccount({
      ...BASE_USER,
      hasLocalPassword: false,
      sso: {
        providerLabel: 'Authentik',
        kind: 'oidc',
        status: 'relink',
        profileFromDirectory: false,
        allowLocalCredentials: true,
      },
    });

    expect(screen.getByText('Waiting for the owner')).toBeTruthy();
    expect(screen.queryByText('Linked')).toBeNull();
  });

  it('handles hybrid backup password fresh-login requirement and disabled state', async () => {
    vi.mocked(apiRequest)
      .mockRejectedValueOnce(
        new ApiError({
          code: 'PERMISSION',
          status: 403,
          message: 'Fresh SSO login required',
          details: { reason: 'fresh_sso_login_required' },
        }),
      )
      .mockRejectedValueOnce(
        new ApiError({
          code: 'CONFLICT',
          status: 409,
          message: 'Hybrid disabled',
        }),
      );

    renderAccount({
      ...BASE_USER,
      hasLocalPassword: false,
      sso: {
        providerLabel: 'Authentik',
        kind: 'oidc',
        status: 'linked',
        profileFromDirectory: true,
        allowLocalCredentials: true,
      },
    });

    expect(screen.getByText('Not set')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Set local password' }));
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'correct horse battery staple' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'correct horse battery staple' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    expect(
      await screen.findByText(
        'Sign in via Authentik within the last 10 minutes before setting a local backup password.',
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    await waitFor(() => {
      expect(
        screen.getByText(
          'Managed by Authentik. Local backup passwords are turned off by the house owner.',
        ),
      ).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: 'Set local password' })).toBeNull();
    expect(screen.getByText('Managed by SSO')).toBeTruthy();
  });

  it('saves a hybrid local backup password and refreshes the session user', async () => {
    vi.mocked(apiRequest).mockResolvedValue(undefined);
    const { refreshUser } = renderAccount({
      ...BASE_USER,
      hasLocalPassword: false,
      sso: {
        providerLabel: 'Authentik',
        kind: 'oidc',
        status: 'linked',
        profileFromDirectory: true,
        allowLocalCredentials: true,
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Set local password' }));
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'correct horse battery staple' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'correct horse battery staple' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith('/users/me/local-password', expect.anything(), {
        method: 'POST',
        body: { newPassword: 'correct horse battery staple' },
      });
      expect(refreshUser).toHaveBeenCalledTimes(1);
    });
  });

  it('shows Enabled pill when two-factor authentication is active', () => {
    renderAccount({
      ...BASE_USER,
      isTwoFactorEnabled: true,
    });

    expect(screen.getByText('Enabled')).toBeTruthy();
  });

  it('keeps LDAP TOTP setup with non-required copy and renders a QR code during enrolment', async () => {
    renderAccount({
      ...BASE_USER,
      hasLocalPassword: true,
      sso: {
        providerLabel: 'Corp LDAP',
        kind: 'ldap',
        status: 'linked',
        profileFromDirectory: true,
        allowLocalCredentials: true,
      },
    });

    expect(screen.queryByText(/required/iu)).toBeNull();
    expect(screen.getByText(/Optional\. Add an authenticator app/u)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Set up' }));

    expect(await screen.findByRole('img', { name: 'Authenticator setup QR code' })).toBeTruthy();
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
  });

  it('renders auth method chips on sessions', async () => {
    renderAccount(BASE_USER, true);

    const sessionsSection = screen.getByRole('heading', { name: 'Sessions' }).closest('section');

    expect(sessionsSection).not.toBeNull();

    if (sessionsSection !== null) {
      expect(await within(sessionsSection).findByText('OIDC')).toBeTruthy();
      expect(within(sessionsSection).getByText('Password')).toBeTruthy();
    }
  });
});
