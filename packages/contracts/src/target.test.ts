import { describe, expect, it } from 'vitest';

import {
  actingTargetSchema,
  areaKeysWithin,
  effectiveDomainOf,
  explicitTargetSchema,
  isGroupTarget,
  MAX_TARGET_ENTITIES,
  MAX_TARGET_EXCLUDE,
  MAX_TARGET_MEMBERS,
  membersOf,
  TARGET_DOMAINS,
  TARGET_KINDS,
  TARGET_MEMBERS,
  targetDomainSchema,
  targetHouseFromRows,
  targetHouseOf,
  targetSchema,
  withChoice,
  type TargetHouse,
  type TargetHouseEntity,
} from './target.js';

/**
 * Builds a test entity with enabled, visible, unlinked defaults.
 *
 * @param overrides - Entity fields overriding the defaults.
 * @returns The constructed house entity.
 */
function entity(
  overrides: Partial<TargetHouseEntity> & Pick<TargetHouseEntity, 'entityId' | 'domain'>,
): TargetHouseEntity {
  return {
    areaKey: null,
    tagKeys: [],
    isEnabled: true,
    isHidden: false,
    isLinked: false,
    ...overrides,
  };
}

/**
 * Builds a three-level house fixture: house -> floors -> rooms.
 *
 * @returns The fixture house snapshot.
 */
function sampleHouse(): TargetHouse {
  return targetHouseOf(
    [
      entity({ entityId: 'light.kitchen', domain: 'light', areaKey: 'kitchen', tagKeys: ['down'] }),
      entity({
        entityId: 'light.living',
        domain: 'light',
        areaKey: 'living_room',
        tagKeys: ['exterior'],
      }),
      entity({
        entityId: 'switch.kitchen_fan',
        domain: 'switch',
        areaKey: 'kitchen',
        tagKeys: ['down'],
      }),
      entity({
        entityId: 'light.bedroom',
        domain: 'light',
        areaKey: 'bedroom',
        tagKeys: ['up'],
      }),
      entity({
        entityId: 'light.hall_floor',
        domain: 'light',
        areaKey: 'ground',
      }),
      entity({
        entityId: 'light.house_porch',
        domain: 'light',
        areaKey: 'home',
        tagKeys: ['exterior'],
      }),
      entity({
        entityId: 'light.disabled',
        domain: 'light',
        areaKey: 'kitchen',
        tagKeys: ['down'],
        isEnabled: false,
      }),
      entity({
        entityId: 'light.hidden',
        domain: 'light',
        areaKey: 'kitchen',
        tagKeys: ['down'],
        isHidden: true,
      }),
      entity({
        entityId: 'light.linked',
        domain: 'light',
        areaKey: 'kitchen',
        tagKeys: ['down'],
        isLinked: true,
      }),
    ],
    [
      { key: 'home', parentKey: null },
      { key: 'ground', parentKey: 'home' },
      { key: 'first', parentKey: 'home' },
      { key: 'kitchen', parentKey: 'ground' },
      { key: 'living_room', parentKey: 'ground' },
      { key: 'bedroom', parentKey: 'first' },
    ],
    ['down', 'up', 'exterior', 'empty'],
  );
}

