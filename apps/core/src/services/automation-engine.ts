/**
 * The automation engine: what wakes automations, and what runs them (ARCHITECTURE.md §6.1).
 *
 * It holds every enabled automation, an index from each entity to the automations whose triggers
 * watch it, and a timer for every time trigger and every hold. Things happening reach it four
 * ways - a change of an entity (handed over by the ingest pipeline), a timer, somebody pressing
 * Run, and a call to a webhook address (decided in `domain/automation/webhook.ts`, and recorded in
 * `history.webhook_calls`) - and each is turned into an event for the trigger tree in
 * `domain/automation`, or wakes the automation directly. When a tree
 * fires, the automation's mode and the loop guard decide whether a run starts; a run checks `if`,
 * runs `then` through the interpreter, and writes one row to `history.automation_runs` with its
 * trace. Commands carry the run as their cause, so the change they produce says which run made
 * it - which is how history answers "why did this light turn on" and how the loop guard sees an
 * automation waking itself.
 *
 * It also tries single blocks for the editor ({@link AutomationEngine.test}): an action run now, on
 * its own, with the person who asked as its cause; a condition checked now; a trigger asked
 * whether it holds now or when it next fires. A test is not a run - it writes no row - and it is
 * bounded in time and in how many go at once.
 *
 * The hot path is the ingest pipeline's, and this engine never blocks it: a change is queued and
 * looked at once the pipeline has moved on. For a short while after `core` starts, changes wake
 * nothing: the adapters are resynchronising, and a light that changed while `core` was down
 * reporting in is not a light turning on now.
 */
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { BusClient } from '@nebulahome/bus';
import {
  aliasScalarFromState,
  AUTOMATION_TEST_MAX_CONCURRENT,
  AUTOMATION_TEST_MAX_MS,
  busSubjects,
  ConflictError,
  isNebulaError,
  numericReadingOf,
  referencesOfDefinition,
  stateTokenOf,
  type AutomationAction,
  type AutomationEvent,
  type AutomationRunResult,
  type AutomationRunTrigger,
  type AutomationTestReply,
  type AutomationTestResult,
  type AutomationTrigger,
  type CalendarTrigger,
  type ChangeContext,
  type ConditionNode,
  type EntityId,
  type EntityState,
  type JsonObject,
  type RemoveAutomationReply,
  type SyncAutomationReply,
  type SyncHouseReply,
  type Target,
  type TestAutomationBlockRequest,
  type TraceStep,
  type TriggerAutomationReply,
  type WebhookCallReply,
  type WebhookCallRequest,
} from '@nebulahome/contracts';
import { isSealed, openSecret, type Database } from '@nebulahome/db';
import type { GeoLookup } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import { resolveFormulas } from '../domain/alias-actions.js';
import { bindReading, type PartValue } from '../domain/alias-values.js';
import {
  dependsOnClock,
  entitiesOfConditions,
  evaluateConditions,
  type ConditionContext,
  type ConditionOutcome,
} from '../domain/automation/conditions.js';
import {
  ActionFailed,
  DEFAULT_EXECUTOR_LIMITS,
  durationWords,
  Executor,
  RunAborted,
  StopRun,
  type ExecutorPorts,
} from '../domain/automation/executor.js';
import { zonedParts } from '../domain/automation/house-time.js';
import { buildHttpRequest } from '../domain/automation/http-request.js';
import { decideMode, LoopGuard } from '../domain/automation/run-rules.js';
import { nextFire, type House, type ScheduledTrigger } from '../domain/automation/schedule.js';
import { TraceRecorder } from '../domain/automation/trace.js';
import {
  entitiesOfTriggers,
  eventTriggerDetail,
  holdKeyOf,
  timeEntitiesOfTriggers,
  reactTriggers,
  triggerHoldsNow,
  triggerLeaves,
  watchesAnyEvent,
  type TriggerContext,
  type TriggerEvent,
} from '../domain/automation/trigger-match.js';
import { CallCounter, decideWebhook, webhookTargets } from '../domain/automation/webhook.js';
import type { EntityDirectory } from '../domain/entity-directory.js';
import type { EntityRegistry, IngestResult } from '../domain/entity-registry.js';
import { missingWords, type HouseIndex } from '../domain/house-index.js';
import {
  automationIdByKey,
  insertRun,
  insertWebhookCall,
  loadAutomation,
  loadAutomations,
  loadHouse,
  loadWebhookSettings,
  markTriggered,
  type AutomationRecord,
  type WebhookSettings,
} from '../persistence/automation-store.js';

import type { CalendarMonitor } from './calendar-monitor.js';
import type { CommandDispatcher } from './command-dispatch.js';
import type { SceneEngine } from './scene-engine.js';

/** What the engine needs. */
export type AutomationEngineOptions = {
  readonly db: Database;
  readonly client: BusClient;

  /** The live states triggers and checks read. */
  readonly registry: EntityRegistry;

  /** Which entities exist: a run naming one that does not is refused. */
  readonly directory: EntityDirectory;

  /** Live house snapshot for resolving targets and checking missing areas/tags. */
  readonly house: Pick<HouseIndex, 'house' | 'membersOf' | 'onChange'>;

  /** How commands go out. */
  readonly dispatcher: CommandDispatcher;

  /** How scenes are applied. */
  readonly scenes: SceneEngine;

  readonly logger: PlatformLogger;
  readonly newTraceId: () => string;

  /** Opens the header an HTTP request action keeps secret. */
  readonly secretsKey: Buffer;

  /** When calendar triggers fire. Absent in tests that need none: they report a problem. */
  readonly calendar?: Pick<CalendarMonitor, 'nextBoundary'>;

  /** Countries and networks of addresses, for the webhook calls from outside. Absent in tests. */
  readonly geo?: GeoLookup;

  /** The clock. */
  readonly now?: () => Date;
};

/** How long a timer is set for at most; past it, the next moment is worked out again. */
const MAX_TIMER_MS = 3_600_000;

/** How often a wait on a check that depends on the clock looks again. */
const CLOCK_RECHECK_MS = 15_000;

/** How long a package service has to answer. */
const PACKAGE_SERVICE_TIMEOUT_MS = 30_000;

/** How long the webhook settings read once serve the calls after. */
const WEBHOOK_SETTINGS_REUSE_MS = 10_000;

/** How long a finished run is remembered, so the changes its last commands cause are its. */
const RUN_MEMORY_MS = 15_000;

/** Who a block's commands are sent on behalf of, and what it may still take. */
type PortsScope = {
  /** The cause the commands carry: the run, or the person testing a block. */
  readonly context: ChangeContext;
  readonly traceId: string;

  /** The automations that led here, oldest first. */
  readonly chain: readonly string[];

  /** The automation the blocks belong to, which a run it starts adds to its chain. */
  readonly automationId: string | null;

  /** What another automation started from here records as having woken it. */
  readonly startedBy: AutomationRunTrigger;

  /** How long a scene applied from here may still take. */
  readonly remainingMs: () => number;

  /** Works out a command's params just before it is sent: an alias's action fills in its formulas. */
  readonly resolveParams?: ((capability: string, params: JsonObject) => JsonObject) | undefined;
};

/** One run of an alias's action: its steps, on behalf of the alias. */
export type ActionsRunRequest = {
  /** What its conditions came to, already checked: when they do not hold the steps do not run. */
  readonly conditions: ConditionOutcome;
  readonly steps: readonly AutomationAction[];

  /** The cause the commands carry: the alias. */
  readonly context: ChangeContext;

  /** What another automation started from here records as having woken it. */
  readonly startedBy: AutomationRunTrigger;

  /** Ends the run: a newer one replacing it, the alias going. */
  readonly signal: AbortSignal;

  /** How long it may take. */
  readonly maxMs: number;

  /** Works out a command's params just before it is sent. */
  readonly resolveParams?: ((capability: string, params: JsonObject) => JsonObject) | undefined;
};

/** How a run of an alias's action went. */
export type ActionsRunOutcome = {
  readonly result: AutomationRunResult;
  readonly error: string | null;
  readonly steps: TraceStep[];
  readonly startedAt: Date;
  readonly finishedAt: Date;
};

/** Where a tested block sits: its steps' paths are given relative to it. */
const TEST_PATH = 'test';

/**
 * A step's path relative to the tested block: `0`, `0.then.1`.
 *
 * @param path - The path under {@link TEST_PATH}.
 * @returns The same without the prefix.
 */
