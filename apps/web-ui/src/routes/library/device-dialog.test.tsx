/**
 * The dialog that changes a device: which model, what to call it, its icon, what Save sends, and
 * what comes back.
 *
 * The API module is stood in for, because the interest is in what the dialog asks of it - the
 * values as typed, the kept secret left out, the driver's kind, the model, the name and the icon
 * - and in how it shows the answer.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import {
  entityIdSchema,
  parseEntityId,
  type DeviceRemoval,
  type DeviceView,
  type IconView,
  type IntegrationVendorView,
} from '@nebulahome/contracts';

import { ApiError } from '@/lib/api-error';
import {
  deleteDevice,
  fetchAreas,
  fetchIcons,
  fetchTags,
  previewDeviceRemoval,
  updateDevice,
} from '@/library/api';
import { aConnection } from '@/testing/fixtures';

import { DeviceDialog } from './device-dialog';

vi.mock('@/library/api', () => ({
  fetchVendors: vi.fn(() => Promise.resolve([])),
  updateDevice: vi.fn(),
  deleteDevice: vi.fn(),
  previewDeviceRemoval: vi.fn(),
  fetchDevices: vi.fn(() => Promise.resolve([])),
  fetchIcons: vi.fn(),
  fetchTags: vi.fn(),
  createTag: vi.fn(),
  fetchAreas: vi.fn(),
  LIBRARY_QUERY_KEYS: {
    aliases: ['library', 'aliases'],
    icons: ['library', 'icons'],
    tags: ['library', 'tags'],
    areas: ['library', 'areas'],
    devices: ['library', 'devices'],
    entities: ['library', 'entities'],
  },
}));

const HOUSE_ID = '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e80';

/**
 * What removing the printer would do, as the API says it.
 *
 * @param fields - What to change.
 * @returns The removal: the printer alone, one automation stopping, nothing blocking.
 */
