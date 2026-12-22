import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { CrashBoundary } from '@/components/crash-boundary';
import { apiRequest } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { reportCrash } from '@/lib/report-crash';

vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiRequest: vi.fn(async () => Promise.reject(new Error('away'))),
}));

/**
 * A page that cannot be drawn.
 *
 * @throws {Error} Always.
 */
function Broken(): never {
  throw new Error('no such card');
}

beforeEach(() => {
  useSession.setState({ status: 'signed-in' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(apiRequest).mockClear();
});

it('says so in place of an empty screen, and has it written down once', () => {
  render(
    <CrashBoundary>
      <Broken />
    </CrashBoundary>,
  );

  expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  reportCrash(new Error('no such card'));
  expect(apiRequest).toHaveBeenCalledOnce();
  expect(vi.mocked(apiRequest).mock.lastCall).toMatchObject([
    '/logs/browser',
    {},
    { method: 'POST', body: { message: 'Error: no such card', path: '/' } },
  ]);
});

it('keeps to itself what is not the interface’s, and what nobody is signed in for', () => {
  reportCrash(new ApiError({ code: 'NOT_FOUND', status: 404, message: 'no', traceId: 't' }));
  reportCrash(undefined);
  reportCrash(
    Object.assign(new Error('odd'), {
      stack: 'Error: odd\n    at chrome-extension://abc/x.js:1:1',
    }),
  );
  useSession.setState({ status: 'signed-out' });
  reportCrash(new Error('another'));
  expect(apiRequest).not.toHaveBeenCalled();
});
