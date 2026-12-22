/**
 * What a dashboard says before it knows: nothing of what its cards show, above all not that it was
 * removed - and what a guest sees, who may not read the devices at all.
 */
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DASHBOARD_QUERY_KEYS } from '@/dashboard/api';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { DashboardEditorPage } from '@/routes/dashboard/dashboard-editor-page';
import { DashboardPage } from '@/routes/dashboard/dashboard-page';
import { renderHeld, type HeldHouseOptions } from '@/testing/held-house';

/** The dashboard, with a card of the house's one entity and three that read something of their own. */
const DASHBOARD_ID = '00000000-0000-4000-8000-0000000000d1';
const DASHBOARD = {
  id: DASHBOARD_ID,
  name: 'Home',
  icon: null,
  layout: {
    cards: [
      {
        id: 'relaycard1',
        type: 'entity',
        entityId: 'switch.garage_relay',
        title: null,
        icon: null,
        range: null,
        x: 0,
        y: 0,
        w: 1,
        h: 1,
      },
      {
        id: 'automcard1',
        type: 'automation',
        automationId: '00000000-0000-4000-8000-0000000000a1',
        title: null,
        icon: null,
        x: 1,
        y: 0,
        w: 2,
        h: 1,
      },
    ],
  },
  layoutVersion: 1,
  userIds: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

/**
 * Opens the dashboard.
 *
 * @param options - What the house holds back or refuses.
 * @returns See {@link renderHeld}.
 */
function open(options: HeldHouseOptions) {
  return renderHeld(<DashboardPage />, {
    gives: { '/dashboards': { items: [DASHBOARD] } },
    at: `/dashboards/${DASHBOARD_ID}`,
    route: '/dashboards/:dashboardId',
    ...options,
  });
}

beforeEach(() => {
  // jsdom lays nothing out; the grid measures itself, so it is told it is a desktop's width.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 0 }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a dashboard before its house is read', () => {
  it.each(['/entities', '/devices', '/scenes'])(
    'waits for %s, and removes nothing',
    async (path) => {
      const { cache } = open({ holds: [path] });

      await waitFor(() => {
        expect(cache.getQueryData(DASHBOARD_QUERY_KEYS.dashboards)).toBeDefined();
      });
      expect(screen.getByText('Loading…')).toBeTruthy();
      expect(screen.queryByText('Entity removed')).toBeNull();
    },
  );

  it('is there for a guest, who may not read the devices', async () => {
    open({
      refuses: ['/devices', '/tags', '/automations'],
      without: ['device:read', 'tag:read', 'automation:read', 'package:read', 'integration:read'],
    });

    expect(await screen.findByRole('article', { name: /Garage relay/u })).toBeTruthy();
    expect(screen.queryByText('Entity removed')).toBeNull();
  });

  it('says why when the entities could not be read', async () => {
    open({ refuses: ['/entities'] });

    expect(await screen.findByText('You are not allowed to do that')).toBeTruthy();
    expect(screen.queryByText('Entity removed')).toBeNull();
    // In the place of that card: the one that needs no entity is drawn.
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('says an entity was removed once it is known', async () => {
    open({
      gives: {
        '/dashboards': { items: [DASHBOARD] },
        '/entities': { items: [] },
      },
    });

    expect(await screen.findByText('Entity removed')).toBeTruthy();
  });
});

describe("a card that reads something of its own, the house's being there", () => {
  it('does not say its automation is gone while they are read', async () => {
    open({ holds: ['/automations'] });

    expect(await screen.findByRole('article', { name: /Garage relay/u })).toBeTruthy();
    expect(screen.queryByText('Not there any more')).toBeNull();
    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('says why it may not be shown, not that it is gone', async () => {
    open({ refuses: ['/automations'] });

    expect(await screen.findByText('You are not allowed to do that')).toBeTruthy();
    expect(screen.queryByText('Not there any more')).toBeNull();
  });
});

describe('the layout editor', () => {
  it('does not open on a house it does not know', async () => {
    renderHeld(<DashboardEditorPage />, {
      gives: { '/dashboards/manage': { items: [DASHBOARD] } },
      holds: ['/entities'],
      at: `/configuration/dashboards/${DASHBOARD_ID}/edit`,
      route: '/configuration/dashboards/:dashboardId/edit',
    });

    expect(await screen.findByRole('heading', { name: 'Layout' })).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('Entity removed')).toBeNull();
  });

  it('does not begin from the layout of the last visit while the fresh one is read', async () => {
    const { cache } = renderHeld(<DashboardEditorPage />, {
      holds: ['/dashboards/manage'],
      at: `/configuration/dashboards/${DASHBOARD_ID}/edit`,
      route: '/configuration/dashboards/:dashboardId/edit',
    });

    act(() => {
      cache.setQueryData(DASHBOARD_QUERY_KEYS.managed, [DASHBOARD]);
    });
    await waitFor(() => {
      expect(cache.getQueryData(LIBRARY_QUERY_KEYS.entities)).toBeDefined();
    });
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
  });
});
