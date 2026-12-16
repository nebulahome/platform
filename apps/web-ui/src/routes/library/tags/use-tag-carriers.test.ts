/**
 * What a tag is on, how it is described, and how the house is laid out for its dialogs.
 */
import { describe, expect, it } from 'vitest';

import { vendorNamesOf } from '@/library/device-entities';
import { anEntity } from '@/testing/fixtures';
import {
  OSPITI_ROLE,
  TAG_SAMPLE_AREAS,
  TAG_SAMPLE_DEVICES,
  TAG_SAMPLE_ENTITIES,
  TAG_SAMPLE_TAGS,
  TAG_SAMPLE_VENDORS,
} from '@/testing/tag-samples';

import {
  buildTagHouse,
  carriersOf,
  describeTag,
  describeTagLong,
  isTagShown,
  rolesCarrying,
  tagHits,
} from './use-tag-carriers';

const HOUSE = buildTagHouse({
  devices: TAG_SAMPLE_DEVICES,
  entities: TAG_SAMPLE_ENTITIES,
  areas: TAG_SAMPLE_AREAS,
  vendorNames: vendorNamesOf(TAG_SAMPLE_VENDORS),
  canWriteDevice: true,
  canWriteEntity: () => true,
});

/**
 * A sample tag by name.
 *
 * @param name - Its name.
 * @returns The tag.
 * @throws {Error} When the samples have no tag by that name.
 */
function tagNamed(name: string) {
  const tag = TAG_SAMPLE_TAGS.find((each) => each.name === name);

  if (tag === undefined) {
    throw new Error(name);
  }

  return tag;
}

describe('buildTagHouse', () => {
  it('lists the rooms floor by floor, in their order, with "No room" last', () => {
    expect(HOUSE.rooms.map((room) => room.name)).toEqual([
      'Cucina',
      'Soggiorno',
      'Giardino',
      'Camera',
      'Bagno',
      'Casa',
      'Piano Terra',
      'Primo Piano',
      'No room',
    ]);
    expect(HOUSE.rooms[0]?.floor).toBe('Piano Terra');
  });

  it('names a device by its kind and integration, and an entity by its device', () => {
    const lamp = HOUSE.devices.find((device) => device.id === 'lampada-comodino');
    const battery = HOUSE.entities.find(
      (entity) => entity.id === 'sensor.termometro_cucina_batteria',
    );

    expect(lamp?.subtitle).toBe('Light · Shelly');
    expect(battery?.subtitle).toBe('Termometro cucina');
    expect(battery?.label).toBe('Termometro cucina · Battery');
    expect(battery?.roomId).toBe('cucina');
  });

  it('orders devices by room, then name, and puts the roomless last', () => {
    expect(HOUSE.devices[0]?.id).toBe('termometro-cucina');
    expect(HOUSE.devices.at(-1)?.id).toBe('valvola-termo');
  });

  it("places an entity in its own area before its device's", () => {
    const house = buildTagHouse({
      devices: TAG_SAMPLE_DEVICES,
      entities: [
        anEntity({ entityId: 'light.luce_giardino', source: 'luce-giardino', areaKey: 'bagno' }),
      ],
      areas: TAG_SAMPLE_AREAS,
      vendorNames: new Map(),
      canWriteDevice: false,
      canWriteEntity: () => false,
    });

    expect(house.entities[0]?.roomId).toBe('bagno');
    expect(house.entities[0]?.canWrite).toBe(false);
    expect(house.devices[0]?.canWrite).toBe(false);
  });
});

describe('carriersOf', () => {
  it('finds the devices and the entities that carry a tag', () => {
    const carriers = carriersOf(tagNamed('Clima'), HOUSE);

    expect(carriers.devices.map((device) => device.id)).toEqual(['termometro-camera']);
    expect(carriers.entities.map((entity) => entity.name)).toEqual(['Humidity', 'Temperature']);
    expect(carriers.total).toBe(3);
  });
});

describe('search', () => {
  it('shows a tag by its name with no hits, or by what it is on with them', () => {
    const esterno = tagNamed('Esterno');
    const carriers = carriersOf(esterno, HOUSE);

    expect(isTagShown(esterno, carriers, 'ester')).toBe(true);
    expect(tagHits(esterno, carriers, 'ester')).toEqual([]);
    expect(tagHits(esterno, carriers, 'giardino').map((thing) => thing.label)).toEqual([
      'Luce giardino',
    ]);
    expect(isTagShown(esterno, carriers, 'lavatrice')).toBe(false);
  });

  it('finds an entity by its "Device · Entity" label', () => {
    const clima = tagNamed('Clima');

    expect(
      tagHits(clima, carriersOf(clima, HOUSE), 'cucina humid').map((thing) => thing.label),
    ).toEqual(['Termometro cucina · Humidity']);
  });
});

describe('words', () => {
  it('describes a tag short and long', () => {
    expect(describeTag({ deviceCount: 3, entityCount: 1 })).toBe('3 devices · 1 entity');
    expect(describeTag({ deviceCount: 0, entityCount: 2 })).toBe('2 entities');
    expect(describeTag({ deviceCount: 0, entityCount: 0 })).toBe('Nothing yet');
    expect(describeTagLong({ deviceCount: 1, entityCount: 2 })).toBe('1 device and 2 entities');
    expect(describeTagLong({ deviceCount: 0, entityCount: 0 })).toBe('nothing yet');
  });
});

describe('rolesCarrying', () => {
  it('finds a role with a permission scoped to the tag', () => {
    expect(rolesCarrying(tagNamed('Ospiti'), [OSPITI_ROLE])).toEqual([OSPITI_ROLE]);
    expect(rolesCarrying(tagNamed('Esterno'), [OSPITI_ROLE])).toEqual([]);
  });
});
