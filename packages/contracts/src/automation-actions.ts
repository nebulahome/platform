/**
 * What an automation does: a sequence of actions, some of which hold sequences of their own.
 *
 * Plain actions set an entity, apply a scene, start another automation, wait, call a package,
 * send an HTTP request.
 * Control blocks hold others: an If with its conditions and two branches, a Switch on an entity's
 * state, loops, a Sequence, branches run in Parallel. Every one carries the {@link BlockMeta}
 * every block does, so any of them can be named or turned off - a control block turned off takes
 * what it holds with it.
 */
import { z } from 'zod';

import {
  conditionListSchema,
  conditionNodeSchema,
  type ConditionNode,
} from './automation-conditions.js';
import {
  blockMetaShape,
  durationMsSchema,
  expressionVariablesSchema,
  type BlockMeta,
} from './automation-meta.js';
import { automationTriggerSchema, type AutomationTrigger } from './automation-triggers.js';
import { walkActions, walkConditions, type VisitedBlock } from './automation-walk.js';
import { capabilityNameSchema, commandSchemaFor } from './capabilities.js';
import { entityIdSchema } from './entity-id.js';
import { jsonObjectSchema } from './json.js';
import { onFailureSchema, type OnFailure } from './on-failure.js';
import { isPackageServiceAllowed, packageIdSchema } from './package-id.js';
import { actingTargetSchema, explicitTargetSchema, type Target } from './target.js';

/** The kinds of thing an automation can do. */
export const ACTION_TYPES = [
  'command',
  'scene',
  'automation',
  'wait_duration',
  'wait_for',
  'wait_for_trigger',
  'notify',
  'package_service',
  'http_request',
  'parallel',
  'sequence',
  'switch',
  'while',
  'do_while',
  'if',
  'for',
  'stop',
] as const;

/** Something an automation does. */
export type ActionType = (typeof ACTION_TYPES)[number];

/** The methods an HTTP request action can send. */
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const;

/** A method an HTTP request action can send. */
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** How an HTTP request's body is written, and so how a parameter is put into it. */
export const HTTP_BODY_KINDS = ['none', 'json', 'form', 'text'] as const;

/** How an HTTP request's body is written. */
export type HttpBodyKind = (typeof HTTP_BODY_KINDS)[number];

/**
 * A header value kept secret: sealed in the stored row (`$sealed` is the cipher text), or masked
 * as it leaves the API (`$sealed: true`, with `ref` naming the stored value to keep on a save).
 */
export type SecretHeaderValue = {
  readonly $sealed: string | true;
  readonly ref?: string | undefined;
};

/** One header an HTTP request action sends. */
export type HttpHeader = {
  readonly name: string;
  readonly value: string | SecretHeaderValue;
};

/** How a `for` block repeats. */
export type ForRepeat =
  | { readonly kind: 'count'; readonly count: number }
  | { readonly kind: 'each'; readonly items: string };

/** The most commands one Set entity block sends. */
export const MAX_COMMANDS_PER_BLOCK = 16;

/** One command a Set entity block sends: a capability and its body. */
export type CommandStep = {
  readonly capability: string;

  /** The command body, `{ command: 'set_level', level: 60 }`, as the capability defines it. */
  readonly params: Readonly<Record<string, unknown>>;
};

/** A Set entity block: commands sent to a target, in order. */
export type CommandAction = BlockMeta & {
  readonly type: 'command';
  readonly target: Target;
  readonly onFailure: OnFailure;
  readonly commands: readonly CommandStep[];
};

/**
 * Something an automation does.
 *
 * Recursive: control blocks hold the same action type. Conditions inside `if`, `while`,
 * `do_while` and `wait_for` are lists of {@link ConditionNode}, all of which must hold.
 */
