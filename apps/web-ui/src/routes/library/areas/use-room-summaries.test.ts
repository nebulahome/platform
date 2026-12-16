/**
 * What the Areas page shows of each room: its devices with their kind and state, how many are on,
 * its climate, and the devices in no room.
 */
import { describe, expect, it } from 'vitest';

import { buildAreaTree } from '@/lib/area-tree';
import { vendorNamesOf } from '@/library/device-entities';
import {
  AREA_SAMPLE_AREAS,
  AREA_SAMPLE_DEVICES,
  AREA_SAMPLE_ENTITIES,
  AREA_SAMPLE_VENDORS,
} from '@/testing/area-samples';

import { climateText, summariseRooms } from './use-room-summaries';

const { rooms, loose } = summariseRooms({
  tree: buildAreaTree(AREA_SAMPLE_AREAS),
  devices: AREA_SAMPLE_DEVICES,
  entities: AREA_SAMPLE_ENTITIES,
  readings: {},
  vendorNames: vendorNamesOf(AREA_SAMPLE_VENDORS),
});

describe('summariseRooms', () => {
  it('puts each device in its room, with its kind and its state', () => {
    const cucina = rooms.get('cucina');

    expect(cucina?.devices.map((each) => [each.device.name, each.group, each.stateText])).toEqual([
      ['Luce cucina', 'light', 'On'],
      ['Presa forno', 'power', 'Off'],
      ['Termometro cucina', 'climate', '22.4 °C · 48%'],
      ['Tapparella cucina', 'cover', ''],
    ]);
  });

  it('counts what is on, and reads the room’s climate', () => {
    const sala = rooms.get('sala');

    expect(sala?.devices).toHaveLength(14);
    expect(sala?.onCount).toBe(4);
    expect(sala?.temperature).toBe(21.4);
    expect(sala?.humidity).toBe(51);
    expect(rooms.get('bagno_2')?.devices).toEqual([]);
    expect(rooms.get('bagno')?.temperature).toBeUndefined();
  });

  it('lists the devices in no room, with their integration', () => {
    expect(loose.map((each) => each.device.name)).toHaveLength(6);
    expect(loose.find((each) => each.device.id === 'stampante')?.vendorName).toBe('Bambu Lab');
  });
});

describe('climateText', () => {
  it('says a temperature to one decimal and a whole humidity', () => {
    expect(climateText(19.84, 55.4)).toBe('19.8 °C · 55%');
    expect(climateText(20, undefined)).toBe('20.0 °C');
  });
});
