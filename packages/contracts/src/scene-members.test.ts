/**
 * What a scene may hold, and which of its members sets an entity several stand for.
 */
import { describe, expect, it } from 'vitest';

import type { CommandStep } from './automation-actions.js';
import {
  ownersOf,
  referencesOfScene,
  sceneMemberKey,
  sceneMemberSchema,
  sceneMembersSchema,
  type SceneTarget,
} from './scene-members.js';
import { targetHouseOf } from './target.js';

const ON: CommandStep = { capability: 'on_off', params: { command: 'turn_on' } };
const OFF: CommandStep = { capability: 'on_off', params: { command: 'turn_off' } };
const LEVEL: CommandStep = { capability: 'level', params: { command: 'set_level', level: 40 } };
const LAMP = { kind: 'entity', entityId: 'light.floor' };

/**
 * What is wrong with a member.
 *
 * @param commands - Its commands.
 * @param target - Its target.
 * @returns The first problem; undefined when there is none.
 */
const problemOf = (commands: unknown, target: unknown = LAMP): string | undefined =>
  sceneMemberSchema.safeParse({ target, commands }).error?.issues[0]?.message;

describe('sceneMemberSchema', () => {
  it('takes commands that say how things end up', () => {
    expect(problemOf([ON, LEVEL])).toBeUndefined();
    expect(
      problemOf([OFF], { kind: 'area', areaKey: 'living_room', domain: 'light' }),
    ).toBeUndefined();
  });

  it('refuses the others, a code, and nothing at all', () => {
    expect(problemOf([{ capability: 'on_off', params: { command: 'toggle' } }])).toContain(
      'toggle',
    );
    expect(
      problemOf([{ capability: 'lock', params: { command: 'unlock', code: '1234' } }]),
    ).toContain('code');
    expect(problemOf([])).toBeDefined();
    expect(
      problemOf([{ capability: 'level', params: { command: 'set_level', level: 400 } }]),
    ).toContain('level');
  });

  it('refuses two commands for one thing, and anything beside an off', () => {
    expect(
      problemOf([
        { capability: 'color_hs', params: { command: 'set_color', hue: 1, saturation: 1 } },
        { capability: 'color_temp', params: { command: 'set_color_temp', mireds: 300 } },
      ]),
    ).toContain('one too many');
    expect(problemOf([OFF, LEVEL])).toContain('takes nothing else');
    expect(
      problemOf([
        { capability: 'thermostat', params: { command: 'set_mode', mode: 'off' } },
        { capability: 'thermostat', params: { command: 'set_target', temperature: 21 } },
      ]),
    ).toContain('takes nothing else');
  });

  it('refuses several entities in one, and a room with no domain', () => {
    expect(
      problemOf([ON], { kind: 'entities', entityIds: ['light.a', 'light.b'], domain: 'light' }),
    ).toContain('on its own');
    expect(problemOf([ON], { kind: 'area', areaKey: 'living_room' })).toContain('domain');
  });
});

describe('sceneMembersSchema', () => {
  it('refuses a target twice, but not a room for two domains', () => {
    const room = (domain: string) => ({
      target: { kind: 'area', areaKey: 'living_room', domain },
      commands: [OFF],
    });

    expect(sceneMembersSchema.safeParse([room('light'), room('switch')]).success).toBe(true);
    expect(sceneMembersSchema.safeParse([room('light'), room('light')]).success).toBe(false);
  });
});

/**
 * An entity of the house these tests resolve against.
 *
 * @param entityId - Its address.
 * @param areaKey - Its room.
 * @param tagKeys - Its tags.
 * @returns The entity.
 */
const entity = (entityId: string, areaKey: string, tagKeys: string[] = []) => ({
  entityId,
  domain: entityId.split('.')[0] ?? '',
  areaKey,
  tagKeys,
  isEnabled: true,
  isHidden: false,
  isLinked: false,
});

const HOUSE = targetHouseOf(
  [
    entity('light.floor', 'living_room', ['cinema']),
    entity('light.strip', 'living_room', ['cinema']),
    entity('light.ceiling', 'living_room'),
    entity('light.kitchen', 'kitchen'),
    entity('cover.window', 'living_room'),
  ],
  [
    { key: 'home', parentKey: null },
    { key: 'living_room', parentKey: 'home' },
    { key: 'kitchen', parentKey: 'home' },
  ],
  ['cinema'],
);

/**
 * A member with a name, to tell whose an entity is.
 *
 * @param target - What it stands for.
 * @returns The member.
 */
const member = (target: unknown) => ({ target: target as SceneTarget });

describe('ownersOf', () => {
  const house = member({ kind: 'area', areaKey: 'home', domain: 'light', exclude: [] });
  const room = member({ kind: 'area', areaKey: 'living_room', domain: 'light', exclude: [] });
  const tag = member({ kind: 'tag', tagKey: 'cinema', domain: 'light', exclude: [] });
  const own = member(LAMP);

  it('gives an entity to its own member, then to the group with fewer', () => {
    const owners = ownersOf([house, room, tag, own], HOUSE);

    expect(owners.get('light.floor')).toBe(own);
    expect(owners.get('light.strip')).toBe(tag);
    expect(owners.get('light.ceiling')).toBe(room);
    expect(owners.get('light.kitchen')).toBe(house);
    expect(owners.has('cover.window')).toBe(false);
  });

  it('gives it to the one that comes first when they are as large', () => {
    const other = member({ kind: 'tag', tagKey: 'cinema', domain: 'light', exclude: [] });

    expect(ownersOf([other, tag], HOUSE).get('light.strip')).toBe(other);
  });

  it('counts two linked entities as the one they are commanded as', () => {
    const holderOf = (entityId: string): string =>
      entityId === 'light.floor' ? 'light.strip' : entityId;

    expect([...ownersOf([room, own], HOUSE, holderOf)]).toEqual([
      ['light.ceiling', room],
      ['light.strip', own],
    ]);
  });
});

describe('referencesOfScene and sceneMemberKey', () => {
  it('name what a scene needs of the house, each once', () => {
    const references = referencesOfScene([
      member(LAMP),
      member({ kind: 'area', areaKey: 'living_room', domain: 'light', exclude: ['light.strip'] }),
      member({ kind: 'area', areaKey: 'living_room', domain: 'cover', exclude: [] }),
      member({ kind: 'tag', tagKey: 'cinema', domain: 'light', exclude: [] }),
    ]);

    expect([...references.entityIds]).toEqual(['light.floor']);
    expect([...references.areaKeys]).toEqual(['living_room']);
    expect([...references.tagKeys]).toEqual(['cinema']);
    expect(sceneMemberKey(LAMP as SceneTarget)).toBe('light.floor');
    expect(
      sceneMemberKey(
        sceneMemberSchema.parse({
          target: { kind: 'area', areaKey: 'living_room', domain: 'light' },
          commands: [OFF],
        }).target,
      ),
    ).toBe('area:living_room:light');
  });
});