export type AutomationAction = BlockMeta &
  (
    | {
        readonly type: 'command';
        readonly target: Target;
        readonly onFailure: OnFailure;
        readonly commands: readonly CommandStep[];
      }
    | { readonly type: 'scene'; readonly sceneKey: string }
    | { readonly type: 'automation'; readonly automationKey: string }
    | { readonly type: 'wait_duration'; readonly durationMs: number }
    | {
        readonly type: 'wait_for';
        readonly conditions: readonly ConditionNode[];
        readonly timeoutMs: number;
      }
    | {
        readonly type: 'wait_for_trigger';
        readonly trigger: AutomationTrigger;
        readonly timeoutMs: number;
      }
    | { readonly type: 'notify'; readonly channel: string; readonly message: string }
    | {
        readonly type: 'package_service';
        readonly packageId: string;
        readonly service: string;
        readonly params: Readonly<Record<string, unknown>>;
      }
    | {
        readonly type: 'http_request';
        readonly method: HttpMethod;

        /** The address, with `{{ name }}` where a parameter goes. */
        readonly url: string;

        /** The entities its parameters read, by name, as an expression's variables. */
        readonly variables?: Readonly<Record<string, string>> | undefined;
        readonly headers?: readonly HttpHeader[] | undefined;
        readonly body?: { readonly kind: HttpBodyKind; readonly text: string } | undefined;
        readonly timeoutMs: number;
      }
    | {
        readonly type: 'parallel';

        /** Each branch is a sequence of its own; the branches run at once. */
        readonly branches: readonly (readonly AutomationAction[])[];
      }
    | { readonly type: 'sequence'; readonly actions: readonly AutomationAction[] }
    | {
        readonly type: 'switch';
        readonly entityId: string;
        readonly cases: readonly {
          readonly value: string;
          readonly actions: readonly AutomationAction[];
        }[];
        readonly default?: readonly AutomationAction[] | undefined;
      }
    | {
        readonly type: 'while';
        readonly conditions: readonly ConditionNode[];
        readonly actions: readonly AutomationAction[];
      }
    | {
        readonly type: 'do_while';
        readonly conditions: readonly ConditionNode[];
        readonly actions: readonly AutomationAction[];
      }
    | {
        readonly type: 'if';

        /** All must hold for `then`; an empty list always does. */
        readonly conditions: readonly ConditionNode[];
        readonly then: readonly AutomationAction[];
        readonly else?: readonly AutomationAction[] | undefined;
      }
    | {
        readonly type: 'for';
        readonly over: ForRepeat;
        readonly actions: readonly AutomationAction[];
      }
    | { readonly type: 'stop' }
  );

/**
 * Whether a command body sets a stored number helper: `{ command: 'set_value', value }`.
 *
 * @param params - The command body.
 * @returns True for that one shape.
 */
function isStoredNumberCommand(params: Readonly<Record<string, unknown>>): boolean {
  return params['command'] === 'set_value' && typeof params['value'] === 'number';
}

/**
 * A command param an alias's action works out as it runs: `{ formula: 'value * 0.6' }`.
 * Only the actions of an alias take one; an automation's params are plain values.
 */
export const paramFormulaSchema = z.strictObject({ formula: z.string().trim().min(1).max(2_000) });

/** A command param worked out as it runs. */
export type ParamFormula = z.output<typeof paramFormulaSchema>;

/**
 * Whether a command param is a formula rather than a value.
 *
 * @param value - The param.
 * @returns True for `{ formula }`.
 */
export function isParamFormula(value: unknown): value is ParamFormula {
  return paramFormulaSchema.safeParse(value).success;
}

/**
 * The schema of one command of a Set entity block, with or without formulas in its params.
 *
 * @param formulas - Whether a command param may be a {@link ParamFormula}.
 * @returns The schema.
 */
function commandStepSchemaOf(formulas: boolean) {
  return z
    .object({
      capability: capabilityNameSchema,

      /** The command body, `{ command: 'set_level', level: 60 }`, as the capability defines it. */
      params: jsonObjectSchema.default({}),
    })
    .superRefine((step, context) => {
      // Whether the entity has the capability is the world's business; whether the command is
      // one the capability can take at all is the document's, and saving one it cannot is a
      // run that fails every time it is reached.
      const schema = commandSchemaFor(step.capability);

      if (step.capability === 'sensor_numeric' && isStoredNumberCommand(step.params)) {
        // A stored number helper is set this way; a physical sensor refuses it when it runs.
        return;
      }

      if (schema === null) {
        context.addIssue({
          code: 'custom',
          path: ['capability'],
          message: 'This capability reports only and takes no commands',
        });

        return;
      }

      // A formula stands for its value: the rest of the body must still be one the capability
      // takes, and the keys the formulas fill are left to them.
      const worked = formulas
        ? Object.keys(step.params).filter((key) => isParamFormula(step.params[key]))
        : [];
      const parsed = schema.safeParse(
        Object.fromEntries(Object.entries(step.params).filter(([key]) => !worked.includes(key))),
      );
      const issue = parsed.success
        ? undefined
        : parsed.error.issues.find((candidate) => !worked.includes(String(candidate.path[0])));

      if (issue !== undefined) {
        context.addIssue({
          code: 'custom',
          path: ['params'],
          message: `Not a command ${step.capability} takes: ${issue.message}`,
        });
      }
    });
}

