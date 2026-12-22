/**
 * What a package's page says before it knows, and when it never will (RULES.md 15.8).
 */
import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PACKAGE_QUERY_KEYS } from '@/extensions/api';
import { PackagePage } from '@/routes/packages/package-page';
import { renderHeld } from '@/testing/held-house';
import { aPackage } from '@/testing/package-fixtures';

const MATTER = { kind: 'package', id: 'matter', name: 'Matter' };
const HOUSE = {
  gives: {
    '/packages': { items: [aPackage(), aPackage({ id: 'matter', name: 'Matter' })] },
    '/packages/mqtt': { ...aPackage(), dependsOn: [MATTER], setup: null, config: {} },
  },
  at: '/packages/mqtt',
  route: '/packages/:packageId',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a package', () => {
  it.each(['/packages', '/containers', '/devices'])(
    'waits for %s before it says what it needs and provides',
    async (path) => {
      const { cache } = renderHeld(<PackagePage />, { ...HOUSE, holds: [path] });

      await waitFor(() => {
        expect(cache.getQueryData(PACKAGE_QUERY_KEYS.one('mqtt'))).toBeDefined();
      });
      expect(await screen.findByRole('heading', { name: 'MQTT' })).toBeTruthy();
      expect(screen.getAllByText('Loading…')).toHaveLength(1);
      expect(screen.queryByText('1 not running')).toBeNull();
      expect(screen.queryByText('About')).toBeNull();
    },
  );

  it('draws for somebody who may see neither devices nor containers', async () => {
    renderHeld(<PackagePage />, {
      ...HOUSE,
      without: ['device:read'],
      refuses: ['/containers', '/packages/available'],
    });

    expect(await screen.findByText('About')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    // Whether the index offers it was not read: it does not say that it does not.
    expect(screen.queryByText('Not in the index now')).toBeNull();
  });
});
