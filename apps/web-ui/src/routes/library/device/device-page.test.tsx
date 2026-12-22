/**
 * A device's own page: the device at a glance, the facts about it, every entity it exposes with
 * what each reads, and the settings dialog behind the button in the header.
 *
 * The API module is stood in for; the live store is the real one, fed the way the channel would
 * feed it.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { entityIdSchema, type DeviceRemoval } from '@nebulahome/contracts';
import { Toaster } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { ApiError } from '@/lib/api-error';
import {
  commandEntity,
  deleteDevice,
  fetchAreas,
  fetchDeviceActivity,
  fetchDevices,
  fetchEntities,
  fetchIcons,
  fetchTags,
  fetchVendors,
  previewDeviceRemoval,
  updateDevice,
} from '@/library/api';
import { useLive } from '@/live/live-store';
import {
  EXTERIOR,
  NOZZLE_ID,
  PRINTER,
  printerEntities,
  RELAY,
  VENDORS,
} from '@/testing/printer-fixtures';

import { DevicePage } from './device-page';

vi.mock('@/library/api', () => ({
  fetchAreas: vi.fn(),
  fetchDeviceActivity: vi.fn(),
  fetchDevices: vi.fn(),
  fetchEntities: vi.fn(),
  fetchVendors: vi.fn(),
  fetchIcons: vi.fn(),
  fetchTags: vi.fn(),
  createTag: vi.fn(),
  updateDevice: vi.fn(),
  createDevice: vi.fn(),
  deleteDevice: vi.fn(),
  previewDeviceRemoval: vi.fn(),
  commandEntity: vi.fn(),
  LIBRARY_QUERY_KEYS: {
    activity: ['library', 'activity'],
    areas: ['library', 'areas'],
    aliases: ['library', 'aliases'],
    devices: ['library', 'devices'],
    entities: ['library', 'entities'],
    vendors: ['library', 'vendors'],
    icons: ['library', 'icons'],
    tags: ['library', 'tags'],
  },
}));

/**
 * Shows the address's query, for what the page asks to open over itself.
 *
 * @returns The query.
 */
function Query() {
  return <output aria-label="Query">{useLocation().search}</output>;
}

/**
 * Renders a device's page with an owner signed in.
 *
 * @param deviceId - Whose page.
 * @param permissions - What the owner holds.
 */
