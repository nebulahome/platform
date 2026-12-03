/**
 * The dialog around the form: which model, what to call it, its icon, what Test sends, what
 * Save sends, and what comes back.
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
  createDevice,
  deleteDevice,
  fetchAreas,
  fetchIcons,
  fetchTags,
  previewDeviceRemoval,
  probeDevice,
  updateDevice,
} from '@/library/api';
import { aConnection } from '@/testing/fixtures';

import { DeviceDialog } from './device-dialog';

vi.mock('@/library/api', () => ({
  fetchVendors: vi.fn(() => Promise.resolve([])),
  probeDevice: vi.fn(),
  createDevice: vi.fn(),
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

/** Shelly: one driver that lists no model, so there is nothing to choose. */
const SHELLY: IntegrationVendorView = {
  ...BAMBU,
  id: 'shelly',
  name: 'Shelly',
  transports: ['http'],
  wires: ['http'],
  discoverySources: [],
  connections: [
    aConnection({
      transports: ['http'],
      driverIds: ['1pm-mini-g3'],
      fields: [{ key: 'host', type: 'text', label: 'Address', isRequired: true, maxLength: 512 }],
    }),
  ],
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
  drivers: [
    {
      id: 'shelly/1pm-mini-g3',
      vendorId: 'shelly',
      driverId: '1pm-mini-g3',
      name: '1PM Mini Gen3',
      transport: 'http',
      models: [],
      defaultIcon: 'relay',
      options: { constants: {}, fields: [] },
    },
  ],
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

/**
 * Fills the printer's two fields.
 *
 * @param url - The address to type.
 */
function fillPrinter(url = 'mqtts://192.168.1.60:8883'): void {
  fireEvent.change(screen.getByLabelText('Printer address'), { target: { value: url } });
  fireEvent.change(screen.getByLabelText('Access code'), { target: { value: '12345678' } });
}

describe('adding a device', () => {
  it('offers every model the vendor has, names the device after the one picked, and suggests an id from the name', () => {
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    expect(screen.getByRole('option', { selected: true }).textContent).toBe('X1C');
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('X1C');
    expect(screen.getByLabelText<HTMLInputElement>('Id').value).toBe('bambu-lab-x1c');
  });

  it('lists the models down the side, and a pick from the list renames the device', () => {
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    const models = screen.getByRole('listbox', { name: 'Model' });

    expect(
      [...models.querySelectorAll('[role="option"]')].map((option) => option.textContent),
    ).toEqual(['X1C', 'P1S']);

    fireEvent.click(screen.getByRole('option', { name: 'P1S' }));

    expect(screen.getByRole('option', { selected: true }).textContent).toBe('P1S');
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('P1S');
  });

  it('moves the pick with the arrow keys, as a listbox does', () => {
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    fireEvent.keyDown(screen.getByRole('listbox', { name: 'Model' }), { key: 'ArrowDown' });

    expect(screen.getByRole('option', { selected: true }).textContent).toBe('P1S');

    fireEvent.keyDown(screen.getByRole('listbox', { name: 'Model' }), { key: 'Home' });

    expect(screen.getByRole('option', { selected: true }).textContent).toBe('X1C');
  });

  it('follows the name into the id until the id is typed by hand', () => {
    // The id is what every entity carries as its source, so it should read as the device the
    // owner named - and stop moving once the owner has decided what it is.
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Studio printer' } });

    expect(screen.getByLabelText<HTMLInputElement>('Id').value).toBe('bambu-lab-studio-printer');

    fireEvent.change(screen.getByLabelText('Id'), { target: { value: 'studio' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Office printer' } });

    expect(screen.getByLabelText<HTMLInputElement>('Id').value).toBe('studio');
  });

  it('asks for no model when the vendor offers only one, and takes it silently', async () => {
    vi.mocked(createDevice).mockResolvedValue(EXISTING);
    renderDialog({ mode: 'create', vendor: SHELLY, existingIds: [] });

    expect(screen.queryByLabelText('Model')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('1PM Mini Gen3');
    expect(screen.getByLabelText<HTMLInputElement>('Id').value).toBe('shelly-1pm-mini-gen3');

    fireEvent.change(screen.getByLabelText('Address'), { target: { value: '192.168.1.40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(createDevice).toHaveBeenCalledWith({
        id: 'shelly-1pm-mini-gen3',
        kind: 'shelly/1pm-mini-g3',
        model: '1PM Mini Gen3',
        name: '1PM Mini Gen3',
        icon: 'relay',
        isEnabled: true,
        tagIds: [],
        transportConfig: { host: '192.168.1.40' },
        options: {},
      });
    });
  });

  it('suggests an id nobody has yet', () => {
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: ['bambu-lab-x1c'] });

    expect(screen.getByLabelText<HTMLInputElement>('Id').value).toBe('bambu-lab-x1c-2');
  });

  it("starts from the driver's icon, and lets another be picked from the catalogue", async () => {
    vi.mocked(createDevice).mockResolvedValue(EXISTING);
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /change icon/iu }).textContent).toContain(
        'Printer',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /change icon/iu }));
    fireEvent.change(await screen.findByLabelText('Search icons'), {
      target: { value: 'light' },
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Lightbulb' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /change icon/iu }).textContent).toContain(
        'Lightbulb',
      );
    });

    fillPrinter();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(createDevice).toHaveBeenCalledWith(expect.objectContaining({ icon: 'lightbulb' }));
    });
  });

  it('tries what was typed, with the kind, and shows the verdict', async () => {
    vi.mocked(probeDevice).mockResolvedValue({
      isReachable: true,
      detail: 'Connected to mqtts://192.168.1.60:8883 as bblp',
    });
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    fillPrinter();
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('Connected to');
    });
    expect(probeDevice).toHaveBeenCalledWith({
      kind: 'bambu-lab/printer',
      transportConfig: { url: 'mqtts://192.168.1.60:8883', password: '12345678' },
    });
  });

  it('underlines the field that is wrong instead of asking the server', () => {
    vi.mocked(probeDevice).mockClear();
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    fireEvent.change(screen.getByLabelText('Printer address'), {
      target: { value: 'mqtts://192.168.1.60:8883' },
    });
    fireEvent.change(screen.getByLabelText('Access code'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));

    expect(screen.getByLabelText('Access code').getAttribute('aria-invalid')).toBe('true');
    expect(probeDevice).not.toHaveBeenCalled();
  });

  it('saves the id, the kind, the model, the name, the icon and the values, and hands back what came back', async () => {
    vi.mocked(createDevice).mockResolvedValue({ ...EXISTING, state: 'identifying' });
    const { onSaved } = renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    fillPrinter();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith({ ...EXISTING, state: 'identifying' });
    });
    expect(createDevice).toHaveBeenCalledWith({
      id: 'bambu-lab-x1c',
      kind: 'bambu-lab/printer',
      model: 'X1C',
      name: 'X1C',
      icon: 'printer',
      isEnabled: true,
      tagIds: [],
      transportConfig: { url: 'mqtts://192.168.1.60:8883', password: '12345678' },
      options: {},
    });
  });

  it('puts the name and its icon first, the tags under them, and the models in a card of their own', () => {
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    const name = screen.getByLabelText('Name');
    const tags = screen.getByRole('combobox', { name: 'Tags' });
    const models = screen.getByRole('region', { name: 'Models' });

    // What a row is recognised by comes first; which of six printers it is sits beside the form.
    expect(name.compareDocumentPosition(tags) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(models.contains(screen.getByRole('listbox', { name: 'Model' }))).toBe(true);
    expect(models.contains(name)).toBe(false);
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('narrows a long list of models from its search, and picks from what is left', () => {
    const [printer] = BAMBU.drivers;

    if (printer === undefined) {
      throw new Error('The Bambu fixture has a driver');
    }

    renderDialog({
      mode: 'create',
      vendor: {
        ...BAMBU,
        drivers: [{ ...printer, models: ['X1C', 'X1E', 'P1S', 'P1P', 'A1', 'A1 mini', 'H2D'] }],
      },
      existingIds: [],
    });

    fireEvent.change(screen.getByLabelText('Search models'), { target: { value: 'a1' } });

    const models = screen.getByRole('listbox', { name: 'Model' });

    expect(
      [...models.querySelectorAll('[role="option"]')].map((option) => option.textContent),
    ).toEqual(['A1', 'A1 mini']);

    fireEvent.click(screen.getByRole('option', { name: 'A1 mini' }));

    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('A1 mini');
  });

  it('offers no search when the models are few enough to read at a glance', () => {
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    expect(screen.queryByLabelText('Search models')).toBeNull();
  });

  it('puts a tag on the device as it is added', async () => {
    vi.mocked(createDevice).mockResolvedValue({ ...EXISTING, state: 'identifying' });
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    fillPrinter();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Tags' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Exterior' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(createDevice).toHaveBeenCalledWith(expect.objectContaining({ tagIds: [EXTERIOR.id] }));
    });
  });

  it('says so when the vendor still needs setting up', async () => {
    vi.mocked(createDevice).mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'CONFLICT',
        message: 'Bambu Lab needs setting up first',
        details: { vendorId: 'bambu-lab', reason: 'needs-setup' },
      }),
    );
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    fillPrinter();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('needs setting up');
    });
  });
});

