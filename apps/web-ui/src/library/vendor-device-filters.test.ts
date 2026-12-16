/**
 * Narrowing an integration's devices: what each facet lets through, the order, and how the filter
 * lives in the address.
 */
import { describe, expect, it } from 'vitest';

import type { DeviceView } from '@nebulahome/contracts';

import { NO_AREA } from '@/lib/area-tree';
import { PRINTER } from '@/testing/printer-fixtures';

import {
  countStandings,
  deviceAddress,
  isNarrowing,
  matchesVendorDevice,
  narrowingCount,
  OPEN_VENDOR_DEVICE_FILTER,
  sortVendorDevices,
  VENDOR_DEVICE_FILTER_CODEC,
  type VendorDeviceFilter,
} from './vendor-device-filters';

const NOW = new Date('2026-11-24T12:00:00Z');

/**
 * A device.
 *
 * @param name - Its name.
 * @param fields - What else to set.
 * @returns The device.
 */
function device(name: string, fields: Partial<DeviceView> = {}): DeviceView {
  return { ...PRINTER, id: name.toLowerCase(), name, ...fields };
}

/**
 * The open filter with some facets set.
 *
 * @param fields - The facets.
 * @returns The filter.
 */
function filter(fields: Partial<VendorDeviceFilter>): VendorDeviceFilter {
  return { ...OPEN_VENDOR_DEVICE_FILTER, ...fields };
}

/**
 * Whether a device on its own passes a filter.
 *
 * @param each - The device.
 * @param fields - The facets.
 * @param isPart - Whether it is a part of another device.
 * @returns True when it passes.
 */
function passes(each: DeviceView, fields: Partial<VendorDeviceFilter>, isPart = false): boolean {
  return matchesVendorDevice(each, filter(fields), { isPart, now: NOW });
}

describe('matchesVendorDevice', () => {
  it('finds a device by its address', () => {
    const plug = device('Plug', { transportConfig: { host: '192.168.1.61' } });

    expect(passes(plug, { search: '1.61' })).toBe(true);
    expect(passes(plug, { search: '1.62' })).toBe(false);
  });

  it('groups the states by standing', () => {
    expect(passes(device('A', { state: 'starting' }), { statuses: ['identifying'] })).toBe(true);
    expect(passes(device('B', { state: 'stopped' }), { statuses: ['disabled'] })).toBe(true);
    expect(passes(device('C', { state: 'failed' }), { statuses: ['running'] })).toBe(false);
  });

  it('narrows by room, model and connection', () => {
    const lamp = device('Lamp', { areaKey: 'kitchen', model: 'Plus 2PM', connectionId: 'lan' });

    expect(passes(lamp, { areaKeys: ['kitchen'], model: 'Plus 2PM', connectionId: 'lan' })).toBe(
      true,
    );
    expect(passes(lamp, { areaKeys: ['garage'] })).toBe(false);
    expect(passes(lamp, { areaKeys: ['garage', 'kitchen'] })).toBe(true);
    expect(passes(lamp, { areaKeys: [NO_AREA] })).toBe(false);
    expect(passes(device('Loose', { areaKey: null }), { areaKeys: [NO_AREA] })).toBe(true);
    expect(passes(lamp, { model: 'Pro 3EM' })).toBe(false);
    expect(passes(lamp, { connectionId: 'matter' })).toBe(false);
    expect(passes(device('Hub', { connectionId: null }), { connectionId: 'lan' })).toBe(false);
  });

  it('keeps only the parts, or only the rest', () => {
    const ams = device('AMS');

    expect(passes(ams, { show: 'parts' }, true)).toBe(true);
    expect(passes(ams, { show: 'main' }, true)).toBe(false);
    expect(passes(ams, { show: 'parts' }, false)).toBe(false);
  });

  it('finds the silent ones, measured from when a never-heard device was added', () => {
    const hourAgo = new Date(NOW.getTime() - 61 * 60 * 1000);

    expect(passes(device('A', { lastUpdatedAt: hourAgo }), { isSilent: true })).toBe(true);
    expect(passes(device('B', { lastUpdatedAt: NOW }), { isSilent: true })).toBe(false);
    expect(passes(device('C', { createdAt: hourAgo }), { isSilent: true })).toBe(true);
    expect(passes(device('D'), { isSilent: true })).toBe(false);
  });

  it('finds the ones reached two ways', () => {
    const link: DeviceView['linked'] = { ways: [], preferred: 'lamp' };
    const linked = device('Lamp', { linked: link });

    expect(passes(linked, { isLinked: true })).toBe(true);
    expect(passes(device('Plug'), { isLinked: true })).toBe(false);
  });
});