describe('target schemas and helpers', () => {
  it('exposes the expected constants and excludes alias from TARGET_DOMAINS', () => {
    expect(TARGET_KINDS).toEqual(['entity', 'entities', 'area', 'tag']);
    expect(TARGET_MEMBERS).toEqual(['all', 'any']);
    expect(MAX_TARGET_ENTITIES).toBe(64);
    expect(MAX_TARGET_EXCLUDE).toBe(64);
    expect(MAX_TARGET_MEMBERS).toBe(256);
    expect(TARGET_DOMAINS).not.toContain('alias');
    expect(targetDomainSchema.safeParse('alias').success).toBe(false);
    expect(targetDomainSchema.safeParse('light').success).toBe(true);
  });

  it('validates each target kind and defaults exclude to an empty array', () => {
    expect(targetSchema.parse({ kind: 'entity', entityId: 'light.kitchen' })).toEqual({
      kind: 'entity',
      entityId: 'light.kitchen',
    });

    expect(
      targetSchema.parse({
        kind: 'entities',
        entityIds: ['light.kitchen', 'light.living'],
      }),
    ).toEqual({
      kind: 'entities',
      entityIds: ['light.kitchen', 'light.living'],
    });

    expect(targetSchema.parse({ kind: 'area', areaKey: 'kitchen' })).toEqual({
      kind: 'area',
      areaKey: 'kitchen',
      exclude: [],
    });

    expect(targetSchema.parse({ kind: 'tag', tagKey: 'exterior' })).toEqual({
      kind: 'tag',
      tagKey: 'exterior',
      exclude: [],
    });
  });

  it('rejects duplicate ids, too few entities, and oversized lists', () => {
    expect(targetSchema.safeParse({ kind: 'entities', entityIds: ['light.only'] }).success).toBe(
      false,
    );

    const dupEntities = targetSchema.safeParse({
      kind: 'entities',
      entityIds: ['light.a', 'light.b', 'light.a'],
    });
    expect(dupEntities.success).toBe(false);
    expect(dupEntities.error?.issues[0]?.path).toEqual(['entityIds', 2]);

    const dupExclude = targetSchema.safeParse({
      kind: 'area',
      areaKey: 'kitchen',
      exclude: ['light.a', 'light.a'],
    });
    expect(dupExclude.success).toBe(false);
    expect(dupExclude.error?.issues[0]?.path).toEqual(['exclude', 1]);

    expect(
      targetSchema.safeParse({
        kind: 'entities',
        entityIds: Array.from(
          { length: MAX_TARGET_ENTITIES + 1 },
          (unused, index) => `light.l${String(index)}`,
        ),
      }).success,
    ).toBe(false);

    expect(
      targetSchema.safeParse({
        kind: 'tag',
        tagKey: 'exterior',
        exclude: Array.from(
          { length: MAX_TARGET_EXCLUDE + 1 },
          (unused, index) => `light.l${String(index)}`,
        ),
      }).success,
    ).toBe(false);
  });

  it('enforces actingTargetSchema and explicitTargetSchema rules', () => {
    expect(actingTargetSchema.safeParse({ kind: 'entity', entityId: 'light.a' }).success).toBe(
      true,
    );

    const missingDomain = actingTargetSchema.safeParse({ kind: 'area', areaKey: 'kitchen' });
    expect(missingDomain.success).toBe(false);
    expect(missingDomain.error?.issues[0]?.path).toEqual(['domain']);
    expect(missingDomain.error?.issues[0]?.message).toBe('A group needs a domain');

    expect(
      actingTargetSchema.safeParse({ kind: 'area', areaKey: 'kitchen', domain: 'light' }).success,
    ).toBe(true);

    expect(explicitTargetSchema.safeParse({ kind: 'entity', entityId: 'light.a' }).success).toBe(
      true,
    );
    expect(
      explicitTargetSchema.safeParse({
        kind: 'entities',
        entityIds: ['light.a', 'light.b'],
        domain: 'light',
      }).success,
    ).toBe(true);

    const areaOnExplicit = explicitTargetSchema.safeParse({
      kind: 'area',
      areaKey: 'kitchen',
      domain: 'light',
    });
    expect(areaOnExplicit.success).toBe(false);
    expect(areaOnExplicit.error?.issues[0]?.message).toBe('Only named entities here');

    const tagOnExplicit = explicitTargetSchema.safeParse({
      kind: 'tag',
      tagKey: 'exterior',
      domain: 'light',
    });
    expect(tagOnExplicit.success).toBe(false);
    expect(tagOnExplicit.error?.issues[0]?.message).toBe('Only named entities here');
  });

  it('distinguishes single targets from groups and builds targets with withChoice', () => {
    expect(isGroupTarget({ kind: 'entity', entityId: 'light.a' })).toBe(false);
    expect(isGroupTarget({ kind: 'entities', entityIds: ['light.a', 'light.b'] })).toBe(true);
    expect(isGroupTarget({ kind: 'area', areaKey: 'kitchen' })).toBe(true);
    expect(isGroupTarget({ kind: 'tag', tagKey: 'exterior' })).toBe(true);

    const previous = targetSchema.parse({
      kind: 'area',
      areaKey: 'living_room',
      domain: 'switch',
      exclude: ['switch.tv'],
    });

    expect(withChoice(previous, { kind: 'entity', entityId: 'light.a' }, 'light')).toEqual({
      kind: 'entity',
      entityId: 'light.a',
    });
    expect(
      withChoice(previous, { kind: 'entities', entityIds: ['light.b', 'light.a'] }, 'light'),
    ).toEqual({
      kind: 'entities',
      entityIds: ['light.b', 'light.a'],
      domain: 'light',
    });
    expect(withChoice(previous, { kind: 'area', areaKey: 'kitchen' }, 'light')).toEqual({
      kind: 'area',
      areaKey: 'kitchen',
      domain: 'light',
      exclude: [],
    });
    expect(withChoice(previous, { kind: 'tag', tagKey: 'exterior' }, undefined)).toEqual({
      kind: 'tag',
      tagKey: 'exterior',
      exclude: [],
    });
    expect(() => withChoice(previous, { kind: 'area', areaKey: 'kitchen' }, 'alias')).toThrow();
  });
});

