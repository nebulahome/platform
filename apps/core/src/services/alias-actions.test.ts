import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  aliasPartsSchema,
  aliasType,
  aliasTypeParts,
  type AliasPartDef,
  type ConditionNode,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import type { AliasDefinition } from '../domain/alias-catalog.js';

import { AliasActions, type AliasCommand } from './alias-actions.js';
import type { ActionsRunOutcome, ActionsRunRequest } from './automation-engine.js';

const LIGHT = aliasType('light');
const DEFS = aliasTypeParts(LIGHT);
const def = (key: string): AliasPartDef => DEFS.find((candidate) => candidate.key === key)!;
const sceneStep = { type: 'scene', sceneKey: 'evening' };
const onlyIf = {
  type: 'entity',
  target: { kind: 'entity', entityId: 'light.stairs' },
  match: { kind: 'state', states: ['on'] },
};

/**
 * A command to a light's switch.
 *
 * @param alias - The alias.
 * @param command - Its name.
 * @param context - What sent it.
 * @returns The request the engine makes.
 */
function switchTo(
  alias: AliasDefinition,
  command = 'turn_on',
  context: AliasCommand['context'] = { type: 'user' },
): AliasCommand {
  return {
    alias,
    touched: [def('on')],
    command: { command },
    context,
    valuesOf: () => ({ value: command === 'turn_on', previous: false }),
  };
}

/**
 * A switch part with actions on turning on.
 *
 * @param from - Where the part comes from.
 * @param when - What differs in the When.
 * @param rest - What differs in the action.
 * @returns The part, as stored.
 */
const withAction = (from: object, when: object = {}, rest: object = {}) => ({
  on: {
    ...from,
    actions: [
      {
        id: 'on',
        when: { kind: 'command', command: 'turn_on', ...when },
        then: [sceneStep],
        ...rest,
      },
    ],
  },
});
const STORED = { from: 'stored' };
const GROUP = { from: 'entities', entities: ['light.hall', 'light.porch'], rule: 'any' };

/**
 * A light alias whose parts have the given actions.
 *
 * @param parts - The parts, as stored.
 * @returns The definition the engine keeps.
 */
function lightAlias(parts: unknown): AliasDefinition {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    entityId: 'alias.downstairs',
    type: LIGHT,
    defs: DEFS,
    parts: aliasPartsSchema.parse(parts),
    isEnabled: true,
  } as unknown as AliasDefinition;
}

/**
 * A runner whose runs are recorded and end at once.
 *
 * @param holds - Whether the conditions of an action hold.
 * @returns The runner, its runs and the rows it wrote.
 */