describe('what the device says it is', () => {
  it('picks the model the Test found, and the name and id follow it', async () => {
    vi.mocked(probeDevice).mockResolvedValue({
      isReachable: true,
      detail: 'Connected to mqtts://192.168.1.60:8883 as bblp',
      detected: { kind: 'bambu-lab/printer', model: 'P1S', modelChoices: ['P1S'] },
    });
    renderDialog({ mode: 'create', vendor: BAMBU, existingIds: [] });

    fillPrinter();
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));

    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('P1S');
    });
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('P1S');
    expect(screen.getByLabelText<HTMLInputElement>('Id').value).toBe('bambu-lab-p1s');
    expect(screen.getByRole('status').textContent).toContain('Connected');
    expect(screen.getByRole('status').textContent).toContain('P1S');
  });

  it('keeps what was typed when the model it found belongs to another driver', async () => {
    // A Shelly picked as a relay that turns out to be a plug: a different driver, but the address
    // it answered at is the same address.
    const [relay] = SHELLY.drivers;

    if (relay === undefined) {
      throw new Error('The Shelly fixture has a driver');
    }

    const shelly: IntegrationVendorView = {
      ...SHELLY,
      connections: SHELLY.connections.map((each) => ({ ...each, driverIds: ['switch', 'plug'] })),
      drivers: [
        { ...relay, id: 'shelly/switch', driverId: 'switch', models: ['1 Gen3'] },
        { ...relay, id: 'shelly/plug', driverId: 'plug', models: ['Plug S Gen3'] },
      ],
    };

    vi.mocked(probeDevice).mockResolvedValue({
      isReachable: true,
      detail: '192.168.1.41 answered',
      detected: { kind: 'shelly/plug', model: 'Plug S Gen3', modelChoices: ['Plug S Gen3'] },
    });
    renderDialog({ mode: 'create', vendor: shelly, existingIds: [] });

    fireEvent.change(screen.getByLabelText('Address'), { target: { value: '192.168.1.41' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));

    await waitFor(() => {
      expect(screen.getByRole('option', { selected: true }).textContent).toBe('Plug S Gen3');
    });
    expect(screen.getByLabelText<HTMLInputElement>('Address').value).toBe('192.168.1.41');
  });

  it('leaves the pick alone when the device being changed says something else', async () => {
    vi.mocked(probeDevice).mockResolvedValue({
      isReachable: true,
      detail: 'Connected',
      detected: { kind: 'bambu-lab/printer', model: 'P1S', modelChoices: ['P1S'] },
    });
    renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING });

    fireEvent.click(screen.getByRole('button', { name: 'Test' }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('Connected');
    });
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('X1C');
  });
});