function renderPage(
  deviceId = 'bambu-lab-p1s',
  permissions = ['device:write', 'entity:write', 'integration:read'],
): void {
  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia Carli',
      role: 'owner',
      permissions: permissions.map((key) => ({ key, scope: '*', effect: 'allow' as const })),
      avatarUrl: null,
      locale: 'it',
      houseLocale: 'en',
      timezone: 'Europe/Rome',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
    },
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/devices/${deviceId}`]}>
        <Routes>
          <Route
            path="/devices/:deviceId"
            element={
              <>
                <DevicePage />
                <Query />
              </>
            }
          />
          <Route path="/devices" element={<p>The devices list</p>} />
        </Routes>
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * What removing the printer would do, as the API says it.
 *
 * @param fields - What to change.
 * @returns The removal: the printer alone, one automation stopping, nothing blocking.
 */
function removalOf(fields: Partial<DeviceRemoval> = {}): DeviceRemoval {
  return {
    devices: [{ id: PRINTER.id, name: PRINTER.name, model: 'P1S', entities: 1, parentId: null }],
    usedBy: {
      automations: [{ id: 'night-print', name: 'Night print' }],
      scenes: [],
      dashboards: [],
      aliases: [],
    },
    blockedBy: { aliases: [] },
    ...fields,
  };
}

/** Opens the page's menu, for somebody who may change and remove the device. */
async function openMenu(): Promise<void> {
  renderPage(PRINTER.id, ['device:write', 'device:delete', 'integration:read']);
  fireEvent.click(await screen.findByRole('button', { name: `More for ${PRINTER.name}` }));
}

beforeEach(() => {
  useLive.getState().reset();
  vi.mocked(fetchAreas).mockResolvedValue([]);
  vi.mocked(fetchDevices).mockResolvedValue([PRINTER, RELAY]);
  vi.mocked(fetchVendors).mockResolvedValue(VENDORS);
  vi.mocked(fetchIcons).mockResolvedValue([]);
  vi.mocked(fetchTags).mockResolvedValue([EXTERIOR]);
  vi.mocked(fetchEntities).mockResolvedValue(printerEntities());
});

describe('DevicePage', () => {
  it('names the device, where it comes from and what it is, with the way back', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Workshop printer', level: 1 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Devices' }).getAttribute('href')).toBe('/devices');
    expect(screen.getByRole('link', { name: 'Bambu Lab' }).getAttribute('href')).toBe(
      '/integrations/bambu-lab',
    );
    expect(screen.getByText('01P00A000000042')).toBeTruthy();
    // Its standing is its hero's Pill, and the Connection card of its health strip.
    expect(screen.getAllByText('Silent').length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'Health' }).textContent).toContain('Connection');
  });

  it('lists its entities by name, with what each is in words, its tags and its reading', async () => {
    renderPage();

    expect(await screen.findByRole('region', { name: 'Sensors' })).toBeTruthy();
    // The address is what automations name an entity by, not what a person recognises it by.
    expect(screen.queryByText(NOZZLE_ID)).toBeNull();
    expect(screen.getByText('Nozzle temperature').getAttribute('title')).toBe(NOZZLE_ID);
    expect(screen.getByText('Temperature sensor')).toBeTruthy();
    expect(screen.getByText('Light')).toBeTruthy();
    expect(screen.queryByText('sensor_numeric')).toBeNull();
    expect(screen.getAllByTitle('Never reported')).toHaveLength(2);

    await waitFor(() => {
      expect(screen.getByText('Exterior')).toBeTruthy();
    });
  });

  it('opens each entity in its dialog over the page', async () => {
    renderPage();

    expect(
      (await screen.findByRole('link', { name: 'Nozzle temperature' })).getAttribute('href'),
    ).toBe(`/devices/${PRINTER.id}?entity=${encodeURIComponent(NOZZLE_ID)}`);
  });

  it('opens an entity on its settings from its spanner, without leaving the page', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Configure Nozzle temperature' }));

    expect(screen.getByRole('status', { name: 'Query' }).textContent).toBe(
      `?entity=${encodeURIComponent(NOZZLE_ID)}&entity-view=settings`,
    );
    expect(screen.getByRole('region', { name: 'Sensors' })).toBeTruthy();
  });

  it('leaves a disabled entity out until asked, then shows it faded and saying so', async () => {
    vi.mocked(fetchEntities).mockResolvedValue(
      printerEntities().map((entity) =>
        entity.entityId === NOZZLE_ID ? { ...entity, isEnabled: false } : entity,
      ),
    );
    renderPage();

    const sensors = await screen.findByRole('region', { name: 'Sensors' });

    expect(sensors.textContent).not.toContain('Nozzle temperature');
    expect(sensors.textContent).toContain('All disabled.');

    fireEvent.click(screen.getByRole('button', { name: 'Show disabled (1)' }));

    expect(
      screen.getByRole('link', { name: 'Nozzle temperature' }).closest('li')?.className,
    ).toContain('opacity-50');
    expect(sensors.textContent).toContain('Disabled');

    fireEvent.click(screen.getByRole('button', { name: 'Hide disabled' }));

    expect(sensors.textContent).not.toContain('Nozzle temperature');
    // A heading with nothing disabled under it offers nothing.
    expect(
      screen.getByRole('region', { name: 'Controls' }).querySelector('[aria-pressed]'),
    ).toBeNull();
  });

  it('lists what can be operated apart from what only reports, each under a heading', async () => {
    renderPage();

    const controls = await screen.findByRole('region', { name: 'Controls' });
    const sensors = screen.getByRole('region', { name: 'Sensors' });

    expect(controls.textContent).toContain('Chamber light');
    expect(controls.textContent).not.toContain('Nozzle temperature');
    expect(sensors.textContent).toContain('Nozzle temperature');
    // Controls first.
    expect(controls.compareDocumentPosition(sensors) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('lists the devices it is made of, and on each of them the device it is part of', async () => {
    vi.mocked(fetchDevices).mockResolvedValue([
      { ...PRINTER, childIds: [RELAY.id] },
      { ...RELAY, parentId: PRINTER.id },
    ]);
    renderPage();

    const parts = await screen.findByRole('heading', { name: /Parent of/u });

    expect(parts.textContent).toContain('1');
    expect(screen.getByRole('link', { name: new RegExp(RELAY.name, 'u') })).toBeTruthy();
    cleanup();

    renderPage(RELAY.id);

    await screen.findByRole('heading', { name: 'Child of' });
    expect(screen.getByRole('link', { name: new RegExp(`^${PRINTER.name}`, 'u') })).toBeTruthy();
  });

  it('links to the device web page from its header and its details', async () => {
    vi.mocked(fetchDevices).mockResolvedValue([
      { ...PRINTER, transportConfig: { host: '192.168.1.60' } },
      RELAY,
    ]);
    vi.mocked(fetchVendors).mockResolvedValue(
      VENDORS.map((vendor) =>
        vendor.id === 'bambu-lab'
          ? {
              ...vendor,
              drivers: [
                {
                  id: 'bambu-lab/printer',
                  webPagePort: 80,
                } as unknown as (typeof vendor.drivers)[number],
              ],
            }
          : vendor,
      ),
    );
    renderPage();

    const link = await screen.findByRole('link', { name: /192\.168\.1\.60/u });

    expect(link.getAttribute('href')).toBe('http://192.168.1.60/');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.getByRole('link', { name: 'Open its web page' }).getAttribute('href')).toBe(
      'http://192.168.1.60/',
    );
  });

  it('offers a switch on what can be switched, and holds it to the role', async () => {
    renderPage();

    // The owner here holds entity:write but not entity:control: the switch says what the light
    // is doing, and it cannot be pressed.
    const power = await screen.findByRole('switch', { name: 'Chamber light' });

    expect(power.getAttribute('aria-checked')).toBe('false');
    expect(power).toHaveProperty('disabled', true);
    expect(screen.queryByRole('switch', { name: 'Nozzle temperature' })).toBeNull();
  });

  it('presses a button from its row where its reading would only say it is ready', async () => {
    vi.mocked(fetchEntities).mockResolvedValue([
      ...printerEntities(),
      {
        ...printerEntities()[1]!,
        entityId: entityIdSchema.parse('button.bambu_lab_p1s_home'),
        name: 'Home axes',
        domain: 'button',
        capabilities: [{ capability: 'button', params: {} }],
      },
    ]);
    vi.mocked(commandEntity).mockResolvedValue(undefined as never);
    renderPage('bambu-lab-p1s', ['device:write', 'entity:write', 'entity:control']);

    const press = await screen.findByRole('button', { name: 'Press Home axes' });

    expect(screen.queryByText('Ready')).toBeNull();

    fireEvent.click(press);

    await waitFor(() => {
      expect(commandEntity).toHaveBeenCalledWith('button.bambu_lab_p1s_home', 'button', {
        command: 'press',
      });
    });
  });

  it('shows what the channel delivers, and turns the device to reporting', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Sensors' });

    useLive.getState().apply({
      type: 'state_changed',
      entityId: NOZZLE_ID,
      state: { sensor_numeric: { value: 215 } },
      attributes: {},
      isAvailable: true,
      changedAt: new Date(),
    });

    await waitFor(() => {
      expect(screen.getByText('215.0')).toBeTruthy();
      expect(screen.getAllByText('Reporting').length).toBeGreaterThan(0);
    });
  });

  it('opens the settings from the header, for someone who may change the device', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));

    expect(screen.getByRole('dialog').textContent).toContain('Device settings');
    expect(screen.getByRole('dialog').textContent).toContain('Workshop printer');
  });

  it('keeps the settings from someone who may only look', async () => {
    renderPage('bambu-lab-p1s', ['integration:read']);

    await screen.findByRole('region', { name: 'Sensors' });

    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
  });

  it('switches the device off from its menu, and on again', async () => {
    vi.mocked(updateDevice).mockResolvedValue({ ...PRINTER, isEnabled: false });
    await openMenu();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Disable device' }));

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith(PRINTER.id, { isEnabled: false });
    });
    expect(await screen.findByText(`${PRINTER.name} disabled`)).toBeTruthy();
    cleanup();

    vi.mocked(fetchDevices).mockResolvedValue([
      { ...PRINTER, isEnabled: false, state: 'disabled' },
    ]);
    await openMenu();

    expect(screen.getByRole('menuitem', { name: 'Enable device' })).toBeTruthy();
  });

  it('removes the device from its menu, saying first what stops working', async () => {
    vi.mocked(deleteDevice).mockResolvedValue(undefined);
    vi.mocked(previewDeviceRemoval).mockResolvedValue(removalOf());
    await openMenu();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));

    expect(await screen.findByText('Automations · 1')).toBeTruthy();
    expect(screen.getByText(`Remove ${PRINTER.name}?`)).toBeTruthy();
    expect(deleteDevice).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(await screen.findByText('The devices list')).toBeTruthy();
    expect(deleteDevice).toHaveBeenCalledWith(PRINTER.id);
  });

  it('says why a removal was refused, and stays on the page', async () => {
    vi.mocked(deleteDevice).mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'CONFLICT',
        message: 'Derived entities still read this device',
        details: {},
      }),
    );
    vi.mocked(previewDeviceRemoval).mockResolvedValue(removalOf());
    await openMenu();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await screen.findByText('Automations · 1');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(await screen.findByText(/Derived entities/u)).toBeTruthy();
    expect(screen.getByRole('heading', { name: PRINTER.name, level: 1 })).toBeTruthy();
  });

  it('takes the parts with their parent, saying so on the button', async () => {
    vi.mocked(previewDeviceRemoval).mockResolvedValue(
      removalOf({
        devices: [
          ...removalOf().devices,
          { id: 'ams-1', name: 'AMS 1', model: 'AMS', entities: 4, parentId: PRINTER.id },
        ],
      }),
    );
    await openMenu();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));

    expect(await screen.findByText('Removed with it · 1')).toBeTruthy();
    expect(screen.getByText('AMS · 4 entities')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove 2 devices' })).toBeTruthy();
  });

  it('says an alias blocks the removal, and offers the alias instead', async () => {
    vi.mocked(previewDeviceRemoval).mockResolvedValue(
      removalOf({
        blockedBy: {
          aliases: [
            {
              id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e99',
              name: 'Print heat',
              reads: [{ entityId: NOZZLE_ID, name: 'Nozzle', deviceName: PRINTER.name }],
            },
          ],
        },
      }),
    );
    await openMenu();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));

    expect(await screen.findByText(`${PRINTER.name} can't be removed yet`)).toBeTruthy();
    expect(screen.getByText('Reads Nozzle')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open Print heat/u })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('holds the menu to what the person may do', async () => {
    renderPage(PRINTER.id, ['device:write', 'integration:read']);
    fireEvent.click(await screen.findByRole('button', { name: `More for ${PRINTER.name}` }));

    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    cleanup();

    renderPage(PRINTER.id, ['integration:read']);
    await screen.findByRole('heading', { name: PRINTER.name, level: 1 });

    expect(screen.queryByRole('button', { name: `More for ${PRINTER.name}` })).toBeNull();
  });

  it('says so when there is no such device', async () => {
    renderPage('no-such-device');

    expect((await screen.findByRole('alert')).textContent).toContain('no-such-device');
  });

  it('lists what changed on the device, and opens one change into what is known of it', async () => {
    vi.mocked(fetchDeviceActivity).mockResolvedValue({
      items: [
        {
          time: new Date(),
          entityId: NOZZLE_ID,
          kind: 'availability',
          from: { sensor_numeric: { value: 210 } },
          to: { sensor_numeric: { value: 210 } },
          isAvailable: false,
          wasAvailable: true,
          source: 'bambu-lab-p1s',
        },
      ],
      nextCursor: undefined,
    });
    renderPage('bambu-lab-p1s', ['device:write', 'entity:write', 'history:read']);

    // What changed on it is its own tab.
    fireEvent.click(await screen.findByRole('tab', { name: 'Activity' }));
    fireEvent.click(await screen.findByRole('button', { name: /Went offline/u }));

    const dialog = screen.getByRole('dialog');

    expect(dialog.textContent).toContain('Reachable → Unreachable');
    expect(dialog.textContent).toContain('bambu-lab-p1s');
  });

  it('shows no activity to someone who may not read the past', async () => {
    vi.mocked(fetchDeviceActivity).mockClear();
    renderPage();

    await screen.findByRole('region', { name: 'Sensors' });

    expect(screen.queryByRole('tab', { name: 'Activity' })).toBeNull();
    expect(fetchDeviceActivity).not.toHaveBeenCalled();
  });
});
