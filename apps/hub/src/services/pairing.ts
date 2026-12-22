/**
 * Pairing: the one flow engine of the hub (ROOT PLAN_INTEGRATIONS_V2.md §5.7).
 *
 * Signing in to an account, recognising the device at an address, pairing a gateway and checking
 * a changed connection are the same conversation: the other side answers a step - connected, a
 * question, something to do elsewhere, or why it failed - and a step that waits on the owner is
 * kept here under a `flowId` until it is answered. What runs the steps is an **owner** (the
 * account's module, a connection's recognition, an edit's check), resolved from the flow's target
 * when it begins; this engine keeps the flows, times the steps, checks and seals the answers, and
 * turns every step into what the interface is told.
 *
 * **Nothing of a flow is written anywhere.** It may hold a password, and it lives in memory for a
 * quarter of an hour after its last step. The values arrive sealed from `api`; they are opened
 * only to hand them to the owner, and an answer to a secret field is sealed here before it is
 * kept, so what a flow ends in - a candidate's values, an account's credentials - is sealed the
 * same way whichever step it was typed at.
 */
import { randomUUID } from 'node:crypto';

import type { BusClient, BusSubscription } from '@nebulahome/bus';
import {
  busSubjects,
  HUB_PAIRING_ANSWER_METHOD,
  HUB_PAIRING_BEGIN_METHOD,
  HUB_PAIRING_CANCEL_METHOD,
  HUB_PAIRING_POLL_METHOD,
  HUB_SERVICE,
  NotFoundError,
  pairingAnswerRequestSchema,
  pairingBeginRequestSchema,
  pairingFlowRequestSchema,
  setupValueSchema,
  ValidationError,
  type JsonObject,
  type PairingBeginRequest,
  type PairingOwner,
  type PairingStep,
  type SetupField,
} from '@nebulahome/contracts';
import { openSecrets, sealSecrets } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';
import type { ModuleAskStep, ModuleLinkStep } from '@nebulahome/package-runtime';

/** How long a flow waits on the owner before it is forgotten. */
export const FLOW_TTL_MS = 15 * 60_000;

/** How long one step of an owner may take, unless the owner says less. */
export const STEP_TIMEOUT_MS = 60_000;

/**
 * What an owner's step ended in: the module's own `ask` and `link`, a failure, or `connected` -
 * which the owner finishes itself, since only it knows what connecting keeps (an account, the
 * candidates, a checked edit).
 */
export type OwnerStep =
  | ModuleAskStep
  | ModuleLinkStep
  | {
      readonly kind: 'failed';
      readonly message: string;
      readonly field?: string;
      readonly canAddAnyway?: boolean;
    }
  | {
      readonly kind: 'connected';

      /**
       * Keeps what came of the flow and says what it ended in: `connected` with its result, or
       * `failed` (an edit that reached another device).
       *
       * @param values - What the owner typed at the start with every answer since, secrets sealed.
       * @returns The last step.
       */
      readonly finish: (values: JsonObject) => Promise<PairingStep>;
    };

/** What runs one flow's steps. */
export type PairingRunner = {
  /** The vendor whose code runs the steps: its flows go when the vendor is replaced. */
  readonly vendorId: string;

  /** How long one step may take; {@link STEP_TIMEOUT_MS} when not said. */
  readonly stepTimeoutMs?: number;

  /** Whether a step that threw or timed out may still add the device: one that may be asleep. */
  readonly canAddAnywayOnError: boolean;

  /**
   * The first step.
   *
   * @param values - What the owner typed, secrets opened.
   * @param signal - Ends the step.
   * @returns Where it stands.
   */
  readonly begin: (values: JsonObject, signal: AbortSignal) => Promise<OwnerStep>;

  /**
   * The step after a question.
   *
   * @param pending - What the last step kept.
   * @param answers - The answers, secrets opened; empty when an action was pressed instead.
   * @param signal - Ends the step.
   * @param action - The action pressed, one the question offered.
   * @returns Where it stands now.
   */
  readonly answer: (
    pending: JsonObject,
    answers: JsonObject,
    signal: AbortSignal,
    action?: string,
  ) => Promise<OwnerStep>;

  /**
   * The step after something to do elsewhere; absent for an owner that never sends one.
   *
   * @param pending - What the last step kept.
   * @param signal - Ends the step.
   * @returns `link` again while it is not done.
   */
  readonly poll?: (pending: JsonObject, signal: AbortSignal) => Promise<OwnerStep>;
};