/** One command with plain params: of an automation's Set entity block, of a scene. */
export const commandStepSchema = commandStepSchemaOf(false);

/**
 * The schema of an action, with or without formulas in command params.
 *
 * One body for both, recursive: the blocks a control block holds take formulas exactly when it
 * does.
 *
 * @param formulas - Whether a command param may be a {@link ParamFormula}.
 * @returns The schema.
 */
function actionSchemaOf(formulas: boolean): z.ZodType<AutomationAction> {
  /**
   * A list of nested actions: a branch or a loop body.
   *
   * @returns Its schema.
   */
  const nestedActionsSchema = (): z.ZodType<AutomationAction[]> => z.array(self).max(50);

  /**
   * A list of nested actions that must hold at least one: a loop body or a sequence.
   *
   * @returns Its schema.
   */
  const filledActionsSchema = (): z.ZodType<AutomationAction[]> => z.array(self).min(1).max(50);

  const self: z.ZodType<AutomationAction> = z.lazy(() =>
    z.discriminatedUnion('type', [
      z
        .object({
          type: z.literal('command'),
          ...blockMetaShape,
          target: actingTargetSchema,
          onFailure: onFailureSchema.default('partial'),
          commands: z.array(commandStepSchemaOf(formulas)).min(1).max(MAX_COMMANDS_PER_BLOCK),
        })
        .superRefine((action, context) => {
          // The same command twice in one block: the second undoes or repeats the first.
          const seen = new Set<string>();

          action.commands.forEach((step, index) => {
            const command = JSON.stringify(step.params['command'] ?? null);
            const key = `${step.capability} ${command}`;

            if (seen.has(key)) {
              context.addIssue({
                code: 'custom',
                path: ['commands', index],
                message: `This block sets ${typeof step.params['command'] === 'string' ? step.params['command'] : command} twice`,
              });
            }

            seen.add(key);
          });
        }),
      z.object({ type: z.literal('scene'), ...blockMetaShape, sceneKey: z.string().min(1) }),
      z.object({
        type: z.literal('automation'),
        ...blockMetaShape,
        automationKey: z.string().min(1),
      }),
      z.object({
        type: z.literal('wait_duration'),
        ...blockMetaShape,
        durationMs: durationMsSchema,
      }),
      z.object({
        type: z.literal('wait_for'),
        ...blockMetaShape,
        conditions: conditionListSchema(1),

        /** How long to wait before giving up. A wait with no end is a run that never finishes. */
        timeoutMs: durationMsSchema,
      }),
      z.object({
        type: z.literal('wait_for_trigger'),
        ...blockMetaShape,
        trigger: automationTriggerSchema,
        timeoutMs: durationMsSchema,
      }),
      z.object({
        type: z.literal('notify'),
        ...blockMetaShape,
        channel: z.string().min(1),
        message: z.string().min(1).max(2_000),
      }),
      z.object({
        type: z.literal('package_service'),
        ...blockMetaShape,

        /** A package, never a part of the platform: `svc.core.*` and its kin are not for calling. */
        packageId: packageIdSchema,
        service: z
          .string()
          .min(1)
          .max(64)
          .refine(isPackageServiceAllowed, { message: 'Is a name the platform keeps for itself' }),
        params: jsonObjectSchema.default({}),
      }),
      z.object({
        type: z.literal('http_request'),
        ...blockMetaShape,
        method: z.enum(HTTP_METHODS),
        url: z
          .string()
          .trim()
          .max(2_000)
          .regex(/^https?:\/\/\S/iu, 'Must start with http:// or https://'),
        variables: expressionVariablesSchema.optional(),
        headers: z
          .array(
            z.object({
              // An HTTP token, and a value on one line: anything else would split the request.
              name: z.string().regex(/^[\w!#$%&'*+.^`|~-]{1,64}$/u, 'Not a header name'),
              value: z.union([
                z
                  .string()
                  .max(4_000)
                  .regex(/^[^\r\n]*$/u, 'Must be one line'),
                z.strictObject({
                  $sealed: z.union([z.string().min(1).max(8_000), z.literal(true)]),
                  ref: z.string().max(64).optional(),
                }),
              ]),
            }),
          )
          .max(20)
          .optional(),
        body: z.object({ kind: z.enum(HTTP_BODY_KINDS), text: z.string().max(20_000) }).optional(),

        /** How long the other end has to answer; a request with no end is a run that never ends. */
        timeoutMs: z.int().min(1_000).max(60_000),
      }),
      z.object({
        type: z.literal('parallel'),
        ...blockMetaShape,
        branches: z.array(filledActionsSchema()).min(1).max(10),
      }),
      z.object({ type: z.literal('sequence'), ...blockMetaShape, actions: filledActionsSchema() }),
      z.object({
        type: z.literal('switch'),
        ...blockMetaShape,
        entityId: entityIdSchema,
        cases: z
          .array(
            z.object({
              value: z.string().min(1),
              actions: nestedActionsSchema(),
            }),
          )
          .min(1)
          .max(20),
        default: nestedActionsSchema().optional(),
      }),
      z.object({
        type: z.literal('while'),
        ...blockMetaShape,
        conditions: conditionListSchema(1),
        actions: filledActionsSchema(),
      }),
      z.object({
        type: z.literal('do_while'),
        ...blockMetaShape,
        conditions: conditionListSchema(1),
        actions: filledActionsSchema(),
      }),
      z.object({
        type: z.literal('if'),
        ...blockMetaShape,
        conditions: conditionListSchema(0),
        then: nestedActionsSchema(),
        else: nestedActionsSchema().optional(),
      }),
      z.object({
        type: z.literal('for'),
        ...blockMetaShape,
        over: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('count'), count: z.int().min(1).max(10_000) }),
          z.object({ kind: z.literal('each'), items: z.string().min(1).max(2_000) }),
        ]),
        actions: filledActionsSchema(),
      }),
      z.object({ type: z.literal('stop'), ...blockMetaShape }),
    ]),
  );

  return self;
}

