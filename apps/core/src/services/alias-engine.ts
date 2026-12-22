/**
 * Working out aliases from their parts, and sending each command where its parts come from.
 *
 * An alias is made of parts; each part takes its value from a source - stored here, read from an
 * entity, combined from several, a formula, or a function of the alias's code. The engine works
 * every part out, puts the capability states together, and writes them through ingest like any
 * other entity's (ARCHITECTURE.md §6.3).
 *
 * **A command goes to every part it touches.** A stored part keeps the new value here, an entity
 * part has the command sent on to its entities, and the actions the part has for that command run
 * as well ({@link AliasActions}). One of those actions may stand in the command's place: it is then
 * kept from the entities. A formula or code part has nothing to set, so it takes a command only
 * through an action. The command is refused when no part it touches can take it. The parts' actions
 * also run when their values change.
 *
 * **An alias changes while `core` runs.** The API writes an alias's rows and then asks the
 * engine to take them in ({@link AliasEngine.sync}); removing one goes through the engine
 * ({@link AliasEngine.remove}), which deletes the rows and forgets the alias in the same step.
 *
 * **One run at a time per alias.** Code may wait (an HTTP request, a history read), so working an
 * alias out is asynchronous; runs of one alias are chained, and the changes that arrive while one
 * runs collapse into a single run after it.
 */
import { eq } from 'drizzle-orm';

