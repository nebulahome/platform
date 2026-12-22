import { describe, expect, it } from 'vitest';

import type { SceneMember } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import { draftFromScene, newSceneDraft } from '@/library/scene-draft';
import {
  commandsFor,
  domainsTaken,
  membersFor,
  refit,
} from '@/routes/library/scene-editor/scene-adding';
import { readSceneCode, sceneToCode } from '@/routes/library/scene-editor/scene-code';
import { domainOf, faceOf } from '@/routes/library/scene-editor/scene-face';
import { sceneHouseOf } from '@/routes/library/scene-editor/scene-house';
import { marksOf } from '@/routes/library/scene-editor/scene-marks';
import { onAndOff, ownedBy, rowsOf } from '@/routes/library/scene-editor/scene-rows';
import { nextOf } from '@/routes/library/scene-editor/use-grid-keys';
import {
  GUESTS,
  MOVIE_NIGHT,
  outcomeOf,
  SCENE_AREAS,
  SCENE_DEVICES,
  SCENE_ENTITIES,
  SCENE_HOUSE,
  SCENE_TAGS,
} from '@/testing/scene-samples';

const HOUSE = sceneHouseOf({
  entities: SCENE_ENTITIES,
  devices: SCENE_DEVICES,
  areas: SCENE_AREAS,
  tags: SCENE_TAGS,
  icons: new Map(),
  house: SCENE_HOUSE,
  isPending: false,
  error: null,
});
const EMPTY = newSceneDraft('New scene');

/**
 * Some entities of the house.
 *
 * @param entityIds - Which.
 * @returns The entities.
 */
const entities = (...entityIds: string[]) =>
  entityIds.flatMap((entityId) => HOUSE.entityOf(entityId) ?? []);

describe('rowsOf', () => {
  it('puts the blocks in rows by kind, a missing one by what its address says', () => {
    const rows = rowsOf(GUESTS.members, (target) => domainOf(target, HOUSE));

    expect(rows.map((row) => [row.domain, row.blocks.length])).toEqual([
      ['light', 4],
      ['lock', 1],
    ]);
    expect(onAndOff(rows[0]?.blocks ?? [])).toEqual({ on: 3, off: 1 });
  });
});

describe('ownedBy', () => {
  it('leaves to the closer block what two stand for', () => {
    const owned = ownedBy(MOVIE_NIGHT.members, SCENE_HOUSE);
    const [lamp, , , floor, tag] = MOVIE_NIGHT.members as [
      SceneMember,
      SceneMember,
      SceneMember,
      SceneMember,
      SceneMember,
    ];

    expect(owned.get(blockIdOf(lamp))).toEqual(['light.floor_lamp']);
    expect(owned.get(blockIdOf(floor))?.toSorted()).toEqual([
      'light.kitchen_counter',
      'light.kitchen_spots',
    ]);
    expect(owned.get(blockIdOf(tag))).toHaveLength(3);
  });
});

describe('faceOf', () => {
  it('names an entity by its device, a place by itself, a missing thing by its address', () => {
    const [, , strip, floor, tag, house] = MOVIE_NIGHT.members;

    expect(strip === undefined ? '' : faceOf(strip.target, HOUSE).name).toBe('TV strip · Light');
    expect(floor === undefined ? null : faceOf(floor.target, HOUSE)).toMatchObject({
      name: 'Ground floor',
      kicker: 'Floor · Lights',
      isGroup: true,
    });
    expect(tag === undefined ? '' : faceOf(tag.target, HOUSE).kicker).toBe('Tag · Lights');
    expect(house === undefined ? '' : faceOf(house.target, HOUSE).name).toBe('Whole house');
    expect(
      faceOf(GUESTS.members[1]?.target ?? { kind: 'tag', tagKey: '', exclude: [] }, HOUSE),
    ).toMatchObject({ name: 'light.guest_room', isMissing: true });
  });
});

