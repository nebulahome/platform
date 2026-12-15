/**
 * The Add device wizard (ROOT PLAN_INTEGRATIONS_V2.md §5.8, §5.9): the connection, the address,
 * recognition and what it ends in, Details and Options, against a mocked API.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  DeviceView,
  DiscoveredDevice,
  IntegrationKind,
  IntegrationVendorView,
  PairingStep,
  SetupField,
} from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  adoptDiscovered,
  answerPairing,
  beginConnectionPairing,
  createDevice,
  fetchDevices,
  fetchDiscovered,
} from '@/library/api';
import { aConnection, aDevice, aVendor } from '@/testing/fixtures';

import { AddDeviceWizard } from './add-device-wizard';

vi.mock('@/library/api', async (original) => ({
  ...(await original<object>()),
  fetchDevices: vi.fn(() => Promise.resolve([])),
  fetchDiscovered: vi.fn(() => Promise.resolve([])),
  fetchAreas: vi.fn(() => Promise.resolve([])),
  fetchTags: vi.fn(() => Promise.resolve([])),
  fetchIcons: vi.fn(() => Promise.resolve({ items: [], total: 0 })),
  beginConnectionPairing: vi.fn(),
  answerPairing: vi.fn(),
  pollPairing: vi.fn(),
  cancelPairing: vi.fn(() => Promise.resolve()),
  adoptDiscovered: vi.fn(),
  createDevice: vi.fn(),
}));

/** The plug's driver: three options, so they fold into Details. */
const PLUG: IntegrationKind = {
  id: 'shelly/plug',
  vendorId: 'shelly',
  driverId: 'plug',
  name: 'Plug',
  transport: 'shelly/rpc',
  models: ['Plug S Gen3', 'H&T Gen3'],
  defaultIcon: 'plug',
  options: {
    constants: {},
    fields: [
      {
        key: 'ledOff',
        type: 'boolean',
        label: 'Status light off',
        isRequired: false,
        default: false,
      },
    ],
  },
};

/** The address and an optional password, as the platform spells them out. */
const FIELDS: SetupField[] = [
  {
    key: 'host',
    use: 'host',
    type: 'text',
    label: 'Address',
    isRequired: true,
    maxLength: 255,
  },
  {
    key: 'password',
    use: 'password',
    type: 'secret',
    label: 'Password',
    isRequired: false,
    maxLength: 512,
  },
];

/** Shelly with its local network only. */
const SHELLY: IntegrationVendorView = aVendor({
  drivers: [PLUG],
  connections: [aConnection({ fields: FIELDS, driverIds: ['plug'] })],
});

/**
 * A device recognised at 192.168.1.66.
 *
 * @param overrides - What differs.
 * @returns The candidate.
 */
function recognised(overrides: Partial<DiscoveredDevice> = {}): DiscoveredDevice {
  return {
    id: 'aa11bb22cc33dd44',
    vendorId: 'shelly',
    driverId: 'plug',
    kind: 'shelly/plug',
    source: null,
    address: '192.168.1.66',
    externalId: 'shellyplugsg3-34cdb0127a4e',
    name: null,
    model: 'Plug S Gen3',
    modelChoices: ['Plug S Gen3'],
    modelCode: 'S3PL-00112EU',
    swVersion: '1.4.4',
    transportConfig: {},
    adoption: 'owner',
    movedFrom: null,
    mac: '34:CD:B0:12:7A:4E',
    notes: [],
    isDismissed: false,
    dismissedAt: null,
    origin: 'typed',
    connectionId: 'lan',
    twinOf: null,
    existingDevice: null,
    isListed: false,
    firstSeenAt: new Date('2026-12-05T10:00:00.000Z'),
    lastSeenAt: new Date('2026-12-05T10:00:00.000Z'),
    ...overrides,
  };
}

/** The device the API answers with once it is added. */
const ADDED: DeviceView = aDevice({ id: 'shelly-dryer-plug', name: 'Dryer plug' });

/**
 * Draws the wizard for a vendor, signed in as someone who may add devices.
 *
 * @param vendor - The vendor.
 * @param onClose - Called when it shuts.
 */