function testPath(path: string): string {
  return path.startsWith(`${TEST_PATH}.`) ? path.slice(TEST_PATH.length + 1) : path;
}

/**
 * A block with its own switch set to on: a block turned off is tested all the same, since that is
 * often why somebody tests it. What it holds keeps its own switches.
 *
 * @param block - The block.
 * @returns The same, on.
 */
function turnedOn<TBlock extends { readonly isEnabled?: boolean | undefined }>(
  block: TBlock,
): TBlock {
  return Object.fromEntries(Object.entries(block).filter(([key]) => key !== 'isEnabled')) as TBlock;
}

/** How a tested action went, by how a run would have ended. */
const TEST_RESULTS: Readonly<Record<AutomationRunResult, AutomationTestResult>> = {
  success: 'ok',
  condition_not_met: 'ok',
  failed: 'failed',
  timeout: 'timeout',
  cancelled: 'cancelled',
};

/** One run that is going. */
type RunHandle = {
  readonly runId: string;
  readonly controller: AbortController;
  done: Promise<void>;
};

/** A run waiting its turn, for a queued automation. */
type PendingRun = {
  readonly runId: string;
  readonly trigger: AutomationRunTrigger;
  readonly chain: readonly string[];
};

/** Everything the engine keeps for one automation. */
type Slot = {
  record: AutomationRecord;
  readonly running: Set<RunHandle>;
  readonly queue: PendingRun[];
  readonly holds: Map<string, NodeJS.Timeout>;
  readonly times: Map<string, NodeJS.Timeout>;

  /** The house day each quiet trigger last fired on, by path: once a day, however it moves. */
  readonly quietDays: Map<string, string>;
  problems: string[];
};

/** A run listening for changes: a wait for a condition or a trigger. */
type Waiter = (result: IngestResult) => void;

/** What a run that ended or was refused says about itself. */
type RunEnding = {
  readonly result: AutomationRunResult;
  readonly error: string | null;
};

/**
 * Whether two automations would run the same: their documents, their modes and their limits.
 *
 * @param left - One.
 * @param right - The other.
 * @returns True when an edit between them changed nothing a run depends on.
 */
function runsTheSame(left: AutomationRecord, right: AutomationRecord): boolean {
  return (
    left.mode === right.mode &&
    left.maxRuntimeMs === right.maxRuntimeMs &&
    JSON.stringify(left.definition) === JSON.stringify(right.definition)
  );
}

/**
 * A short sentence for something thrown.
 *
 * @param error - What was thrown.
 * @returns Its message, bounded.
 */
function messageOf(error: unknown): string {
  const message =
    isNebulaError(error) || error instanceof Error ? error.message : 'Something went wrong';

  return message.slice(0, 500);
}

/**
 * What a trigger that fired saw, for the trace.
 *
 * @param trigger - The trigger.
 * @returns A line.
 */
function triggerDetail(trigger: AutomationRunTrigger): string {
  switch (trigger.kind) {
    case 'entity':
    case 'state':
    case 'numeric_state': {
      if (trigger.value !== undefined) {
        return `reads ${String(trigger.value)}`;
      }

      return trigger.to === undefined
        ? 'crossed'
        : `${trigger.from ?? 'something'} → ${trigger.to}`;
    }
    case 'time': {
      return 'its time came';
    }
    case 'sun': {
      return trigger.value === undefined
        ? `the sun: ${(trigger.event ?? 'its moment').replaceAll('_', ' ')}`
        : `the sun is at ${trigger.value.toFixed(1)}°`;
    }
    case 'quiet': {
      return 'the quietest time came';
    }
    case 'calendar': {
      return `the calendar: ${trigger.eventTitle ?? 'an event'}`;
    }
    case 'event': {
      return `the event ${trigger.event ?? 'came'}`;
    }
    case 'manual': {
      return trigger.userId === undefined ? 'run by hand' : 'run from its Run button';
    }
    case 'automation': {
      return 'started by another automation';
    }
    case 'alias': {
      return 'started by an action of an alias';
    }
    case 'webhook': {
      return 'its webhook was called';
    }
  }
}

/** The automation engine. */
export class AutomationEngine {
  readonly #options: AutomationEngineOptions;
  readonly #now: () => Date;
  readonly #slots = new Map<string, Slot>();
  readonly #byEntity = new Map<string, Set<string>>();

  /** The automations waiting for a device event from any entity: they hear every event entity. */
  readonly #byAnyEvent = new Set<string>();

  /** The automations whose time triggers read their time from each entity: re-armed when it changes. */
  readonly #byTimeEntity = new Map<string, Set<string>>();
  readonly #byKey = new Map<string, string>();
  readonly #runs = new Map<string, { automationId: string; chain: readonly string[] }>();
  readonly #waiters = new Set<Waiter>();
  readonly #tests = new Map<string, AbortController>();
  readonly #guard = new LoopGuard();
  readonly #refusedAt = new Map<string, number>();
  readonly #webhookCalls = new CallCounter();
  #house: House = { timeZone: 'UTC', position: null };
  #webhookSettings: { readonly settings: WebhookSettings; readonly until: number } | undefined;

  /**
   * The live state of an entity.
   *
   * @param entityId - The entity.
   * @returns Its state, or undefined when it never reported.
   */
  readonly #stateOf = (entityId: string): EntityState | undefined =>
    this.#options.registry.get(entityId as EntityId);
  /**
   * Resolves a target's current member entity ids from the house index.
   *
   * @param target - Target to resolve.
   * @returns Matching entity ids.
   */
  readonly #membersOf = (target: Target): readonly string[] =>
    this.#options.house.membersOf(target);
  #unsubscribeHouse: (() => void) | undefined;
  #isLive = false;
  #isStopped = false;

