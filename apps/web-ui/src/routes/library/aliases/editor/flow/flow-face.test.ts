/**
 * What each block of the flow says, and what is wrong with it: on the block it is about, with the
 * way to put it right.
 */
import { describe, expect, it } from 'vitest';

import {
  aliasPartIssues,
  aliasType,
  type AliasAction,
  type AliasActionLastRun,
  type AliasPartConfig,
  type AliasView,
} from '@nebulahome/contracts';

import { draftFromAlias, withPart, type AliasDraft } from '@/library/alias-draft';
import { aliasDefs, aliasReading } from '@/library/alias-model';
import { checkAliasCode } from '@/routes/library/aliases/editor/alias-scope';
import {
  actionIssue,
  actionLines,
  blockerOf,
  inputFace,
  inputIssue,
  type FlowSource,
} from '@/routes/library/aliases/editor/flow/flow-face';
import type { EditorHouse } from '@/routes/library/automation/editor-house';
import { detailOf, LIGHTS, SAMPLE_ENTITIES, THERMOSTAT, WASHER } from '@/testing/alias-samples';

/**
 * What the blocks of an alias are worked out from.
 *
 * @param alias - The alias as saved.
 * @param draft - What is being written.
 * @param changes - What differs in the house.
 * @param changes.silent - The entities that do not answer.
 * @param changes.lastRun - How an action went.
 * @returns The source.
 */
function sourceOf(
  alias: AliasView,
  draft: AliasDraft = draftFromAlias(alias),
  changes: { readonly silent?: readonly string[]; readonly lastRun?: AliasActionLastRun } = {},
): FlowSource {
  const defs = aliasDefs(alias.behavesAs);
  const entityOf = (id: string) => SAMPLE_ENTITIES.find((entity) => entity.entityId === id);

  return {
    draft,
    defs,
    issuesOf: (parts) => aliasPartIssues(aliasType(alias.behavesAs), parts, undefined),
    detail: detailOf(alias),
    entity: undefined,
    house: {
      entityOf,
      names: { entity: (id: string) => entityOf(id)?.name, area: () => undefined },
      isPending: false,
    } as unknown as EditorHouse,
    isAnswering: (id) => changes.silent?.includes(id) !== true,
    check: checkAliasCode(draft, defs, (id: string) => entityOf(id) !== undefined),
    lastRun: () => changes.lastRun,
    reading: aliasReading(draft.display, undefined),
  };
}

/**
 * What is wrong with where a value comes from, once it comes from there.
 *
 * @param config - Where it comes from.
 * @param key - The value.
 * @returns The words and what fixes it.
 */
function issueWith(config: AliasPartConfig, key = 'current_temperature') {
  const draft = withPart(draftFromAlias(THERMOSTAT), key, () => config);
  const source = sourceOf(THERMOSTAT, draft);
  const def = source.defs.find((each) => each.key === key);
  const issue = def === undefined ? null : inputIssue(def, source);

  return issue === null ? null : [issue.text, issue.fix];
}

const brightness = aliasDefs('light').find((def) => def.key === 'brightness');
const [level] = LIGHTS.parts['brightness']?.actions ?? [];

if (brightness === undefined || level === undefined) {
  throw new Error('The sample light has lost its brightness');
}

describe('where a value comes from', () => {
  it('says what is missing, and what puts it right', () => {
    const formula = (text: string): AliasPartConfig => ({ from: 'formula', formula: text });

    expect(issueWith({ from: 'entity', entity: '' as never })).toEqual(['No device yet', 'choose']);
    expect(issueWith({ from: 'entity', entity: 'sensor.sold' as never })).toEqual([
      'Not in this house',
      'choose',
    ]);
    expect(issueWith(formula(' '))).toEqual(['No formula yet', 'formula']);
    expect(issueWith(formula('sensor.sold + 1'))).toEqual(['sensor.sold is gone', 'formula']);
    expect(issueWith(formula('1 +'))?.[1]).toBe('formula');
    expect(issueWith({ from: 'code', function: 'warmth' })).toEqual([
      'No such function yet',
      'code',
    ]);
    expect(issueWith(formula('sensor.kitchen_temperature + 1'))).toBeNull();
  });

  it('says where the code stops, until the code is another', () => {
    const [on] = aliasDefs('binary_sensor');
    const draft = draftFromAlias(WASHER);

    if (on === undefined) {
      throw new Error('A binary sensor has no value');
    }

    expect(inputIssue(on, sourceOf(WASHER))?.text).toBe('Stops at line 8');
    expect(
      inputIssue(on, sourceOf(WASHER, { ...draft, code: `${draft.code}\n# seen` }))?.text,
    ).not.toBe('Stops at line 8');
  });

  it('counts the devices that do not answer, and how several are taken together', () => {
    const source = sourceOf(LIGHTS, undefined, { silent: ['light.hall', 'light.lounge'] });

    expect(inputFace(brightness, source).title).toBe('3 lights, average');
    expect(inputIssue(brightness, source)?.text).toContain('2 not answering');
  });
});

describe('what an action does', () => {
  it('reads as an automation in small, a long one cut short', () => {
    const wait = { type: 'wait_duration', durationMs: 1000 } as const;
    const long: AliasAction = { ...level, then: [wait, wait, wait, wait] };

    expect(actionLines(brightness, level, sourceOf(LIGHTS)).map((line) => line.text)).toEqual([
      'It is set',
      'Not sent to 3 lights',
      'Lounge light · level = value',
      'Kitchen light · level = value * 0.6',
    ]);
    expect(actionLines(brightness, long, sourceOf(LIGHTS)).at(-1)?.text).toBe('2 more');
  });

  it('says what stops it, then how it failed; an edited one has not run yet', () => {
    const failed: AliasActionLastRun = {
      part: 'brightness',
      actionId: level.id,
      at: new Date(),
      result: 'failed',
      error: 'No answer',
    };
    const source = sourceOf(LIGHTS, undefined, { lastRun: failed });
    const gone: AliasAction = {
      ...level,
      then: [
        {
          type: 'command',
          target: { kind: 'entity', entityId: 'light.sold' as never },
          onFailure: 'partial',
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
      ],
    };

    expect(actionIssue(brightness, { ...level, then: [] }, source, true)?.text).toBe(
      'No steps yet',
    );
    expect(actionIssue(brightness, gone, source, true)?.text).toBe('light.sold is gone');
    expect(actionIssue(brightness, level, source, false)?.text).toMatch(/^Failed .*No answer$/u);
    expect(actionIssue(brightness, level, source, true)).toBeNull();
  });

  it('is saved only when every value has a source and every action a step', () => {
    const draft = draftFromAlias(LIGHTS);
    const without = withPart(draft, 'on', () => ({ from: 'entities', entities: [], rule: 'any' }));

    expect(blockerOf(sourceOf(LIGHTS))).toBeNull();
    expect(blockerOf(sourceOf(LIGHTS, without))).toBe('On / off: choose where it comes from');
  });
});
