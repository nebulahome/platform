/**
 * The automations page and the editor share a cache. An automation switched on from its row and
 * then opened must open switched on: the editor reads the automation under its own key, and a
 * copy of it left there from before the flip is what it would start from - and save back.
 *
 * The API module is stood in for; the cache and the router are the real ones.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AutomationView } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import {
  createAutomation,
  deleteAutomation,
  fetchAreas,
  fetchAutomations,
  fetchDevices,
  fetchEntities,
  fetchIcons,
  fetchScenes,
  fetchTags,
  updateAutomation,
} from '@/library/api';
import { useLive } from '@/live/live-store';

import { AutomationsPage } from './automations-page';

vi.mock('@/library/api', () => ({
  createAutomation: vi.fn(),
  triggerAutomation: vi.fn(),
  fetchAreas: vi.fn(),
  fetchAutomations: vi.fn(),
  fetchDevices: vi.fn(),
  fetchEntities: vi.fn(),
  fetchIcons: vi.fn(),
  fetchScenes: vi.fn(),
  fetchTags: vi.fn(),
  updateAutomation: vi.fn(),
  deleteAutomation: vi.fn(),
  LIBRARY_QUERY_KEYS: {
    areas: ['library', 'areas'],
    automations: ['library', 'automations'],
    devices: ['library', 'devices'],
    entities: ['library', 'entities'],
    icons: ['library', 'icons'],
    scenes: ['library', 'scenes'],
    tags: ['library', 'tags'],
  },
}));

/** An automation that is turned off. */
const EVENING: AutomationView = {
  id: '00000000-0000-4000-8000-0000000000e1',
  key: 'evening_lights',
  name: 'Evening lights',
  description: '',
  definition: { triggers: [{ type: 'manual' }], then: [{ type: 'stop' }] },
  mode: 'single',
  maxRuntimeMs: 300_000,
  isEnabled: false,
  lastTriggeredAt: null,
  lastRun: null,
  icon: null,
  recentRuns: [],
  missing: { entities: [], areas: [], tags: [] },
};

/**
 * Where a test lands when the page opens the editor: the address and what it was handed.
 *
 * @returns The landing.
 */
function Opened() {
  const location = useLocation();

  return <p data-testid="opened">{`${location.pathname} ${JSON.stringify(location.state)}`}</p>;
}

/** Where the editor reads it. */
const EDITOR_KEY = ['library', 'automations', EVENING.id];

/**
 * Renders the page with an owner signed in, over a cache that already holds the automation as
 * the editor last read it.
 *
 * @param at - The address the page opens on.
 * @returns The cache.
 */
function renderPage(at = '/automations'): QueryClient {
  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia Carli',
      role: 'owner',
      permissions: [{ key: 'automation:write', scope: '*', effect: 'allow' }],
      avatarUrl: null,
      locale: 'it',
      houseLocale: 'en',
      timezone: 'Europe/Rome',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
    },
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  client.setQueryData(EDITOR_KEY, EVENING);

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/automations" element={<AutomationsPage />} />
          <Route path="/automations/:id" element={<Opened />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return client;
}

beforeEach(() => {
  useLive.getState().reset();
  vi.mocked(fetchAreas).mockResolvedValue([]);
  vi.mocked(fetchAutomations).mockResolvedValue([EVENING]);
  vi.mocked(fetchDevices).mockResolvedValue([]);
  vi.mocked(fetchEntities).mockResolvedValue([]);
  vi.mocked(fetchIcons).mockResolvedValue([]);
  vi.mocked(fetchScenes).mockResolvedValue([]);
  vi.mocked(fetchTags).mockResolvedValue([]);
  vi.mocked(updateAutomation).mockImplementation((automationId, request) =>
    Promise.resolve({
      ...EVENING,
      id: automationId,
      ...(request.isEnabled === undefined ? {} : { isEnabled: request.isEnabled }),
    }),
  );
  vi.mocked(deleteAutomation).mockResolvedValue(EVENING);
});

const PAUSED: AutomationView = {
  ...EVENING,
  id: '00000000-0000-4000-8000-0000000000e9',
  key: 'morning_blinds',
  name: 'Morning blinds',
  isEnabled: false,
  pausedReason: 'creator_deactivated',
  createdBy: {
    id: '00000000-0000-4000-8000-0000000000a1',
    displayName: 'Anna Rossi',
    username: 'anna',
    isActive: false,
  },
};

