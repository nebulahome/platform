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
  type DeviceView,
  type IconView,
  type IntegrationVendorView,
} from '@nebulahome/contracts';

import { fetchAreas, fetchIcons, fetchTags, updateDevice } from '@/library/api';
import { aConnection } from '@/testing/fixtures';

import { DeviceDialog } from './device-dialog';

vi.mock('@/library/api', () => ({
  fetchVendors: vi.fn(() => Promise.resolve([])),
  updateDevice: vi.fn(),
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
    color: null,
    radius: null,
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
 * @returns The callbacks it was given.
 */
function renderDialog(target: Parameters<typeof DeviceDialog>[0]['target']) {
  const onSaved = vi.fn();
  const onClose = vi.fn();

  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <DeviceDialog target={target} onClose={onClose} onSaved={onSaved} />
      </QueryClientProvider>
    </MemoryRouter>,
  );

  return { onSaved, onClose };
}

describe('changing a device', () => {
  it('names the device, keeps the connection to its pairing, and saves the rest', async () => {
    vi.mocked(updateDevice).mockResolvedValue(EXISTING);
    const { onSaved } = renderDialog({ vendor: BAMBU, device: EXISTING });

    expect(screen.getByRole('heading', { name: 'Device settings' })).toBeTruthy();
    expect(screen.getByText('Studio printer · X1C')).toBeTruthy();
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
      tagIds: [],
      areaId: null,
      options: {},
    });
  });

  it('offers the rooms by floor, and puts the device in the one picked', async () => {
    vi.mocked(updateDevice).mockResolvedValue(EXISTING);
    renderDialog({ vendor: BAMBU, device: EXISTING });

    fireEvent.click(await screen.findByRole('combobox', { name: /^Room/u }));
    fireEvent.click(await screen.findByRole('option', { name: /^Kitchen/u }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith(
        'bambu-lab-x1c',
        expect.objectContaining({ areaId: ROOM_ID }),
      );
    });
  });

  it('leaves the model, the running state and the connection alone on a rename', async () => {
    vi.mocked(updateDevice).mockClear().mockResolvedValue(EXISTING);
    renderDialog({ vendor: BAMBU, device: { ...EXISTING, model: null, isEnabled: false } });

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Office printer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledTimes(1);
    });

    const sent = vi.mocked(updateDevice).mock.calls[0]?.[1];

    expect(sent).not.toHaveProperty('model');
    expect(sent).not.toHaveProperty('isEnabled');
  });

  it("offers the models of the device's own driver, and changes nothing else with one", async () => {
    vi.mocked(updateDevice).mockClear().mockResolvedValue(EXISTING);
    const [printer] = BAMBU.drivers;

    if (printer === undefined) {
      throw new Error('No printer driver');
    }

    renderDialog({
      vendor: {
        ...BAMBU,
        drivers: [
          printer,
          { ...printer, id: 'bambu-lab/ams', driverId: 'ams', name: 'AMS', models: ['AMS 2'] },
        ],
      },
      device: { ...EXISTING, icon: 'relay' },
    });

    fireEvent.focus(screen.getByRole('combobox', { name: 'Model' }));

    // The one it has first, then the others: never another driver's.
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('X1C'),
      'P1S',
    ]);

    fireEvent.mouseDown(screen.getByRole('option', { name: 'P1S' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith(
        'bambu-lab-x1c',
        expect.objectContaining({ name: 'Studio printer', icon: 'relay', model: 'P1S' }),
      );
    });
  });

  it('refuses a model that is not on the list', () => {
    vi.mocked(updateDevice).mockClear();
    renderDialog({ vendor: BAMBU, device: EXISTING });

    fireEvent.change(screen.getByRole('combobox', { name: 'Model' }), { target: { value: 'X9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByText('Pick a model from the list.')).toBeTruthy();
    expect(updateDevice).not.toHaveBeenCalled();
  });

  it('keeps a saved secret among the options when it is left blank', async () => {
    vi.mocked(updateDevice).mockClear().mockResolvedValue(EXISTING);
    renderDialog({
      vendor: {
        ...BAMBU,
        drivers: BAMBU.drivers.map((driver) => ({
          ...driver,
          options: {
            constants: {},
            fields: [{ key: 'pin', type: 'secret', label: 'Pin', isRequired: true, maxLength: 16 }],
          },
        })),
      },
      device: { ...EXISTING, options: { pin: { $sealed: true } } },
    });

    fireEvent.click(screen.getByRole('button', { name: /Device options/u }));

    expect(screen.getByPlaceholderText('Kept as saved · type to replace')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith(
        'bambu-lab-x1c',
        expect.objectContaining({ options: {} }),
      );
    });
  });

  it('leaves switching off and removing to the page of the device', () => {
    renderDialog({ vendor: BAMBU, device: EXISTING });

    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Disabled' })).toBeNull();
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
      vendor: WITH_MATTER,
      device: {
        ...EXISTING,
        kind: 'bambu-lab/matter',
        model: 'Matter device',
        transport: 'matter',
      },
    });

    expect(screen.queryByLabelText('Printer address')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Model' })).toBeNull();
  });
});
