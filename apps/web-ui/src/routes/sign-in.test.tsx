/**
 * Tests for the sign-in form: local password login, LDAP hint, OIDC redirect hand-off,
 * unreachable provider notices, structured failure reasons, and anti-enumeration guarantees.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ssoStartRequestSchema } from '@nebulahome/contracts';

import { readSsoBrowserToken } from '@/auth/api';
import { useSession } from '@/auth/session-store';
import { ApiError } from '@/lib/api-error';
import { SignInForm } from '@/routes/sign-in';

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

/**
 * Stubs `location.assign` while keeping readable URL properties intact.
 *
 * @returns Spy function invoked on navigation.
 */
function stubLocationAssign() {
  const assign = vi.fn<(url: string) => void>();

  vi.stubGlobal('location', {
    href: 'http://localhost:5173/sign-in',
    origin: 'http://localhost:5173',
    pathname: '/sign-in',
    search: '',
    hash: '',
    assign,
  });

  return assign;
}

/**
 * Renders `SignInForm` inside a `MemoryRouter` at the given path.
 *
 * @param at - Initial route entry including optional query string.
 */
function renderForm(at = '/sign-in'): void {
  render(
    <MemoryRouter initialEntries={[at]}>
      <SignInForm />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  globalThis.sessionStorage.clear();
  globalThis.localStorage.clear();
  useSession.setState({
    status: 'signed-out',
    user: undefined,
    accessToken: null,
    challengeId: null,
    pendingReturnTo: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SignInForm', () => {
  it('keeps the password form usable when /auth/methods fails to load', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(json(500, {})));

    const signInSpy = vi.fn(async () => Promise.resolve(false));

    useSession.setState({ signInWithPassword: signInSpy });
    renderForm();

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(signInSpy).toHaveBeenCalledWith('alice', 'secret-password');
    });
    expect(screen.queryByText('or')).toBeNull();
  });

  it('shows field-level validation errors without calling the server', () => {
    vi.stubGlobal('fetch', () => Promise.resolve(json(200, { local: true, sso: null })));
    const signInSpy = vi.fn(async () => Promise.resolve(false));

    useSession.setState({ signInWithPassword: signInSpy });
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your username.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(signInSpy).not.toHaveBeenCalled();
  });

  it('does not leak SSO hints on generic credential failures (anti-enumeration)', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        json(200, {
          local: true,
          sso: { kind: 'oidc', label: 'Casa SSO', isReachable: true, buttonVisible: true },
        }),
      ),
    );
    useSession.setState({
      signInWithPassword: async () =>
        Promise.reject(
          new ApiError({
            code: 'AUTHENTICATION',
            status: 401,
            message: 'Invalid username or password',
          }),
        ),
    });

    renderForm();

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const error = await screen.findByRole('alert');

    expect(error.textContent).toBe('Invalid username or password');
    expect(error.textContent.toLowerCase()).not.toContain('sso');
  });

  it('shows the LDAP domain hint when LDAP is active and reachable', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        json(200, {
          local: true,
          sso: { kind: 'ldap', label: 'CASA', isReachable: true, buttonVisible: false },
          ldapHint: 'Use your CASA directory account.',
        }),
      ),
    );

    renderForm();

    expect(await screen.findByText('Use your CASA directory account.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Continue with/i })).toBeNull();
  });

  it('shows an unreachable notice when LDAP is down', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        json(200, {
          local: true,
          sso: { kind: 'ldap', label: 'CASA', isReachable: false, buttonVisible: false },
        }),
      ),
    );

    renderForm();

    expect(
      await screen.findByText(
        'CASA is not answering right now. Only the house owner and local accounts can sign in.',
      ),
    ).toBeTruthy();
  });

  it('starts an OIDC flow with a hashed sessionStorage browser token and preserves returnTo', async () => {
    const assign = stubLocationAssign();
    let capturedBody: string | undefined;

    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/methods')) {
        return Promise.resolve(
          json(200, {
            local: true,
            sso: {
              kind: 'oidc',
              label: 'Microsoft 365 - Casa Rossi Family Identity',
              isReachable: true,
              buttonVisible: true,
            },
          }),
        );
      }

      if (url.endsWith('/auth/sso/start')) {
        capturedBody = typeof init?.body === 'string' ? init.body : undefined;

        return Promise.resolve(
          json(200, {
            authorizationUrl: 'https://idp.example.test/authorize?state=abc',
            flowId: 'flow-1',
          }),
        );
      }

      return Promise.resolve(json(404, {}));
    });

    renderForm('/sign-in?returnTo=%2Fdevices');

    const ssoButton = await screen.findByRole('button', {
      name: 'Continue with Microsoft 365 - Casa Rossi Family Identity',
    });

    expect(ssoButton.className).toContain('bg-primary-soft');
    expect(screen.getByText('or')).toBeTruthy();
    fireEvent.click(ssoButton);

    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('https://idp.example.test/authorize?state=abc');
    });

    const token = readSsoBrowserToken();

    expect(token).not.toBeNull();
    expect(token?.length).toBeGreaterThanOrEqual(43);

    const parsed = ssoStartRequestSchema.parse(JSON.parse(capturedBody ?? '{}'));

    expect(parsed.browserTokenHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(parsed.returnTo).toBe('/devices');
  });

  it('shows a warning note and disables the OIDC button when the provider is unreachable', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        json(200, {
          local: true,
          sso: { kind: 'oidc', label: 'Casa SSO', isReachable: false, buttonVisible: true },
        }),
      ),
    );

    renderForm();

    const ssoButton = await screen.findByRole('button', { name: 'Continue with Casa SSO' });

    expect(ssoButton).toHaveProperty('disabled', true);
    expect(
      screen.getByText(
        'Casa SSO is not answering right now. Only the house owner and local accounts can sign in.',
      ),
    ).toBeTruthy();
  });

  it('renders structured post-bind notices for pending, disabled, not authorized, and unreachable', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        json(200, {
          local: true,
          sso: { kind: 'ldap', label: 'CASA', isReachable: true, buttonVisible: false },
        }),
      ),
    );

    const cases = [
      {
        reason: 'pending_approval',
        expected:
          'Your sign-in worked, and the house owner now sees your request in Users. Try again once approved.',
      },
      {
        reason: 'account_disabled',
        expected: 'Your account is turned off for this house. Ask the house owner for help.',
      },
      {
        reason: 'not_authorized',
        expected: 'Your account is not in a group permitted to access this house.',
      },
      {
        reason: 'provider_unreachable',
        expected:
          'CASA is not answering right now. Only the house owner and local accounts can sign in.',
      },
    ] as const;

    for (const testCase of cases) {
      useSession.setState({
        signInWithPassword: async () =>
          Promise.reject(
            new ApiError({
              code: 'PERMISSION',
              status: 403,
              message: 'Blocked',
              details: { reason: testCase.reason },
            }),
          ),
      });

      const view = render(
        <MemoryRouter initialEntries={['/sign-in']}>
          <SignInForm />
        </MemoryRouter>,
      );

      await screen.findByText('Your CASA domain account works here.');
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alice' } });
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'valid-pass' } });
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

      expect(await screen.findByText(testCase.expected)).toBeTruthy();
      view.unmount();
    }
  });
});