describe('the header', () => {
  it('puts New automation in the search and Import behind the menu', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'More' }));

    expect(screen.queryByRole('menuitem', { name: /Import/u })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'New automation' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: /Paused/u })).toBeNull();
  });

  it('shows a Paused toggle chip without any header banner when creator-paused automations exist', async () => {
    vi.mocked(fetchAutomations).mockResolvedValue([EVENING, PAUSED]);
    renderPage();

    const pausedChip = await screen.findByRole('button', { name: /Paused\s*1/u });

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByText('Evening lights')).toBeTruthy();
    expect(screen.getByText('Morning blinds')).toBeTruthy();

    fireEvent.click(pausedChip);

    await waitFor(() => {
      expect(screen.queryByText('Evening lights')).toBeNull();
      expect(screen.getByText('Morning blinds')).toBeTruthy();
      expect(pausedChip.getAttribute('aria-pressed')).toBe('true');
    });

    fireEvent.click(pausedChip);

    await waitFor(() => {
      expect(screen.getByText('Evening lights')).toBeTruthy();
      expect(pausedChip.getAttribute('aria-pressed')).toBe('false');
    });
  });

  it('draws no chips under the header for a set facet', async () => {
    renderPage('/automations?status=off');

    await screen.findByRole('switch', { name: 'Evening lights enabled' });

    expect(screen.queryByRole('button', { name: /^Remove /u })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
  });
});

describe('the headings', () => {
  it('sort the table from every one, and say which way', async () => {
    renderPage();

    await screen.findByRole('switch', { name: 'Evening lights enabled' });

    const headings = screen.getAllByRole('columnheader');

    expect(headings.map((heading) => heading.textContent)).toEqual([
      'Name',
      'Last run',
      'Mode',
      'Enabled',
    ]);
    expect(headings[0]?.getAttribute('aria-sort')).toBe('ascending');

    fireEvent.click(screen.getByRole('button', { name: /^Sort by enabled/iu }));

    await waitFor(() => {
      expect(headings[3]?.getAttribute('aria-sort')).toBe('ascending');
    });
    expect(headings[0]?.getAttribute('aria-sort')).toBe('none');
  });
});

describe('turning an automation on from its row', () => {
  it('writes the answer where the editor reads it', async () => {
    const client = renderPage();

    fireEvent.click(await screen.findByRole('switch', { name: 'Evening lights enabled' }));

    await waitFor(() => {
      expect(client.getQueryData<AutomationView>(EDITOR_KEY)?.isEnabled).toBe(true);
    });
    expect(updateAutomation).toHaveBeenCalledWith(EVENING.id, { isEnabled: true });
  });

  it('forgets a deleted automation where the editor reads it', async () => {
    const client = renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'More for Evening lights' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete/u }));
    fireEvent.click(await screen.findByRole('button', { name: /^Delete/u }));

    await waitFor(() => {
      expect(client.getQueryData(EDITOR_KEY)).toBeUndefined();
    });
  });
});

describe('a row’s menu', () => {
  it('copies an automation off, under its name and (copy), at a key nobody has', async () => {
    vi.mocked(createAutomation).mockImplementation((body) => {
      const copy: AutomationView = {
        ...EVENING,
        id: '00000000-0000-4000-8000-0000000000e2',
        key: body.key,
        name: body.name,
        isEnabled: body.isEnabled,
      };

      return Promise.resolve(copy);
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'More for Evening lights' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));

    await waitFor(() => {
      expect(createAutomation).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(createAutomation).mock.calls[0]?.[0]).toMatchObject({
      name: 'Evening lights (copy)',
      key: 'evening_lights_copy',
      isEnabled: false,
    });
  });
});

describe('turning an automation on, and back', () => {
  it('toggles the automation without emitting an info toast', async () => {
    const said = vi.spyOn(toast, 'info');
    let current = EVENING;

    vi.mocked(fetchAutomations).mockImplementation(() => Promise.resolve([current]));
    vi.mocked(updateAutomation).mockImplementation((id, body) => {
      if (id === EVENING.id && body.isEnabled !== undefined) {
        current = { ...current, isEnabled: body.isEnabled };
      }

      return Promise.resolve(current);
    });

    renderPage();

    const toggle = await screen.findByRole('switch', { name: 'Evening lights enabled' });

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(updateAutomation).toHaveBeenLastCalledWith(EVENING.id, { isEnabled: true });
      expect(toggle.getAttribute('aria-checked')).toBe('true');
    });
    expect(said).not.toHaveBeenCalled();

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(updateAutomation).toHaveBeenLastCalledWith(EVENING.id, { isEnabled: false });
      expect(toggle.getAttribute('aria-checked')).toBe('false');
    });
    expect(said).not.toHaveBeenCalled();
  });
});

describe('an empty house', () => {
  it('starts the editor from one of three starters', async () => {
    vi.mocked(fetchAutomations).mockResolvedValue([]);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Goodnight/u }));

    expect((await screen.findByTestId('opened')).textContent).toMatch(
      /^\/automations\/new .*"starter":"goodnight"/u,
    );
  });
});
