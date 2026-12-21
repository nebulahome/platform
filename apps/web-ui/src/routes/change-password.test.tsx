/**
 * Tests for the mandatory password-change screen at `/sign-in/change-password`.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { ChangePasswordFooter, ChangePasswordForm } from '@/routes/change-password';
import { SAMPLE_OWNER } from '@/testing/backup-samples';

/**
 * Builds a JSON response.
 *
 * @param status - HTTP status code.
 * @param body - Response payload to serialize.
 * @returns A JSON `Response`.
 */
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  useSession.setState({
    status: 'password-change-required',
    user: { ...SAMPLE_OWNER, mustChangePassword: true },
    accessToken: 'temp-token',
    challengeId: null,
    pendingReturnTo: '/devices',
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ChangePasswordForm', () => {
  it('validates empty current password, weak new password, same password, and mismatch', () => {
    const fetchSpy = vi.fn();

    vi.stubGlobal('fetch', fetchSpy);
    render(<ChangePasswordForm />);

    fireEvent.click(screen.getByRole('button', { name: 'Save & continue' }));
    expect(screen.getByText('Enter your current or temporary password.')).toBeTruthy();
    expect(screen.getByText('Choose a password that meets the requirement above.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Current or temporary password'), {
      target: { value: 'temporary-password-123' },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'temporary-password-123' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'different-password-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save & continue' }));

    expect(screen.getByText('Choose a different password from your current one.')).toBeTruthy();
    expect(screen.getByText('Passwords do not match.')).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('submits the new password and refreshes the session into signed-in', async () => {
    let sentBody: string | undefined;

    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.endsWith('/users/me/password')) {
        sentBody = typeof init?.body === 'string' ? init.body : undefined;

        return Promise.resolve(new Response(null, { status: 204 }));
      }

      if (url.endsWith('/auth/session')) {
        return Promise.resolve(
          json(200, {
            ...SAMPLE_OWNER,
            id: '00000000-0000-4000-8000-000000000001',
            isTwoFactorEnabled: false,
            mustChangePassword: false,
          }),
        );
      }

      return Promise.resolve(json(404, {}));
    });

    render(<ChangePasswordForm />);

    fireEvent.change(screen.getByLabelText('Current or temporary password'), {
      target: { value: 'temp-password-value' },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'my-brand-new-strong-pass' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'my-brand-new-strong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save & continue' }));

    await waitFor(() => {
      expect(useSession.getState().status).toBe('signed-in');
    });

    expect(JSON.parse(sentBody ?? '{}')).toEqual({
      currentPassword: 'temp-password-value',
      newPassword: 'my-brand-new-strong-pass',
    });
    expect(useSession.getState().user?.mustChangePassword).toBe(false);
  });

  it('shows authentication errors on the current password field', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        json(401, {
          error: {
            code: 'AUTHENTICATION',
            message: 'Current password is incorrect',
            traceId: 'trace-1',
          },
        }),
      ),
    );

    render(<ChangePasswordForm />);

    fireEvent.change(screen.getByLabelText('Current or temporary password'), {
      target: { value: 'wrong-temp-pass' },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'my-brand-new-strong-pass' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'my-brand-new-strong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save & continue' }));

    expect(await screen.findByText('Current password is incorrect')).toBeTruthy();
    expect(useSession.getState().status).toBe('password-change-required');
  });

  it('offers a Sign out escape hatch in the footer', async () => {
    const signOutSpy = vi.fn(async () => Promise.resolve());

    useSession.setState({ signOut: signOutSpy });
    render(<ChangePasswordFooter />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(signOutSpy).toHaveBeenCalledTimes(1);
    });
  });
});
