import { describe, expect, it } from 'vitest';

import { automationDefinitionSchema } from '@nebulahome/contracts';

import {
  ACTION_CHOICE_GROUPS,
  CONDITION_CHOICE_GROUPS,
  TRIGGER_CHOICE_GROUPS,
  conditionKindOf,
  triggerKindOf,
} from '@/routes/library/editor-choices';
import { everyBlockDefinition, everyBlockEntities } from '@/testing/automation-samples';

/**
 * Every kind a picker offers.
 *
 * @param groups - The picker's groups.
 * @returns The kinds.
 */
const kindsOf = (groups: typeof TRIGGER_CHOICE_GROUPS): string[] =>
  groups.flatMap((group) => group.choices.map((choice) => choice.value));

/**
 * Every Then block's kind, nested ones included.
 *
 * @param blocks - The blocks.
 * @returns Their kinds.
 */
function thenKinds(blocks: readonly unknown[]): string[] {
  return blocks.flatMap((block) => {
    const { type, ...rest } = block as Record<string, unknown> & { type: string };
    const nested = Object.values(rest)
      .filter(Array.isArray)
      .flatMap((list: unknown[]) =>
        list.flatMap((item) =>
          Array.isArray(item)
            ? thenKinds(item)
            : typeof item === 'object' && item !== null && 'actions' in item
              ? thenKinds((item as { actions: unknown[] }).actions)
              : typeof item === 'object' && item !== null && 'type' in item
                ? thenKinds([item])
                : [],
        ),
      );

    return [type, ...nested];
  });
}

describe('everyBlockDefinition', () => {
  const now = Date.parse('2026-12-18T18:00:00Z');
  const definition = everyBlockDefinition(everyBlockEntities(now), now);

  it('is a definition the engine accepts', () => {
    expect(automationDefinitionSchema.safeParse(definition).error).toBeUndefined();
  });

  it('holds every kind each picker offers', () => {
    const triggers = new Set(definition.triggers.map(triggerKindOf));
    const conditions = new Set(
      (definition.if ?? [])
        .flatMap((condition) =>
          'conditions' in condition ? [condition, ...condition.conditions] : [condition],
        )
        .map(conditionKindOf),
    );
    const actions = new Set(thenKinds(definition.then));

    expect(kindsOf(TRIGGER_CHOICE_GROUPS).filter((kind) => !triggers.has(kind))).toEqual([]);
    expect(kindsOf(CONDITION_CHOICE_GROUPS).filter((kind) => !conditions.has(kind))).toEqual([]);
    expect(kindsOf(ACTION_CHOICE_GROUPS).filter((kind) => !actions.has(kind))).toEqual([]);
  });
});
