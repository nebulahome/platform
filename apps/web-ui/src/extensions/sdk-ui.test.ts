/**
 * A package's settings as its components read them: what was saved, with the defaults and the
 * secrets as whether one is saved; and, before anything is read, what the declaration gives.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { entityIdSchema } from '@nebulahome/contracts';
import { defineSettings, field } from '@nebulahome/package-sdk';
import type { ExtensionSource } from '@nebulahome/ui-contract';

import {
  declaredSettingsOf,
  ExtensionScope,
  PACKAGE_UI_HOST,
  UI_HOOKS_HOST,
  visibleSettingsOf,
} from '@/extensions/sdk-ui';
import type * as Api from '@/library/api';
import { fetchDevices, fetchEntities } from '@/library/api';
import { useLive } from '@/live/live-store';
import { aDevice, aDeviceWay, anEntity, anEntitySource } from '@/testing/fixtures';

vi.mock('@/library/api', async (original) => ({
  ...(await original<typeof Api>()),
  fetchEntities: vi.fn(),
  fetchDevices: vi.fn(),
}));

describe('useEntity', () => {
  it('draws again for its own entity’s reading, not for another’s', async () => {
    const relay = anEntity();
    const lamp = anEntity({ entityId: 'light.porch' });
    const queryClient = new QueryClient();
    let renders = 0;

    vi.mocked(fetchEntities).mockResolvedValue([relay, lamp]);
    useLive.getState().reset();

    const { result } = renderHook(
      () => {
        renders += 1;

        return UI_HOOKS_HOST.useEntity(relay.entityId);
      },
      {
        wrapper: ({ children }) =>
          createElement(QueryClientProvider, { client: queryClient }, children),
      },
    );

    await waitFor(() => {
      expect(result.current?.state).toEqual({ on_off: { isOn: false } });
    });

    const before = renders;
    const change = {
      type: 'state_changed',
      state: { on_off: { isOn: true } },
      attributes: {},
      isAvailable: true,
      changedAt: new Date('2026-09-20T09:00:00.000Z'),
    } as const;

    act(() => {
      useLive.getState().apply({ ...change, entityId: entityIdSchema.parse('light.porch') });
      useLive.getState().flush();
    });
    expect(renders).toBe(before);

    act(() => {
      useLive.getState().apply({ ...change, entityId: relay.entityId });
      useLive.getState().flush();
    });
    expect(result.current?.state).toEqual({ on_off: { isOn: true } });
    expect(result.current?.lastChanged).toBe('2026-09-20T09:00:00.000Z');
  });

  it('names its device by the id useDevice takes, not by the row', async () => {
    const relay = anEntity();
    const queryClient = new QueryClient();

    vi.mocked(fetchEntities).mockResolvedValue([relay]);
    vi.mocked(fetchDevices).mockResolvedValue([
      aDevice({ id: 'shelly-garage', entityIds: [relay.entityId] }),
    ]);

    const { result } = renderHook(() => UI_HOOKS_HOST.useEntity(relay.entityId), {
      wrapper: ({ children }) =>
        createElement(QueryClientProvider, { client: queryClient }, children),
    });

    await waitFor(() => {
      expect(result.current?.deviceId).toBe('shelly-garage');
    });
  });
});

describe('the hooks inside an integration’s card', () => {
  // A plug reached over its own protocol (acme) and over Matter; a relay of another vendor.
  const outlet = anEntity({
    entityId: 'switch.duo_1',
    source: 'acme-duo',
    key: 'outlet',
    index: 1,
    linked: {
      sources: [anEntitySource('acme-duo', 'outlet#1'), anEntitySource('matter-duo', 'onoff#1')],
      transport: null,
      preferred: 'acme-duo',
      active: 'acme-duo',
    },
  });
  const relay = anEntity({ entityId: 'switch.garage', source: 'shelly-garage' });
  const reported = anEntity({ entityId: 'sensor.acme_hub', source: 'acme' });
  const duo = aDevice({
    id: 'acme-duo',
    vendorId: 'acme',
    entityIds: [outlet.entityId],
    linked: {
      ways: [aDeviceWay('acme-duo', 'acme'), aDeviceWay('matter-duo', 'matter')],
      preferred: 'acme-duo',
    },
  });

  /**
   * Runs a hook inside an extension's scope.
   *
   * @param source - Whose scope.
   * @param hook - The hook.
   * @returns What renderHook returns.
   */
  function inScope<T>(source: ExtensionSource, hook: () => T) {
    const queryClient = new QueryClient();

    vi.mocked(fetchEntities).mockResolvedValue([outlet, relay, reported]);
    vi.mocked(fetchDevices).mockResolvedValue([duo, aDevice()]);

    return renderHook(hook, {
      wrapper: ({ children }) =>
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(
            ExtensionScope,
            { value: { ...source, name: 'Acme', version: '1.0.0' }, portal: null },
            children,
          ),
        ),
    });
  }

  it('lists as its own the entities of the integration’s devices', async () => {
    const { result } = inScope({ kind: 'integration', id: 'acme' }, () =>
      UI_HOOKS_HOST.useEntities().map((entity) => entity.entityId),
    );

    await waitFor(() => {
      expect(result.current).toEqual(['switch.duo_1']);
    });
  });

  it('lists as a package’s own the entities it reports', async () => {
    const { result } = inScope({ kind: 'package', id: 'acme' }, () =>
      UI_HOOKS_HOST.useEntities().map((entity) => entity.entityId),
    );

    await waitFor(() => {
      expect(result.current).toEqual(['sensor.acme_hub']);
    });
  });

  it('reads a device reached two ways through the integration’s own way first', async () => {
    const matter = inScope(
      { kind: 'integration', id: 'matter' },
      () => UI_HOOKS_HOST.useDevice('acme-duo')?.entity('onoff', 1)?.entityId,
    );
    const pkg = inScope({ kind: 'package', id: 'matter' }, () => {
      const device = UI_HOOKS_HOST.useDevice('acme-duo');

      return [device?.entity('outlet', 1)?.entityId, device?.entity('onoff', 1)?.entityId];
    });

    await waitFor(() => {
      expect(matter.result.current).toBe('switch.duo_1');
      // A package's card prefers no way: Matter's key is not the holder's.
      expect(pkg.result.current).toEqual(['switch.duo_1', undefined]);
    });
  });

  it('refuses the package’s own hooks', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => inScope({ kind: 'integration', id: 'acme' }, PACKAGE_UI_HOST.usePackage)).toThrow(
      /outside a package/u,
    );
  });
});

