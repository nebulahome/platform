/**
 * What an alias does when one of its parts is set, or changes.
 *
 * Each part may hold actions. An action is an automation in small: one When (a command the part
 * takes, or a change of its value), conditions that must hold, and the steps an automation runs.
 *
 * **A command always goes where the part comes from, and its actions run as well.** An action on a
 * part that follows entities may say `isInstead`: the command is then kept from them, and the action
 * alone decides what happens. A Stored part keeps the new value either way; a Formula or Code part,
 * which nothing can set, takes a command only through an action.
 *
 * A command param inside the steps may be a formula (`{ formula: 'value * 0.6' }`): `value` is what
 * the part is set to or has become, `previous` what it was, any other name an entity's reading.
 */
import { z } from 'zod';

import { aliasExpressionNames } from './alias-expression.js';
import { aliasConditionSchema, aliasStepSchema, isParamFormula } from './automation-actions.js';
import type { AutomationAction } from './automation-actions.js';
import type { ConditionNode } from './automation-conditions.js';
import { blockMetaShape, COMPARISON_OPERATORS, durationMsSchema } from './automation-meta.js';
import { entityChangeSchema } from './automation-triggers.js';
import {
  referencesOfBlock,
  referencesOfTarget,
  walkActions,
  walkConditions,
  type VisitedBlock,
} from './automation-walk.js';

/** The names of a part's own values in a formula: what it is now, and what it was before. */
export const ALIAS_VALUE_NAMES = ['value', 'previous'] as const;

/** The halves of a colour, read as `value.hue` and `value.saturation`. */
export const ALIAS_COLOUR_FIELDS = ['hue', 'saturation'] as const;

/**
 * Whether a name in a formula is one of the part's own values rather than an entity.
 *
 * @param name - The name, as the formula writes it.
 * @returns True for `value`, `previous`, and either with a half of a colour.
 */
export function isAliasValueName(name: string): boolean {
  const [root = '', field, ...rest] = name.split('.');

  return (
    (ALIAS_VALUE_NAMES as readonly string[]).includes(root) &&
    rest.length === 0 &&
    (field === undefined || (ALIAS_COLOUR_FIELDS as readonly string[]).includes(field))
  );
}

/** What starts an action: a command the part takes, or its value changing. */
export const aliasActionWhenSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('command'),
    command: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/u, 'Must be a command name'),

    /** For a number: only when what it is set to compares so (above 60). */
    match: z.object({ operator: z.enum(COMPARISON_OPERATORS), value: z.number() }).optional(),

    /** The command is kept from the entities the part comes from: this runs instead. */
    isInstead: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal('change'),
    change: entityChangeSchema,

    /** How long the part must hold the new value, or stay past the number, to count. */
    forMs: durationMsSchema.nullish(),
  }),
]);

/** What starts an action. */
export type AliasActionWhen = z.output<typeof aliasActionWhenSchema>;

/** One action of a part. */
export const aliasActionSchema = z.object({
  /** Its id within the part: what its runs are recorded by. */
  id: z.string().regex(/^[\w-]{1,40}$/u, 'Must be an action id'),
  ...blockMetaShape,
  when: aliasActionWhenSchema,

  /** Runs only when all of these hold. */
  if: z.array(aliasConditionSchema).max(20).default([]),

  /** What it does, in order. Empty while it is being written; saving one is refused. */
  then: z.array(aliasStepSchema).max(50),
});

/** One action of a part. */
export type AliasAction = z.output<typeof aliasActionSchema>;

/** The most actions a part holds. */
export const MAX_ALIAS_ACTIONS = 16;

/** What the actions of an alias act on, each list without repeats. */
export type AliasActionTargets = {
  readonly entities: string[];
  readonly scenes: string[];
  readonly automations: string[];
};

/**
 * What a list of action steps acts on: the entities it commands, the scenes it applies, the
 * automations it starts.
 *
 * @param steps - The steps, nested blocks included.
 * @returns The targets.
 */