function renderWizard(vendor: IntegrationVendorView, onClose = vi.fn()): void {
  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia Carli',
      role: 'owner',
      permissions: [{ key: 'device:write', scope: '*', effect: 'allow' }],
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
      <MemoryRouter>
        <AddDeviceWizard vendor={vendor} canCreateTags={false} onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * Types an address and asks the hub to recognise it.
 *
 * @param address - What is typed.
 */
function recognise(address: string): void {
  fireEvent.change(screen.getByRole('combobox', { name: /Address/u }), {
    target: { value: address },
  });
  fireEvent.click(screen.getByRole('button', { name: /Continue/u }));
}

beforeEach(() => {
  vi.mocked(beginConnectionPairing).mockReset();
  vi.mocked(answerPairing).mockReset();
  vi.mocked(adoptDiscovered).mockReset();
  vi.mocked(createDevice).mockReset();
  vi.mocked(fetchDevices).mockResolvedValue([]);
});

describe('the Add device wizard', () => {
  it('asks the connection first when there is more than one, as labels', () => {
    renderWizard({
      ...SHELLY,
      connections: [
        ...SHELLY.connections,
        aConnection({ id: 'matter', kind: 'broker', broker: 'matter', fields: [] }),
      ],
    });

    expect(screen.getByRole('dialog', { name: 'Add a Shelly device' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Local network/u })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Matter/u })).toBeTruthy();
  });

  it('recognises what answers at the address, then adds it from Details', async () => {
    vi.mocked(beginConnectionPairing).mockResolvedValue({
      kind: 'connected',
      result: { type: 'candidates', candidates: [recognised()] },
    });
    vi.mocked(adoptDiscovered).mockResolvedValue(ADDED);
    const onClose = vi.fn();
    renderWizard(SHELLY, onClose);

    recognise('192.168.1.66');

    expect(await screen.findByText('Name and room')).toBeTruthy();
    expect(beginConnectionPairing).toHaveBeenCalledWith(
      'shelly',
      'lan',
      { host: '192.168.1.66' },
      {},
      // The connection takes no account: none is sent.
      null,
    );
    expect(screen.getByText('Recognised')).toBeTruthy();
    // Three options or fewer fold into Details.
    expect(screen.getByText('Device options')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/^Name/u), { target: { value: 'Dryer plug' } });
    expect(screen.getByText('shelly-dryer-plug')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Add device/u }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(adoptDiscovered).toHaveBeenCalledWith(
      'aa11bb22cc33dd44',
      expect.objectContaining({
        name: 'Dryer plug',
        transportConfig: {},
        options: { ledOff: false },
      }),
    );
  });

  it('keeps the form in its place while the hub asks, and Back gives the wait up', async () => {
    let answer: (step: PairingStep) => void = () => undefined;
    vi.mocked(beginConnectionPairing).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderWizard(SHELLY);

    recognise('192.168.1.66');

    expect(await screen.findByText('Nebula is asking 192.168.1.66 what it is.')).toBeTruthy();
    const address = screen.getByRole('combobox', { name: /Address/u });
    const next = screen.getByRole('button', { name: /Continue/u });

    expect(address.closest('fieldset')?.disabled).toBe(true);
    expect(next.getAttribute('aria-busy')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: /Back/u }));

    expect(address.closest('fieldset')?.disabled).toBe(false);
    expect((address as HTMLInputElement).value).toBe('192.168.1.66');

    // What the hub says after that is not followed.
    await act(async () => {
      answer({ kind: 'connected', result: { type: 'candidates', candidates: [recognised()] } });
      await Promise.resolve();
    });
    expect(screen.getByText('Network address')).toBeTruthy();
    expect(screen.queryByText('Name and room')).toBeNull();
  });

  it('floats the devices heard over the dialog, the focus left in the field', async () => {
    vi.mocked(fetchDiscovered).mockResolvedValue([
      recognised({ id: 'one', origin: 'listen', address: '192.168.1.70' }),
      recognised({ id: 'two', origin: 'listen', address: '192.168.1.71' }),
    ]);
    const onClose = vi.fn();
    renderWizard(SHELLY, onClose);
    const address = screen.getByRole('combobox', { name: /Address/u });

    address.focus();
    const list = await screen.findByRole('listbox', { name: 'Found on your network' });

    // Out of the form, so it takes no room in it, and in the dialog, which makes the rest inert.
    expect(list.closest('[data-popover]')?.parentElement?.tagName).toBe('DIALOG');
    expect(document.activeElement).toBe(address);

    fireEvent.keyDown(address, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(address, { key: 'ArrowDown' });
    fireEvent.keyDown(address, { key: 'Enter' });
    expect((address as HTMLInputElement).value).toMatch(/^192\.168\.1\.7[01]$/u);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('asks for the password when the device reports one, and answers in the same flow', async () => {
    vi.mocked(beginConnectionPairing).mockResolvedValue({
      kind: 'ask',
      flowId: '5f1d7f3c-2f7a-4f43-9a1e-0b6b3f0a8c11',
      message: 'This plug is protected by a password.',
      fields: [
        { key: 'password', type: 'secret', label: 'Password', isRequired: true, maxLength: 512 },
      ],
    });
    vi.mocked(answerPairing).mockResolvedValue({
      kind: 'connected',
      result: { type: 'candidates', candidates: [recognised()] },
    });
    renderWizard(SHELLY);

    recognise('192.168.1.66');

    expect(await screen.findByText('Password needed')).toBeTruthy();
    expect(screen.getByText('Reached 192.168.1.66')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Password/u), { target: { value: 'secret-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));

    expect(await screen.findByText('Name and room')).toBeTruthy();
    expect(answerPairing).toHaveBeenCalledWith('5f1d7f3c-2f7a-4f43-9a1e-0b6b3f0a8c11', {
      password: 'secret-1',
    });
  });

  it('puts a failure that blames a field under it, back at the address', async () => {
    vi.mocked(beginConnectionPairing).mockResolvedValue({
      kind: 'failed',
      message: 'This address is not a Shelly.',
      field: 'host',
      canAddAnyway: false,
    });
    renderWizard(SHELLY);

    recognise('192.168.1.9');

    expect(await screen.findByText('This address is not a Shelly.')).toBeTruthy();
    expect(screen.getByText('Network address')).toBeTruthy();
  });

  it('adds a device that did not answer anyway, with the model picked', async () => {
    vi.mocked(beginConnectionPairing).mockResolvedValue({
      kind: 'failed',
      message: 'Nothing answered within 20 seconds.',
      canAddAnyway: true,
    });
    vi.mocked(createDevice).mockResolvedValue(ADDED);
    renderWizard(SHELLY);

    recognise('192.168.1.58');
    fireEvent.click(await screen.findByRole('button', { name: 'Add it anyway' }));

    expect(screen.getByText('Model and name')).toBeTruthy();
    fireEvent.focus(screen.getByRole('combobox', { name: /Model/u }));
    fireEvent.change(screen.getByRole('combobox', { name: /Model/u }), {
      target: { value: 'h&t' },
    });
    fireEvent.mouseDown(screen.getByRole('option', { name: /H&T Gen3/u }));
    fireEvent.click(screen.getByRole('button', { name: /Add device/u }));

    await waitFor(() => {
      expect(createDevice).toHaveBeenCalledWith(
        expect.objectContaining({
          vendorId: 'shelly',
          connectionId: 'lan',
          model: 'H&T Gen3',
          name: 'H&T Gen3',
          values: { host: '192.168.1.58' },
        }),
      );
    });
  });

  it('never adds twice a device already in the house on this connection', async () => {
    vi.mocked(beginConnectionPairing).mockResolvedValue({
      kind: 'connected',
      result: {
        type: 'candidates',
        candidates: [
          recognised({ existingDevice: { deviceId: 'shelly-coffee', name: 'Coffee machine' } }),
        ],
      },
    });
    renderWizard(SHELLY);

    recognise('192.168.1.61');

    expect(await screen.findByText('Already added')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open/u }).getAttribute('href')).toContain(
      'shelly-coffee',
    );
    expect(screen.queryByRole('button', { name: /Add device/u })).toBeNull();
  });

  it('adds a twin as a second way into the device in the house', async () => {
    vi.mocked(beginConnectionPairing).mockResolvedValue({
      kind: 'connected',
      result: {
        type: 'candidates',
        candidates: [
          recognised({ twinOf: { deviceId: 'matter-ceiling', name: 'Living room ceiling' } }),
        ],
      },
    });
    vi.mocked(adoptDiscovered).mockResolvedValue(ADDED);
    renderWizard(SHELLY);

    recognise('192.168.1.40');

    expect(await screen.findByText('Already in the house another way')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));
    fireEvent.change(screen.getByLabelText(/^Name/u), { target: { value: 'Ceiling' } });
    fireEvent.click(screen.getByRole('button', { name: /Add device/u }));

    await waitFor(() => {
      expect(adoptDiscovered).toHaveBeenCalledWith(
        'aa11bb22cc33dd44',
        expect.objectContaining({ asTwinOf: 'matter-ceiling' }),
      );
    });
  });

  it('gives more than four options a step of their own', async () => {
    const many: SetupField[] = ['a', 'b', 'c', 'd', 'e'].map((key) => ({
      key,
      type: 'boolean',
      label: `Option ${key}`,
      isRequired: false,
      default: false,
    }));
    vi.mocked(beginConnectionPairing).mockResolvedValue({
      kind: 'connected',
      result: { type: 'candidates', candidates: [recognised()] },
    });
    renderWizard({ ...SHELLY, drivers: [{ ...PLUG, options: { constants: {}, fields: many } }] });

    recognise('192.168.1.66');
    fireEvent.change(await screen.findByLabelText(/^Name/u), { target: { value: 'Plug' } });
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));

    expect(
      await screen.findByText('Each option has a default; change only what you need.'),
    ).toBeTruthy();
    expect(screen.getAllByRole('switch')).toHaveLength(5);
  });
});
