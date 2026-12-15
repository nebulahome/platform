/**
 * Pairing as `api` serves it (ROOT PLAN_INTEGRATIONS_V2.md §5.7): the hub runs every flow - an
 * account's sign-in, a device recognised at an address, a changed connection checked - and this
 * file hands each step across the bus.
 *
 * A flow is begun under a route's own permission (`integration:configure` for an account,
 * `device:write` for a device), but carried on by its id alone. So `api` remembers, for as long as
 * the hub keeps the flow, which permission it was begun under and whose it is, and asks the same
 * of whoever answers, polls or cancels it.
 *
 * A changed connection (D13) is checked by the hub and saved by `api`, which alone writes the
 * device's row: so for such a flow `api` also keeps what it sent and what was answered, sealed,
 * to save once the hub says the same hardware answered.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import {
  busSubjects,
  HUB_PAIRING_ANSWER_METHOD,
  HUB_PAIRING_BEGIN_METHOD,
  HUB_PAIRING_CANCEL_METHOD,
  HUB_PAIRING_POLL_METHOD,
  HUB_SERVICE,
  NotFoundError,
  pairingAnswerRequestSchema,
  pairingStepSchema,
  secretKeysOf,
  setupValueSchema,
  ValidationError,
  type ConnectionView,
  type Identity,
  type JsonObject,
  type PairingBeginRequest,
  type PairingOwner,
  type PairingStep,
  type SetupField,
  type SetupValueMode,
} from '@nebulahome/contracts';
import { schema, sealSecrets } from '@nebulahome/db';

import { requirePermission } from '../auth/permissions.js';

import { listAccountViews } from './accounts.js';
import {
  asObject,
  busOf,
  connectionOf,
  integrationDeviceColumns,
  isIntegrationDevice,
  kindOf,
  vendorOf,
  type IntegrationsContext,
} from './integrations.js';

/**
 * How long a step may take across the bus: the hub gives the other side a minute, and this waits
 * a little longer so the hub's own answer - a failure in words - arrives first.
 */
const STEP_TIMEOUT_MS = 65_000;

/** How long a flow lives after its last step: the hub's own lifetime of a flow. */
export const PAIRING_FLOW_TTL_MS = 15 * 60_000;

/** What starting a flow takes: what the owner typed. */
export const pairingBeginBodySchema = z.object({ values: z.record(z.string(), z.unknown()) });

/**
 * What starting a device's flow takes: what the owner typed, the fields they chose to take from a
 * signed-in account instead (`fromAccount`, §5.6), as field key to account id, and the account
 * the device is reached with, for a connection that has one (D29).
 */
export const devicePairingBodySchema = pairingBeginBodySchema.extend({
  fromAccount: z.record(z.string().min(1).max(64), z.string().min(1).max(256)).default({}),
  account: z.string().min(1).max(256).optional(),
});

/** What starting a device's flow takes. */
export type DevicePairingBody = z.output<typeof devicePairingBodySchema>;

/** What answering a flow's question takes. */
export const pairingAnswerBodySchema = z.object({
  answers: z.record(z.string(), z.unknown()),

  /** The action pressed instead of answering: the answers are then not read. */
  action: pairingAnswerRequestSchema.shape.action,
});

/** What `svc.hub.pairing_cancel` answers: whether the hub still had the flow. */
const cancelReplySchema = z.object({ wasWaiting: z.boolean() });

/** A flow as `api` remembers it. */
export type PairingFlow = {
  /** The permission it was begun under, which carrying it on needs too. */
  readonly permission: string;

  /** Whose flow it is: what its `connected` step is audited as. */
  readonly target: PairingOwner;

  /**
   * For a changed connection: what was sent and answered so far, checked and sealed - what is
   * saved when it ends `updated`.
   */
  readonly values?: JsonObject;

  /** What its last `ask` asked: the fields its answers are checked and sealed by. */
  readonly asked?: readonly SetupField[];
};

/**
 * The flows begun through this `api`, by id, each forgotten when it ends or 15 minutes after its
 * last step, as the hub forgets it. Kept in memory: a restart loses them, and the owner begins
 * again, as the hub's own restart makes them do.
 */
export class PairingFlows {
  readonly #flows = new Map<string, { readonly flow: PairingFlow; readonly expiresAt: number }>();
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
      this.#flows.set(step.flowId, {
        flow: { ...flow, asked: step.kind === 'ask' ? step.fields : [] },
        expiresAt: now + PAIRING_FLOW_TTL_MS,
      });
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
    const kept = this.#flows.get(flowId);

    if (kept === undefined || kept.expiresAt <= this.#now().getTime()) {
      throw new NotFoundError('There is no pairing by that id: it ended, or it expired', {
        details: { flowId },
      });
    }

    requirePermission(identity, kept.flow.permission);

    return kept.flow;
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
 * What the owner typed for a connection, checked against its fields and sealed. A field the owner
 * takes from an account is not theirs to type: the hub fills it.
 *
 * @param context - The request's collaborators.
 * @param connection - The connection.
 * @param body - What the owner typed, and the fields taken from an account.
 * @param mode - `complete` for a new device; `partial` for a changed connection, whose blanks
 * keep what the device has.
 * @returns The values, secrets sealed; with the connection's constants for a new device.
 * @throws {ValidationError} Naming each field under `values`, when they are not what it asks.
 */
function checkedValues(
  context: IntegrationsContext,
  connection: ConnectionView,
  body: DevicePairingBody,
  mode: SetupValueMode,
): JsonObject {
  const group = {
    constants: connection.constants,
    fields: connection.fields.filter((field) => !Object.hasOwn(body.fromAccount, field.key)),
  };
  const checked = setupValueSchema(group, mode).safeParse(body.values);

  if (!checked.success) {
    throw new ValidationError('The values are not what the connection asks for', {
      details: {
        issues: checked.error.issues.map((issue) => ({
          path: ['values', ...issue.path.map(String)].join('.'),
          message: issue.message,
        })),
      },
    });
  }

  return sealSecrets(
    mode === 'complete' ? { ...group.constants, ...checked.data } : checked.data,
    secretKeysOf(group),
    context.secretsKey,
  );
}