import {
  ALIAS_READINGS,
  aliasCapabilities,
  aliasExpressionNames,
  aliasValueProblem,
  busSubjects,
  evaluateAliasExpression,
  ValidationError,
  type AliasBinding,
  type AliasPartConfig,
  type AliasPartDef,
  type AliasPartValue,
  type CapabilityName,
  type CapabilityState,
  type ChangeContext,
  type EntityId,
  type JsonObject,
  type JsonValue,
  type LibraryEvent,
  type StateReport,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import type { AliasCatalog, AliasDefinition } from '../domain/alias-catalog.js';
import { aliasDescendants } from '../domain/alias-graph.js';
import {
  applyCapabilityCommand,
  assembleState,
  bindReading,
  combine,
  fitPart,
  partsTouchedBy,
  readPart,
  type PartValue,
} from '../domain/alias-values.js';
import { validateCommand } from '../domain/command-validation.js';
import type { EntityDirectory, EntityRecord } from '../domain/entity-directory.js';
import type { EntityRegistry } from '../domain/entity-registry.js';
import { sendToMembers } from '../domain/fan-out.js';
import {
  eraseAlias,
  loadAlias,
  loadAliases,
  storeValues,
  type CustomFieldsLookup,
} from '../persistence/alias-loader.js';
import { loadEntityRecord } from '../persistence/registry-loader.js';

import { AliasActions, type CheckConditions, type RunActions } from './alias-actions.js';
import { ingestReport, type StateIngestOptions } from './state-ingest.js';

/** What runs an alias's code parts (`alias-code-runtime.ts`). */
export type AliasCodeRunner = {
  /**
   * Runs the function a code part names.
   *
   * @param alias - The alias.
   * @param def - The part.
   * @param config - Its configuration.
   * @param partValues - The values of its parts worked out so far this run.
   * @returns What it returned, fitted to the part, or a failure saying where.
   */
  readonly run: (
    alias: AliasDefinition,
    def: AliasPartDef,
    config: Extract<AliasPartConfig, { from: 'code' }>,
    partValues: ReadonlyMap<string, PartValue>,
  ) => Promise<{ readonly value: unknown } | { readonly error: AliasFailure }>;

  /** Forgets what is kept for an alias that changed or went (its compiled code, its memory). */
  readonly forget: (aliasId: string) => void;

  /** Whether an alias's code reads the time, so it must run every minute. */
  readonly readsTime: (alias: AliasDefinition) => boolean;
};

/** Why an alias could not be worked out: what, and where. */
export type AliasFailure = {
  readonly message: string;
  readonly part?: string | null;
  readonly function?: string | null;
  readonly line?: number | null;
  readonly column?: number | null;
  readonly inputs?: Readonly<Record<string, JsonValue>>;
};

/** What the engine needs to run. */
export type AliasEngineOptions = {
  readonly db: Database;
  readonly directory: EntityDirectory;
  readonly registry: EntityRegistry;
  readonly catalog: AliasCatalog;
  readonly ingest: StateIngestOptions;
  readonly logger: PlatformLogger;
  readonly newTraceId: () => string;

  /** The fields of package entity types, for custom aliases. */
  readonly customFields?: CustomFieldsLookup;

  /** Runs code parts; without it a code part fails, saying so. */
  readonly code?: AliasCodeRunner;

  /** Runs the steps of a part's actions; without it the actions do nothing. */
  readonly runActions?: RunActions;

  /** Checks the conditions of those actions. */
  readonly checkConditions?: CheckConditions;
};

/** Sends a command on to another entity, as the dispatcher does. */
export type AliasForward = (
  entityId: EntityId,
  capability: CapabilityName,
  command: JsonObject,
) => Promise<void>;

/** A failure while a part is worked out. */
class PartFailure extends Error {
  public readonly failure: AliasFailure;

  /**
   * @param failure - What and where.
   */
  public constructor(failure: AliasFailure) {
    super(failure.message);
    this.failure = failure;
  }
}

/** What is known about an alias that is failing: since when, and how often. */
type FailingSince = { readonly message: string; readonly since: Date; count: number };

/** How long a failing alias's count waits before it is written again. */
const ERROR_WRITE_INTERVAL_MS = 60_000;

/**
 * No custom fields: for an engine that runs no custom alias.
 *
 * @returns Nothing.
 */
const NO_CUSTOM_FIELDS: CustomFieldsLookup = () => undefined;

/**
 * The alias engine: debounce, work out, and route commands.
 */
export class AliasEngine {
  readonly #options: AliasEngineOptions;
  readonly #timers = new Map<EntityId, ReturnType<typeof setTimeout>>();
  readonly #running = new Map<EntityId, Promise<void>>();

  /** The aliases to work out again once their run ends, each with what last asked for it. */
  readonly #again = new Map<EntityId, ChangeContext | undefined>();

  /** The writes of each alias's stored values still going, by alias id, one after the other. */
  readonly #writes = new Map<string, Promise<void>>();

  /** Each failing alias's failure, by alias id; absent while it works. */
  readonly #failing = new Map<string, FailingSince & { writtenAt: number }>();

  /** The aliases whose evaluation has been written since `core` started. */
  readonly #written = new Set<string>();

  /** For a lamp with a colour and a colour temperature: the one set last. */
  readonly #active = new Map<EntityId, 'color' | 'color_temp'>();

  /** The aliases worked out at least once since `core` started: a change before that is none. */
  readonly #seen = new Set<string>();

  /** The actions of their parts. */
  readonly #actions: AliasActions;

  #minuteTimer: ReturnType<typeof setInterval> | undefined;

  /**
   * @param options - Collaborators.
   */
  public constructor(options: AliasEngineOptions) {
    this.#options = options;
    this.#actions = new AliasActions({
      db: options.db,
      logger: options.logger,
      run: options.runActions,
      check: options.checkConditions,
      /**
       * An entity's reading, for a name an action's formula reads.
       *
       * @param name - The name.
       * @returns The reading, or null when there is none now.
       */
      bind: (name) => bindReading(options.registry, name),
      /**
       * Says something on the bus.
       *
       * @param subject - Where.
       * @param event - What.
       */
      publish: (subject, event) => {
        options.ingest.client.publish(subject, event);
      },
    });
  }

  /**
   * Loads every alias from the database into the catalogue, works each enabled one out once, and
   * starts the minute that re-runs code reading the time.
   *
   * @returns How many were loaded.
   */
  public async load(): Promise<number> {
    const aliases = await loadAliases(this.#options.db, this.#customFields());
    this.#options.catalog.replaceAll(aliases);

    for (const alias of aliases) {
      if (alias.isEnabled) {
        this.#schedule(alias, 0);
      }
    }

    this.#minuteTimer ??= setInterval(() => {
      this.#everyMinute();
    }, 60_000);
    this.#minuteTimer.unref();

    return aliases.length;
  }

  /** Stops the minute timer, every pending run's timer, and every action going. */
  public stop(): void {
    this.#actions.stop();

    if (this.#minuteTimer !== undefined) {
      clearInterval(this.#minuteTimer);
      this.#minuteTimer = undefined;
    }

    for (const timer of this.#timers.values()) {
      clearTimeout(timer);
    }

    this.#timers.clear();
  }

  /**
   * Takes in one alias the API has just written or changed, and works it out at once.
   *
   * The rows are read back rather than handed over, so what runs is what was committed. The
   * directory learns the entity - its capabilities, whether it is enabled - so commands route
   * to it; the catalogue learns the definition, so what it reads wakes it.
   *
   * @param entityId - The alias entity.
   * @returns False when its rows are already gone - a removal overtook the request - and the
   * alias has been forgotten instead.
   */
  public async sync(entityId: EntityId): Promise<boolean> {
    let known: AliasDefinition | undefined;
    let alias: AliasDefinition | undefined;
    let record: Awaited<ReturnType<typeof loadEntityRecord>>;

    // What a command has just changed is read back with the rest, so it has to be there; one that
    // comes while the rows are read has changed what they hold, and they are read again.
    do {
      known = this.#options.catalog.getByEntity(entityId);
      // eslint-disable-next-line no-await-in-loop -- each reading waits for what came during the last
      await this.#writes.get(known?.id ?? '');
      // eslint-disable-next-line no-await-in-loop -- the same
      [alias, record] = await Promise.all([
        loadAlias(this.#options.db, entityId, this.#customFields()),
        loadEntityRecord(this.#options.db, entityId),
      ]);
    } while (this.#options.catalog.getByEntity(entityId)?.values !== known?.values);

    this.#cancel(entityId);

    if (alias === undefined || record === undefined) {
      this.#forget(entityId, record?.rowId);

      return false;
    }

    this.#options.code?.forget(alias.id);
    this.#actions.forget(alias.id);
    // A new setup: what the edit itself changes is not a change its actions answer.
    this.#seen.delete(alias.id);
    this.#options.directory.set(record);
    this.#options.catalog.upsert(alias);

    if (alias.isEnabled) {
      await this.recompute(alias);
    }

    return true;
  }

  /**
   * Deletes an alias and forgets it, in one step.
   *
   * @param entityId - The alias entity.
   * @throws {NotFoundError} When no alias is that entity.
   */
  public async remove(entityId: EntityId): Promise<void> {
    const rowId = await eraseAlias(this.#options.db, entityId);

    this.#cancel(entityId);
    this.#forget(entityId, rowId);
  }

  /**
   * Schedules every alias that reads a changed entity, directly or through other aliases.
   *
   * @param entityId - The entity whose state just changed.
   */
  public onSourceChanged(entityId: EntityId): void {
    const descendants = aliasDescendants(
      (source) => this.#options.catalog.readersOf(source),
      entityId,
    );

    for (const aliasEntityId of descendants) {
      const alias = this.#options.catalog.getByEntity(aliasEntityId);

      if (alias?.isEnabled === true) {
        this.#schedule(alias, alias.debounceMs);
      }
    }
  }

  /**
   * Applies a command to an alias: stored parts take it here, entity parts have it sent on, and the
   * actions they have for it run once it is taken.
   *
   * @param entityId - The alias entity.
   * @param capability - The capability named in the command.
   * @param asked - The command body.
   * @param context - What caused it: the change it makes carries it.
   * @param forward - Sends the command on to an entity a part comes from.
   * @throws {ValidationError} When the alias is unknown or disabled, the command is not one it
   * takes, no part it touches can take it, or the action that stands in its place may not start.
   */
  public async applyCommand(
    entityId: EntityId,
    capability: CapabilityName,
    asked: JsonObject,
    context: ChangeContext | undefined,
    forward: AliasForward,
  ): Promise<void> {
    const alias = this.#enabled(entityId);
    const record = this.#options.directory.require(entityId);
    const previous = this.#options.registry.get(entityId)?.state ?? {};
    const command = resolveToggle(capability, asked, previous);
    const name = typeof command['command'] === 'string' ? command['command'] : '';

    // A reading (a sensor, a text, a tracker) has no command of its own; a stored one takes
    // `set_value`, which only an alias accepts - a real sensor never sees it.
    const isReading = name === 'set_value' && ALIAS_READINGS.has(capability);
    // One that follows a text its entity lets be written sends it on, and says so in its params.
    const isSentOn = !isReading || record.capabilities.get('sensor_text')?.['canSet'] === true;
    const touched = partsTouchedBy(alias.defs, alias.parts, capability, name);

    if (touched.length === 0) {
      throw new ValidationError(`${entityId} has nothing ${name} sets`, {
        details: { entityId, capability, command: name },
      });
    }

    const [reading] = touched;
    const readingConfig = reading === undefined ? undefined : alias.parts[reading.key];

    // A reading has no command schema of its own: its part says what it may hold.
    if (isReading && reading !== undefined && readingConfig?.from === 'stored') {
      const problem = aliasValueProblem(reading, readingConfig, command['value']);

      if (problem !== null) {
        throw new ValidationError(problem, { details: { entityId, part: reading.key } });
      }
    }

    const next = isReading
      ? withReading(previous, capability, reading, command['value'])
      : applyCapabilityCommand(previous, capability, validateCommand(record, capability, command));
    const actions = this.#actions.forCommand({
      alias,
      touched,
      command,
      context,
      /**
       * What the command makes of a part.
       *
       * @param def - The part.
       * @returns What it is set to, and what it was.
       */
      valuesOf: (def) => ({ value: readPart(def, next), previous: readPart(def, previous) }),
    });

    if (actions.refusal !== null) {
      throw new ValidationError(actions.refusal, { details: { entityId, command: name } });
    }

    const targets = new Set<EntityId>();
    const stored: Record<string, JsonValue> = {};
    let isTaken = actions.parts.size > 0;

    for (const def of touched) {
      const config = alias.parts[def.key];

      if (config?.from === 'stored') {
        const value = readPart(def, next);

        isTaken = true;

        if (def.kind !== 'press' && value !== undefined) {
          stored[def.key] = value as JsonValue;
        }
      } else if ((config?.from === 'entity' || config?.from === 'entities') && isSentOn) {
        isTaken = true;
        (config.from === 'entity' ? [config.entity] : config.entities).forEach((target) =>
          targets.add(target),
        );
      }
    }

    if (!isTaken) {
      throw new ValidationError(cannotSet(touched, alias), {
        details: { entityId, part: touched[0]?.key ?? null },
      });
    }

    // Sent on first: when every entity refuses, nothing stored has changed and no action runs.
    if (!actions.isInstead) {
      await this.#sendOn([...targets], capability, command, forward);
    }

    if (capability === 'color_hs' && name === 'set_color') {
      this.#active.set(entityId, 'color');
    } else if (capability === 'color_temp') {
      this.#active.set(entityId, 'color_temp');
    }

    if (Object.keys(stored).length > 0) {
      await this.#keep(alias, stored, context);
    } else if (
      (targets.size === 0 || actions.isInstead) &&
      touched.some((def) => def.kind === 'press')
    ) {
      // A press no entity reports: nothing to hold, but a change automations hear.
      ingestReport(
        this.#options.ingest,
        record,
        {
          entityId,
          state: previous,
          isAvailable: true,
          attributes: { pressedAt: new Date().toISOString() },
        },
        this.#options.newTraceId(),
        context,
      );
    }

    this.#actions.start(actions);
  }

  /**
   * Puts a value in a Stored part, as a person asked: the way in for a part no command sets.
   *
   * @param entityId - The alias entity.
   * @param part - The part's key.
   * @param value - Its new value.
   * @param context - Who asked: the change carries it.
   * @throws {ValidationError} When the alias is unknown or disabled, the part is not Stored, or the
   * value is not one it takes.
   */
  public async setValue(
    entityId: EntityId,
    part: string,
    value: AliasPartValue,
    context: ChangeContext,
  ): Promise<void> {
    const alias = this.#enabled(entityId);
    const def = alias.defs.find((candidate) => candidate.key === part);
    const config = alias.parts[part];

    if (def === undefined || config?.from !== 'stored' || def.kind === 'press') {
      throw new ValidationError(`${def?.label ?? part} is not stored here`, {
        details: { entityId, part },
      });
    }

    const problem = aliasValueProblem(def, config, value);

    if (problem !== null) {
      throw new ValidationError(problem, { details: { entityId, part } });
    }

    await this.#keep(alias, { [part]: value as JsonValue }, context);
  }

  /**
   * The alias an entity is, when it can be set.
   *
   * @param entityId - The alias entity.
   * @returns Its definition.
   * @throws {ValidationError} When it is no alias, or a disabled one.
   */
  #enabled(entityId: EntityId): AliasDefinition {
    const alias = this.#options.catalog.getByEntity(entityId);

    if (alias === undefined) {
      throw new ValidationError(`Entity ${entityId} is derived and has no adapter to command`, {
        details: { entityId, source: 'derived' },
      });
    }

    if (!alias.isEnabled) {
      throw new ValidationError(`Entity ${entityId} is disabled`, { details: { entityId } });
    }

    return alias;
  }

  /**
   * Sends a command on to the entities an alias comes from. Several get it a few at a time, and the
   * ones that do not take it do not stop the others: five lamps with a dead one are still a light.
   *
   * @param targets - The entities.
   * @param capability - The capability commanded.
   * @param command - The command.
   * @param forward - Sends it to one of them.
   * @throws {Error} The first refusal, when there is an entity to command and none took it.
   */
  async #sendOn(
    targets: readonly EntityId[],
    capability: CapabilityName,
    command: JsonObject,
    forward: AliasForward,
  ): Promise<void> {
    const [only] = targets;

    if (targets.length <= 1) {
      if (only !== undefined) {
        await forward(only, capability, command);
      }

      return;
    }

    const refusals: unknown[] = [];
    const outcomes = await sendToMembers(
      targets.map((entityId) => ({ entityId, commands: [{ capability, params: command }] })),
      'partial',
      {
        /**
         * What an entity can do, so one that cannot take the command is left out.
         *
         * @param entityId - The entity.
         * @returns Its capabilities, or undefined when it is not in the house.
         */
        capabilitiesOf: (entityId) => {
          const target = this.#options.directory.get(entityId as EntityId);

          return target === undefined ? undefined : new Set(target.capabilities.keys());
        },
        /**
         * Nothing is put back, so no limit is needed.
         *
         * @returns Nothing.
         */
        paramsOf: () => undefined,
        /**
         * Nothing is put back, so no state is read.
         *
         * @returns Nothing.
         */
        snapshot: () => undefined,
        /**
         * Sends it to one entity, keeping what it threw.
         *
         * @param entityId - The entity.
         */
        send: async (entityId) => {
          try {
            await forward(entityId as EntityId, capability, command);
          } catch (error: unknown) {
            refusals.push(error);
            throw error;
          }
        },
      },
    );
    const refused = outcomes.filter((outcome) => outcome.result !== 'ok');

    if (refused.length === targets.length) {
      throw refusals[0] instanceof Error
        ? refusals[0]
        : new ValidationError(`${String(only)}: ${refused[0]?.detail ?? refused[0]?.error ?? ''}`);
    }

    for (const { entityId, error, detail } of refused) {
      this.#options.logger.warn(
        { entityId, reason: error ?? detail },
        'An entity of an alias did not take its command',
      );
    }
  }

  /**
   * Keeps new values of an alias's Stored parts: in memory at once, in its row behind it, and works
   * the alias out with them.
   *
   * @param alias - The alias.
   * @param values - The new values, by part key.
   * @param context - What changed them.
   */
  async #keep(
    alias: AliasDefinition,
    values: Readonly<Record<string, JsonValue>>,
    context: ChangeContext | undefined,
  ): Promise<void> {
    // Another command may have been kept while this one was sent on: its values stay.
    const current = this.#options.catalog.getByEntity(alias.entityId) ?? alias;
    const changed: AliasDefinition = {
      ...current,
      values: { ...current.values, ...(values as AliasDefinition['values']) },
    };

    this.#options.catalog.upsert(changed);

    const write = (this.#writes.get(alias.id) ?? Promise.resolve())
      .then(() => storeValues(this.#options.db, alias.id, values))
      .catch((cause: unknown) => {
        this.#options.logger.warn(
          { err: cause, entityId: alias.entityId },
          'Could not keep the stored value',
        );
      })
      .finally(() => {
        if (this.#writes.get(alias.id) === write) {
          this.#writes.delete(alias.id);
        }
      });

    this.#writes.set(alias.id, write);
    await this.recompute(changed, context);
  }

  /**
   * Works one alias out now and writes the result, after any run of it in progress.
   *
   * @param alias - The definition.
   * @param context - What caused it, when a command did.
   * @returns Once written.
   */
  public async recompute(alias: AliasDefinition, context?: ChangeContext): Promise<void> {
    const running = this.#running.get(alias.entityId);

    if (running !== undefined) {
      // One run after it takes in everything asked meanwhile, and this waits for that one.
      this.#again.set(alias.entityId, context ?? this.#again.get(alias.entityId));
      await running;
      await this.#running.get(alias.entityId);
      return;
    }

    const run = this.#run(alias, context).finally(() => {
      this.#running.delete(alias.entityId);

      if (this.#again.has(alias.entityId)) {
        const cause = this.#again.get(alias.entityId);
        const current = this.#options.catalog.getByEntity(alias.entityId);

        this.#again.delete(alias.entityId);

        if (current?.isEnabled === true) {
          void this.recompute(current, cause).catch((cause: unknown) => {
            this.#options.logger.warn({ err: cause, entityId: alias.entityId }, 'Alias run failed');
          });
        }
      }
    });

    this.#running.set(alias.entityId, run);
    await run;
  }

  /**
   * Works one alias out: every part, then the state, then the write.
   *
   * @param alias - The definition.
   * @param context - What caused it, when a command did.
   */
  async #run(alias: AliasDefinition, context?: ChangeContext): Promise<void> {
    if (!alias.isEnabled) {
      return;
    }

    const record = this.#options.directory.get(alias.entityId);

    if (record === undefined) {
      return;
    }

    const previous = this.#options.registry.get(alias.entityId);
    const values = new Map<string, PartValue>();
    const capabilities = aliasCapabilities(alias.type, Object.keys(alias.parts));
    let state: CapabilityState;

    try {
      // Code parts last: their functions may read the other parts of this round.
      const ordered = [...alias.defs].sort(
        (a, b) =>
          Number(alias.parts[a.key]?.from === 'code') - Number(alias.parts[b.key]?.from === 'code'),
      );

      for (const def of ordered) {
        const config = alias.parts[def.key];

        if (config === undefined) {
          continue;
        }

        // eslint-disable-next-line no-await-in-loop -- in order: code reads the parts before it
        const value = await this.#partValue(alias, def, config, values, previous?.state);

        if (value !== undefined) {
          values.set(def.key, value);
        } else if (def.isRequired && def.kind !== 'press') {
          throw new PartFailure({ message: `${def.label} has no value`, part: def.key });
        }
      }

      state = assembleState(
        capabilities,
        alias.defs,
        alias.parts,
        values,
        this.#active.get(alias.entityId) ?? 'color_temp',
      );
    } catch (error: unknown) {
      const failure =
        error instanceof PartFailure
          ? error.failure
          : { message: error instanceof Error ? error.message : 'Could not be worked out' };

      if (this.#isCurrent(alias, record)) {
        this.#writeUnavailable(alias, failure);
      }

      return;
    }

    // Code may have waited seconds: an alias deleted meanwhile must not come back as state.
    if (!this.#isCurrent(alias, record)) {
      return;
    }

    const report: StateReport = {
      entityId: alias.entityId,
      state,
      isAvailable: true,
      attributes: {},
    };

    if (this.#seen.has(alias.id)) {
      this.#actions.onValues(alias, (def) => readPart(def, previous?.state), values, context);
    }

    this.#seen.add(alias.id);
    ingestReport(
      this.#options.ingest,
      record,
      report,
      this.#options.newTraceId(),
      context ?? { type: 'alias', id: alias.id },
    );
    void this.#persistEvaluation(alias, null);
  }

  /**
   * Whether an alias a run started with is still the one in the catalogue and the directory.
   *
   * @param alias - The definition the run started with.
   * @param record - The entity the run started with.
   * @returns False once it was removed, or removed and made again, since the run started.
   */
  #isCurrent(alias: AliasDefinition, record: EntityRecord): boolean {
    return (
      this.#options.catalog.getByEntity(alias.entityId)?.id === alias.id &&
      this.#options.directory.get(alias.entityId)?.rowId === record.rowId
    );
  }

  /**
   * Works out one part from its source.
   *
   * @param alias - The alias.
   * @param def - The part.
   * @param config - Its source and settings.
   * @param values - The parts worked out so far this run.
   * @param previous - The alias's state before this run.
   * @returns The value, or undefined when there is none and the alias keeps going without it.
   * @throws {PartFailure} When the part cannot be worked out and the alias must say so.
   */
  async #partValue(
    alias: AliasDefinition,
    def: AliasPartDef,
    config: AliasPartConfig,
    values: ReadonlyMap<string, PartValue>,
    previous: CapabilityState | undefined,
  ): Promise<PartValue | undefined> {
    const policy = alias.fallbackPolicy;
    const kept = readPart(def, previous);

    switch (config.from) {
      case 'stored':
        return def.kind === 'press' ? null : alias.values[def.key];
      case 'entity': {
        const source = this.#options.registry.get(config.entity);

        if (source?.isAvailable !== true) {
          if (policy === 'unavailable') {
            throw new PartFailure({
              message: `${config.entity} is ${source === undefined ? 'not in this house' : 'unavailable'}`,
              part: def.key,
            });
          }

          return policy === 'last_known' ? (readPart(def, source?.state) ?? kept) : kept;
        }

        const value = readPart(def, source.state);

        if (value === undefined) {
          throw new PartFailure({
            message: `${config.entity} gives nothing a ${def.label.toLowerCase()} can be`,
            part: def.key,
          });
        }

        return value;
      }
      case 'entities': {
        const present: PartValue[] = [];

        for (const target of config.entities) {
          const source = this.#options.registry.get(target);

          if (source?.isAvailable === true || policy === 'last_known') {
            const value = readPart(def, source?.state);

            if (value !== undefined) {
              present.push(value);
            }
          } else if (policy === 'unavailable') {
            throw new PartFailure({
              message: `${target} is ${source === undefined ? 'not in this house' : 'unavailable'}`,
              part: def.key,
            });
          }
        }

        return combine(config.rule, present) ?? kept;
      }
      case 'formula': {
        const bindings = new Map<string, AliasBinding>();

        for (const name of aliasExpressionNames(config.formula)) {
          bindings.set(name, bindReading(this.#options.registry, name, policy === 'last_known'));
        }

        const result = evaluateAliasExpression(config.formula, bindings);

        if (!result.ok) {
          throw new PartFailure({
            message: result.error,
            part: def.key,
            inputs: inputsOf(bindings),
          });
        }

        try {
          return fitPart(def, config, result.value);
        } catch (error: unknown) {
          throw new PartFailure({
            message: error instanceof Error ? error.message : 'Does not fit',
            part: def.key,
            inputs: inputsOf(bindings),
          });
        }
      }
      case 'code': {
        if (this.#options.code === undefined) {
          throw new PartFailure({ message: 'Code is not running here', part: def.key });
        }

        const ran = await this.#options.code.run(alias, def, config, values);

        if ('error' in ran) {
          throw new PartFailure({ ...ran.error, part: def.key });
        }

        if (ran.value === null) {
          return kept === undefined && def.isRequired ? undefined : (null as PartValue);
        }

        try {
          return fitPart(def, config, ran.value);
        } catch (error: unknown) {
          throw new PartFailure({
            message: error instanceof Error ? error.message : 'Does not fit',
            part: def.key,
            function: config.function,
          });
        }
      }
    }
  }

  /**
   * Re-runs every enabled alias whose code reads the time.
   */
  #everyMinute(): void {
    const code = this.#options.code;

    if (code === undefined) {
      return;
    }

    for (const alias of this.#options.catalog.all()) {
      if (alias.isEnabled && code.readsTime(alias)) {
        this.#schedule(alias, 0);
      }
    }
  }

  /**
   * Debounces working out one alias.
   *
   * The definition is looked up again when the timer fires rather than kept from when it was
   * set: an edit saved inside the debounce window must be what is worked out, and an alias
   * removed inside it must not be at all.
   *
   * @param alias - The definition.
   * @param delayMs - How long to wait.
   */
  #schedule(alias: AliasDefinition, delayMs: number): void {
    this.#cancel(alias.entityId);

    const timer = setTimeout(() => {
      this.#timers.delete(alias.entityId);

      const current = this.#options.catalog.getByEntity(alias.entityId);

      if (current !== undefined) {
        void this.recompute(current).catch((cause: unknown) => {
          this.#options.logger.warn({ err: cause, entityId: alias.entityId }, 'Alias run failed');
        });
      }
    }, delayMs);

    this.#timers.set(alias.entityId, timer);
  }

  /**
   * Drops a pending run of one alias.
   *
   * @param entityId - The alias entity.
   */
  #cancel(entityId: EntityId): void {
    const timer = this.#timers.get(entityId);

    if (timer !== undefined) {
      clearTimeout(timer);
      this.#timers.delete(entityId);
    }
  }

  /**
   * Forgets everything held in memory about an alias whose rows are gone.
   *
   * @param entityId - The alias entity.
   * @param rowId - Its row id, when known, which buffered state writes are keyed by.
   */
  #forget(entityId: EntityId, rowId: string | undefined): void {
    const alias = this.#options.catalog.getByEntity(entityId);

    if (alias !== undefined) {
      this.#options.code?.forget(alias.id);
      this.#actions.forget(alias.id);
      this.#failing.delete(alias.id);
      this.#seen.delete(alias.id);
      this.#written.delete(alias.id);
    }

    this.#options.catalog.remove(entityId);
    this.#options.directory.remove(entityId);
    this.#options.registry.remove(entityId);
    this.#active.delete(entityId);

    if (rowId !== undefined) {
      this.#options.ingest.stateCache.discard((row) => row.entityId === rowId);
    }
  }

  /**
   * Marks an alias unavailable and records why.
   *
   * @param alias - The definition.
   * @param failure - Why it could not be worked out.
   */
  #writeUnavailable(alias: AliasDefinition, failure: AliasFailure): void {
    const record = this.#options.directory.get(alias.entityId);

    if (record === undefined) {
      return;
    }

    const previous = this.#options.registry.get(alias.entityId);
    const report: StateReport = {
      entityId: alias.entityId,
      state: previous?.state ?? {},
      isAvailable: false,
      attributes: {},
    };

    ingestReport(this.#options.ingest, record, report, this.#options.newTraceId(), {
      type: 'alias',
      id: alias.id,
    });
    void this.#persistEvaluation(alias, failure);
  }

  /**
   * Persists the last error and when it was worked out, without blocking the hot path: on every
   * change of whether it fails, and while it fails at most once a minute (for the count).
   *
   * @param alias - The alias.
   * @param failure - Why it failed, or null when it worked.
   */
  async #persistEvaluation(alias: AliasDefinition, failure: AliasFailure | null): Promise<void> {
    const now = Date.now();
    const known = this.#failing.get(alias.id);
    let flipped: boolean;
    let lastError: JsonObject | null = null;

    if (failure === null) {
      flipped = known !== undefined;
      this.#failing.delete(alias.id);
    } else {
      const same = known?.message === failure.message;
      const entry =
        known !== undefined && same
          ? { ...known, count: known.count + 1 }
          : { message: failure.message, since: new Date(now), count: 1, writtenAt: 0 };

      flipped = !same;

      if (!flipped && now - entry.writtenAt < ERROR_WRITE_INTERVAL_MS) {
        this.#failing.set(alias.id, entry);
        return;
      }

      entry.writtenAt = now;
      this.#failing.set(alias.id, entry);
      lastError = {
        message: failure.message,
        part: failure.part ?? null,
        function: failure.function ?? null,
        line: failure.line ?? null,
        column: failure.column ?? null,
        since: entry.since.toISOString(),
        count: entry.count,
        inputs: (failure.inputs ?? {}) as JsonObject,
      };
    }

    if (!flipped && failure === null && this.#written.has(alias.id)) {
      // Working, as it was: the evaluated-at time is not worth a write on every change.
      return;
    }

    this.#written.add(alias.id);

    try {
      await this.#options.db
        .update(schema.registry.aliases)
        .set({ lastError, lastEvaluatedAt: new Date(now) })
        .where(eq(schema.registry.aliases.id, alias.id));
    } catch (cause) {
      this.#options.logger.warn(
        { err: cause, aliasId: alias.id },
        'Failed to persist alias evaluation',
      );

      return;
    }

    if (flipped) {
      const event: LibraryEvent = { kind: 'aliases' };

      this.#options.ingest.client.publish(busSubjects.libraryEvent(), event);
    }
  }

  /**
   * The package entity types' fields, for custom aliases.
   *
   * @returns The lookup.
   */
  #customFields(): CustomFieldsLookup {
    return this.#options.customFields ?? NO_CUSTOM_FIELDS;
  }
}