describe('sortVendorDevices', () => {
  const kitchen = device('Kettle', {
    areaName: 'Kitchen',
    lastUpdatedAt: new Date('2026-11-24T11:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
  });
  const attic = device('Fan', {
    areaName: 'Attic',
    lastUpdatedAt: new Date('2026-11-24T11:59:00Z'),
    createdAt: null,
  });
  const nowhere = device('Bulb', {
    areaName: null,
    lastUpdatedAt: null,
    createdAt: new Date('2026-06-01T00:00:00Z'),
  });
  const names = (
    sort: Parameters<typeof sortVendorDevices>[1],
    direction: Parameters<typeof sortVendorDevices>[2] = 'asc',
  ): string[] =>
    sortVendorDevices([kitchen, attic, nowhere], sort, direction).map((each) => each.name);

  it('sorts by name, room and last report, with what is missing last', () => {
    expect(names('name')).toEqual(['Bulb', 'Fan', 'Kettle']);
    expect(names('area')).toEqual(['Fan', 'Kettle', 'Bulb']);
    expect(names('updated')).toEqual(['Fan', 'Kettle', 'Bulb']);
  });

  it('turns the order round, still with what is missing last', () => {
    expect(names('name', 'desc')).toEqual(['Kettle', 'Fan', 'Bulb']);
    expect(names('area', 'desc')).toEqual(['Kettle', 'Fan', 'Bulb']);
    expect(names('updated', 'desc')).toEqual(['Kettle', 'Fan', 'Bulb']);
  });

  it('sorts by model, and by status in the Status facet order', () => {
    const failing = device('Oven', { model: 'Alpha', state: 'failed' });
    const starting = device('Lamp', { model: 'Zeta', state: 'starting' });
    const stopped = device('Pump', { model: 'Alpha', state: 'stopped' });
    const running = device('Tap', { model: 'Mid', state: 'running' });
    const all = [stopped, failing, starting, running];

    expect(sortVendorDevices(all, 'model', 'asc').map((each) => each.name)).toEqual([
      'Oven',
      'Pump',
      'Tap',
      'Lamp',
    ]);
    expect(sortVendorDevices(all, 'status', 'asc').map((each) => each.name)).toEqual([
      'Tap',
      'Lamp',
      'Oven',
      'Pump',
    ]);
    expect(sortVendorDevices(all, 'status', 'desc').map((each) => each.name)).toEqual([
      'Pump',
      'Oven',
      'Lamp',
      'Tap',
    ]);
  });

  it('breaks a tie by name', () => {
    const twin = device('Ant', { areaName: 'Kitchen', lastUpdatedAt: kitchen.lastUpdatedAt });

    expect(sortVendorDevices([kitchen, twin], 'area', 'desc').map((each) => each.name)).toEqual([
      'Ant',
      'Kettle',
    ]);
    expect(sortVendorDevices([kitchen, twin], 'updated', 'desc').map((each) => each.name)).toEqual([
      'Ant',
      'Kettle',
    ]);
  });
});

describe('the rest', () => {
  it('round-trips the filter through the address, leaving the defaults out', () => {
    const set = filter({
      search: 'ams',
      statuses: ['failed', 'disabled'],
      areaKeys: ['garage', NO_AREA],
      model: 'H2D',
      connectionId: 'mqtt',
      show: 'parts',
      isSilent: true,
      isLinked: true,
    });

    expect(
      VENDOR_DEVICE_FILTER_CODEC.read(new URLSearchParams(VENDOR_DEVICE_FILTER_CODEC.write(set))),
    ).toEqual(set);
    expect(VENDOR_DEVICE_FILTER_CODEC.write(OPEN_VENDOR_DEVICE_FILTER)).toEqual({});
    expect(VENDOR_DEVICE_FILTER_CODEC.read(new URLSearchParams({ show: '?' })).show).toBe('all');
  });

  it('counts the facets set, not the search', () => {
    expect(narrowingCount(filter({ search: 'x' }))).toBe(0);
    expect(narrowingCount(filter({ statuses: ['running', 'failed'], isSilent: true }))).toBe(2);
    expect(isNarrowing(filter({ search: ' ' }))).toBe(false);
    expect(isNarrowing(filter({ search: 'x' }))).toBe(true);
  });

  it('names a device address', () => {
    expect(deviceAddress(device('A', { transportConfig: { address: '10.0.0.2' } }))).toBe(
      '10.0.0.2',
    );
    expect(deviceAddress(device('B', { mac: '3C:2E:F5:A1:07:9B' }))).toBe('3C:2E:F5:A1:07:9B');
  });

  it('counts the devices by standing', () => {
    expect(
      countStandings([
        device('A'),
        device('B', { state: 'starting' }),
        device('C', { state: 'stopped' }),
      ]),
    ).toEqual({ running: 1, identifying: 1, failed: 0, disabled: 1 });
  });
});