/**
 * Begins recognising the device at what the owner typed, through one of a vendor's connections:
 * the wizard's Recognition step. It ends in typed candidates, adopted by `POST
 * /discovery/:candidateId/adopt`.
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @param connectionId - Its connection.
 * @param body - What the owner typed.
 * @returns The first step.
 * @throws {NotFoundError} When the vendor or the connection is not loaded.
 * @throws {ValidationError} When the values are not what the connection asks.
 */
export async function beginConnectionPairing(
  context: IntegrationsContext,
  vendorId: string,
  connectionId: string,
  body: DevicePairingBody,
): Promise<PairingStep> {
  const vendor = await vendorOf(context, vendorId);
  const connection = vendor.connections.find((each) => each.id === connectionId);

  if (connection === undefined) {
    throw new NotFoundError('The integration has no such connection', {
      details: { vendorId, connectionId },
    });
  }

  const account = await accountOfConnection(context, vendorId, connection, body.account);

  return beginPairing(context, {
    target: { owner: 'connection', vendorId, connectionId },
    // The account travels in the device's config: the hub hands it to the vendor's transport.
    values: {
      ...checkedValues(context, connection, body, 'complete'),
      ...(account === undefined ? {} : { account }),
    },
    fromAccount: body.fromAccount,
  });
}

/**
 * The account a device is reached with, checked: one of the vendor's, and only for a connection
 * that has one (D29).
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @param connection - The connection.
 * @param accountId - The account the owner picked, if any.
 * @returns The account's id, or undefined when none is used.
 * @throws {ValidationError} When the connection has no account, or the vendor no such account.
 */
async function accountOfConnection(
  context: IntegrationsContext,
  vendorId: string,
  connection: ConnectionView,
  accountId: string | undefined,
): Promise<string | undefined> {
  if (accountId === undefined) {
    return undefined;
  }

  if (connection.account === null) {
    throw new ValidationError('This connection is not reached through an account', {
      details: { connectionId: connection.id },
    });
  }

  const accounts = await listAccountViews(context.db, vendorId);

  if (!accounts.some((account) => account.id === accountId)) {
    throw new ValidationError("That account is not one of this integration's", {
      details: { vendorId, accountId },
    });
  }

  return accountId;
}

/**
 * Begins checking a device's changed connection (D13): the hub recognises what answers at the
 * new values and refuses another device. The device's own values stand in for the blanks, so a
 * changed address does not mean typing the password again.
 *
 * @param context - The request's collaborators.
 * @param deviceId - The device.
 * @param body - What the owner changed.
 * @returns The first step, and what to save when the flow ends `updated`.
 * @throws {NotFoundError} When no integration device has that id, or its kind is not loaded.
 * @throws {ValidationError} When the values are not what its connection asks.
 */
export async function beginEditPairing(
  context: IntegrationsContext,
  deviceId: string,
  body: DevicePairingBody,
): Promise<{ readonly step: PairingStep; readonly values: JsonObject }> {
  const [row] = await context.db
    .select({
      kind: integrationDeviceColumns.kind,
      connectionId: integrationDeviceColumns.connectionId,
      transportConfig: schema.registry.devices.transportConfig,
    })
    .from(schema.registry.devices)
    .where(and(eq(schema.registry.devices.slug, deviceId), isIntegrationDevice))
    .limit(1);

  if (row === undefined) {
    throw new NotFoundError('No integration device has that id', { details: { deviceId } });
  }

  const { vendor, driver } = await kindOf(context, row.kind);
  const values = checkedValues(
    context,
    connectionOf(vendor, driver, row.connectionId),
    body,
    'partial',
  );
  const step = await beginPairing(context, {
    target: { owner: 'edit', deviceId },
    values: { ...asObject(row.transportConfig), ...values },
    fromAccount: body.fromAccount,
  });

  return { step, values };
}

/**
 * A changed connection's flow with the answers just relayed: checked and sealed by the fields
 * its last step asked, as the hub checks and seals them, kept beside what was sent.
 *
 * @param flow - The flow.
 * @param answers - What the owner answered.
 * @param secretsKey - The installation's key.
 * @returns The flow; unchanged for one that is not a changed connection.
 */
export function withAnswers(
  flow: PairingFlow,
  answers: Record<string, unknown>,
  secretsKey: Buffer,
): PairingFlow {
  if (flow.values === undefined) {
    return flow;
  }

  const group = { constants: {}, fields: [...(flow.asked ?? [])] };
  const checked = setupValueSchema(group, 'complete').safeParse(answers);

  // The hub refused answers that do not parse before this is reached; nothing is kept of them.
  return {
    ...flow,
    values: {
      ...flow.values,
      ...sealSecrets(checked.success ? checked.data : {}, secretKeysOf(group), secretsKey),
    },
  };
}

/**
 * Carries a flow on with the answers to its question.
 *
 * @param context - The request's collaborators.
 * @param flowId - The flow.
 * @param body - What the owner answered, or the action pressed instead.
 * @returns The next step.
 */
export async function answerPairing(
  context: IntegrationsContext,
  flowId: string,
  body: z.output<typeof pairingAnswerBodySchema>,
): Promise<PairingStep> {
  return busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_PAIRING_ANSWER_METHOD),
    {
      flowId,
      answers: body.answers as JsonObject,
      ...(body.action === undefined ? {} : { action: body.action }),
    },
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
