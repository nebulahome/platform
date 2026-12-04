/**
 * A device as a card reads it: its entities by key and index, on a device reached one way and on
 * one reached two ways, where the card's vendor is asked first and the holder after.
 */
import { describe, expect, it } from 'vitest';

import type { EntityView } from '@nebulahome/contracts';

import { deviceViewOf } from '@/extensions/sdk-devices';
import { viewOf } from '@/extensions/sdk-ui';
import { aDevice, aDeviceWay as way, anEntity, anEntitySource as source } from '@/testing/fixtures';

/**
 * An entity as a card sees it, with no reading since the API's.
 *
 * @param entity - The entity, as the API lists it.
 * @returns The view.
 */
const idOf = (entity: EntityView) => viewOf(entity, undefined);

/**
 * The ids of what a lookup found.
 *
 * @param found - An entity, several, or none.
 * @returns Their ids.
 */
function ids(
  found: { readonly entityId: string } | readonly { readonly entityId: string }[] | undefined,
) {
  return found === undefined
    ? undefined
    : 'entityId' in found
      ? found.entityId
      : found.map((each) => each.entityId);
}

describe('a device reached one way', () => {
  const outlet2 = anEntity({ entityId: 'switch.duo_2', key: 'outlet', index: 2 });
  const outlet1 = anEntity({ entityId: 'switch.duo_1', key: 'outlet', index: 1 });
  const power2 = anEntity({ entityId: 'sensor.duo_power_2', key: 'power', index: 2 });
  const temperature = anEntity({ entityId: 'sensor.duo_temperature', key: 'temperature' });
  const stranger = anEntity({ entityId: 'sensor.other_temperature', key: 'temperature' });
  const device = aDevice({
    id: 'acme-duo',
    vendorId: 'acme',
    driverId: 'duo',
    model: 'DUO-2',
    areaKey: 'kitchen',
    entityIds: [outlet2, outlet1, power2, temperature].map((entity) => entity.entityId),
  });
  const view = deviceViewOf(device, [outlet2, stranger, outlet1, power2, temperature], null, idOf);

  it('says what the device is', () => {
    expect(view).toMatchObject({
      id: 'acme-duo',
      areaId: 'kitchen',
      vendorId: 'acme',
      driverId: 'duo',
      model: 'DUO-2',
      isAvailable: true,
    });
  });

  it('finds its own entities by key and index, ordered by index', () => {
    expect(ids(view.entities('outlet'))).toEqual(['switch.duo_1', 'switch.duo_2']);
    expect(ids(view.entity('power', 2))).toBe('sensor.duo_power_2');
    expect(ids(view.entity('temperature'))).toBe('sensor.duo_temperature');
    expect(view.entity('power')).toBeUndefined();
    expect(view.entities('humidity')).toEqual([]);
  });

  it('is available while its integration runs it; the platform’s own devices always', () => {
    expect(deviceViewOf(aDevice({ state: 'failed' }), [], null, idOf).isAvailable).toBe(false);
    expect(
      deviceViewOf(aDevice({ origin: 'package', state: 'stopped' }), [], null, idOf).isAvailable,
    ).toBe(true);
  });
});

describe('a device reached two ways', () => {
  // The plug over its own protocol holds it; Matter is the second way in.
  const outlet = anEntity({
    entityId: 'switch.duo_1',
    source: 'acme-duo',
    key: 'outlet',
    index: 1,
    linked: {
      sources: [source('acme-duo', 'outlet#1'), source('matter-duo', 'onoff#1')],
      transport: null,
      preferred: 'acme-duo',
      active: 'acme-duo',
    },
  });
  const energy = anEntity({ entityId: 'sensor.duo_energy', source: 'matter-duo', key: 'energy' });
  const device = aDevice({
    id: 'acme-duo',
    vendorId: 'acme',
    entityIds: [outlet.entityId, energy.entityId],
    linked: { ways: [way('acme-duo', 'acme'), way('matter-duo', 'matter')], preferred: 'acme-duo' },
  });

  it('asks the holder only, when no vendor is preferred', () => {
    const view = deviceViewOf(device, [outlet, energy], null, idOf);

    expect(ids(view.entity('outlet', 1))).toBe('switch.duo_1');
    expect(view.entity('onoff', 1)).toBeUndefined();
    expect(view.entity('energy')).toBeUndefined();
  });

  it('asks the way of the preferred vendor first, and answers the entity that leads', () => {
    const view = deviceViewOf(device, [outlet, energy], 'matter', idOf);

    expect(ids(view.entity('onoff', 1))).toBe('switch.duo_1');
    expect(ids(view.entities('onoff'))).toEqual(['switch.duo_1']);
    expect(ids(view.entity('energy'))).toBe('sensor.duo_energy');
    expect(ids(view.entity('outlet', 1))).toBe('switch.duo_1');
  });
});