/**
 * Finds what runs a flow for its target.
 *
 * @param target - Whose flow: an account, a connection, an edit.
 * @param fromAccount - The fields the owner chose to take from an account, by key.
 * @returns The runner.
 * @throws {NotFoundError} When the target is not there: a vendor not loaded, no such connection.
 */
export type PairingResolver = (
  target: PairingOwner,
  fromAccount: Readonly<Record<string, string>>,
) => Promise<PairingRunner>;

/** What the engine needs. */
export type PairingServiceOptions = {
  readonly client: BusClient;
  readonly logger: PlatformLogger;

  /** Opens what `api` sealed and seals the answers to secret fields. */
  readonly secretsKey: Buffer;

  readonly resolve: PairingResolver;

  /** The clock, in milliseconds; the wall clock when not said. */
  readonly now?: () => number;
};

/** A flow waiting on the owner. */
type Flow = {
  readonly runner: PairingRunner;

  /** What the owner typed at the start with every answer since, secrets sealed. */
  readonly values: JsonObject;

  /** What the runner keeps between steps. */
  readonly pending: JsonObject;

  /** What its last step asked, which the answers are checked against. */
  readonly fields: readonly SetupField[];

  /** The actions its last step offered, by id: the only ones that may be pressed. */
  readonly actions: readonly string[];
  readonly kind: 'ask' | 'link';
  readonly expiresAtMs: number;
};

/** Runs every pairing flow. */
export class PairingService {
  readonly #options: PairingServiceOptions;
  readonly #flows = new Map<string, Flow>();

  /**
   * Prepares the engine without serving anything.
   *
   * @param options - Its collaborators.
   */
  public constructor(options: PairingServiceOptions) {
    this.#options = options;
  }

  /**
   * Serves the pairing subjects.
   *
   * @returns The subscriptions, to end on shutdown.
   */
  public serve(): BusSubscription[] {
    const { client } = this.#options;

    /**
     * The subject of one pairing method.
     *
     * @param method - The method.
     * @returns Its subject.
     */
    const subject = (method: string): string => busSubjects.service(HUB_SERVICE, method);

    return [
      client.serve(
        subject(HUB_PAIRING_BEGIN_METHOD),
        pairingBeginRequestSchema,
        async (request): Promise<PairingStep> => this.begin(request),
        { concurrency: 4 },
      ),
      client.serve(
        subject(HUB_PAIRING_ANSWER_METHOD),
        pairingAnswerRequestSchema,
        async (request): Promise<PairingStep> =>
          this.answer(request.flowId, request.answers, request.action),
        { concurrency: 4 },
      ),
      client.serve(
        subject(HUB_PAIRING_POLL_METHOD),
        pairingFlowRequestSchema,
        async (request): Promise<PairingStep> => this.poll(request.flowId),
        { concurrency: 4 },
      ),
      client.serve(
        subject(HUB_PAIRING_CANCEL_METHOD),
        pairingFlowRequestSchema,
        (request): { wasWaiting: boolean } => ({ wasWaiting: this.cancel(request.flowId) }),
      ),
    ];
  }