function harness(holds: (nodes: readonly ConditionNode[]) => boolean = () => true) {
  const requests: ActionsRunRequest[] = [];
  const rows: unknown[] = [];
  const db = {
    insert: () => ({
      values: (row: unknown) => {
        rows.push(row);

        return Promise.resolve();
      },
    }),
  } as unknown as Database;
  const logger = { warn: vi.fn() } as unknown as PlatformLogger;
  const actions = new AliasActions({
    db,
    logger,
    run: (request): Promise<ActionsRunOutcome> => {
      requests.push(request);
      const now = new Date();

      return Promise.resolve({
        result: request.conditions.value ? 'success' : 'condition_not_met',
        error: null,
        steps: [],
        startedAt: now,
        finishedAt: now,
      });
    },
    check: (nodes) => ({ value: nodes.length === 0 || holds(nodes), steps: [] }),
    bind: () => null,
    publish: vi.fn(),
  });

  return { actions, requests, rows };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the actions of an alias', () => {
  it('starts the action a command names, and none for the alias commanding itself', () => {
    const { actions, requests } = harness();
    const alias = lightAlias(withAction(GROUP));
    const found = actions.forCommand(switchTo(alias));

    expect([...found.parts]).toEqual(['on']);
    expect(found.isInstead).toBe(false);
    expect(actions.forCommand(switchTo(alias, 'turn_off')).starts).toEqual([]);
    expect(
      actions.forCommand(switchTo(alias, 'turn_on', { type: 'alias', id: alias.id })).starts,
    ).toEqual([]);

    actions.start(found);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.context).toEqual({ type: 'alias', id: alias.id });
    expect(requests[0]?.startedBy).toEqual({ kind: 'alias', aliasId: alias.id, part: 'on' });
  });

  it('stands in the place of a command only for what follows other entities', () => {
    const { actions } = harness();
    const instead = (from: object) =>
      actions.forCommand(switchTo(lightAlias(withAction(from, { isInstead: true })))).isInstead;

    expect(instead(GROUP)).toBe(true);
    expect(instead(STORED)).toBe(false);
  });

  it('answers for nothing when its conditions do not hold, and writes that down', async () => {
    const { actions, requests, rows } = harness(() => false);
    const alias = lightAlias(withAction(GROUP, { isInstead: true }, { if: [onlyIf] }));
    const found = actions.forCommand(switchTo(alias));

    expect(found).toMatchObject({ isInstead: false, refusal: null });
    expect(found.parts.size).toBe(0);

    actions.start(found);
    await vi.waitFor(() => {
      expect(rows).toEqual([expect.objectContaining({ result: 'condition_not_met' })]);
    });
    expect(requests[0]?.conditions.value).toBe(false);
  });

  it('stops the run still going when the same action starts again', () => {
    const { actions, requests } = harness();
    const alias = lightAlias(withAction(STORED));

    actions.start(actions.forCommand(switchTo(alias)));
    actions.start(actions.forCommand(switchTo(alias)));

    expect(requests).toHaveLength(2);
    expect(requests[0]?.signal.aborted).toBe(true);
    expect(requests[1]?.signal.aborted).toBe(false);
  });

  it('leaves the run still going alone when the next one does not meet its conditions', () => {
    let isMet = true;
    const { actions, requests } = harness(() => isMet);
    const alias = lightAlias(withAction(STORED, {}, { if: [onlyIf] }));

    actions.start(actions.forCommand(switchTo(alias)));
    isMet = false;
    actions.start(actions.forCommand(switchTo(alias)));

    expect(requests[0]?.signal.aborted).toBe(false);
  });

  it('starts a change after its value held for the time, and drops it when it left', () => {
    vi.useFakeTimers();

    const { actions, requests } = harness();
    const alias = lightAlias({
      on: { from: 'stored' },
      brightness: {
        from: 'stored',
        actions: [
          {
            id: 'bright',
            when: {
              kind: 'change',
              change: { kind: 'numeric', operator: 'gt', value: 60 },
              forMs: 5_000,
            },
            then: [sceneStep],
          },
        ],
      },
    });
    const values = (level: number) => new Map([['brightness', level]]);

    actions.onValues(alias, () => 40, values(72), undefined);
    actions.onValues(alias, () => 72, values(30), undefined);
    vi.advanceTimersByTime(6_000);
    expect(requests).toHaveLength(0);

    actions.onValues(alias, () => 30, values(80), undefined);
    vi.advanceTimersByTime(6_000);
    expect(requests).toHaveLength(1);
  });

  it('looks at the conditions of a change once its time is up', () => {
    vi.useFakeTimers();

    let isMet = false;
    const { actions, requests } = harness(() => isMet);
    const alias = lightAlias({
      on: {
        from: 'stored',
        actions: [
          {
            id: 'on',
            when: { kind: 'change', change: { kind: 'state', to: 'on' }, forMs: 5_000 },
            if: [onlyIf],
            then: [sceneStep],
          },
        ],
      },
    });

    actions.onValues(alias, () => false, new Map([['on', true]]), undefined);
    isMet = true;
    vi.advanceTimersByTime(6_000);

    expect(requests.map((request) => request.conditions.value)).toEqual([true]);
  });

  it('refuses the thirty-first start in a minute, and records one refusal a minute', async () => {
    // Two aliases commanding each other are refused as fast as the loop spins.
    const { actions, requests, rows } = harness();
    const alias = lightAlias(withAction(STORED));

    for (let index = 0; index < 40; index += 1) {
      actions.start(actions.forCommand(switchTo(alias)));
    }

    await vi.waitFor(() => {
      expect(rows).toHaveLength(31);
    });
    expect(requests).toHaveLength(30);
    expect(rows.filter((row) => (row as { result: string }).result === 'cancelled')).toEqual([
      expect.objectContaining({ actionId: 'on' }),
    ]);

    // An alias made again starts afresh.
    actions.forget(alias.id);
    actions.start(actions.forCommand(switchTo(alias)));
    expect(requests).toHaveLength(31);
  });

  it('says why when the action that stands for the command is refused', () => {
    const { actions } = harness();
    const alias = lightAlias(withAction(GROUP, { isInstead: true }));

    for (let index = 0; index < 30; index += 1) {
      actions.forCommand(switchTo(alias));
    }

    const found = actions.forCommand(switchTo(alias));

    expect(found.isInstead).toBe(true);
    expect(found.refusal).toMatch(/thirty times/u);
  });
});
