/**
 * Pairing as `api` serves it (ROOT PLAN_INTEGRATIONS_V2.md §5.7): the hub runs every flow - an
 * account's sign-in, a device recognised at an address, a changed connection checked - and this
 * file hands each step across the bus.
 *
 * A flow is begun under a route's own permission (`integration:configure` for an account,
 * `device:write` for a device), but carried on by its id alone. So `api` remembers, for as long as
 * the hub keeps the flow, which permission it was begun under and whose it is, and asks the same
 * of whoever answers, polls or cancels it.
 */
import { z } from 'zod';

import {
  busSubjects,
  HUB_PAIRING_ANSWER_METHOD,
  HUB_PAIRING_BEGIN_METHOD,
  HUB_PAIRING_CANCEL_METHOD,
  HUB_PAIRING_POLL_METHOD,
  HUB_SERVICE,
  NotFoundError,
  pairingStepSchema,
  type Identity,
  type JsonObject,
  type PairingBeginRequest,
  type PairingOwner,
  type PairingStep,
} from '@nebulahome/contracts';

import { requirePermission } from '../auth/permissions.js';

import { busOf, type IntegrationsContext } from './integrations.js';

/**
 * How long a step may take across the bus: the hub gives the other side a minute, and this waits
 * a little longer so the hub's own answer - a failure in words - arrives first.
 */
const STEP_TIMEOUT_MS = 65_000;

/** How long a flow lives after its last step: the hub's own lifetime of a flow. */
export const PAIRING_FLOW_TTL_MS = 15 * 60_000;

/** What starting a flow takes: what the owner typed. */
export const pairingBeginBodySchema = z.object({ values: z.record(z.string(), z.unknown()) });

/** What answering a flow's question takes. */
export const pairingAnswerBodySchema = z.object({ answers: z.record(z.string(), z.unknown()) });

/** What `svc.hub.pairing_cancel` answers: whether the hub still had the flow. */
const cancelReplySchema = z.object({ wasWaiting: z.boolean() });

/** A flow as `api` remembers it. */
export type PairingFlow = {
  /** The permission it was begun under, which carrying it on needs too. */
  readonly permission: string;

  /** Whose flow it is: what its `connected` step is audited as. */
  readonly target: PairingOwner;
};

/**
 * The flows begun through this `api`, by id, each forgotten when it ends or 15 minutes after its
 * last step, as the hub forgets it. Kept in memory: a restart loses them, and the owner begins
 * again, as the hub's own restart makes them do.
 */
export class PairingFlows {
  readonly #flows = new Map<string, PairingFlow & { expiresAt: number }>();
  readonly #now: () => Date;

  /**
   * Keeps the clock.
   *
   * @param now - The current time.
   */
  constructor(now: () => Date) {
    this.#now = now;
  }

  /**
   * Notes a step of a flow: one still waiting is remembered for another 15 minutes, one that
   * ended is forgotten.
   *
   * @param step - What the hub answered.
   * @param flow - The flow's permission and owner.
   * @param flowId - Its id, when it is carried on rather than begun.
   */
  note(step: PairingStep, flow: PairingFlow, flowId?: string): void {
    const now = this.#now().getTime();

    for (const [id, each] of this.#flows) {
      if (each.expiresAt <= now) {
        this.#flows.delete(id);
      }
    }

    if (step.kind === 'ask' || step.kind === 'link') {
      this.#flows.set(step.flowId, { ...flow, expiresAt: now + PAIRING_FLOW_TTL_MS });
    } else if (flowId !== undefined) {
      this.#flows.delete(flowId);
    }
  }

  /**
   * The flow, when whoever asks may carry it on.
   *
   * @param flowId - The flow.
   * @param identity - Who is asking.
   * @returns The flow.
   * @throws {NotFoundError} When there is no such flow, or it expired.
   * @throws {PermissionError} When the caller lacks the permission it was begun under.
   */
  require(flowId: string, identity: Identity): PairingFlow {
    const flow = this.#flows.get(flowId);

    if (flow === undefined || flow.expiresAt <= this.#now().getTime()) {
      throw new NotFoundError('There is no pairing by that id: it ended, or it expired', {
        details: { flowId },
      });
    }

    requirePermission(identity, flow.permission);

    return { permission: flow.permission, target: flow.target };
  }

  /**
   * Forgets a flow.
   *
   * @param flowId - The flow.
   */
  forget(flowId: string): void {
    this.#flows.delete(flowId);
  }
}

/**
 * Begins a flow on the hub. The values are checked and their secrets sealed by the caller, which
 * knows the fields.
 *
 * @param context - The request's collaborators.
 * @param request - Whose flow, and what the owner typed.
 * @returns The first step.
 */
export async function beginPairing(
  context: IntegrationsContext,
  request: PairingBeginRequest,
): Promise<PairingStep> {
  return busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_PAIRING_BEGIN_METHOD),
    request,
    pairingStepSchema,
    { traceId: context.traceId, timeoutMs: STEP_TIMEOUT_MS },
  );
}

/**
 * Carries a flow on with the answers to its question.
 *
 * @param context - The request's collaborators.
 * @param flowId - The flow.
 * @param answers - What the owner answered.
 * @returns The next step.
 */
export async function answerPairing(
  context: IntegrationsContext,
  flowId: string,
  answers: Record<string, unknown>,
): Promise<PairingStep> {
  return busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_PAIRING_ANSWER_METHOD),
    { flowId, answers: answers as JsonObject },
    pairingStepSchema,
    { traceId: context.traceId, timeoutMs: STEP_TIMEOUT_MS },
  );
}

/**
 * Asks whether what a `link` step waits for has happened.
 *
 * @param context - The request's collaborators.
 * @param flowId - The flow.
 * @returns The next step.
 */
export async function pollPairing(
  context: IntegrationsContext,
  flowId: string,
): Promise<PairingStep> {
  return busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_PAIRING_POLL_METHOD),
    { flowId },
    pairingStepSchema,
    { traceId: context.traceId, timeoutMs: STEP_TIMEOUT_MS },
  );
}

/**
 * Has the hub forget a flow.
 *
 * @param context - The request's collaborators.
 * @param flowId - The flow.
 * @returns Whether the hub still had it.
 */
export async function cancelPairing(
  context: IntegrationsContext,
  flowId: string,
): Promise<boolean> {
  const reply = await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_PAIRING_CANCEL_METHOD),
    { flowId },
    cancelReplySchema,
    { traceId: context.traceId, timeoutMs: STEP_TIMEOUT_MS },
  );

  return reply.wasWaiting;
}