function removalOf(fields: Partial<DeviceRemoval> = {}): DeviceRemoval {
  return {
    devices: [
      { id: 'bambu-lab-x1c', name: 'Studio printer', model: 'X1C', entities: 1, parentId: null },
    ],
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
const FLOOR_ID = '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e81';
const ROOM_ID = '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e82';

/**
 * An area as the API serves it.
 *
 * @param id - Its id.
 * @param kind - House, floor or room.
 * @param name - What it is called.
 * @param parentId - What it is in.
 * @returns The area.
 */
function area(id: string, kind: 'house' | 'floor' | 'room', name: string, parentId: string | null) {
  return {
    id,
    key: name.toLowerCase().replaceAll(' ', '_'),
    name,
    kind,
    parentId,
    icon: null,
    sortOrder: 100,
    level: kind === 'floor' ? 0 : null,
    latitude: null,
    longitude: null,
    deviceCount: 0,
    entityCount: 0,
  };
}

/** A tag the owner made earlier. */
const EXTERIOR = {
  id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f',
  key: 'exterior',
  name: 'Exterior',
  color: 'green',
  icon: null,
  deviceCount: 0,
  entityCount: 0,
} as const;

/** How the printer is reached: what its connection asks. */
const PRINTER_LAN = aConnection({
  constants: { username: 'bblp' },
  transports: ['mqtt'],
  driverIds: ['printer'],
  fields: [
    { key: 'url', type: 'text', label: 'Printer address', isRequired: true, maxLength: 512 },
    {
      key: 'password',
      type: 'secret',
      label: 'Access code',
      isRequired: true,
      minLength: 8,
      maxLength: 8,
    },
  ],
});

/** Bambu Lab, as the vendors list serves it: one driver, two printers to choose between. */
const BAMBU: IntegrationVendorView = {
  id: 'bambu-lab',
  version: '1.0.0',
  name: 'Bambu Lab',
  origin: 'development',
  install: null,
  hasCode: false,
  logoPadding: 0,
  internetRequired: false,
  transports: ['mqtt'],
  wires: ['mqtt'],
  discoverySources: [],
  twins: [],
  twinsPrefer: [],
  pairing: null,
  listener: null,
  passedOver: [],
  requires: { packages: {}, services: [] },
  packageProblems: [],
  account: null,
  accounts: [],
  needsAccount: false,
  needsPackage: false,
  update: null,
  containers: [],
  containerStatuses: [],
  settings: { constants: {}, fields: [] },
  connections: [PRINTER_LAN],
  cards: [],
  ui: null,
  drivers: [
    {
      id: 'bambu-lab/printer',
      vendorId: 'bambu-lab',
      driverId: 'printer',
      name: 'Printer',
      transport: 'mqtt',
      models: ['X1C', 'P1S'],
      defaultIcon: 'printer',
      options: { constants: {}, fields: [] },
    },
  ],
  needsSetup: false,
  isConfigured: false,
  transportConfig: {},
  options: {},
  configuredAt: null,
  deviceCount: 0,
  entityCount: 0,
};

/** A device of the printer driver, as the list serves it. */
const EXISTING: DeviceView = {
  id: 'bambu-lab-x1c',
  name: 'Studio printer',
  icon: 'printer',
  kind: 'bambu-lab/printer',
  origin: 'integration',
  kindVersion: '1.0.0',
  vendorId: 'bambu-lab',
  driverId: 'printer',
  driverName: 'Printer',
  model: 'X1C',
  series: null,
  reportedModel: null,
  connectionId: null,
  transport: 'mqtt',
  transportConfig: {
    url: 'mqtts://192.168.1.60:8883',
    username: 'bblp',
    password: { $sealed: true },
  },
  options: {},
  isEnabled: true,
  state: 'running',
  lastError: null,
  lastStartedAt: null,
  lastUpdatedAt: null,
  externalId: '01P00A000000042',
  manufacturer: 'Bambu Lab',
  swVersion: null,
  hwVersion: null,
  areaId: null,
  areaKey: null,
  areaName: null,
  entityIds: [entityIdSchema.parse('sensor.bambu_lab_x1c_nozzle_temperature')],
  tagIds: [],
  mac: null,
  serialNumber: null,
  createdAt: null,
  linked: null,
  suggestedLinks: [],
  parentId: null,
  childIds: [],
};

/**
 * An icon as the catalogue serves it.
 *
 * @param id - Its id.
 * @returns The icon.
 */
function iconView(id: string): IconView {
  return {
    id,
    name: id.charAt(0).toUpperCase() + id.slice(1),
    keywords: [],
    origin: 'builtin',
    isOverridden: false,
    node: [['circle', { cx: '12', cy: '12', r: '4' }]],
    frame: { x: 0, y: 0, size: 24 },
  };
}

beforeAll(() => {
  vi.mocked(fetchTags).mockResolvedValue([EXTERIOR]);
  vi.mocked(fetchAreas).mockResolvedValue([
    area(HOUSE_ID, 'house', 'Home', null),
    area(FLOOR_ID, 'floor', 'Ground floor', HOUSE_ID),
    area(ROOM_ID, 'room', 'Kitchen', FLOOR_ID),
  ]);
  vi.mocked(fetchIcons).mockImplementation((request) =>
    Promise.resolve(
      request.ids !== undefined
        ? request.ids.map(iconView)
        : ['printer', 'lightbulb', 'relay']
            .filter((id) => request.q === undefined || id.includes(request.q))
            .map(iconView),
    ),
  );
});

/**
 * Renders the dialog inside what it needs.
 *
 * @param target - What it is for.
 * @param canRemove - Whether the person may remove the device.
 * @returns The callbacks it was given.
 */
function renderDialog(target: Parameters<typeof DeviceDialog>[0]['target'], canRemove = true) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const onRemoved = vi.fn();

  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <DeviceDialog
          target={target}
          canRemove={canRemove}
          onClose={onClose}
          onSaved={onSaved}
          onRemoved={onRemoved}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );

  return { onSaved, onClose, onRemoved };
}

