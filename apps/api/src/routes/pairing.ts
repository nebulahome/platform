/**
 * Pairing (ROOT PLAN_INTEGRATIONS_V2.md §5.7): the routes that begin a flow on the hub, each under
 * its own permission, and the three that carry any flow on by its id - answer, poll, cancel -
 * under the permission it was begun with.
 *
 * Only an account's sign-in begins here so far; the device and changed-connection flows add their
 * begin routes the same way, with `device:write` (F4).
 */
import { z } from 'zod';

import { pairingStepSchema, type PairingStep } from '@nebulahome/contracts';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { beginSignIn } from '../services/accounts.js';
import { auditOrigin, type AuditRoute } from '../services/audit.js';
import {
  answerPairing,
  cancelPairing,
  pairingAnswerBodySchema,
  pairingBeginBodySchema,
  PairingFlows,
  pollPairing,
  type PairingFlow,
} from '../services/pairing.js';

import { forRequest } from './devices.js';

/** Which vendor a request is about. */
const vendorParamsSchema = z.object({ vendorId: z.string().min(1).max(64) });

/** Which flow a request is about. */
const flowParamsSchema = z.object({ flowId: z.uuid() });

/**
 * Registers the pairing routes.
 *
 * @param environment - Where routes are defined.
 * @param context - The service's collaborators.
 */
export function registerPairingRoutes(environment: RouteEnvironment, context: ApiContext): void {
  const flows = new PairingFlows(context.now);

  /**
   * Notes a step of a flow, and records in the audit log what one that ended connected did.
   *
   * @param route - Who asked, and from where.
   * @param flow - The flow's permission and owner.
   * @param step - What the hub answered.
   * @param flowId - The flow, when it was carried on rather than begun.
   * @returns The step, to answer with.
   */
  const stepped = async (
    route: AuditRoute,
    flow: PairingFlow,
    step: PairingStep,
    flowId?: string,
  ): Promise<PairingStep> => {
    flows.note(step, flow, flowId);

    if (step.kind === 'connected' && step.result.type === 'account') {
      const vendorId = flow.target.owner === 'account' ? flow.target.vendorId : '';

      await context.audit.record({
        action: 'integration.account.sign_in',
        resourceType: 'integration',
        resourceId: vendorId,
        result: 'success',
        ...auditOrigin(route),
        details: { vendor: vendorId, account: step.result.account.id },
      });
    }

    return step;
  };

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/integrations/vendors/:vendorId/accounts',
      summary: "Start signing in to a vendor's account",
      tag: 'Pairing',
      permission: 'integration:configure',
      params: vendorParamsSchema,
      body: pairingBeginBodySchema,
      response: pairingStepSchema,
      successStatus: 200,
    },

    /**
     * Signs in with what the owner typed.
     *
     * @param route - The values, the vendor and who is asking.
     * @returns The first step: connected, a question, something to do elsewhere, or why it failed.
     */
    async (route): Promise<PairingStep> => {
      requirePermission(route.identity, 'integration:configure');

      const step = await beginSignIn(
        forRequest(context, route.request.traceId),
        route.params.vendorId,
        route.body.values,
      );

      return stepped(
        route,
        {
          permission: 'integration:configure',
          target: { owner: 'account', vendorId: route.params.vendorId },
        },
        step,
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/pairing/:flowId/answer',
      summary: 'Answer what a pairing asked; needs the permission it was begun with',
      tag: 'Pairing',
      permission: null,
      params: flowParamsSchema,
      body: pairingAnswerBodySchema,
      response: pairingStepSchema,
      successStatus: 200,
    },

    /**
     * Carries a flow on with the answers to its question.
     *
     * @param route - The answers, the flow and who is asking.
     * @returns The next step.
     */
    async (route): Promise<PairingStep> => {
      const flow = flows.require(route.params.flowId, route.identity);
      const step = await answerPairing(
        forRequest(context, route.request.traceId),
        route.params.flowId,
        route.body.answers,
      );

      return stepped(route, flow, step, route.params.flowId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/pairing/:flowId/poll',
      summary:
        'Ask whether what a pairing waits for happened; needs the permission it was begun with',
      tag: 'Pairing',
      permission: null,
      params: flowParamsSchema,
      response: pairingStepSchema,
      successStatus: 200,
    },

    /**
     * Asks whether what a `link` step waits for has happened.
     *
     * @param route - The flow and who is asking.
     * @returns The next step: the same one again while it has not.
     */
    async (route): Promise<PairingStep> => {
      const flow = flows.require(route.params.flowId, route.identity);
      const step = await pollPairing(
        forRequest(context, route.request.traceId),
        route.params.flowId,
      );

      return stepped(route, flow, step, route.params.flowId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/pairing/:flowId',
      summary: 'Cancel a pairing; needs the permission it was begun with',
      tag: 'Pairing',
      permission: null,
      params: flowParamsSchema,
      successStatus: 204,
    },

    /**
     * Has the hub forget a flow, and forgets it here.
     *
     * @param route - The flow and who is asking.
     */
    async (route): Promise<void> => {
      flows.require(route.params.flowId, route.identity);
      await cancelPairing(forRequest(context, route.request.traceId), route.params.flowId);
      flows.forget(route.params.flowId);
    },
  );
}
