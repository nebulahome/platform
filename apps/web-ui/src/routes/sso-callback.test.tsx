/**
 * Tests for the OIDC callback screen at `/sign-in/sso`: StrictMode single-completion guard,
 * cookie-less browser token consumption, outcome views, retry flow, and navigation back to sign in.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readSsoBrowserToken, writeSsoBrowserToken } from '@/auth/api';
import { useSession } from '@/auth/session-store';
import {
  SsoCallback,
  ssoCallbackHeading,
  ssoCallbackLead,
  useSsoCallbackStore,
} from '@/routes/sso-callback';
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

/**
 * Prints the active route path for navigation assertions.
 *
 * @returns The probe element.
 */
function LocationProbe() {
  const location = useLocation();

  return <span data-testid="path">{`${location.pathname}${location.search}`}</span>;
}

/**
 * Stubs `location.assign` while preserving basic properties.
 *
 * @returns Spy function invoked on navigation.
 */
function stubLocationAssign() {
  const assign = vi.fn<(url: string) => void>();

  vi.stubGlobal('location', {
    href: 'http://localhost:5173/sign-in/sso',
    origin: 'http://localhost:5173',
    pathname: '/sign-in/sso',
    search: '',
    hash: '',
    assign,
  });

  return assign;
}

/**
 * Renders `SsoCallback` under `MemoryRouter`, optionally wrapped in React `StrictMode`.
 *
 * @param at - Initial route entry including optional query string.
 * @param strict - Whether to wrap the tree in React `StrictMode`.
 */