describe('membersFor', () => {
  it('brings an entity in as it is now', () => {
    const [lamp, blinds] = membersFor(
      { kind: 'entities', entityIds: ['light.side_lamp', 'cover.living_blinds'] },
      entities('light.side_lamp', 'cover.living_blinds'),
      EMPTY,
      HOUSE,
    );

    expect(lamp?.commands.map((step) => step.params)).toEqual([
      { command: 'turn_on' },
      { command: 'set_level', level: 60 },
      { command: 'set_color_temp', mireds: 370 },
    ]);
    expect(blinds?.commands[0]?.params).toEqual({ command: 'set_position', position: 100 });
  });

  it('brings a room in for the kind it has most of, then for the next', () => {
    const kitchen = entities(
      'light.kitchen_spots',
      'light.kitchen_counter',
      'switch.coffee',
      'cover.kitchen_blind',
    );
    const choice = { kind: 'area', areaKey: 'kitchen' } as const;
    const domains: (string | undefined)[] = [];
    let draft = EMPTY;

    for (;;) {
      const [member] = membersFor(choice, kitchen, draft, HOUSE);

      if (member === undefined) {
        break;
      }

      domains.push(domainOf(member.target, HOUSE));
      draft = { ...draft, members: [...draft.members, member] };
    }

    expect(domains.toSorted()).toEqual(['cover', 'light', 'switch']);
    expect(domains[0]).toBe('light');
    expect(
      domainsTaken(draft.members, { kind: 'area', areaKey: 'kitchen', exclude: [] }).size,
    ).toBe(3);
  });
});

describe('refit', () => {
  it('keeps what the new thing takes, or starts from its first setting', () => {
    const [lamp] = MOVIE_NIGHT.members;
    const commands = lamp?.commands ?? [];

    expect(
      commandsFor(commands, entities('light.hall'), 'light').map((step) => step.capability),
    ).toEqual(['on_off', 'level']);
    expect(commandsFor(commands, entities('cover.awning'), 'cover')[0]?.params).toEqual({
      command: 'open',
    });
  });

  it('keeps everything for a place with no such thing in it', () => {
    const commands = MOVIE_NIGHT.members[0]?.commands ?? [];

    expect(
      refit({ kind: 'area', areaKey: 'hall', domain: 'fan', exclude: [] }, HOUSE)(commands),
    ).toBe(commands);
  });
});

describe('marksOf', () => {
  const { members } = MOVIE_NIGHT;

  it('makes of each block’s entities one mark', () => {
    const { entities: went } = outcomeOf(members, undefined, new Set(['light.tv_strip']));
    const marks = marksOf(went, members);
    const tones = members.map((member) => marks.get(blockIdOf(member))?.tone);

    // The counter light, one of the floor's two, cannot be reached.
    expect(tones).toEqual([
      'success',
      'success',
      'danger',
      'warning',
      'success',
      'success',
      'success',
      'success',
    ]);
  });

  it('marks only what was sent, and what was put back', () => {
    const [first] = members;
    const { entities: went } = outcomeOf(members, ['light.floor_lamp']);

    expect([...marksOf(went, members).keys()]).toEqual([blockIdOf(first ?? {})]);
    expect(
      [
        ...marksOf(
          outcomeOf(members, undefined, new Set(['light.tv_strip']), 'rollback').entities,
          members,
        ).values(),
      ].filter((mark) => mark.label === 'Put back as it was'),
    ).not.toHaveLength(0);
  });
});

describe('the code', () => {
  it('reads back what it writes', () => {
    const { onFailure, members } = draftFromScene(MOVIE_NIGHT);

    expect(readSceneCode(sceneToCode({ onFailure, members }).text)).toEqual({
      ok: true,
      scene: { onFailure, members },
    });
  });

  it('says where a command does not belong in a scene', () => {
    const toggled = sceneToCode(MOVIE_NIGHT).text.replace('"turn_on"', '"toggle"');
    const check = readSceneCode(toggled);

    expect(check).toMatchObject({ ok: false });
    expect(check.ok ? '' : check.message).toContain('members.0.commands.0');
  });

  it('says what is not JSON', () => {
    expect(readSceneCode('{').ok).toBe(false);
  });
});

describe('nextOf', () => {
  /** Three in a line, then two. */
  const boxes = [
    { left: 0, top: 0 },
    { left: 100, top: 0 },
    { left: 200, top: 0 },
    { left: 0, top: 80 },
    { left: 100, top: 80 },
  ];

  it.each([
    ['ArrowRight', 0, 1],
    ['ArrowLeft', 0, null],
    ['ArrowDown', 1, 4],
    ['ArrowDown', 2, 4],
    ['ArrowDown', 3, null],
    ['ArrowUp', 4, 1],
    ['Home', 3, 0],
    ['End', 0, 4],
    ['Enter', 0, null],
  ])('%s from %i goes to %s', (key, from, to) => {
    expect(nextOf(key, boxes, from)).toBe(to);
  });
});
