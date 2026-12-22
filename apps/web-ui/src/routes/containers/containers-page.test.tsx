/**
 * The containers grid: what each tile says and what may be done from it. The API module is stood
 * in for.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContainersView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  controlCompose,
  controlContainer,
  dismissInstall,
  fetchContainers,
} from '@/containers/api';
import { fetchVendors } from '@/library/api';
import { composeOf, containerSummary } from '@/testing/container-fixtures';
import { aVendor } from '@/testing/fixtures';

import { ContainersPage } from './containers-page';

vi.mock(import('@/containers/api'), async (load) => ({
  ...(await load()),
  controlCompose: vi.fn(async () => Promise.resolve()),
  controlContainer: vi.fn(),
  dismissInstall: vi.fn(async () => Promise.resolve()),
  fetchContainers: vi.fn(),
}));

vi.mock(import('@/library/api'), async (load) => ({
  ...(await load()),
  fetchVendors: vi.fn(),
}));

/** A container that was stopped. */
const STOPPED = { state: 'exited', cpuPercent: null, memoryUsedBytes: null } as const;

/**
 * What the machine runs.
 *
 * @param view - What differs from a machine with Docker and nothing on it.
 * @returns The view.
 */
function machine(view: Partial<ContainersView>): ContainersView {
  return {
    docker: {
      isAvailable: true,
      version: '29.1.2',
      apiVersion: '1.52',
      reason: null,
      platformNetwork: 'bridge',
      composeVersion: '2.41.0',
    },
    items: [],
    installs: [],
    composeOperations: [],
    ...view,
  };
}

/**
 * Renders the page for somebody.
 *
 * @param permissions - What they may do.
 */
function renderPage(permissions: readonly string[]): void {
  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia Carli',
      role: 'owner',
      permissions: permissions.map((key) => ({ key, scope: '*', effect: 'allow' as const })),
      avatarUrl: null,
      locale: 'en',
      houseLocale: 'en',
      timezone: 'Europe/Rome',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
    },
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/containers']}>
        <ContainersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * The tile of something, by its name.
 *
 * @param name - What it is called.
 * @returns The tile.
 */
async function tileOf(name: string): Promise<HTMLElement> {
  return (await screen.findByText(name)).closest('li') as HTMLElement;
}

beforeEach(() => {
  vi.mocked(controlContainer).mockReset();
  vi.mocked(fetchVendors).mockResolvedValue([]);
});

describe('a container’s tile', () => {
  it('leads to its page, and tells its image to the pointer', async () => {
    vi.mocked(fetchContainers).mockResolvedValue(machine({ items: [containerSummary()] }));
    renderPage(['container:read']);

    const link = await screen.findByRole('link', { name: 'Adguard' });

    expect(link.getAttribute('href')).toBe('/containers/adguard');
    expect(link.title).toBe('adguard/adguardhome:v0.107.60');
    expect((await tileOf('Adguard')).textContent).toContain('Running · v0.107.60');
  });

  it('starts a stopped one', async () => {
    const stopped = containerSummary(STOPPED);

    vi.mocked(fetchContainers).mockResolvedValue(machine({ items: [stopped] }));
    vi.mocked(controlContainer).mockResolvedValue(containerSummary());
    renderPage(['container:read', 'container:control']);

    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));

    await waitFor(() => {
      expect(controlContainer).toHaveBeenCalledWith('adguard', 'start');
    });
  });

  it('offers no Start for one an integration runs, nor to whoever may only look', async () => {
    const managed = containerSummary({
      ...STOPPED,
      name: 'z2m',
      displayName: 'Zigbee2MQTT',
      refusal: 'managed',
      managedBy: {
        ownerKind: 'vendor',
        vendorId: 'zigbee2mqtt',
        dependencyId: 'bridge',
        isReleased: false,
      },
    });

    vi.mocked(fetchVendors).mockResolvedValue([
      aVendor({ id: 'zigbee2mqtt', name: 'Zigbee2MQTT', logo: 'data:image/svg+xml,z2m' }),
    ]);
    vi.mocked(fetchContainers).mockResolvedValue(machine({ items: [managed] }));
    renderPage(['container:read', 'container:control', 'integration:read']);

    const tile = await tileOf('Zigbee2MQTT');

    // It carries the logo of what runs it.
    await waitFor(() => {
      expect(tile.querySelector('img')?.getAttribute('src')).toBe('data:image/svg+xml,z2m');
    });
    expect(within(tile).queryByRole('button')).toBeNull();
  });
});

describe('a compose project’s tile', () => {
  /**
   * Two services of a project, both stopped.
   *
   * @param isEditable - Whether it was deployed from here.
   * @returns Their containers.
   */
  const shop = (isEditable: boolean) =>
    ['web', 'db'].map((service) =>
      containerSummary({
        ...STOPPED,
        id: service,
        name: `shop-${service}`,
        compose: composeOf('shop', service, { isEditable }),
      }),
    );

  it('starts all of one deployed from here', async () => {
    vi.mocked(fetchContainers).mockResolvedValue(machine({ items: shop(true) }));
    renderPage(['container:read', 'container:control']);

    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));

    await waitFor(() => {
      expect(controlCompose).toHaveBeenCalledWith('shop', 'start');
    });
    // Its two containers are two, though the tile is one.
    expect(screen.getByText(/^2 containers · /u)).toBeTruthy();
  });

  it('leaves one started elsewhere to where it was', async () => {
    vi.mocked(fetchContainers).mockResolvedValue(machine({ items: shop(false) }));
    renderPage(['container:read', 'container:control']);

    expect(await tileOf('Shop')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });
});

describe('an install that failed', () => {
  it('says why, and is put away by who may install', async () => {
    vi.mocked(fetchContainers).mockResolvedValue(
      machine({
        installs: [
          {
            name: 'broken',
            image: 'ghcr.io/owner/broken:1',
            phase: 'failed',
            progress: null,
            error: 'The registry wants an account',
            startedAt: new Date(),
          },
        ],
      }),
    );
    renderPage(['container:read', 'container:install']);

    const tile = await tileOf('broken');

    expect(tile.textContent).toContain('The registry wants an account');
    fireEvent.click(within(tile).getByRole('button', { name: 'Dismiss' }));

    await waitFor(() => {
      expect(vi.mocked(dismissInstall).mock.calls[0]?.[0]).toBe('broken');
    });
  });
});
