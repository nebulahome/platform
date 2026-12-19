/**
 * Tests for building a {@link TargetHouse} snapshot from web UI registry views.
 */
import { describe, expect, it } from 'vitest';

import { entityIdSchema, membersOf } from '@nebulahome/contracts';

import { targetHouseOfViews } from '@/library/target-house';
import { aDevice, anArea, anEntity, aTag } from '@/testing/fixtures';

describe('targetHouseOfViews', () => {
  it('merges entity and device tag keys matched by source id and device entityIds', () => {
    const outdoors = aTag('outdoors');
    const night = aTag('night');
    const deviceTag = aTag('energy');
    const unknownId = '00000000-0000-4000-8000-ffffffffffff';
    const directDevice = aDevice({
      id: 'shelly-porch',
      tagIds: [outdoors.id, unknownId],
    });
    const packageDevice = aDevice({
      id: 'pkg-energy',
      entityIds: [entityIdSchema.parse('sensor.total_power')],
      tagIds: [deviceTag.id],
    });
    const porchLight = anEntity({
      entityId: 'light.porch',
      source: 'shelly-porch',
      tagIds: [night.id],
    });
    const totalPower = anEntity({
      entityId: 'sensor.total_power',
      source: 'derived',
      tagIds: [night.id, deviceTag.id],
    });

    const house = targetHouseOfViews(
      [porchLight, totalPower],
      [directDevice, packageDevice],
      [],
      [outdoors, night, deviceTag],
    );

    expect(house.entities.get('light.porch')?.tagKeys).toEqual(['night', 'outdoors']);
    expect(house.entities.get('sensor.total_power')?.tagKeys).toEqual(['night', 'energy']);
    expect(house.tagKeys).toEqual(new Set(['outdoors', 'night', 'energy']));
  });

  it('maps area parent keys and resolves house, floor, and room membership', () => {
    const home = anArea('home', 'house', null);
    const ground = anArea('ground', 'floor', home.id);
    const kitchen = anArea('kitchen', 'room', ground.id);
    const hidden = anEntity({ entityId: 'light.hidden', areaKey: 'kitchen', isHidden: true });
    const disabled = anEntity({ entityId: 'light.off', areaKey: 'kitchen', isEnabled: false });
    const lamp = anEntity({ entityId: 'light.kitchen', areaKey: 'kitchen' });

    const house = targetHouseOfViews([lamp, hidden, disabled], [], [home, ground, kitchen], []);

    expect(house.areas.get('kitchen')?.parentKey).toBe('ground');
    expect(house.areas.get('ground')?.parentKey).toBe('home');
    expect(house.areas.get('home')?.parentKey).toBeNull();
    expect(membersOf({ kind: 'area', areaKey: 'home', exclude: [] }, house)).toEqual([
      'light.kitchen',
    ]);
    expect(house.entities.get('light.kitchen')?.isLinked).toBe(false);
  });

  it('sets parentKey to null when an area parent is missing from the list', () => {
    const orphan = anArea('orphan', 'room', 'missing-floor');

    const house = targetHouseOfViews([], [], [orphan], []);

    expect(house.areas.get('orphan')?.parentKey).toBeNull();
  });
});