function renderCallback(at: string, strict = false): void {
  const tree = (
    <MemoryRouter initialEntries={[at]}>
      <LocationProbe />
      <SsoCallback />
    </MemoryRouter>
  );

  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

const VALID_BROWSER_TOKEN = 'a'.repeat(43);

beforeEach(() => {
  globalThis.sessionStorage.clear();
  globalThis.localStorage.clear();
  useSsoCallbackStore.getState().reset();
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

describe('SsoCallback', () => {
  it('calls /auth/sso/complete once under StrictMode, clears the token, and signs in', async () => {
    writeSsoBrowserToken(VALID_BROWSER_TOKEN);
    let completeCalls = 0;

    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/auth/methods')) {
        return Promise.resolve(
          json(200, {
            local: true,
            sso: { kind: 'oidc', label: 'Casa SSO', isReachable: true, buttonVisible: true },
          }),
        );
      }

      if (url.endsWith('/auth/sso/complete')) {
        completeCalls += 1;

        return Promise.resolve(
          json(200, {
            status: 'authenticated',
            tokens: {
              accessToken: 'oidc-access',
              tokenType: 'Bearer',
              expiresIn: 900,
              refreshToken: 'oidc-refresh',
            },
            user: {
              ...SAMPLE_OWNER,
              id: '00000000-0000-4000-8000-000000000001',
              isTwoFactorEnabled: false,
              mustChangePassword: false,
            },
            returnTo: '/devices',
          }),
        );
      }

      return Promise.resolve(json(404, {}));
    });

    renderCallback('/sign-in/sso?flow=strict-flow-1', true);

    await waitFor(() => {
      expect(useSession.getState().status).toBe('signed-in');
    });

    expect(completeCalls).toBe(1);
    expect(readSsoBrowserToken()).toBeNull();
    expect(useSession.getState().accessToken).toBe('oidc-access');
    expect(useSession.getState().pendingReturnTo).toBe('/devices');
    expect(globalThis.localStorage.getItem('nebula.refresh-token')).toBe('oidc-refresh');
  });

  it('transitions to password-change-required when mustChangePassword is true', async () => {
    writeSsoBrowserToken(VALID_BROWSER_TOKEN);

    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/auth/sso/complete')) {
        return Promise.resolve(
          json(200, {
            status: 'authenticated',
            tokens: {
              accessToken: 'oidc-temp',
              tokenType: 'Bearer',
              expiresIn: 900,
              refreshToken: 'oidc-refresh',
            },
            user: {
              ...SAMPLE_OWNER,
              id: '00000000-0000-4000-8000-000000000001',
              isTwoFactorEnabled: false,
              mustChangePassword: true,
            },
            returnTo: '/settings',
          }),
        );
      }

      return Promise.resolve(json(200, { local: true, sso: null }));
    });

    renderCallback('/sign-in/sso?flow=temp-pw-flow');

    await waitFor(() => {
      expect(useSession.getState().status).toBe('password-change-required');
    });
    expect(useSession.getState().pendingReturnTo).toBe('/settings');
  });

  it('renders pending, disabled, not-allowed, and unreachable outcome screens without duplicate notes', async () => {
    const outcomes = [
      {
        reason: 'pending_approval',
        view: 'pending',
        title: 'Waiting for approval',
        subtitle:
          'Casa SSO signed you in, and the house owner now sees your request in Users. Try again once approved.',
        button: 'Back to sign in',
      },
      {
        reason: 'account_disabled',
        view: 'disabled',
        title: 'Account turned off',
        subtitle:
          'Your account is not currently allowed to sign in to this house. Ask the house owner or check your status with Casa SSO.',
        button: 'Back to sign in',
      },
      {
        reason: 'not_authorized',
        view: 'not-allowed',
        title: 'Not authorized',
        subtitle:
          'Your Casa SSO account is not in a group permitted to access this house. Ask the house owner if you should have access.',
        button: 'Back to sign in',
      },
      {
        reason: 'provider_unreachable',
        view: 'unreachable',
        title: "Casa SSO isn't answering",
        subtitle:
          'Single sign-on is temporarily unavailable. If you are the house owner or have a local-only account, you can still sign in with your Nebula password.',
        button: 'Sign in with local password',
      },
    ] as const;

    for (const outcome of outcomes) {
      writeSsoBrowserToken(VALID_BROWSER_TOKEN);
      vi.stubGlobal('fetch', (url: string) => {
        if (url.endsWith('/auth/methods')) {
          return Promise.resolve(
            json(200, {
              local: true,
              sso: { kind: 'oidc', label: 'Casa SSO', isReachable: true, buttonVisible: true },
            }),
          );
        }

        if (url.endsWith('/auth/sso/complete')) {
          return Promise.resolve(json(200, { status: 'outcome', reason: outcome.reason }));
        }

        return Promise.resolve(json(404, {}));
      });

      const rendered = render(
        <MemoryRouter initialEntries={[`/sign-in/sso?flow=flow-${outcome.view}`]}>
          <LocationProbe />
          <SsoCallback />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(useSsoCallbackStore.getState().view).toBe(outcome.view);
      });
      await waitFor(() => {
        expect(useSsoCallbackStore.getState().providerLabel).toBe('Casa SSO');
      });

      expect(ssoCallbackHeading(outcome.view, 'Casa SSO')).toEqual({
        title: outcome.title,
        subtitle: outcome.subtitle,
      });
      expect(ssoCallbackLead(outcome.view)).toBeTruthy();
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.queryByRole('note')).toBeNull();
      if (outcome.view === 'pending') {
        expect(screen.getByText('Casa SSO')).toBeTruthy();
      }

      fireEvent.click(screen.getByRole('button', { name: outcome.button }));
      expect(screen.getByTestId('path').textContent).toBe('/sign-in');
      rendered.unmount();
    }
  });

  it('uses polished copy for completing and error headings', () => {
    expect(ssoCallbackHeading('completing', 'Casa SSO')).toEqual({
      title: 'Finishing sign-in',
      subtitle: 'Verifying your identity with Casa SSO…',
    });
    expect(ssoCallbackHeading('error', 'Casa SSO').title).toBe("Sign-in couldn't finish");
    expect(ssoCallbackLead('completing')).toBeTruthy();
    expect(ssoCallbackLead('error')).toBeTruthy();
  });

  it('shows the error state when flow or browser token is missing and supports retrying', async () => {
    const assign = stubLocationAssign();

    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/auth/methods')) {
        return Promise.resolve(
          json(200, {
            local: true,
            sso: { kind: 'oidc', label: 'Casa SSO', isReachable: true, buttonVisible: true },
          }),
        );
      }

      if (url.endsWith('/auth/sso/start')) {
        return Promise.resolve(
          json(200, {
            authorizationUrl: 'https://idp.example.test/authorize?retry=1',
            flowId: 'retry-flow',
          }),
        );
      }

      return Promise.resolve(json(404, {}));
    });

    renderCallback('/sign-in/sso?flow=missing-secret');

    await waitFor(() => {
      expect(useSsoCallbackStore.getState().view).toBe('error');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('https://idp.example.test/authorize?retry=1');
    });
  });

  it('handles ?error=... query parameters without calling /auth/sso/complete', async () => {
    const fetchSpy = vi.fn<(url: string) => Promise<Response>>(() =>
      Promise.resolve(json(200, { local: true, sso: null })),
    );

    vi.stubGlobal('fetch', fetchSpy);

    renderCallback('/sign-in/sso?error=access_denied');

    await waitFor(() => {
      expect(useSsoCallbackStore.getState().view).toBe('error');
    });

    expect(fetchSpy.mock.calls.some(([url]) => url.endsWith('/auth/sso/complete'))).toBe(false);
  });

  it('handles ?reason=... query parameters without calling /auth/sso/complete', async () => {
    const fetchSpy = vi.fn<(url: string) => Promise<Response>>(() =>
      Promise.resolve(json(200, { local: true, sso: null })),
    );

    vi.stubGlobal('fetch', fetchSpy);

    renderCallback('/sign-in/sso?reason=pending_approval');

    await waitFor(() => {
      expect(useSsoCallbackStore.getState().view).toBe('pending');
    });

    expect(fetchSpy.mock.calls.some(([url]) => url.endsWith('/auth/sso/complete'))).toBe(false);
  });
});
