import { describe, expect, it } from 'vitest';

import {
  aliasPartDef,
  aliasType,
  type AliasAction,
  type AliasPartConfig,
  type AliasPartDef,
} from '@nebulahome/contracts';

import {
  draftFromAlias,
  updateFrom,
  withAction,
  withActions,
  withSource,
} from '@/library/alias-draft';
import { LIGHTS } from '@/testing/alias-samples';

/**
 * A part of a light.
 *
 * @param key - Which.
 * @returns It.
 * @throws {Error} When a light has no such part.
 */
function partOf(key: string): AliasPartDef {
  const def = aliasPartDef(aliasType('light'), key);

  if (def === undefined) {
    throw new Error(`A light has no ${key}`);
  }

  return def;
}

const action: AliasAction = {
  id: 'a1',
  when: { kind: 'command', command: 'turn_on', isInstead: false },
  if: [],
  then: [{ type: 'wait_duration', durationMs: 1000 }],
};

describe('an alias being written', () => {
  it('sends what changed and no value a stored part holds', () => {
    const saved = draftFromAlias(LIGHTS);

    expect(updateFrom(saved, saved)).toEqual({});
    expect(updateFrom(saved, { ...saved, name: 'Hall', clearsMemory: true })).toEqual({
      name: 'Hall',
      memory: {},
    });
    expect(Object.keys(saved)).not.toContain('values');
  });

  it('keeps the settings, the actions and the devices of a value that changes source', () => {
    const def = partOf('brightness');
    const one: AliasPartConfig = {
      from: 'entity',
      entity: 'light.a' as never,
      min: 5,
      actions: [action],
    };
    const many = withSource(def, one, 'entities');
    const formula = withSource(
      def,
      { ...many, from: 'entities', entities: ['light.a', 'light.b'] as never, rule: 'average' },
      'formula',
    );

    expect(many).toMatchObject({ from: 'entities', entities: ['light.a'], min: 5 });
    expect(many.actions?.[0]).toBe(action);
    expect(formula).toMatchObject({ from: 'formula', formula: 'avg(light.a, light.b)', min: 5 });
    expect(withSource(def, one, 'stored')).toMatchObject({ from: 'stored', min: 5 });
    expect(withSource(def, one, 'entity')).toBe(one);
  });

  it('leaves everything the same object when nothing changed, and drops an empty list', () => {
    const draft = withActions(draftFromAlias(LIGHTS), 'on', () => [action]);

    expect(withAction(draft, 'on', 'a1', (each) => each)).toBe(draft);
    expect(withAction(draft, 'on', 'other', (each) => ({ ...each }))).toBe(draft);
    expect(withActions(draft, 'on', () => []).parts['on']).not.toHaveProperty('actions');
  });
});