describe('effectiveDomainOf', () => {
  it('prefers shownDomain over aliasBehavesAs and entity id prefix', () => {
    expect(
      effectiveDomainOf({
        entityId: 'alias.ceiling_group',
        shownDomain: 'switch',
        aliasBehavesAs: 'light',
      }),
    ).toBe('switch');
  });

  it('uses the alias behaves-as domain when shownDomain is null', () => {
    expect(
      effectiveDomainOf({
        entityId: 'alias.ceiling_group',
        shownDomain: null,
        aliasBehavesAs: 'light',
      }),
    ).toBe('light');
    expect(
      effectiveDomainOf({
        entityId: 'alias.front_thermostat',
        shownDomain: null,
        aliasBehavesAs: 'thermostat',
      }),
    ).toBe('climate');
  });

  it('falls back to the entity id prefix for valid and non-standard ids', () => {
    expect(
      effectiveDomainOf({
        entityId: 'binary_sensor.door',
        shownDomain: null,
        aliasBehavesAs: null,
      }),
    ).toBe('binary_sensor');
    expect(
      effectiveDomainOf({
        entityId: 'Light.Bad-Id',
        shownDomain: null,
        aliasBehavesAs: null,
      }),
    ).toBe('Light');
    expect(
      effectiveDomainOf({
        entityId: 'no_separator',
        shownDomain: null,
        aliasBehavesAs: null,
      }),
    ).toBe('');
  });
});

describe('areaKeysWithin', () => {
  it('covers room, floor, and house levels and handles unknown keys', () => {
    const house = sampleHouse();

    expect([...areaKeysWithin(house, 'kitchen')].sort()).toEqual(['kitchen']);
    expect([...areaKeysWithin(house, 'ground')].sort()).toEqual([
      'ground',
      'kitchen',
      'living_room',
    ]);
    expect([...areaKeysWithin(house, 'home')].sort()).toEqual([
      'bedroom',
      'first',
      'ground',
      'home',
      'kitchen',
      'living_room',
    ]);
    expect([...areaKeysWithin(house, 'unknown')]).toEqual([]);
  });

  it('stops cleanly if areas contain a cycle', () => {
    const house = targetHouseOf(
      [],
      [
        { key: 'a', parentKey: 'b' },
        { key: 'b', parentKey: 'a' },
      ],
      [],
    );

    expect([...areaKeysWithin(house, 'a')].sort()).toEqual(['a', 'b']);
  });
});

