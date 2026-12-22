import { describe, expect, it } from 'vitest';

import type { ImportedAutomation } from '@/library/ha-import';
import {
  missingOfAutomations,
  missingOfScenes,
  renameReferences,
  resolveScenes,
} from '@/library/library-import';
import { GUESTS, SCENE_ENTITIES } from '@/testing/scene-samples';

const SAMPLE: ImportedAutomation = {
  key: 'evening',
  name: 'Evening',
  description: '',
  mode: 'single',
  maxRuntimeMs: 60_000,
  isEnabled: true,
  definition: {
    triggers: [
      {
        type: 'entity',
        target: { kind: 'area', areaKey: 'old_kitchen', domain: 'binary_sensor', exclude: [] },
        change: { kind: 'state', to: 'on' },
      },
    ],
    if: [
      {
        type: 'entity',
        target: { kind: 'tag', tagKey: 'old_night', domain: 'light', exclude: [] },
        members: 'all',
        match: { kind: 'state', states: ['on'] },
      },
    ],
    then: [
      {
        type: 'command',
        target: {
          kind: 'entities',
          entityIds: ['light.gone_a', 'light.kept'],
          domain: 'light',
        },
        onFailure: 'partial',
        commands: [{ capability: 'level', params: { command: 'set_level', level: 50 } }],
      },
      {
        type: 'command',
        target: { kind: 'area', areaKey: 'old_kitchen', domain: 'light', exclude: [] },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
      },
    ],
  },
};

describe('missingOfAutomations', () => {
  it('gathers missing entities with command capabilities alongside missing areas and tags', () => {
    const missing = missingOfAutomations([SAMPLE], {
      entity: (id) => id === 'light.kept',
      area: () => false,
      tag: () => false,
    });

    expect(missing).toEqual({
      entities: [{ entityId: 'light.gone_a', uses: 1, capabilities: ['level'] }],
      areas: [{ key: 'old_kitchen', uses: 2 }],
      tags: [{ key: 'old_night', uses: 1 }],
    });
  });
});

describe('renameReferences', () => {
  it('renames entities, areas, and tags across an automation definition', () => {
    const [renamed] = renameReferences([SAMPLE], {
      entities: new Map([['light.gone_a', 'light.hall']]),
      areas: new Map([['old_kitchen', 'kitchen']]),
      tags: new Map([['old_night', 'night']]),
    });

    const json = JSON.stringify(renamed?.definition);
    expect(json).toContain('light.hall');
    expect(json).not.toContain('light.gone_a');
    expect(json).toContain('"areaKey":"kitchen"');
    expect(json).not.toContain('old_kitchen');
    expect(json).toContain('"tagKey":"night"');
    expect(json).not.toContain('old_night');
  });
});

describe('imported scenes', () => {
  const has = {
    entity: (entityId: string) => SCENE_ENTITIES.some((entity) => entity.entityId === entityId),
    area: (areaKey: string) => areaKey === 'kitchen',
    tag: () => true,
  };
  const entityOf = (entityId: string) =>
    SCENE_ENTITIES.find((entity) => entity.entityId === entityId);

  it('name the entities, the rooms and what each entity has to take', () => {
    expect(missingOfScenes([GUESTS], has)).toEqual({
      entities: [{ entityId: 'light.guest_room', uses: 1, capabilities: ['on_off', 'level'] }],
      areas: [{ key: 'cellar', uses: 1 }],
      tags: [],
    });
  });

  it('are pointed at what the house has, what an entity cannot take left out', () => {
    const [scene] = resolveScenes(
      [GUESTS],
      {
        entities: new Map([['light.guest_room', 'switch.coffee']]),
        areas: new Map([['cellar', 'kitchen']]),
      },
      entityOf,
    );

    expect(scene?.members.slice(1, 3)).toEqual([
      {
        target: { kind: 'entity', entityId: 'switch.coffee' },
        commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
      },
      {
        target: { kind: 'area', areaKey: 'kitchen', domain: 'light', exclude: [] },
        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
      },
    ]);
  });

  it('keep the first of two members that land on the same thing', () => {
    const [scene] = resolveScenes(
      [GUESTS],
      { entities: new Map([['light.guest_room', 'light.floor_lamp']]) },
      entityOf,
    );

    expect(scene?.members).toHaveLength(GUESTS.members.length - 1);
    expect(scene?.members[0]?.commands[1]?.params['level']).toBe(70);
  });
});