describe('changing a device', () => {
  it('is titled by the name, keeps the connection to its pairing, and saves the rest', async () => {
    vi.mocked(updateDevice).mockResolvedValue(EXISTING);
    const { onSaved } = renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING });

    expect(screen.getByRole('heading', { name: 'Configure Studio printer' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Studio printer');
    expect(screen.queryByLabelText('Id')).toBeNull();
    // The address and the code are changed through a pairing, which checks the printer first.
    expect(screen.queryByLabelText('Printer address')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Test' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Office printer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(EXISTING);
    });
    expect(updateDevice).toHaveBeenCalledWith('bambu-lab-x1c', {
      name: 'Office printer',
      icon: 'printer',
      isEnabled: true,
      tagIds: [],
      areaId: null,
      model: 'X1C',
      options: {},
    });
  });

  it('offers the rooms by floor, and puts the device in the one picked', async () => {
    vi.mocked(updateDevice).mockResolvedValue(EXISTING);
    renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING });

    fireEvent.click(await screen.findByRole('combobox', { name: /^Room/u }));
    fireEvent.click(await screen.findByRole('option', { name: 'Kitchen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith(
        'bambu-lab-x1c',
        expect.objectContaining({ areaId: ROOM_ID }),
      );
    });
  });

  it('removes the device after a second press, saying what stops working, and tells the page', async () => {
    vi.mocked(deleteDevice).mockResolvedValue(undefined);
    vi.mocked(previewDeviceRemoval).mockResolvedValue(removalOf());
    const { onRemoved } = renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING });

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(deleteDevice).not.toHaveBeenCalled();
    expect(await screen.findByText('Automations · 1')).toBeTruthy();
    expect(screen.getByText('Remove Studio printer?')).toBeTruthy();
    expect(screen.getByText(/Its entity goes with it/u)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => {
      expect(deleteDevice).toHaveBeenCalledWith('bambu-lab-x1c');
      expect(onRemoved).toHaveBeenCalledWith('bambu-lab-x1c');
    });
  });

  it('shows why a removal was refused, and keeps the dialog', async () => {
    vi.mocked(deleteDevice).mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'CONFLICT',
        message: 'Derived entities still read this device',
        details: {},
      }),
    );
    vi.mocked(previewDeviceRemoval).mockResolvedValue(removalOf());
    const { onRemoved } = renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING });

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await screen.findByText('Automations · 1');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Derived entities');
    });
    expect(onRemoved).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('takes the parts with their parent, saying so on the button', async () => {
    vi.mocked(previewDeviceRemoval).mockResolvedValue(
      removalOf({
        devices: [
          {
            id: 'bambu-lab-x1c',
            name: 'Studio printer',
            model: 'X1C',
            entities: 1,
            parentId: null,
          },
          { id: 'ams-1', name: 'AMS 1', model: 'AMS', entities: 4, parentId: 'bambu-lab-x1c' },
        ],
      }),
    );
    renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING });

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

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
              name: 'Print watts',
              reads: [
                {
                  entityId: parseEntityId('sensor.bambu_lab_x1c_power'),
                  name: 'Power',
                  deviceName: 'Studio printer',
                },
              ],
            },
          ],
        },
      }),
    );
    renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING });

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(await screen.findByText("Studio printer can't be removed yet")).toBeTruthy();
    expect(screen.getByText('Reads Power')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open Print watts/u })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('offers no removal to somebody who may not remove', () => {
    renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING }, false);

    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });
});

describe('a Matter device', () => {
  /** Bambu Lab with a Matter driver too, as a vendor whose Matter devices are its own. */
  const WITH_MATTER: IntegrationVendorView = {
    ...BAMBU,
    drivers: [
      ...BAMBU.drivers,
      {
        id: 'bambu-lab/matter',
        vendorId: 'bambu-lab',
        driverId: 'matter',
        name: 'Matter device',
        transport: 'matter',
        models: [],
        options: { constants: {}, fields: [] },
      },
    ],
  };

  it('keeps to its own driver when it is changed, never the printer form', () => {
    renderDialog({
      mode: 'edit',
      vendor: WITH_MATTER,
      device: {
        ...EXISTING,
        kind: 'bambu-lab/matter',
        model: 'Matter device',
        transport: 'matter',
      },
    });

    expect(screen.queryByLabelText('Printer address')).toBeNull();
    expect(screen.queryByRole('listbox', { name: 'Model' })).toBeNull();
  });
});
