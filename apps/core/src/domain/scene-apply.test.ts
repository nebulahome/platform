/**
 * What applying a scene sends to whom, and what it comes to as a whole.
 */
import { describe, expect, it } from 'vitest';

import { sceneMemberSchema, targetHouseOf } from '@nebulahome/contracts';

import { sceneResultOf, sceneWork } from './scene-apply.js';

/**
 * A lamp of the living room.
 *
 * @param entityId - Its address.
 * @returns The entity.
 */
const lamp = (entityId: string) => ({
  entityId,
  domain: 'light',
  areaKey: 'living_room',
  tagKeys: [],
  isEnabled: true,
  isHidden: false,
  isLinked: false,
});

const HOUSE = targetHouseOf(
  [lamp('light.a'), lamp('light.b')],
  [{ key: 'living_room', parentKey: null }],
  [],
);
const ROOM = sceneMemberSchema.parse({
  target: { kind: 'area', areaKey: 'living_room', domain: 'light' },
  commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
});

// Written the wrong way round: the order is the scene's to keep, not the document's.
const OWN = sceneMemberSchema.parse({
  target: { kind: 'entity', entityId: 'light.a' },
  commands: [
    { capability: 'level', params: { command: 'set_level', level: 40 } },
    { capability: 'on_off', params: { command: 'turn_on' } },
  ],
});

/**
 * An entity commanded as itself.
 *
 * @param entityId - The entity.
 * @returns It.
 */
const itself = (entityId: string): string => entityId;

describe('sceneWork', () => {
  it('sends an entity what its closest member says, switched on before it is dimmed', () => {
    const work = sceneWork([ROOM, OWN], HOUSE, { holderOf: itself });

    expect(work.map(({ entityId, member }) => [entityId, member])).toEqual([
      ['light.b', 'area:living_room:light'],
      ['light.a', 'light.a'],
    ]);
    expect(work[1]?.commands.map((step) => step.params['command'])).toEqual([
      'turn_on',
      'set_level',
    ]);
  });

  it('refuses what may not be controlled, named or reached through its room', () => {
    const work = sceneWork([ROOM, OWN], HOUSE, {
      holderOf: itself,
      mayControl: new Set(['light.a']),
    });

    expect(work.map((entry) => entry.refusal)).toEqual([
      'You may not control this entity',
      undefined,
    ]);
  });

  it('tries only the members asked for, each keeping to its own entities', () => {
    const work = sceneWork([ROOM, OWN], HOUSE, {
      holderOf: itself,
      only: new Set(['area:living_room:light']),
    });

    expect(work.map((entry) => entry.entityId)).toEqual(['light.b']);
  });
});

describe('sceneResultOf', () => {
  it.each([
    [['ok', 'skipped'], 'applied'],
    [[], 'applied'],
    [['ok', 'failed'], 'partial'],
    [['rolled_back', 'failed'], 'rolled_back'],
    [['failed', 'skipped'], 'failed'],
  ] as const)('reads %j as %s', (results, expected) => {
    expect(sceneResultOf(results.map((result) => ({ result })))).toBe(expected);
  });
});
