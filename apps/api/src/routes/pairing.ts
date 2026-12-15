/**
 * Pairing (ROOT PLAN_INTEGRATIONS_V2.md §5.7): the routes that begin a flow on the hub, each under
 * its own permission, and the three that carry any flow on by its id - answer, poll, cancel -
 * under the permission it was begun with.
 *
 * Three flows begin here: an account's sign-in (`integration:configure`), a device recognised
 * through a connection, and a device's changed connection (both `device:write`). A changed
 * connection the hub found to be the same hardware is saved here, as `services/devices.ts`
 * `saveEditedConnection` writes it.
 */
import { z } from 'zod';

import { connectionIdSchema, pairingStepSchema, type PairingStep } from '@nebulahome/contracts';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { beginSignIn } from '../services/accounts.js';
import { auditOrigin, type AuditRoute } from '../services/audit.js';
import { saveEditedConnection } from '../services/devices.js';
import {
  answerPairing,
  beginConnectionPairing,
  beginEditPairing,
  cancelPairing,
  devicePairingBodySchema,
  pairingAnswerBodySchema,
  pairingBeginBodySchema,
  PairingFlows,
  pollPairing,
  withAnswers,
  type PairingFlow,
} from '../services/pairing.js';

import { deviceParamsSchema, forRequest } from './devices.js';

/** Which vendor a request is about. */
const vendorParamsSchema = z.object({ vendorId: z.string().min(1).max(64) });

/** Which connection of which vendor a request is about. */
const connectionParamsSchema = vendorParamsSchema.extend({ connectionId: connectionIdSchema });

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
   * Notes a step of a flow; saves a changed connection the hub found to be the same hardware;
   * and records in the audit log what a flow that ended connected did. Candidates recognised are
   * not audited: adopting one is.
   *
   * @param route - Who asked, from where, under which trace.
   * @param flow - The flow's permission and owner, and for a changed connection what to save.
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

    if (
      step.kind === 'connected' &&
      step.result.type === 'updated' &&
      flow.target.owner === 'edit' &&
      flow.values !== undefined
    ) {
      // The device the flow was begun for, whatever the hub's answer names; with what was sent,
      // what the hub filled from an account (sealed), which only the hub saw.
      const device = await saveEditedConnection(
        forRequest(context, route.request.traceId),
        flow.target.deviceId,
        { ...flow.values, ...step.result.values },
      );

      // The field names, not the values: a connection carries credentials.
      await context.audit.record({
        action: 'device.update',
        resourceType: 'device',
        resourceId: device.id,
        result: 'success',
        ...auditOrigin(route),
        details: { via: 'pairing', changed: Object.keys(flow.values) },
      });
    }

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

    // Sealed values stay on the server: the browser hears only that the device was updated.
    return step.kind === 'connected' && step.result.type === 'updated'
      ? { ...step, result: { ...step.result, values: {} } }
      : step;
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
      url: '/integrations/vendors/:vendorId/connections/:connectionId/pairing',
      summary: 'Start recognising a device at what the owner typed, through a connection',
      tag: 'Pairing',
      permission: 'device:write',
      params: connectionParamsSchema,
      body: devicePairingBodySchema,
      response: pairingStepSchema,
      successStatus: 200,
    },

    /**
     * Recognises the device at what the owner typed.
     *
     * @param route - The values, the vendor and connection, and who is asking.
     * @returns The first step: the candidates recognised, a question, something to do elsewhere,
     * or why it failed.
     */
    async (route): Promise<PairingStep> => {
      requirePermission(route.identity, 'device:write');

      const step = await beginConnectionPairing(
        forRequest(context, route.request.traceId),
        route.params.vendorId,
        route.params.connectionId,
        route.body,
      );

      return stepped(
        route,
        {
          permission: 'device:write',
          target: {
            owner: 'connection',
            vendorId: route.params.vendorId,
            connectionId: route.params.connectionId,
          },
        },
        step,
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/devices/:deviceId/connection/pairing',
      summary: "Change a device's connection, once the same hardware answers at it",
      tag: 'Pairing',
      permission: 'device:write',
      params: deviceParamsSchema,
      body: devicePairingBodySchema,
      response: pairingStepSchema,
      successStatus: 200,
    },

    /**
     * Checks what answers at the changed values, and saves them when it is the same device.
     *
     * @param route - What changed, the device, and who is asking.
     * @returns The first step: connected and saved, a question, something to do elsewhere, or
     * why it failed - another device answering among the reasons.
     */
    async (route): Promise<PairingStep> => {
      requirePermission(route.identity, 'device:write');

      const { step, values } = await beginEditPairing(
        forRequest(context, route.request.traceId),
        route.params.deviceId,
        route.body,
      );

      return stepped(
        route,
        {
          permission: 'device:write',
          target: { owner: 'edit', deviceId: route.params.deviceId },
          values,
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
        route.body,
      );

      return stepped(
        route,
        // An action answers nothing: there is nothing to keep of it.
        route.body.action === undefined
          ? withAnswers(flow, route.body.answers, context.secretsKey)
          : flow,
        step,
        route.params.flowId,
      );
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