/** Something an automation does. */
export const automationActionSchema = actionSchemaOf(false);

/**
 * Refuses a block that aims at a room or a tag: an alias names its entities one by one.
 *
 * @param visited - The block, with its path from the list it is walked in.
 * @param context - Where to say so.
 */
function requireNamedEntities(visited: VisitedBlock, context: z.RefinementCtx): void {
  const { block } = visited;
  const target =
    (visited.family === 'action' && visited.block.type === 'command') ||
    (visited.family === 'condition' && visited.block.type === 'entity') ||
    (visited.family === 'trigger' && (block.type === 'entity' || block.type === 'event'))
      ? (block as { readonly target?: unknown }).target
      : undefined;

  if (target !== undefined && !explicitTargetSchema.safeParse(target).success) {
    // The walk's path starts at a list of one (`then.0…`); the issue's starts at the block.
    const inside = visited.path
      .split('.')
      .slice(2)
      .map((segment) => (/^\d+$/u.test(segment) ? Number(segment) : segment));

    context.addIssue({
      code: 'custom',
      path: [...inside, 'target'],
      message: 'An alias acts on named entities only',
    });
  }
}

/**
 * Something an alias's action does: an automation's action whose command params may be formulas,
 * and whose targets name entities only.
 */
export const aliasStepSchema: z.ZodType<AutomationAction> = actionSchemaOf(true).superRefine(
  (step, context) => {
    walkActions([step], 'then', (visited) => {
      requireNamedEntities(visited, context);
    });
  },
);

/** What must hold for an alias's action to run: an automation's condition, on named entities. */
export const aliasConditionSchema: z.ZodType<ConditionNode> = conditionNodeSchema.superRefine(
  (node, context) => {
    walkConditions([node], 'if', (visited) => {
      requireNamedEntities(visited, context);
    });
  },
);