describe('changing a device', () => {
  it('is titled by the name, leaves a blank secret out so the one kept stays, and names the device to the probe', async () => {
    vi.mocked(probeDevice).mockResolvedValue({ isReachable: true, detail: 'Connected' });
    vi.mocked(updateDevice).mockResolvedValue(EXISTING);
    const { onSaved } = renderDialog({ mode: 'edit', vendor: BAMBU, device: EXISTING });

    expect(screen.getByRole('heading', { name: 'Configure Studio printer' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Studio printer');
    expect(screen.queryByLabelText('Id')).toBeNull();
    expect(screen.getByLabelText('Access code').getAttribute('placeholder')).toMatch(/kept/iu);

    fireEvent.change(screen.getByLabelText('Printer address'), {
      target: { value: 'mqtts://192.168.1.61:8883' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));

    await waitFor(() => {
      expect(probeDevice).toHaveBeenCalledWith({
        kind: 'bambu-lab/printer',
        transportConfig: { url: 'mqtts://192.168.1.61:8883' },
        deviceId: 'bambu-lab-x1c',
      });
    });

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
      transportConfig: { url: 'mqtts://192.168.1.61:8883' },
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

  it('is not offered when a device is added by hand: the Brokers page adds it', () => {
    renderDialog({ mode: 'create', vendor: WITH_MATTER, existingIds: [] });

    const models = screen.getByRole('listbox', { name: 'Model' });

    expect(
      [...models.querySelectorAll('[role="option"]')].map((option) => option.textContent),
    ).toEqual(['X1C', 'P1S']);
  });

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