describe('membersOf and targetHouseFromRows', () => {
  it('resolves single entities only when present in the house', () => {
    const house = sampleHouse();

    expect(
      membersOf(targetSchema.parse({ kind: 'entity', entityId: 'light.kitchen' }), house),
    ).toEqual(['light.kitchen']);
    expect(
      membersOf(targetSchema.parse({ kind: 'entity', entityId: 'light.missing' }), house),
    ).toEqual([]);
  });

  it('preserves order, keeps disabled/hidden/linked, and filters by domain for explicit lists', () => {
    const house = sampleHouse();

    expect(
      membersOf(
        targetSchema.parse({
          kind: 'entities',
          entityIds: [
            'light.linked',
            'light.missing',
            'light.hidden',
            'switch.kitchen_fan',
            'light.disabled',
          ],
        }),
        house,
      ),
    ).toEqual(['light.linked', 'light.hidden', 'switch.kitchen_fan', 'light.disabled']);

    expect(
      membersOf(
        targetSchema.parse({
          kind: 'entities',
          entityIds: ['light.linked', 'switch.kitchen_fan', 'light.kitchen'],
          domain: 'light',
        }),
        house,
      ),
    ).toEqual(['light.linked', 'light.kitchen']);
  });

  it('resolves rooms, floors, and the house, filtering out disabled, hidden, linked, and excluded entities', () => {
    const house = sampleHouse();

    expect(
      membersOf(targetSchema.parse({ kind: 'area', areaKey: 'kitchen', domain: 'light' }), house),
    ).toEqual(['light.kitchen']);

    expect(membersOf(targetSchema.parse({ kind: 'area', areaKey: 'kitchen' }), house)).toEqual([
      'light.kitchen',
      'switch.kitchen_fan',
    ]);

    expect(
      membersOf(targetSchema.parse({ kind: 'area', areaKey: 'ground', domain: 'light' }), house),
    ).toEqual(['light.hall_floor', 'light.kitchen', 'light.living']);

    expect(
      membersOf(targetSchema.parse({ kind: 'area', areaKey: 'home', domain: 'light' }), house),
    ).toEqual([
      'light.bedroom',
      'light.hall_floor',
      'light.house_porch',
      'light.kitchen',
      'light.living',
    ]);

    expect(
      membersOf(
        targetSchema.parse({
          kind: 'area',
          areaKey: 'home',
          domain: 'light',
          exclude: ['light.bedroom', 'light.living'],
        }),
        house,
      ),
    ).toEqual(['light.hall_floor', 'light.house_porch', 'light.kitchen']);

    expect(membersOf(targetSchema.parse({ kind: 'area', areaKey: 'unknown_room' }), house)).toEqual(
      [],
    );
  });

  it('resolves tags including device-merged tags, domain filter, exclude, and unknown tags', () => {
    const house = targetHouseFromRows({
      entities: [
        {
          entityId: 'alias.patio_lamp',
          shownDomain: null,
          aliasBehavesAs: 'light',
          isEnabled: true,
          isHidden: false,
          isLinked: false,
          areaKey: 'kitchen',
          tagKeys: ['exterior'],
        },
        {
          entityId: 'switch.garden_pump',
          shownDomain: 'light',
          aliasBehavesAs: null,
          isEnabled: true,
          isHidden: false,
          isLinked: false,
          areaKey: null,
          tagKeys: ['exterior'],
        },
        {
          entityId: 'switch.shed_socket',
          shownDomain: null,
          aliasBehavesAs: null,
          isEnabled: true,
          isHidden: false,
          isLinked: false,
          areaKey: null,
          tagKeys: ['exterior'],
        },
        {
          entityId: 'light.disabled_ext',
          shownDomain: null,
          aliasBehavesAs: null,
          isEnabled: false,
          isHidden: false,
          isLinked: false,
          areaKey: null,
          tagKeys: ['exterior'],
        },
      ],
      areas: [{ key: 'kitchen', parentKey: null }],
      tagKeys: ['exterior'],
    });

    expect(
      membersOf(targetSchema.parse({ kind: 'tag', tagKey: 'exterior', domain: 'light' }), house),
    ).toEqual(['alias.patio_lamp', 'switch.garden_pump']);

    expect(
      membersOf(
        targetSchema.parse({
          kind: 'tag',
          tagKey: 'exterior',
          domain: 'light',
          exclude: ['switch.garden_pump'],
        }),
        house,
      ),
    ).toEqual(['alias.patio_lamp']);

    expect(membersOf(targetSchema.parse({ kind: 'tag', tagKey: 'missing_tag' }), house)).toEqual(
      [],
    );
  });

  it('never caps resolved group membership at MAX_TARGET_MEMBERS', () => {
    const entities = Array.from({ length: MAX_TARGET_MEMBERS + 5 }, (unused, index) =>
      entity({
        entityId: `light.l${String(index).padStart(3, '0')}`,
        domain: 'light',
        areaKey: 'hall',
      }),
    );
    const house = targetHouseOf(entities, [{ key: 'hall', parentKey: null }], []);

    const members = membersOf(
      targetSchema.parse({ kind: 'area', areaKey: 'hall', domain: 'light' }),
      house,
    );
    expect(members).toHaveLength(MAX_TARGET_MEMBERS + 5);
  });
});