  /**
   * Starts a flow.
   *
   * @param request - Whose flow, what the owner typed (secrets sealed), and what to take from an
   * account.
   * @returns The first step.
   * @throws {NotFoundError} When the target is not there.
   */
  public async begin(request: PairingBeginRequest): Promise<PairingStep> {
    const runner = await this.#options.resolve(request.target, request.fromAccount);
    const opened = openSecrets(request.values, this.#options.secretsKey);
    const step = await this.#run(runner, async (signal) => runner.begin(opened, signal));

    return this.#after(runner, request.values, step);
  }

  /**
   * Carries a flow on with the answers to its question.
   *
   * @param flowId - The flow.
   * @param answers - What the owner answered, in the clear: `api` cannot know the step's fields.
   * @param action - The action pressed instead of answering; the answers are then not read.
   * @returns The next step.
   * @throws {NotFoundError} When the flow is over or was forgotten.
   * @throws {ValidationError} When the answers are not what the question asked, or it offered no
   * such action.
   */
  public async answer(flowId: string, answers: JsonObject, action?: string): Promise<PairingStep> {
    const flow = this.#flowOf(flowId);

    if (flow.kind !== 'ask') {
      throw new NotFoundError('That flow is not waiting on an answer', { details: { flowId } });
    }

    if (action !== undefined) {
      if (!flow.actions.includes(action)) {
        throw new ValidationError('The step offered no such action', { details: { action } });
      }

      this.#flows.delete(flowId);

      const acted = await this.#run(flow.runner, async (signal) =>
        flow.runner.answer(flow.pending, {}, signal, action),
      );

      return this.#after(flow.runner, flow.values, acted);
    }

    const checked = setupValueSchema(
      { constants: {}, fields: [...flow.fields] },
      'complete',
    ).safeParse(answers);

    if (!checked.success) {
      throw new ValidationError('The answers are not what the step asked', {
        details: {
          issues: checked.error.issues.map((issue) => ({
            path: ['answers', ...issue.path.map(String)].join('.'),
            message: issue.message,
          })),
        },
      });
    }

    this.#flows.delete(flowId);

    const secrets = flow.fields
      .filter((field) => field.type === 'secret')
      .map((field) => field.key);
    const values = {
      ...flow.values,
      ...sealSecrets(checked.data, secrets, this.#options.secretsKey),
    };
    const step = await this.#run(flow.runner, async (signal) =>
      flow.runner.answer(flow.pending, checked.data, signal),
    );

    return this.#after(flow.runner, values, step);
  }

  /**
   * Asks whether what a `link` step waits for has happened.
   *
   * @param flowId - The flow.
   * @returns The next step: `link` again while it has not.
   * @throws {NotFoundError} When the flow is over, or is not waiting on something elsewhere.
   */
  public async poll(flowId: string): Promise<PairingStep> {
    const flow = this.#flowOf(flowId);
    const { poll } = flow.runner;

    if (flow.kind !== 'link' || poll === undefined) {
      throw new NotFoundError('That flow is not waiting on something elsewhere', {
        details: { flowId },
      });
    }

    this.#flows.delete(flowId);

    const step = await this.#run(flow.runner, async (signal) => poll(flow.pending, signal));

    return this.#after(flow.runner, flow.values, step);
  }

  /**
   * Forgets a flow the owner gave up.
   *
   * @param flowId - The flow.
   * @returns Whether it was waiting.
   */
  public cancel(flowId: string): boolean {
    return this.#flows.delete(flowId);
  }

  /**
   * Forgets every flow of a vendor still waiting: the vendor is being replaced or removed, and
   * the code that began them is not the code that would answer.
   *
   * @param vendorId - The vendor.
   */
  public forgetFlowsOf(vendorId: string): void {
    for (const [flowId, flow] of this.#flows) {
      if (flow.runner.vendorId === vendorId) {
        this.#flows.delete(flowId);
      }
    }
  }

