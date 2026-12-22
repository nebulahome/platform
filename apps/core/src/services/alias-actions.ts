/**
 * Running the actions of an alias's parts: on a command that reaches a part, and when a part's
 * value changes.
 *
 * The steps are an automation's, run by the automation engine as a run no automation owns
 * ({@link RunActions}); what this keeps is the alias's side of it:
 *
 * - **one run per action**: a newer command or change stops the one still going (as an
 *   automation in restart mode would), so dragging a slider ends on the last value;
 * - **a guard**: an action that starts more than thirty times a minute is refused, which ends
 *   two aliases commanding each other back and forth;
 * - **its conditions**, checked once as it starts: for a command, before it is sent anywhere, since
 *   the command itself may change what they look at;
 * - **"for at least"**: a change waits, and is dropped when the value leaves before the time;
 * - **the record**: every run is a row of `history.alias_action_runs`, which the alias's History
 *   lists and its page reads the last of.
 */
import { randomUUID } from 'node:crypto';

import {
  aliasCommandMatches,
  busSubjects,
  isBlockEnabled,
  type AliasAction,
  type AliasActionRunWhen,
  type AliasBinding,
  type AliasPartDef,
  type ChangeContext,
  type ConditionNode,
  type JsonObject,
  type JsonValue,
  type LibraryEvent,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import {
  changeFires,
  changeHolds,
  resolveFormulas,
  type GivenValues,
} from '../domain/alias-actions.js';
import type { AliasDefinition } from '../domain/alias-catalog.js';
import type { PartValue } from '../domain/alias-values.js';
import type { ConditionOutcome } from '../domain/automation/conditions.js';
import { LoopGuard } from '../domain/automation/run-rules.js';

import type { ActionsRunOutcome, ActionsRunRequest } from './automation-engine.js';

/** Runs the steps of an action: the automation engine's {@link AutomationEngine.runActions}. */
export type RunActions = (request: ActionsRunRequest) => Promise<ActionsRunOutcome | undefined>;

/** Checks conditions now: the automation engine's {@link AutomationEngine.checkConditions}. */
export type CheckConditions = (nodes: readonly ConditionNode[]) => ConditionOutcome | undefined;

/**
 * How long one run of an action may take: a day, the most an automation may ask for. A step has its
 * own time limit and a newer start replaces the run, so this only ends one nothing else would.
 */
export const ALIAS_ACTION_MAX_MS = 86_400_000;

/** How often a refused action writes a row saying so, as an automation does. */
const REFUSAL_ROW_INTERVAL_MS = 60_000;

/** What the runner needs. */
export type AliasActionsOptions = {
  readonly db: Database;
  readonly logger: PlatformLogger;

  /** Runs the steps; without it (a `core` that runs no automations) actions do nothing. */
  readonly run?: RunActions | undefined;

  /** Checks an action's conditions; undefined while there is no automation engine yet. */
  readonly check?: CheckConditions | undefined;

  /** An entity's reading, for a name a formula reads. */
  readonly bind: (name: string) => AliasBinding;

  /** Says a run ended, for the page to read its action's last run again. */
  readonly publish: (subject: string, event: LibraryEvent) => void;
};

/** One action of one part, with what started it and whether its conditions held. */
type Start = {
  readonly alias: AliasDefinition;
  readonly part: string;
  readonly action: AliasAction;
  readonly when: AliasActionRunWhen;
  readonly origin: ChangeContext | undefined;

  /** The part's values, for its formulas. */
  readonly given: GivenValues;
  readonly conditions: ConditionOutcome;
};

/** A command on its way to an alias. */
export type AliasCommand = {
  readonly alias: AliasDefinition;

  /** The parts it touches. */
  readonly touched: readonly AliasPartDef[];

  /** Its body, a toggle already resolved to on or off. */
  readonly command: JsonObject;
  readonly context: ChangeContext | undefined;

  /** What it sets a part to, and what the part was. */
  readonly valuesOf: (def: AliasPartDef) => GivenValues;
};

/** What the actions of an alias make of a command, decided before it is sent anywhere. */
export type CommandActions = {
  /** What to start once the command is taken, those whose conditions did not hold included. */
  readonly starts: readonly Start[];

  /** The parts an action answers for. */
  readonly parts: ReadonlySet<string>;

  /** Whether an action runs in place of sending the command to the entities it comes from. */
  readonly isInstead: boolean;

  /** Why the action that would have run in its place may not, when that is so. */
  readonly refusal: string | null;
};

/**
 * The key a run and a wait are kept under.
 *
 * @param aliasId - The alias.
 * @param part - The part.
 * @param actionId - The action.
 * @returns The key.
 */
const keyOf = (aliasId: string, part: string, actionId: string): string =>
  `${aliasId}\u0000${part}\u0000${actionId}`;

/**
 * What started a run, as its row keeps it: a lock's code is nobody's to read there.
 *
 * @param when - What started it.
 * @returns It, without the code.
 */
function recorded(when: AliasActionRunWhen): AliasActionRunWhen {
  return when.kind === 'command'
    ? {
        ...when,
        command: Object.fromEntries(
          Object.entries(when.command).filter(([field]) => field !== 'code'),
        ),
      }
    : when;
}

/** Runs, guards, waits and records the actions of every alias. */
export class AliasActions {
  readonly #options: AliasActionsOptions;
  readonly #runs = new Map<string, AbortController>();
  readonly #holds = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #guard = new LoopGuard();

  /** When each action's refusal was last recorded, by run key. */
  readonly #refusedAt = new Map<string, number>();

  /**
   * @param options - Collaborators.
   */
  public constructor(options: AliasActionsOptions) {
    this.#options = options;
  }

  /**
   * What the actions of an alias make of a command: those of the parts it touches with its name, a
   * match that holds and conditions that do.
   *
   * A command an alias's own action sent to it starts none: it does what it would with no action,
   * or the alias would answer itself forever.
   *
   * @param request - The command and what it touches.
   * @returns What to start, and whether the command is still to be sent.
   */
  public forCommand(request: AliasCommand): CommandActions {
    const { alias, touched, command, context, valuesOf } = request;
    const starts: Start[] = [];
    const parts = new Set<string>();
    let isInstead = false;
    let refusal: string | null = null;

    if (this.#options.run === undefined || (context?.type === 'alias' && context.id === alias.id)) {
      return { starts, parts, isInstead, refusal };
    }

    const name = command['command'];

    for (const def of typeof name === 'string' ? touched : []) {
      const config = alias.parts[def.key];
      const given = valuesOf(def);

      for (const action of config?.actions ?? []) {
        if (
          !isBlockEnabled(action) ||
          !aliasCommandMatches(action.when, name as string, given.value)
        ) {
          continue;
        }

        const conditions = this.#options.check?.(action.if);

        if (conditions === undefined) {
          continue;
        }

        const start: Start = {
          alias,
          part: def.key,
          action,
          when: { kind: 'command', command },
          origin: context,
          given,
          conditions,
        };

        if (!conditions.value) {
          // It does not run, so it answers for nothing: only that it did not is kept.
          starts.push(start);
          continue;
        }

        // Only what follows other entities has something to be kept from them.
        const isKept =
          action.when.kind === 'command' &&
          action.when.isInstead &&
          (config?.from === 'entity' || config?.from === 'entities');
        const problem = this.#admit(start);

        isInstead ||= isKept;

        if (problem === null) {
          starts.push(start);
          parts.add(def.key);
        } else if (isKept) {
          refusal ??= problem;
        }
      }
    }

    return { starts, parts, isInstead, refusal };
  }

  /**
   * Starts what a command set off, without waiting for it: the command is answered now.
   *
   * @param actions - What {@link forCommand} found.
   */
  public start(actions: CommandActions): void {
    for (const start of actions.starts) {
      this.#launch(start);
    }
  }

  /**
   * Starts the actions a run of an alias's values sets off: each part's changes, compared with
   * its value before. A change with "for at least" waits; one whose value left meanwhile is
   * dropped.
   *
   * @param alias - The alias.
   * @param before - Each part's value before the run.
   * @param after - Each part's value now.
   * @param context - What caused the run.
   */
  public onValues(
    alias: AliasDefinition,
    before: (def: AliasPartDef) => PartValue | undefined,
    after: ReadonlyMap<string, PartValue>,
    context: ChangeContext | undefined,
  ): void {
    if (this.#options.run === undefined) {
      return;
    }

    for (const def of alias.defs) {
      const changes = (alias.parts[def.key]?.actions ?? []).filter(
        (action) => action.when.kind === 'change' && isBlockEnabled(action),
      );

      if (changes.length === 0) {
        continue;
      }

      const was = before(def);
      const now = after.get(def.key);

      for (const action of changes) {
        if (action.when.kind !== 'change') {
          continue;
        }

        const key = keyOf(alias.id, def.key, action.id);
        const hold = this.#holds.get(key);

        if (hold !== undefined && !changeHolds(action.when.change, now)) {
          clearTimeout(hold);
          this.#holds.delete(key);
        }

        // The first values after `core` starts are not a change: there is nothing before them.
        if (was === undefined || !changeFires(action.when.change, was, now)) {
          continue;
        }

        const start: Omit<Start, 'conditions'> = {
          alias,
          part: def.key,
          action,
          when: {
            kind: 'change',
            from: (was ?? null) as JsonValue,
            to: (now ?? null) as JsonValue,
          },
          origin: context,
          given: { value: now, previous: was },
        };
        const forMs = action.when.forMs ?? 0;

        if (forMs <= 0) {
          this.#onChange(start);
        } else if (!this.#holds.has(key)) {
          const timer = setTimeout(() => {
            this.#holds.delete(key);
            this.#onChange(start);
          }, forMs);

          timer.unref();
          this.#holds.set(key, timer);
        }
      }
    }
  }

  /**
   * Stops every run and wait of an alias that changed or went: an edit is a new setup, and the
   * runs of the old one end with it.
   *
   * @param aliasId - The alias.
   */
  public forget(aliasId: string): void {
    const prefix = `${aliasId}\u0000`;

    for (const [key, controller] of this.#runs) {
      if (key.startsWith(prefix)) {
        controller.abort('cancelled');
        this.#runs.delete(key);
      }
    }

    for (const [key, timer] of this.#holds) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        this.#holds.delete(key);
      }
    }

    for (const key of this.#refusedAt.keys()) {
      if (key.startsWith(prefix)) {
        this.#refusedAt.delete(key);
      }
    }

    this.#guard.forgetWhere((key) => key.startsWith(prefix));
  }

  /** Stops everything: `core` is shutting down. */
  public stop(): void {
    for (const controller of this.#runs.values()) {
      controller.abort('cancelled');
    }

    for (const timer of this.#holds.values()) {
      clearTimeout(timer);
    }

    this.#runs.clear();
    this.#holds.clear();
  }

  /**
   * Starts an action a change set off, once its conditions hold and the guard lets it.
   *
   * @param change - The action and the change.
   */
  #onChange(change: Omit<Start, 'conditions'>): void {
    const conditions = this.#options.check?.(change.action.if);

    if (conditions === undefined) {
      return;
    }

    const start: Start = { ...change, conditions };

    if (!conditions.value || this.#admit(start) === null) {
      this.#launch(start);
    }
  }

  /**
   * Asks the guard whether an action may start now, and counts the start when it may.
   *
   * @param start - The action and what started it.
   * @returns Null when it may, else why not.
   */
  #admit(start: Start): string | null {
    const key = keyOf(start.alias.id, start.part, start.action.id);
    const admitted = this.#guard.admit(key, [], Date.now());

    if (admitted.ok) {
      return null;
    }

    const now = new Date();

    this.#options.logger.warn(
      { aliasId: start.alias.id, part: start.part, action: start.action.id },
      admitted.reason,
    );

    // One row a minute says why it stopped; a row per refusal would grow as fast as the loop.
    if (now.getTime() - (this.#refusedAt.get(key) ?? 0) >= REFUSAL_ROW_INTERVAL_MS) {
      this.#refusedAt.set(key, now.getTime());
      void this.#record(start, randomUUID(), {
        result: 'cancelled',
        error: admitted.reason,
        steps: [],
        startedAt: now,
        finishedAt: now,
      });
    }

    return admitted.reason;
  }

  /**
   * Runs an action, replacing the run of it still going. One whose conditions did not hold is only
   * written down, and leaves that run alone.
   *
   * @param start - The action and what started it.
   */
  #launch(start: Start): void {
    const run = this.#options.run;

    if (run === undefined) {
      return;
    }

    const key = keyOf(start.alias.id, start.part, start.action.id);
    const controller = new AbortController();
    const id = randomUUID();

    if (start.conditions.value) {
      this.#runs.get(key)?.abort('cancelled');
      this.#runs.set(key, controller);
    }

    void run({
      conditions: start.conditions,
      steps: start.action.then,
      context: { type: 'alias', id: start.alias.id },
      startedBy: { kind: 'alias', aliasId: start.alias.id, part: start.part },
      signal: controller.signal,
      maxMs: ALIAS_ACTION_MAX_MS,
      /**
       * Fills in the formulas of a command just before it is sent.
       *
       * @param capability - The capability commanded.
       * @param params - The command body.
       * @returns It, plain.
       */
      resolveParams: (capability, params) =>
        resolveFormulas(capability, params, start.given, this.#options.bind),
    })
      .then(async (outcome) => {
        if (outcome !== undefined) {
          await this.#record(start, id, outcome);
        }
      })
      .catch((cause: unknown) => {
        this.#options.logger.warn(
          { err: cause, aliasId: start.alias.id, part: start.part, action: start.action.id },
          'An alias action could not run',
        );
      })
      .finally(() => {
        if (this.#runs.get(key) === controller) {
          this.#runs.delete(key);
        }
      });
  }

  /**
   * Writes a run's row and says it ended.
   *
   * @param start - The action and what started it.
   * @param id - The run's id.
   * @param outcome - How it went.
   */
  async #record(start: Start, id: string, outcome: ActionsRunOutcome): Promise<void> {
    try {
      await this.#options.db.insert(schema.history.aliasActionRuns).values({
        id,
        time: outcome.startedAt,
        aliasId: start.alias.id,
        part: start.part,
        actionId: start.action.id,
        when: recorded(start.when),
        origin: start.origin ?? { type: 'alias', id: start.alias.id },
        result: outcome.result,
        finishedAt: outcome.finishedAt,
        durationMs: Math.max(0, outcome.finishedAt.getTime() - outcome.startedAt.getTime()),
        trace: outcome.steps,
        error: outcome.error,
      });
    } catch (cause: unknown) {
      this.#options.logger.warn(
        { err: cause, aliasId: start.alias.id },
        'Could not keep the run of an alias action',
      );

      return;
    }

    this.#options.publish(busSubjects.libraryEvent(), { kind: 'aliases' });
  }
}