/**
 * A toggle as the on or off it amounts to, so everything it reaches - several entities, stored
 * values, actions - ends the same way.
 *
 * @param capability - The capability commanded.
 * @param command - The command.
 * @param state - The alias's state now.
 * @returns The command, a toggle resolved.
 */
function resolveToggle(
  capability: CapabilityName,
  command: JsonObject,
  state: CapabilityState,
): JsonObject {
  return capability === 'on_off' && command['command'] === 'toggle'
    ? { ...command, command: state.on_off?.isOn === true ? 'turn_off' : 'turn_on' }
    : command;
}

/**
 * A state with one reading set.
 *
 * @param state - The state now.
 * @param capability - The reading's capability.
 * @param def - The part that holds it.
 * @param value - Its new value.
 * @returns The state after it.
 */
function withReading(
  state: CapabilityState,
  capability: CapabilityName,
  def: AliasPartDef | undefined,
  value: JsonValue | undefined,
): CapabilityState {
  const reading: Record<string, unknown> = {
    ...(state as Record<string, object | undefined>)[capability],
    [def?.fields[0] ?? 'value']: value,
  };

  return { ...state, [capability]: reading };
}

/**
 * Why nothing a command touches can take it.
 *
 * @param touched - The parts it touches, none of which can.
 * @param alias - The alias.
 * @returns The sentence.
 */
function cannotSet(touched: readonly AliasPartDef[], alias: AliasDefinition): string {
  const def = touched[0];
  const from = def === undefined ? undefined : alias.parts[def.key]?.from;
  const why =
    from === 'code'
      ? 'is worked out by code'
      : from === 'formula'
        ? 'is worked out by a formula'
        : 'only follows what it reads';

  return `${def?.label ?? 'It'} ${why}: it cannot be set`;
}

/**
 * The values a formula read, for the failure's replay.
 *
 * @param bindings - The bindings.
 * @returns Them, as JSON.
 */
function inputsOf(bindings: ReadonlyMap<string, AliasBinding>): Record<string, JsonValue> {
  return Object.fromEntries(bindings);
}