describe('visibleSettingsOf', () => {
  it('fills the defaults in, and reads a secret as whether one is saved', () => {
    expect(
      visibleSettingsOf(
        { interval: 4, token: { $sealed: true } },
        {
          transport: {
            constants: {},
            fields: [
              {
                key: 'interval',
                type: 'number',
                label: 'Tick every',
                isRequired: false,
                isInteger: true,
                default: 10,
              },
              {
                key: 'city',
                type: 'text',
                label: 'City',
                isRequired: false,
                maxLength: 512,
                default: 'Turin',
              },
              { key: 'token', type: 'secret', label: 'Token', isRequired: false, maxLength: 512 },
              { key: 'other', type: 'secret', label: 'Other', isRequired: false, maxLength: 512 },
            ],
          },
          options: { constants: {}, fields: [] },
        },
      ),
    ).toEqual({ interval: 4, city: 'Turin', token: true, other: false });
  });
});

describe('declaredSettingsOf', () => {
  it('gives each declared default, and no secret, before anything is read', () => {
    const settings = defineSettings({
      interval: field.number({ label: 'Tick every', default: 10 }),
      city: field.text({ label: 'City' }),
      token: field.secret({ label: 'Token' }),
    });

    expect(declaredSettingsOf(settings)).toEqual({ interval: 10, token: false });
    expect(declaredSettingsOf(undefined)).toEqual({});
  });
});

describe('useFormatReading', () => {
  it('writes a reading as the interface does, with what its owner chose', async () => {
    const reading = {
      capabilities: [{ capability: 'sensor_numeric' as const, params: {} }],
      deviceClass: 'power',
      unitOfMeasurement: 'W',
      state: { sensor_numeric: { value: 1234 } },
    };
    const meter = anEntity({ ...reading, entityId: 'sensor.meter', displayPrecision: 0 });
    const plug = anEntity({
      ...reading,
      entityId: 'sensor.plug',
      displayUnit: 'W',
      displayDecimals: 1,
    });
    const heating = anEntity({
      entityId: 'climate.hall',
      capabilities: [{ capability: 'thermostat', params: {} }],
      state: { thermostat: { currentTemperature: 20, targetTemperature: 21, mode: 'heat' } },
    });
    const silent = anEntity({ ...reading, entityId: 'sensor.silent', state: null });
    const queryClient = new QueryClient();

    vi.mocked(fetchEntities).mockResolvedValue([meter, plug, heating, silent]);
    vi.mocked(fetchDevices).mockResolvedValue([]);
    useLive.getState().reset();

    const { result } = renderHook(
      () => ({
        entities: [
          UI_HOOKS_HOST.useEntity(meter.entityId),
          UI_HOOKS_HOST.useEntity(plug.entityId),
          UI_HOOKS_HOST.useEntity(heating.entityId),
          UI_HOOKS_HOST.useEntity(silent.entityId),
        ].filter((entity) => entity !== undefined),
        format: UI_HOOKS_HOST.useFormatReading(),
      }),
      {
        wrapper: ({ children }) =>
          createElement(QueryClientProvider, { client: queryClient }, children),
      },
    );

    await waitFor(() => {
      expect(result.current.entities).toHaveLength(4);
    });

    const { entities, format } = result.current;

    expect(entities.map((entity) => format(entity).text)).toEqual([
      '1.2 kW',
      '1,234.0 W',
      '20.0 °C',
      '—',
    ]);

    // A target, a peak, and the numbers of a chart in the unit of its largest.
    const [first, , thermostat] = entities;

    if (first === undefined || thermostat === undefined) {
      throw new Error('The house was not read');
    }

    expect(format(thermostat, 21).text).toBe('21.0 °C');
    expect(format(first, 300).text).toBe('300 W');
    expect(format(first, 300, format(first, 3000).unit).text).toBe('0.3 kW');

    // A difference is not a temperature, and a number a person sets is never scaled.
    expect(format.change(thermostat, -0.5)?.text).toBe('0.5 °C');
    expect(format.change(first, 0.0001)).toBeNull();
    expect(
      format({ ...first, capabilities: { number: { min: 0, max: 6000, step: 1 } } }, 1500).text,
    ).toBe('1,500 W');

    expect(
      format.change({ ...first, capabilities: { number: { min: 0, max: 9000, step: 1 } } }, -1500)
        ?.text,
    ).toBe('1,500 W');

    // What an extension computes with stays as it is stored.
    expect([first.unitOfMeasurement, first.displayPrecision]).toEqual(['W', 0]);
  });
});