export function aliasStepTargets(steps: readonly AutomationAction[]): AliasActionTargets {
  const entities = new Set<string>();
  const scenes = new Set<string>();
  const automations = new Set<string>();

  walkActions(steps, 'then', (visited) => {
    if (visited.family !== 'action') {
      return;
    }

    const block = visited.block;

    if (block.type === 'command') {
      for (const entityId of referencesOfTarget(block.target).entityIds) {
        entities.add(entityId);
      }
    } else if (block.type === 'scene') {
      scenes.add(block.sceneKey);
    } else if (block.type === 'automation') {
      automations.add(block.automationKey);
    }
  });

  return { entities: [...entities], scenes: [...scenes], automations: [...automations] };
}

/**
 * Every formula in a list of steps, nested blocks included.
 *
 * @param steps - The steps.
 * @returns The formula texts, in document order.
 */
export function aliasStepFormulas(steps: readonly AutomationAction[]): string[] {
  const formulas: string[] = [];

  walkActions(steps, 'then', (visited) => {
    if (visited.family === 'action' && visited.block.type === 'command') {
      for (const step of visited.block.commands) {
        for (const value of Object.values(step.params)) {
          if (isParamFormula(value)) {
            formulas.push(value.formula);
          }
        }
      }
    }
  });

  return formulas;
}

/** What an action checks and does, without what starts it. */
type AliasActionBody = {
  readonly if: readonly ConditionNode[];
  readonly then: readonly AutomationAction[];
};

/**
 * The entities an action reads: those of its conditions, of the conditions, waits and branches
 * inside its steps, and those its formulas name. What it commands is {@link aliasStepTargets}.
 *
 * @param action - The conditions and the steps.
 * @returns The entity ids, each once.
 */
export function aliasActionReads(action: AliasActionBody): string[] {
  const ids = new Set<string>();
  /**
   * Notes what one block reads.
   *
   * @param visited - The block.
   */
  const visit = (visited: VisitedBlock): void => {
    if (visited.family === 'action') {
      const { block } = visited;

      if (block.type === 'switch') {
        ids.add(block.entityId);
      } else if (block.type === 'http_request') {
        Object.values(block.variables ?? {}).forEach((id) => ids.add(id));
      }

      return;
    }

    referencesOfBlock(visited.block).entityIds.forEach((id) => ids.add(id));
  };

  walkConditions(action.if, 'if', visit);
  walkActions(action.then, 'then', visit);

  for (const formula of aliasStepFormulas(action.then)) {
    for (const name of aliasExpressionNames(formula)) {
      if (!isAliasValueName(name)) {
        ids.add(name.split('.').slice(0, 2).join('.'));
      }
    }
  }

  return [...ids];
}

/**
 * Whether a command starts an action: same name, and its match, when it has one, holds.
 *
 * @param when - The action's When.
 * @param command - The command's name. A toggle is asked as the on or off it amounts to.
 * @param value - What the part is set to by it.
 * @returns True when it does.
 */
export function aliasCommandMatches(
  when: AliasActionWhen,
  command: string,
  value: unknown,
): boolean {
  if (when.kind !== 'command' || when.command !== command) {
    return false;
  }

  return (
    when.match === undefined ||
    (typeof value === 'number' && compareNumbers(when.match.operator, value, when.match.value))
  );
}

/**
 * Compares two numbers the way a threshold does.
 *
 * @param operator - How.
 * @param left - The value.
 * @param right - The threshold.
 * @returns Whether it holds.
 */
export function compareNumbers(
  operator: (typeof COMPARISON_OPERATORS)[number],
  left: number,
  right: number,
): boolean {
  switch (operator) {
    case 'lt':
      return left < right;
    case 'lte':
      return left <= right;
    case 'gt':
      return left > right;
    case 'gte':
      return left >= right;
    case 'eq':
      return left === right;
    case 'neq':
      return left !== right;
  }
}
