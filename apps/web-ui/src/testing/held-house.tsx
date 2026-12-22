/**
 * A house that answers only what a test lets it: what a page says before its answers are here.
 *
 * The pages ask through their own API modules, down to `fetch`, so nothing about how they read is
 * stood in for.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { aDevice, aTag, anArea, anEntity, aVendor } from '@/testing/fixtures';

/** The id of the house's one device. */
export const HELD_DEVICE_ID = '00000000-0000-4000-8000-000000000001';

/** Its areas' ids: the house, and the floor its one room is on. */
const HOUSE_ID = '00000000-0000-4000-8000-00000000a001';
const FLOOR_ID = '00000000-0000-4000-8000-00000000a002';

/** What the house has: one of each thing, everywhere the same. */
const ANSWERS: Readonly<Record<string, unknown>> = {
  '/devices': {
    items: [aDevice({ id: HELD_DEVICE_ID, name: 'Garage relay', vendorId: 'shelly' })],
  },
  '/entities': { items: [anEntity()] },
  '/areas': {
    items: [
      anArea(HOUSE_ID, 'house', null, { key: 'house', name: 'House' }),
      anArea(FLOOR_ID, 'floor', HOUSE_ID, { key: 'ground', name: 'Ground floor' }),
      anArea('00000000-0000-4000-8000-00000000a003', 'room', FLOOR_ID, {
        key: 'kitchen',
        name: 'Kitchen',
      }),
    ],
  },
  '/tags': { items: [aTag('outdoor')] },
  '/integrations/vendors': { items: [aVendor()] },
};

/** What a test changes. */
export type HeldHouseOptions = {
  /** What is never answered. */
  readonly holds?: readonly string[];

  /** What is refused, as it is to a role that may not read it. */
  readonly refuses?: readonly string[];

  /** Whole answers in place of the house's own, or beside them. */
  readonly gives?: Readonly<Record<string, unknown>>;

  /** The address, and the route it is read by. */
  readonly at?: string;
  readonly route?: string;
};

/**
 * Draws a page over the house.
 *
 * @param page - The page.
 * @param options - See {@link HeldHouseOptions}.
 * @returns What is drawn, and the cache under it.
 */
export function renderHeld(
  page: ReactNode,
  options: HeldHouseOptions = {},
): RenderResult & { readonly cache: QueryClient } {
  const { holds = [], refuses = [], gives = {}, at = '/', route = '*' } = options;
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const answers = { ...ANSWERS, ...gives };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = new URL(input, 'http://house').pathname.replace('/api/v1', '');

      if (holds.includes(path)) {
        return new Promise<Response>(() => undefined);
      }

      if (refuses.includes(path)) {
        return Promise.resolve(
          Response.json(
            {
              error: {
                code: 'PERMISSION',
                message: 'You are not allowed to do that',
                traceId: '0'.repeat(32),
              },
            },
            { status: 403 },
          ),
        );
      }

      return Promise.resolve(Response.json(answers[path] ?? { items: [] }));
    }),
  );
  useSession.setState({
    status: 'signed-in',
    accessToken: 'pretend',

    /**
     * Lets everything be tried: what is refused is refused by the house.
     *
     * @returns True.
     */
    can: () => true,
  });

  return {
    cache,
    ...render(
      <QueryClientProvider client={cache}>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route path={route} element={page} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}