  /**
   * Builds the engine without loading anything.
   *
   * @param options - The database, the bus, the registry, the dispatcher and the scene engine.
   */
  public constructor(options: AutomationEngineOptions) {
    this.#options = options;
    this.#now = options.now ?? ((): Date => new Date());
    this.#unsubscribeHouse = options.house.onChange(() => {
      this.#reindex();
    });
  }

  /**
   * Loads the house and every enabled automation, and arms the time triggers.
   *
   * @returns How many automations were loaded.
   */
  public async load(): Promise<number> {
    this.#house = await loadHouse(this.#options.db, this.#options.logger);

    for (const record of await loadAutomations(this.#options.db, this.#options.logger)) {
      this.#install(record);
    }

    return this.#slots.size;
  }

  /**
   * Starts letting changes wake automations: the adapters have resynchronised.
   */
  public goLive(): void {
    if (!this.#isLive) {
      this.#isLive = true;
      this.#options.logger.info({ automations: this.#slots.size }, 'Automations are listening');
    }
  }

  /**
   * The house as the engine keeps it: its zone and where it stands.
   *
   * @returns The house.
   */
  public get house(): House {
    return this.#house;
  }

  /**
   * The automations loaded, for tests.
   *
   * @returns Their ids.
   */
  public get loaded(): string[] {
    return [...this.#slots.keys()];
  }

  /**
   * Takes in an automation the API has just written or changed.
   *
   * An edit to what it does, how it runs or for how long cancels its running runs; one to its
   * name or description leaves them alone. A disabled automation is let go.
   *
   * @param automationId - Which.
   * @returns Whether it is loaded, and what it cannot do.
   */
  public async sync(automationId: string): Promise<SyncAutomationReply> {
    const record = await loadAutomation(this.#options.db, automationId, this.#options.logger);

    if (record?.isEnabled !== true) {
      this.#uninstall(automationId);

      return { isLoaded: false, problems: [] };
    }

    const slot = this.#slots.get(automationId);

    if (slot !== undefined && runsTheSame(slot.record, record)) {
      this.#byKey.delete(slot.record.key);
      slot.record = record;
      this.#byKey.set(record.key, record.id);

      return { isLoaded: true, problems: slot.problems };
    }

    this.#uninstall(automationId);

    const installed = this.#install(record);

    return { isLoaded: true, problems: installed.problems };
  }

  /**
   * Forgets an automation, cancelling its runs.
   *
   * @param automationId - Which.
   * @returns What was forgotten.
   */
  public remove(automationId: string): RemoveAutomationReply {
    this.#uninstall(automationId);
    this.#guard.forget(automationId);

    return { automationId };
  }

  /**
   * Reads the house again and re-arms every time trigger by it.
   *
   * @returns The zone and whether a position is known.
   */
  public async syncHouse(): Promise<SyncHouseReply> {
    this.#house = await loadHouse(this.#options.db, this.#options.logger);

    for (const slot of this.#slots.values()) {
      this.#armTimes(slot);
    }

    return { timeZone: this.#house.timeZone, hasPosition: this.#house.position !== null };
  }

  /**
   * Re-arms every calendar trigger: the calendars' events, or the house's day, changed.
   */
  public rearmCalendars(): void {
    if (this.#isStopped) {
      return;
    }

    for (const slot of this.#slots.values()) {
      if (
        triggerLeaves(slot.record.definition.triggers).some(({ leaf }) => leaf.type === 'calendar')
      ) {
        this.#armTimes(slot);
      }
    }
  }

  /**
   * Hands the engine a change. Never blocks and never throws: the change is looked at once the
   * ingest pipeline has moved on.
   *
   * @param result - What changed.
   */
  public onStateChanged(result: IngestResult): void {
    if (this.#isStopped) {
      return;
    }

    queueMicrotask(() => {
      try {
        this.#handleChange(result);
      } catch (error: unknown) {
        this.#options.logger.error(
          { err: error, entityId: result.entityId },
          'Automation engine failed on a change',
        );
      }
    });
  }

  /**
   * Runs an automation now, through its mode and its checks, as its Run button does.
   *
   * @param automationId - Which.
   * @param userId - Who pressed Run.
   * @returns What became of it.
   */
  public trigger(automationId: string, userId?: string): TriggerAutomationReply {
    const slot = this.#slots.get(automationId);

    if (slot === undefined) {
      return { runId: null, outcome: 'ignored', reason: 'It is turned off, or not loaded' };
    }

    return this.#wake(slot, { kind: 'manual', ...(userId === undefined ? {} : { userId }) }, []);
  }

  /**
   * Takes a call to a webhook address: decides its answer, wakes what it starts, and records it.
   *
   * @param call - The call, as the API received it.
   * @returns The status to answer, what became of it and the run it started.
   */
  public async webhookCall(call: WebhookCallRequest): Promise<WebhookCallReply> {
    const receivedAt = this.#now();

    // A burst of calls is a burst of reads otherwise; a change in Settings waits ten seconds.
    if (this.#webhookSettings === undefined || this.#webhookSettings.until <= Date.now()) {
      this.#webhookSettings = {
        settings: await loadWebhookSettings(this.#options.db),
        until: Date.now() + WEBHOOK_SETTINGS_REUSE_MS,
      };
    }

    const { settings } = this.#webhookSettings;
    const targets = webhookTargets(
      [...this.#slots.values()].map((slot) => ({
        id: slot.record.id,
        triggers: slot.record.definition.triggers,
      })),
      call.hookId,
    );
    const decision = decideWebhook(targets, call, settings.allowInternet, () =>
      this.#webhookCalls.admit(call.hookId, receivedAt.getTime(), settings.ratePerMinute),
    );
    let reply: WebhookCallReply;
    let automationId: string | null;

    if (decision.status === 200) {
      // Every automation with the id wakes; the first one's run is what the caller is told of.
      const [first, ...others] = decision.targets.flatMap((target) => {
        const slot = this.#slots.get(target.automationId);

        return slot === undefined ? [] : [{ target, slot }];
      });

      automationId = first?.target.automationId ?? null;
      reply =
        first === undefined
          ? { status: 404, outcome: 'not_found', runId: null }
          : {
              status: 200,
              ...this.#wake(first.slot, { kind: 'webhook', path: first.target.path }, []),
            };

      for (const { target, slot } of others) {
        this.#wake(slot, { kind: 'webhook', path: target.path }, []);
      }
    } else {
      automationId = decision.automationId;
      reply = { status: decision.status, outcome: decision.outcome, runId: null };
    }

    const network = call.isLocal ? null : (this.#options.geo?.network(call.ip) ?? null);

    insertWebhookCall(this.#options.db, {
      time: receivedAt,
      hookId: call.hookId,
      automationId,
      method: call.method,
      path: call.path,
      remoteIp: call.ip,
      isLocal: call.isLocal,
      country: call.isLocal ? null : (this.#options.geo?.country(call.ip) ?? null),
      asn: network?.asn ?? null,
      userAgent: call.userAgent,
      headers: call.headers,
      status: reply.status,
      durationMs: Math.max(0, this.#now().getTime() - receivedAt.getTime()),
      outcome: reply.outcome,
      runId: reply.runId,
    }).catch((error: unknown) => {
      // Not the id: it is the webhook's password, and logs are read more widely than the table.
      this.#options.logger.error({ err: error, automationId }, 'Could not record a webhook call');
    });

    return { status: reply.status, outcome: reply.outcome, runId: reply.runId };
  }

  /**
   * Tries one block of an automation being edited, without running the automation.
   *
   * An action runs now, on its own - its commands really go out, with the person who asked as
   * their cause - for at most {@link AUTOMATION_TEST_MAX_MS}, and {@link cancelTest} stops it. A
   * condition is checked now. A trigger says whether what it waits for holds now, or when it
   * next fires. Nothing is written to the runs, and the loop guard is not consulted: a test is
   * somebody watching the editor, not the house acting on its own.
   *
   * @param request - The block, who asked, and the test's id.
   * @returns What the test found.
   * @throws {ConflictError} When as many tests as may go at once are going.
   */
  public async test(request: TestAutomationBlockRequest): Promise<AutomationTestReply> {
    const { target } = request;

    if (target.kind === 'trigger') {
      return this.#testTrigger(target.trigger);
    }

    if (target.kind === 'condition') {
      const outcome = evaluateConditions(
        [turnedOn(target.condition)],
        TEST_PATH,
        this.#conditionContext(),
      );
      const at = this.#now();

      return {
        kind: 'condition',
        value: outcome.value,
        steps: outcome.steps.map((step) => ({
          ...step,
          path: testPath(step.path),
          kind: 'condition',
          at,
          durationMs: 0,
        })),
      };
    }

    if (target.kind === 'alias_step') {
      const { value, previous } = target.given;
      const given = { value: value as PartValue, previous: previous as PartValue };

      return this.#testAction(request.testId, request.userId, turnedOn(target.step), {
        /**
         * Fills in the formulas of a command with the values the test was given.
         *
         * @param capability - The capability commanded.
         * @param params - The command body.
         * @returns It, plain.
         */
        resolveParams: (capability, params) =>
          resolveFormulas(capability, params, given, (name) =>
            bindReading(this.#options.registry, name),
          ),
      });
    }

    return this.#testAction(request.testId, request.userId, turnedOn(target.action));
  }

  /**
   * Stops a test still going.
   *
   * @param testId - Which.
   * @returns Whether there was one to stop.
   */
  public cancelTest(testId: string): boolean {
    const test = this.#tests.get(testId);

    test?.abort('cancelled');

    return test !== undefined;
  }

  /**
   * Cancels every run, disarms every timer and waits for the cancelled runs to be written.
   *
   * @returns A promise that settles once every run has ended.
   */
  public async stop(): Promise<void> {
    this.#isStopped = true;
    this.#unsubscribeHouse?.();
    this.#unsubscribeHouse = undefined;

    for (const test of this.#tests.values()) {
      test.abort('cancelled');
    }

    const done: Promise<void>[] = [];

    for (const slot of this.#slots.values()) {
      slot.queue.length = 0;
      this.#disarm(slot);

      for (const run of slot.running) {
        run.controller.abort('cancelled');
        done.push(run.done);
      }
    }

    await Promise.allSettled(done);
  }

  // --- testing ---------------------------------------------------------------------------

  /**
   * Checks the conditions of an alias's action now.
   *
   * @param nodes - The conditions, all of which must hold.
   * @returns Whether they do, and every check's step, by its path from `if`.
   */
  public checkConditions(nodes: readonly ConditionNode[]): ConditionOutcome {
    return evaluateConditions(nodes, 'if', this.#conditionContext());
  }

  /**
   * Runs the steps of an alias's action, as a run no automation owns.
   *
   * Its commands carry the alias as their cause; it ends when its steps do, when the caller's signal
   * aborts it (a newer run of the same action), or when its time is up. Recording it is the
   * caller's: an alias keeps its own runs.
   *
   * @param request - The steps and on whose behalf.
   * @returns How it went, step by step.
   */
  public async runActions(request: ActionsRunRequest): Promise<ActionsRunOutcome> {
    const controller = new AbortController();
    const startedAt = this.#now();
    const trace = new TraceRecorder();
    /**
     * Passes the caller's abort on to the run.
     */
    const cancel = (): void => {
      controller.abort('cancelled');
    };
    const timeout = setTimeout(() => {
      controller.abort('timeout');
    }, request.maxMs);
    const ports = this.#ports({
      context: request.context,
      traceId: this.#options.newTraceId(),
      chain: [],
      automationId: null,
      startedBy: request.startedBy,
      /**
       * What is left of the run's time.
       *
       * @returns Milliseconds.
       */
      remainingMs: () => request.maxMs - (this.#now().getTime() - startedAt.getTime()),
      resolveParams: request.resolveParams,
    });
    let ending: RunEnding = { result: 'success', error: null };

    if (request.signal.aborted) {
      cancel();
    } else {
      request.signal.addEventListener('abort', cancel, { once: true });
    }

    for (const step of request.conditions.steps) {
      trace.add({ ...step, kind: 'condition', at: startedAt, durationMs: 0 });
    }

    try {
      if (request.conditions.value) {
        await new Executor(ports, trace).run(request.steps, 'then', controller.signal);
      } else {
        ending = { result: 'condition_not_met', error: null };
      }
    } catch (error: unknown) {
      ending = this.#endingOf(error);
    } finally {
      clearTimeout(timeout);
      request.signal.removeEventListener('abort', cancel);
    }

    const finishedAt = this.#now();

    return { ...ending, steps: trace.steps(finishedAt), startedAt, finishedAt };
  }

  /**
   * Runs one action on its own, now.
   *
   * @param testId - The test's id, for stopping it.
   * @param userId - Who asked: the cause its commands carry.
   * @param action - The action.
   * @param extra - For an alias's step: what works out its formulas.
   * @returns How it went, step by step.
   */
  async #testAction(
    testId: string,
    userId: string,
    action: AutomationAction,
    extra: Pick<ActionsRunRequest, 'resolveParams'> = {},
  ): Promise<AutomationTestReply> {
    if (this.#tests.has(testId)) {
      throw new ConflictError('A test with this id is already going');
    }

    if (this.#tests.size >= AUTOMATION_TEST_MAX_CONCURRENT) {
      throw new ConflictError(
        `${String(AUTOMATION_TEST_MAX_CONCURRENT)} tests are going already; try again when one ends`,
      );
    }

    const controller = new AbortController();
    const startedAt = this.#now();
    const trace = new TraceRecorder();
    const timeout = setTimeout(() => {
      controller.abort('timeout');
    }, AUTOMATION_TEST_MAX_MS);
    const ports = this.#ports({
      context: { type: 'user', id: userId },
      traceId: this.#options.newTraceId(),
      chain: [],
      automationId: null,
      startedBy: { kind: 'manual', userId },
      /**
       * What is left of the test's time.
       *
       * @returns Milliseconds.
       */
      remainingMs: () => AUTOMATION_TEST_MAX_MS - (this.#now().getTime() - startedAt.getTime()),
      resolveParams: extra.resolveParams,
    });
    let ending: RunEnding = { result: 'success', error: null };

    this.#tests.set(testId, controller);

    try {
      // A test runs the block now: it never waits.
      await new Executor(ports, trace, DEFAULT_EXECUTOR_LIMITS, { skipWaits: true }).run(
        [action],
        TEST_PATH,
        controller.signal,
      );
    } catch (error: unknown) {
      ending = this.#endingOf(error);
    } finally {
      clearTimeout(timeout);
      this.#tests.delete(testId);
    }

    const finishedAt = this.#now();
    const steps = trace.steps(finishedAt).map((step) => ({ ...step, path: testPath(step.path) }));
    const result = TEST_RESULTS[ending.result];

    return {
      kind: 'action',
      result:
        result === 'ok' && steps.some((step) => step.result === 'partial') ? 'partial' : result,
      durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
      ...(ending.error === null ? {} : { error: ending.error }),
      steps,
    };
  }

  /**
   * Asks a trigger whether what it waits for holds now, or when it next fires.
   *
   * @param trigger - The trigger.
   * @returns What it says.
   */
  #testTrigger(trigger: AutomationTrigger): AutomationTestReply {
    const nothing = { kind: 'trigger', matches: null, nextAt: null } as const;

    switch (trigger.type) {
      case 'manual': {
        return {
          ...nothing,
          detail: 'Fires from Run, from the API or from another automation',
          problem: 'A manual trigger has nothing to test',
        };
      }
      case 'event': {
        if (trigger.target === undefined) {
          const said = eventTriggerDetail(trigger, undefined);

          return 'problem' in said ? { ...nothing, detail: '', ...said } : { ...nothing, ...said };
        }

        const members = this.#membersOf(trigger.target);

        if (members.length === 0) {
          return {
            ...nothing,
            detail:
              trigger.target.kind === 'entity'
                ? 'The entity has not reported yet'
                : 'No entity matches this target',
          };
        }

        if (members.length === 1) {
          const entityId = members[0];
          const said = eventTriggerDetail(
            trigger,
            entityId === undefined ? undefined : this.#stateOf(entityId),
          );

          return 'problem' in said ? { ...nothing, detail: '', ...said } : { ...nothing, ...said };
        }

        let newest:
          | { readonly entityId: string; readonly state: EntityState; readonly time: number }
          | undefined;

        for (const entityId of members) {
          const state = this.#stateOf(entityId);
          const at = state?.state.event?.at;

          if (state === undefined || at === null || at === undefined) {
            continue;
          }

          const parsed = Date.parse(at);
          const time = Number.isNaN(parsed) ? 0 : parsed;
          const previousAt = newest?.state.state.event?.at ?? '';

          if (
            newest === undefined ||
            time > newest.time ||
            (time === newest.time && at > previousAt)
          ) {
            newest = { entityId, state, time };
          }
        }

        if (newest === undefined) {
          return { ...nothing, detail: 'No event has come from them yet' };
        }

        const said = eventTriggerDetail(trigger, newest.state);

        return 'problem' in said
          ? { ...nothing, detail: '', problem: `${newest.entityId}: ${said.problem}`.slice(0, 300) }
          : { ...nothing, detail: `${newest.entityId}: ${said.detail}`.slice(0, 300) };
      }
      case 'webhook': {
        return {
          ...nothing,
          detail: 'Fires when its address is called',
          problem: 'A webhook has nothing to test: call its address',
        };
      }
      case 'time':
      case 'sun':
      case 'quiet': {
        if (trigger.type === 'sun' && trigger.event === 'elevation_changed') {
          return this.#house.position === null
            ? { ...nothing, detail: '', problem: 'The house has no position, so the sun has none' }
            : { ...nothing, detail: 'Fires each time the sun entity reports, about once a minute' };
        }

        const next = nextFire(trigger, this.#house, this.#now(), this.#stateOf);

        return 'problem' in next
          ? { ...nothing, detail: '', problem: next.problem.slice(0, 300) }
          : { ...nothing, nextAt: next.at, detail: 'Fires next at this moment' };
      }
      case 'calendar': {
        const next = this.#nextCalendar(trigger, this.#now());

        if (next === null) {
          return { ...nothing, detail: 'Nothing in the calendar comes in the next 400 days' };
        }

        return 'problem' in next
          ? { ...nothing, detail: '', problem: next.problem }
          : {
              ...nothing,
              nextAt: next.at,
              detail:
                `Fires next for ${next.fires.map((fire) => fire.eventTitle).join(', ')}`.slice(
                  0,
                  300,
                ),
            };
      }
      case 'entity': {
        const members = this.#membersOf(trigger.target);
        const context = this.#triggerContext();
        const matches = triggerHoldsNow(trigger, context);

        if (members.length === 0) {
          return {
            ...nothing,
            matches,
            detail:
              trigger.target.kind === 'entity'
                ? 'The entity has not reported yet'
                : 'No entity matches this target',
          };
        }

        if (members.length === 1) {
          const entityId = members[0];
          const state = entityId === undefined ? undefined : this.#stateOf(entityId);

          if (state === undefined) {
            return { ...nothing, matches, detail: 'The entity has not reported yet' };
          }

          const reading = numericReadingOf(state.state);
          const detail =
            trigger.change.kind === 'numeric'
              ? reading === undefined
                ? 'The entity has no reading'
                : `It reads ${String(reading)}`
              : `It is ${stateTokenOf(state.state, state.isAvailable) ?? 'in no state the trigger knows'}`;

          return { ...nothing, matches, detail: detail.slice(0, 300) };
        }

        if (matches === null) {
          return { ...nothing, matches, detail: 'Fires on any change of its members' };
        }

        const holding = members.filter((entityId) =>
          triggerHoldsNow(
            { ...trigger, target: { kind: 'entity', entityId: entityId as EntityId } },
            context,
          ),
        );
        const detail =
          holding.length > 0
            ? `Holding: ${holding.join(', ')}`
            : `None of ${String(members.length)} entities match`;

        return { ...nothing, matches, detail: detail.slice(0, 300) };
      }
    }
  }

  // --- installing ------------------------------------------------------------------------

  /**
   * Holds an automation and arms its triggers.
   *
   * @param record - The automation.
   * @returns Its slot.
   */
  #install(record: AutomationRecord): Slot {
    const slot: Slot = {
      record,
      running: new Set(),
      queue: [],
      holds: new Map(),
      times: new Map(),
      quietDays: new Map(),
      problems: [],
    };

    this.#slots.set(record.id, slot);
    this.#byKey.set(record.key, record.id);

    for (const entityId of entitiesOfTriggers(record.definition.triggers, this.#membersOf)) {
      let watching = this.#byEntity.get(entityId);

      if (watching === undefined) {
        watching = new Set();
        this.#byEntity.set(entityId, watching);
      }

      watching.add(record.id);
    }

    if (watchesAnyEvent(record.definition.triggers)) {
      this.#byAnyEvent.add(record.id);
    }

    for (const entityId of timeEntitiesOfTriggers(record.definition.triggers)) {
      let timed = this.#byTimeEntity.get(entityId);

      if (timed === undefined) {
        timed = new Set();
        this.#byTimeEntity.set(entityId, timed);
      }

      timed.add(record.id);
    }

    this.#armTimes(slot);

    return slot;
  }

  /**
   * Lets an automation go: cancels its runs, disarms its timers, drops it from the indexes.
   *
   * @param automationId - Which.
   */
  #uninstall(automationId: string): void {
    const slot = this.#slots.get(automationId);

    if (slot === undefined) {
      return;
    }

    slot.queue.length = 0;
    this.#disarm(slot);

    for (const run of slot.running) {
      run.controller.abort('cancelled');
    }

    for (const index of [this.#byEntity, this.#byTimeEntity]) {
      for (const [entityId, watching] of index) {
        watching.delete(automationId);

        if (watching.size === 0) {
          index.delete(entityId);
        }
      }
    }

    this.#byAnyEvent.delete(automationId);

    this.#byKey.delete(slot.record.key);
    this.#slots.delete(automationId);
    this.#refusedAt.delete(automationId);
  }

  /**
   * Rebuilds `#byEntity` from the current house snapshot and clears holds whose entity left its
   * trigger's group.
   */
  #reindex(): void {
    if (this.#isStopped) {
      return;
    }

    this.#byEntity.clear();

    for (const slot of this.#slots.values()) {
      for (const entityId of entitiesOfTriggers(slot.record.definition.triggers, this.#membersOf)) {
        let watching = this.#byEntity.get(entityId);

        if (watching === undefined) {
          watching = new Set();
          this.#byEntity.set(entityId, watching);
        }

        watching.add(slot.record.id);
      }

      const leavesByPath = new Map(
        triggerLeaves(slot.record.definition.triggers).map((ref) => [ref.path, ref.leaf]),
      );

      for (const [key, timer] of slot.holds) {
        const separator = key.indexOf('|');
        const path = separator === -1 ? key : key.slice(0, separator);
        const entityId = separator === -1 ? '' : key.slice(separator + 1);
        const leaf = leavesByPath.get(path);

        if (leaf?.type !== 'entity' || !this.#membersOf(leaf.target).includes(entityId)) {
          clearTimeout(timer);
          slot.holds.delete(key);
        }
      }
    }
  }

  /**
   * Clears every timer an automation holds.
   *
   * @param slot - The automation.
   */
  #disarm(slot: Slot): void {
    for (const timer of [...slot.holds.values(), ...slot.times.values()]) {
      clearTimeout(timer);
    }

    slot.holds.clear();
    slot.times.clear();
  }

  /**
   * Arms a timer for every time trigger of an automation, and lists what it cannot do.
   *
   * @param slot - The automation.
   */
  #armTimes(slot: Slot): void {
    for (const timer of slot.times.values()) {
      clearTimeout(timer);
    }

    slot.times.clear();
    slot.problems = [];

    const leaves = triggerLeaves(slot.record.definition.triggers);

    if (leaves.length === 0) {
      slot.problems.push('Every trigger is turned off: only Run starts it');
    }

    for (const { path, leaf } of leaves) {
      if (
        leaf.type === 'time' ||
        leaf.type === 'quiet' ||
        (leaf.type === 'sun' && leaf.event !== 'elevation_changed')
      ) {
        this.#armTime(slot, path, leaf, this.#now());
      } else if (leaf.type === 'calendar') {
        this.#armCalendar(slot, path, leaf, this.#now());
      } else if (leaf.type === 'sun' && this.#house.position === null) {
        slot.problems.push('The house has no position, so the sun has no height here');
      }
    }

    if (slot.problems.length > 0) {
      this.#options.logger.warn(
        { automation: slot.record.key, problems: slot.problems },
        'An automation has triggers that cannot fire',
      );
    }
  }

  /**
   * Arms one time trigger for its next moment after an instant.
   *
   * @param slot - The automation.
   * @param path - The trigger's path.
   * @param leaf - The trigger.
   * @param after - The instant to look past.
   */
  #armTime(slot: Slot, path: string, leaf: ScheduledTrigger, after: Date): void {
    const next = nextFire(leaf, this.#house, after, this.#stateOf);

    if ('problem' in next) {
      slot.problems.push(next.problem);

      return;
    }

    this.#armUntil(slot, path, next.at, () => {
      if (leaf.type === 'quiet') {
        // The quietest time is learned again after midnight and may move later the same day.
        const { year, month, day } = zonedParts(this.#now(), this.#house.timeZone);
        const today = `${String(year)}-${String(month)}-${String(day)}`;

        if (slot.quietDays.get(path) !== today) {
          slot.quietDays.set(path, today);
          this.#react(slot, { kind: 'time', path }, []);
        }
      } else {
        this.#react(slot, { kind: 'time', path }, []);
      }

      // From now, not from the moment: after a suspend, missed slots fire once, not each.
      this.#armTime(slot, path, leaf, new Date(Math.max(next.at.getTime(), this.#now().getTime())));
    });
  }

  /**
   * Arms one calendar trigger for the next edge of an event after an instant. A calendar with
   * nothing coming arms nothing: its next write reads the calendars again, and that re-arms.
   *
   * @param slot - The automation.
   * @param path - The trigger's path.
   * @param leaf - The trigger.
   * @param after - The instant to look past.
   */
  #armCalendar(slot: Slot, path: string, leaf: CalendarTrigger, after: Date): void {
    const next = this.#nextCalendar(leaf, after);

    if (next === null) {
      return;
    }

    if ('problem' in next) {
      slot.problems.push(next.problem);

      return;
    }

    this.#armUntil(slot, path, next.at, () => {
      // Two events at the same moment (two bins on the same morning) are two wakes.
      for (const fire of next.fires) {
        this.#react(slot, { kind: 'time', path, calendar: fire }, []);
      }

      this.#armCalendar(
        slot,
        path,
        leaf,
        new Date(Math.max(next.at.getTime(), this.#now().getTime())),
      );
    });
  }

  /**
   * When a calendar trigger next fires, from the calendar monitor.
   *
   * @param leaf - The trigger.
   * @param after - The instant to look past.
   * @returns The moment and its events, why there is none, or null when nothing is coming.
   */
  #nextCalendar(leaf: CalendarTrigger, after: Date): ReturnType<CalendarMonitor['nextBoundary']> {
    return (
      this.#options.calendar?.nextBoundary(leaf, after) ?? {
        problem: 'The calendars are not read here',
      }
    );
  }

  /**
   * Sets the timer for a moment, at most an hour ahead, then again until it comes.
   *
   * @param slot - The automation.
   * @param path - The trigger's path.
   * @param at - The moment.
   * @param fire - What to do when it comes.
   */
  #armUntil(slot: Slot, path: string, at: Date, fire: () => void): void {
    const delay = Math.max(0, at.getTime() - this.#now().getTime());

    slot.times.set(
      path,
      setTimeout(
        () => {
          slot.times.delete(path);

          if (this.#slots.get(slot.record.id) !== slot) {
            return;
          }

          if (this.#now().getTime() < at.getTime()) {
            this.#armUntil(slot, path, at, fire);

            return;
          }

          fire();
        },
        Math.min(delay, MAX_TIMER_MS),
      ),
    );
  }

  // --- reacting --------------------------------------------------------------------------

  /**
   * Looks at one change: the waits listening for it, and the automations it may wake.
   *
   * @param result - What changed.
   */
  #handleChange(result: IngestResult): void {
    // One that throws must not cost the others this change.
    for (const waiter of [...this.#waiters]) {
      try {
        waiter(result);
      } catch (error: unknown) {
        this.#options.logger.error(
          { err: error, entityId: result.entityId },
          'A wait failed on a change',
        );
      }
    }

    if (!this.#isLive) {
      return;
    }

    for (const automationId of this.#byTimeEntity.get(result.entityId) ?? []) {
      const slot = this.#slots.get(automationId);

      if (slot !== undefined) {
        this.#armTimes(slot);
      }
    }

    const byEntity = this.#byEntity.get(result.entityId);
    // An event entity is heard as well by the automations waiting for an event from any entity.
    const watching =
      result.current.state.event === undefined || this.#byAnyEvent.size === 0
        ? byEntity
        : new Set([...(byEntity ?? []), ...this.#byAnyEvent]);

    if (watching === undefined || watching.size === 0) {
      return;
    }

    const event: TriggerEvent = {
      kind: 'state',
      entityId: result.entityId,
      previous: result.previous,
      current: result.current,
    };
    const chain = this.#chainOf(result.current.context);

    for (const automationId of watching) {
      const slot = this.#slots.get(automationId);

      try {
        if (slot !== undefined) {
          this.#react(slot, event, chain);
        }
      } catch (error: unknown) {
        this.#options.logger.error(
          { err: error, automation: slot?.record.key, entityId: result.entityId },
          'An automation failed on a change',
        );
      }
    }
  }

  /**
   * The chain of automations a change came out of, from the run that caused it.
   *
   * @param context - The change's cause.
   * @returns The automations, oldest first; empty when no automation caused it.
   */
  #chainOf(context: ChangeContext | undefined): string[] {
    if (context?.type !== 'automation' || context.id === undefined) {
      return [];
    }

    const run = this.#runs.get(context.id);

    return run === undefined ? [] : [...run.chain, run.automationId];
  }

  /**
   * Hands an event to an automation's trigger tree and acts on what it says.
   *
   * @param slot - The automation.
   * @param event - What happened.
   * @param chain - The automations that led to it.
   */
  #react(slot: Slot, event: TriggerEvent, chain: readonly string[]): void {
    const reaction = reactTriggers(slot.record.definition.triggers, event, this.#triggerContext());

    for (const key of reaction.cancels) {
      const timer = slot.holds.get(key);

      if (timer !== undefined) {
        clearTimeout(timer);
        slot.holds.delete(key);
      }
    }

    for (const hold of reaction.holds) {
      const key = holdKeyOf(hold.path, hold.entityId);
      const existing = slot.holds.get(key);

      if (existing !== undefined) {
        clearTimeout(existing);
      }

      slot.holds.set(
        key,
        setTimeout(() => {
          slot.holds.delete(key);

          if (this.#slots.get(slot.record.id) === slot) {
            this.#react(
              slot,
              {
                kind: 'hold',
                path: hold.path,
                entityId: hold.entityId,
                expectToken: hold.expectToken,
              },
              chain,
            );
          }
        }, hold.ms),
      );
    }

    if (reaction.fired !== null) {
      this.#wake(slot, reaction.fired, chain);
    }
  }

  // --- running ---------------------------------------------------------------------------

  /**
   * Wakes an automation: its mode and the loop guard decide whether a run starts.
   *
   * @param slot - The automation.
   * @param trigger - What woke it.
   * @param chain - The automations that led to it.
   * @returns What became of the wake.
   */
  #wake(
    slot: Slot,
    trigger: AutomationRunTrigger,
    chain: readonly string[],
  ): TriggerAutomationReply {
    const { record } = slot;
    const decision = decideMode(record.mode, slot.running.size, slot.queue.length);

    if (decision === 'drop') {
      this.#options.logger.debug(
        { automation: record.key },
        'Already running; the wake is dropped',
      );

      return { runId: null, outcome: 'ignored', reason: 'It is already running' };
    }

    // An automation naming an entity, area, or tag the house does not have is refused whole rather
    // than run to the step that fails: the list shows it in error until somebody picks one.
    const missing = missingWords(
      referencesOfDefinition(record.definition),
      this.#options.house.house,
      (id) => this.#options.directory.get(id as EntityId) !== undefined,
    );

    if (missing !== '') {
      const reason = `It names things that do not exist: ${missing}`;

      this.#refuse(slot, trigger, reason);

      return { runId: null, outcome: 'ignored', reason };
    }

    const guard = this.#guard.admit(record.id, chain, this.#now().getTime());

    if (!guard.ok) {
      this.#refuse(slot, trigger, guard.reason);

      return { runId: null, outcome: 'ignored', reason: guard.reason };
    }

    const runId = randomUUID();

    if (decision === 'queue') {
      slot.queue.push({ runId, trigger, chain });

      return { runId, outcome: 'queued' };
    }

    if (decision === 'restart') {
      for (const run of slot.running) {
        run.controller.abort('cancelled');
      }
    }

    this.#start(slot, runId, trigger, chain);

    return { runId, outcome: 'started' };
  }

  /**
   * Records a run the loop guard, or a missing entity, refused, once a minute at most, so the list can say why the
   * automation stopped running without a row for every refusal.
   *
   * @param slot - The automation.
   * @param trigger - What woke it.
   * @param reason - Why it was refused.
   */
  #refuse(slot: Slot, trigger: AutomationRunTrigger, reason: string): void {
    const now = this.#now();
    const last = this.#refusedAt.get(slot.record.id) ?? 0;

    this.#options.logger.warn({ automation: slot.record.key, reason }, 'A run was refused');

    if (now.getTime() - last < 60_000) {
      return;
    }

    this.#refusedAt.set(slot.record.id, now.getTime());

    const runId = randomUUID();

    this.#finish(slot.record, runId, trigger, now, [], { result: 'failed', error: reason });
  }

  /**
   * Starts a run.
   *
   * @param slot - The automation.
   * @param runId - The run's id.
   * @param trigger - What woke it.
   * @param chain - The automations that led to it.
   */
  #start(slot: Slot, runId: string, trigger: AutomationRunTrigger, chain: readonly string[]): void {
    const { record } = slot;
    const controller = new AbortController();
    const startedAt = this.#now();
    const timeout = setTimeout(() => {
      controller.abort('timeout');
    }, record.maxRuntimeMs);
    const handle: RunHandle = { runId, controller, done: Promise.resolve() };

    this.#runs.set(runId, { automationId: record.id, chain });
    slot.running.add(handle);
    this.#announce(record.id, { kind: 'started', runId, time: startedAt });

    markTriggered(this.#options.db, record.id, startedAt).catch((error: unknown) => {
      this.#options.logger.warn(
        { err: error, automation: record.key },
        'Could not record a trigger',
      );
    });

    handle.done = this.#execute(record, runId, trigger, chain, controller.signal, startedAt)
      .catch((error: unknown) => {
        this.#options.logger.error(
          { err: error, automation: record.key },
          'A run failed outside its steps',
        );
      })
      .finally(() => {
        clearTimeout(timeout);
        slot.running.delete(handle);
        setTimeout(() => {
          this.#runs.delete(runId);
        }, RUN_MEMORY_MS).unref();
        this.#drain(slot);
      });
  }

  /**
   * Starts the next queued run, when there is one and nothing is running.
   *
   * @param slot - The automation.
   */
  #drain(slot: Slot): void {
    if (this.#isStopped || slot.running.size > 0 || this.#slots.get(slot.record.id) !== slot) {
      return;
    }

    const next = slot.queue.shift();

    if (next !== undefined) {
      this.#start(slot, next.runId, next.trigger, next.chain);
    }
  }

  /**
   * One run: the checks, then the actions, then the row.
   *
   * @param record - The automation as it was when the run started.
   * @param runId - The run's id.
   * @param trigger - What woke it.
   * @param chain - The automations that led to it.
   * @param signal - Aborts the run.
   * @param startedAt - When it started.
   */
  async #execute(
    record: AutomationRecord,
    runId: string,
    trigger: AutomationRunTrigger,
    chain: readonly string[],
    signal: AbortSignal,
    startedAt: Date,
  ): Promise<void> {
    const trace = new TraceRecorder();
    const traceId = this.#options.newTraceId();

    trace.add({
      path: trigger.path ?? 'triggers',
      kind: 'trigger',
      type: trigger.kind,
      at: startedAt,
      durationMs: 0,
      result: 'ok',
      ...(trigger.entityId === undefined ? {} : { entities: [{ entityId: trigger.entityId }] }),
      detail: triggerDetail(trigger),
    });

    let ending: RunEnding = { result: 'success', error: null };

    try {
      if (record.definition.if !== undefined && record.definition.if.length > 0) {
        const outcome = evaluateConditions(record.definition.if, 'if', this.#conditionContext());
        const at = this.#now();

        for (const step of outcome.steps) {
          trace.add({ ...step, kind: 'condition', at, durationMs: 0 });
        }

        if (!outcome.value) {
          ending = { result: 'condition_not_met', error: null };
        }
      }

      if (ending.result === 'success') {
        const ports = this.#ports({
          context: { type: 'automation', id: runId },
          traceId,
          chain,
          automationId: record.id,
          startedBy: { kind: 'automation', automationId: record.id, runId },
          /**
           * What is left of the run's time.
           *
           * @returns Milliseconds.
           */
          remainingMs: () => record.maxRuntimeMs - (this.#now().getTime() - startedAt.getTime()),
        });

        await new Executor(ports, trace).run(record.definition.then, 'then', signal);
      }
    } catch (error: unknown) {
      ending = this.#endingOf(error);
    }

    this.#finish(record, runId, trigger, startedAt, trace.steps(this.#now()), ending);
  }

  /**
   * How a run ended, from what its actions threw.
   *
   * @param error - What was thrown.
   * @returns The result and the error to record.
   */
  #endingOf(error: unknown): RunEnding {
    if (error instanceof StopRun) {
      return { result: 'success', error: null };
    }

    if (error instanceof RunAborted) {
      return { result: error.reason, error: error.message };
    }

    if (error instanceof ActionFailed) {
      return { result: 'failed', error: error.message };
    }

    return { result: 'failed', error: messageOf(error) };
  }

  /**
   * Writes a run's row and says it ended.
   *
   * @param record - The automation.
   * @param runId - The run's id.
   * @param trigger - What woke it.
   * @param startedAt - When it started.
   * @param trace - Its steps.
   * @param ending - How it ended.
   */
  #finish(
    record: AutomationRecord,
    runId: string,
    trigger: AutomationRunTrigger,
    startedAt: Date,
    trace: readonly TraceStep[],
    ending: RunEnding,
  ): void {
    const finishedAt = this.#now();
    const durationMs = Math.max(0, finishedAt.getTime() - startedAt.getTime());

    this.#announce(record.id, {
      kind: 'finished',
      runId,
      time: startedAt,
      result: ending.result,
      finishedAt,
      durationMs,
      ...(ending.error === null ? {} : { error: ending.error }),
    });

    this.#options.logger.info(
      { automation: record.key, runId, result: ending.result, durationMs },
      'An automation run ended',
    );

    insertRun(this.#options.db, {
      id: runId,
      automationId: record.id,
      time: startedAt,
      trigger,
      result: ending.result,
      finishedAt,
      durationMs,
      trace,
      error: ending.error,
    }).catch((error: unknown) => {
      this.#options.logger.error(
        { err: error, automation: record.key, runId },
        'Could not record a run',
      );
    });
  }

  /**
   * Publishes what happened to a run.
   *
   * @param automationId - The automation.
   * @param event - What happened.
   */
  #announce(automationId: string, event: AutomationEvent): void {
    this.#options.client.publish(busSubjects.automationEvent(automationId), event);
  }

  // --- what a run reaches ----------------------------------------------------------------

  /**
   * What triggers see of the house now.
   *
   * @returns The context.
   */
  #triggerContext(): TriggerContext {
    return {
      stateOf: this.#stateOf,
      membersOf: this.#membersOf,
      now: this.#now(),
    };
  }

  /**
   * What checks see of the house now.
   *
   * @returns The context.
   */
  #conditionContext(): ConditionContext {
    return {
      stateOf: this.#stateOf,
      membersOf: this.#membersOf,
      now: this.#now(),
      timeZone: this.#house.timeZone,
      position: this.#house.position,
    };
  }

  /**
   * The ports blocks reach the world through: a run's, or a test's.
   *
   * @param scope - Who the commands are sent on behalf of, and what the blocks may still take.
   * @returns The ports.
   */
  #ports(scope: PortsScope): ExecutorPorts {
    const { context, traceId, chain } = scope;
    const logger = this.#options.logger;

    return {
      now: this.#now,
      sleep,
      /**
       * Lets the rest of the process run.
       *
       * @returns A promise of the next turn.
       */
      yieldTurn: () =>
        new Promise((resolve) => {
          setImmediate(resolve);
        }),
      /**
       * Evaluates checks against the house now.
       *
       * @param conditions - The checks.
       * @param path - Where they are.
       * @returns What they said.
       */
      evaluate: (conditions, path) =>
        evaluateConditions(conditions, path, this.#conditionContext()),
      /**
       * Waits until checks hold.
       *
       * @param conditions - The checks.
       * @param timeoutMs - How long at most.
       * @param signal - The run's signal.
       * @returns Whether they held in time.
       */
      waitForCondition: (conditions, timeoutMs, signal) =>
        this.#waitForCondition(conditions, timeoutMs, signal),
      /**
       * Waits until a trigger fires.
       *
       * @param trigger - The trigger.
       * @param timeoutMs - How long at most.
       * @param signal - The run's signal.
       * @returns Whether it fired in time.
       */
      waitForTrigger: (trigger, timeoutMs, signal) =>
        this.#waitForTrigger(trigger, timeoutMs, signal),
      /** Resolves a target's current member entity ids. */
      membersOf: this.#membersOf,
      /**
       * Returns the registered capabilities of an entity, or undefined when not registered.
       *
       * @param entityId - The entity.
       * @returns Its capability names, or undefined when missing.
       */
      capabilitiesOf: (entityId) => {
        const record = this.#options.directory.get(entityId as EntityId);

        return record === undefined ? undefined : new Set(record.capabilities.keys());
      },
      /**
       * The limits an entity declared for a capability.
       *
       * @param entityId - The entity.
       * @param capability - Which.
       * @returns Its params, or undefined when it has none.
       */
      paramsOf: (entityId, capability) =>
        this.#options.directory.get(entityId as EntityId)?.capabilities.get(capability),
      /**
       * Returns an entity's live capability state for rollback.
       *
       * @param entityId - The entity.
       * @returns Its live state, or undefined when it has not reported.
       */
      snapshot: (entityId) => this.#options.registry.get(entityId as EntityId)?.state,
      /**
       * Sends a command carrying the run as its cause.
       *
       * @param entityId - The entity.
       * @param capability - Which of its capabilities.
       * @param params - The command body.
       * @param signal - The run's signal, which ends a wait for an update.
       */
      command: async (entityId, capability, params, signal) => {
        await this.#options.dispatcher.dispatch({
          entityId: entityId as EntityId,
          capability,
          command: scope.resolveParams?.(capability, params) ?? params,
          context,
          traceId,
          logger,
          signal,
        });
      },
      /**
       * Applies a scene carrying the run as its cause, within what is left of the run's time.
       *
       * @param sceneKey - The scene.
       * @param signal - The run's signal.
       * @returns How it went.
       */
      applyScene: async (sceneKey, signal) => {
        try {
          const reply = await this.#options.scenes.apply(
            { key: sceneKey },
            {
              startedBy: scope.startedBy,
              context,
              traceId,
              deadlineMs: Math.max(1_000, scope.remainingMs()),
              signal,
            },
          );
          const { entities } = reply.outcome;
          const failed = entities.filter(
            (entity) => entity.result === 'failed' || entity.result === 'rolled_back',
          );

          return {
            found: true,
            applied: entities.filter((entity) => entity.result === 'ok').length,
            failed: failed.length,
            firstError: failed.find((entity) => entity.error !== undefined)?.error ?? null,
          };
        } catch (error: unknown) {
          if (isNebulaError(error) && error.code === 'NOT_FOUND') {
            return { found: false };
          }

          throw error;
        }
      },
      /**
       * Starts another automation, with this run in its chain.
       *
       * @param automationKey - The other automation.
       * @returns What became of it.
       */
      startAutomation: async (automationKey) => {
        const automationId = this.#byKey.get(automationKey);
        const target = automationId === undefined ? undefined : this.#slots.get(automationId);

        if (target === undefined) {
          const exists = await this.#keyExists(automationKey);

          return exists
            ? { found: true, outcome: 'ignored', reason: 'it is turned off' }
            : { found: false };
        }

        const reply = this.#wake(
          target,
          scope.startedBy,
          scope.automationId === null ? chain : [...chain, scope.automationId],
        );

        return { found: true, outcome: reply.outcome, reason: reply.reason };
      },
      /**
       * Calls a service of a package.
       *
       * @param packageId - The package.
       * @param service - The service.
       * @param params - What it is given.
       */
      callPackageService: async (packageId, service, params) => {
        await this.#options.client.request(
          busSubjects.service(packageId, service),
          params,
          z.unknown(),
          {
            traceId,
            timeoutMs: PACKAGE_SERVICE_TIMEOUT_MS,
          },
        );
      },
      /**
       * An entity's state as one word.
       *
       * @param entityId - The entity.
       * @returns The token, or undefined when it never reported.
       */
      stateTokenOf: (entityId) => {
        const state = this.#stateOf(entityId);

        return state === undefined ? undefined : stateTokenOf(state.state, state.isAvailable);
      },
      /**
       * Sends an HTTP request, its parameters read from the house now.
       *
       * @param action - The block.
       * @param signal - The run's signal.
       * @returns The answer's status, and where it went.
       */
      httpRequest: async (action, signal) => {
        const request = buildHttpRequest(
          action,
          (entityId) => {
            const state = this.#stateOf(entityId);

            return state?.isAvailable === true ? aliasScalarFromState(state.state) : undefined;
          },
          (value) => {
            if (!isSealed(value)) {
              throw new Error('A secret header was not kept: type it again and save');
            }

            return openSecret(value, this.#options.secretsKey);
          },
        );
        const target = `${request.url.host}${request.url.pathname}`;

        try {
          const response = await fetch(request.url, {
            method: action.method,
            headers: request.headers,
            ...(request.body === undefined ? {} : { body: request.body }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(action.timeoutMs)]),
          });

          // The answer's body is not used: read nothing of it, and free the connection.
          await response.body?.cancel();

          return { status: response.status, target };
        } catch (error: unknown) {
          if (signal.aborted) {
            throw error;
          }

          const reason =
            error instanceof Error && error.name === 'TimeoutError'
              ? `no answer within ${durationWords(action.timeoutMs)}`
              : messageOf(
                  error instanceof Error && error.cause instanceof Error ? error.cause : error,
                );

          throw new Error(`${action.method} ${target}: ${reason}`, { cause: error });
        }
      },
    };
  }

  /**
   * Whether an automation with a key exists, loaded or not.
   *
   * @param automationKey - The key.
   * @returns True when there is a row.
   */
  async #keyExists(automationKey: string): Promise<boolean> {
    return (await automationIdByKey(this.#options.db, automationKey)) !== undefined;
  }

  /**
   * Waits until a list of checks holds.
   *
   * @param conditions - The checks.
   * @param timeoutMs - How long to wait at most.
   * @param signal - The run's signal.
   * @returns True once they hold; false when the time ran out or the run was aborted.
   */
  #waitForCondition(
    conditions: readonly ConditionNode[],
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<boolean> {
    /**
     * Whether the checks hold now.
     *
     * @returns True when they do.
     */
    const holds = (): boolean =>
      evaluateConditions(conditions, 'wait', this.#conditionContext()).value;

    if (holds()) {
      return Promise.resolve(true);
    }

    return new Promise((resolve) => {
      const timers: NodeJS.Timeout[] = [];

      /**
       * Ends the wait.
       *
       * @param value - Whether the checks held.
       */
      const finish = (value: boolean): void => {
        this.#waiters.delete(waiter);
        timers.forEach(clearTimeout);
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      };
      /** Ends the wait when the run is aborted. */
      const onAbort = (): void => {
        finish(false);
      };
      /**
       * Looks again when an entity the checks read changes.
       *
       * @param result - The change.
       */
      const waiter: Waiter = (result) => {
        if (
          entitiesOfConditions(conditions, this.#membersOf).includes(result.entityId) &&
          holds()
        ) {
          finish(true);
        }
      };

      this.#waiters.add(waiter);
      signal.addEventListener('abort', onAbort, { once: true });
      timers.push(
        setTimeout(() => {
          finish(false);
        }, timeoutMs),
      );

      if (dependsOnClock(conditions)) {
        /** Looks again as time passes. */
        const tick = (): void => {
          if (holds()) {
            finish(true);
          } else {
            timers.push(setTimeout(tick, CLOCK_RECHECK_MS));
          }
        };

        timers.push(setTimeout(tick, CLOCK_RECHECK_MS));
      }
    });
  }

  /**
   * Waits until a trigger fires.
   *
   * @param trigger - The trigger.
   * @param timeoutMs - How long to wait at most.
   * @param signal - The run's signal.
   * @returns True once it fires; false when the time ran out or the run was aborted.
   */
  #waitForTrigger(
    trigger: AutomationTrigger,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<boolean> {
    const triggers = [trigger];

    return new Promise((resolve) => {
      const timers = new Map<string, NodeJS.Timeout>();

      /**
       * Ends the wait.
       *
       * @param value - Whether it fired.
       */
      const finish = (value: boolean): void => {
        this.#waiters.delete(waiter);

        for (const timer of timers.values()) {
          clearTimeout(timer);
        }

        signal.removeEventListener('abort', onAbort);
        resolve(value);
      };
      /** Ends the wait when the run is aborted. */
      const onAbort = (): void => {
        finish(false);
      };
      /**
       * Hands an event to the trigger.
       *
       * @param event - What happened.
       */
      const react = (event: TriggerEvent): void => {
        const reaction = reactTriggers(triggers, event, this.#triggerContext());

        for (const key of reaction.cancels) {
          clearTimeout(timers.get(`hold:${key}`));
          timers.delete(`hold:${key}`);
        }

        for (const hold of reaction.holds) {
          const key = holdKeyOf(hold.path, hold.entityId);
          const timerKey = `hold:${key}`;

          clearTimeout(timers.get(timerKey));
          timers.set(
            timerKey,
            setTimeout(() => {
              timers.delete(timerKey);
              react({
                kind: 'hold',
                path: hold.path,
                entityId: hold.entityId,
                expectToken: hold.expectToken,
              });
            }, hold.ms),
          );
        }

        if (reaction.fired !== null) {
          finish(true);
        }
      };
      /**
       * Hands a change to the trigger.
       *
       * @param result - The change.
       */
      const waiter: Waiter = (result) => {
        react({
          kind: 'state',
          entityId: result.entityId,
          previous: result.previous,
          current: result.current,
        });
      };

      this.#waiters.add(waiter);
      signal.addEventListener('abort', onAbort, { once: true });
      timers.set(
        'timeout',
        setTimeout(() => {
          finish(false);
        }, timeoutMs),
      );

      for (const { path, leaf } of triggerLeaves(triggers)) {
        const now = this.#now();
        const next =
          leaf.type === 'calendar'
            ? this.#nextCalendar(leaf, now)
            : leaf.type === 'time' ||
                leaf.type === 'quiet' ||
                (leaf.type === 'sun' && leaf.event !== 'elevation_changed')
              ? nextFire(leaf, this.#house, now, this.#stateOf)
              : null;

        // A wait only asks whether it fired, so a calendar's event is not named.
        if (next !== null && 'at' in next && next.at.getTime() - now.getTime() < timeoutMs) {
          timers.set(
            'time',
            setTimeout(() => {
              react({ kind: 'time', path });
            }, next.at.getTime() - now.getTime()),
          );
        }
      }
    });
  }
}

/**
 * Resolves after a while, or rejects as soon as the signal aborts.
 *
 * @param ms - How long.
 * @param signal - The run's signal.
 * @returns A promise of the wait.
 */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('The run was aborted'));

      return;
    }

    /** Ends the wait early. */
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error('The run was aborted'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal.addEventListener('abort', onAbort, { once: true });
  });
}