  /**
   * Runs one step within its time.
   *
   * @param runner - What runs it.
   * @param step - The step.
   * @returns What it answered; a failure, in words, when it threw or took too long.
   */
  async #run(
    runner: PairingRunner,
    step: (signal: AbortSignal) => Promise<OwnerStep>,
  ): Promise<OwnerStep> {
    try {
      return await step(AbortSignal.timeout(runner.stepTimeoutMs ?? STEP_TIMEOUT_MS));
    } catch (error: unknown) {
      this.#options.logger.warn({ err: error, vendorId: runner.vendorId }, 'A pairing step failed');

      const isTimeout = error instanceof DOMException && error.name === 'TimeoutError';

      return {
        kind: 'failed',
        message: isTimeout
          ? 'Nothing answered in time'
          : error instanceof Error
            ? error.message
            : 'It did not work',
        canAddAnyway: runner.canAddAnywayOnError,
      };
    }
  }

  /**
   * Turns what a step ended in into what the interface is told, keeping a flow that waits.
   *
   * @param runner - What runs the flow.
   * @param values - What the owner typed and answered so far, secrets sealed.
   * @param step - What the step ended in.
   * @returns The step, as the interface shows it.
   */
  async #after(runner: PairingRunner, values: JsonObject, step: OwnerStep): Promise<PairingStep> {
    this.#forgetExpired();

    switch (step.kind) {
      case 'connected': {
        return step.finish(values);
      }

      case 'ask': {
        const actions = step.actions ?? [];
        const flowId = this.#keep(runner, values, step.pending, {
          kind: 'ask',
          fields: step.fields,
          actions: actions.map((each) => each.id),
        });

        return {
          kind: 'ask',
          flowId,
          message: step.message.slice(0, 1024),
          fields: [...step.fields],
          ...(actions.length === 0 ? {} : { actions: [...actions] }),
        };
      }

      case 'link': {
        const flowId = this.#keep(runner, values, step.pending, {
          kind: 'link',
          fields: [],
          actions: [],
        });

        return {
          kind: 'link',
          flowId,
          message: step.message.slice(0, 1024),
          ...(step.url === undefined ? {} : { url: step.url }),
          ...(step.code === undefined ? {} : { code: step.code }),
          pollMs: Math.min(60_000, Math.max(1000, step.pollMs)),
        };
      }

      case 'failed': {
        return {
          kind: 'failed',
          message: step.message.slice(0, 1024),
          ...(step.field === undefined ? {} : { field: step.field }),
          canAddAnyway: step.canAddAnyway ?? false,
        };
      }
    }
  }

  /**
   * Keeps a flow that waits on the owner.
   *
   * @param runner - What runs it.
   * @param values - What the owner typed and answered so far, secrets sealed.
   * @param pending - What the runner keeps between steps.
   * @param waits - Whether its step asked or sent the owner elsewhere, and what it asked and offered.
   * @returns The flow's id.
   */
  #keep(
    runner: PairingRunner,
    values: JsonObject,
    pending: JsonObject,
    waits: Pick<Flow, 'kind' | 'fields' | 'actions'>,
  ): string {
    const flowId = randomUUID();

    this.#flows.set(flowId, {
      runner,
      values,
      pending,
      ...waits,
      expiresAtMs: this.#now() + FLOW_TTL_MS,
    });

    return flowId;
  }

  /**
   * A flow still waiting.
   *
   * @param flowId - The flow.
   * @returns It.
   * @throws {NotFoundError} When it is over or was forgotten.
   */
  #flowOf(flowId: string): Flow {
    this.#forgetExpired();

    const flow = this.#flows.get(flowId);

    if (flow === undefined) {
      throw new NotFoundError('That flow is over: start it again', { details: { flowId } });
    }

    return flow;
  }

  /** Forgets the flows nobody answered in time. */
  #forgetExpired(): void {
    const now = this.#now();

    for (const [flowId, flow] of this.#flows) {
      if (flow.expiresAtMs <= now) {
        this.#flows.delete(flowId);
      }
    }
  }

  /**
   * The time.
   *
   * @returns Milliseconds since the epoch.
   */
  #now(): number {
    return this.#options.now?.() ?? Date.now();
  }
}
