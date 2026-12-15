/**
 * Pairing: the one conversation the hub has with the owner to sign in to an account, to recognise
 * a device at an address, to pair a gateway, or to check a changed connection. It is a flow of
 * steps, because the other side decides how it goes: a device asks for a password only when it has
 * one, a bridge wants its button pressed, a cloud emails a code. Each request is answered with the
 * next step; the flow and what it holds (the password among it) live only in the hub's memory, for
 * a quarter of an hour after its last step.
 */
import { z } from 'zod';

import { connectionIdSchema } from './connections.js';
import { discoveredDeviceSchema } from './discovery.js';
import { integrationAccountViewSchema } from './integration-accounts.js';
import { setupFieldSchema } from './integration-setup.js';
import { jsonObjectSchema } from './json.js';

/** `svc.hub.pairing_begin`: start a flow. */
export const HUB_PAIRING_BEGIN_METHOD = 'pairing_begin';

/** `svc.hub.pairing_answer`: answer what a step asked. */
export const HUB_PAIRING_ANSWER_METHOD = 'pairing_answer';

/** `svc.hub.pairing_poll`: ask whether what a `link` step waits for has happened. */
export const HUB_PAIRING_POLL_METHOD = 'pairing_poll';

/** `svc.hub.pairing_cancel`: forget a flow. */
export const HUB_PAIRING_CANCEL_METHOD = 'pairing_cancel';

/** What `connected` ended in. */
export const pairingResultSchema = z.discriminatedUnion('type', [
  /** An account signed in. */
  z.object({ type: z.literal('account'), account: integrationAccountViewSchema }),

  /** The device (or the gateway) recognised, ready to adopt. */
  z.object({ type: z.literal('candidates'), candidates: z.array(discoveredDeviceSchema).min(1) }),

  /**
   * A changed connection checked: the same hardware answered. `values` holds what the hub filled
   * from an account (`fromAccount`), secrets sealed, for `api` to save beside what it sent; `api`
   * empties it before the step reaches a browser.
   */
  z.object({
    type: z.literal('updated'),
    deviceId: z.string().min(1).max(64),
    values: jsonObjectSchema.default({}),
  }),
]);

/** What `connected` ended in. */
export type PairingResult = z.output<typeof pairingResultSchema>;

/**
 * Something else the owner may do about a question than answer it, as a button under its fields:
 * have another code sent. Pressing it carries the flow on without the fields.
 */
export const pairingActionSchema = z.object({
  /** What the module is told was pressed. */
  id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/u),

  /** What the button says. */
  label: z.string().min(1).max(64),
});

/** Something else the owner may do about a question than answer it. */
export type PairingAction = z.output<typeof pairingActionSchema>;

/**
 * Where a flow stands: what the interface shows next.
 *
 * - `ask`: more fields (a password, a user, a code the cloud emailed), answered under `flowId`, and
 *   the `actions` offered beside answering, when there are any.
 * - `link`: something to do elsewhere (press the bridge button, approve on a page); the interface
 *   opens `url` when there is one, shows `code` when there is one, and polls every `pollMs`.
 * - `connected`: done, with its result.
 * - `failed`: over, and why; `field` names the field to correct; `canAddAnyway` when the device did
 *   not answer and may only be asleep.
 */
export const pairingStepSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ask'),
    flowId: z.uuid(),
    message: z.string().min(1).max(1024),
    fields: z.array(setupFieldSchema).min(1).max(8),
    actions: z.array(pairingActionSchema).max(3).optional(),
  }),
  z.object({
    kind: z.literal('link'),
    flowId: z.uuid(),
    message: z.string().min(1).max(1024),
    url: z.url().max(2048).optional(),
    code: z.string().max(64).optional(),
    pollMs: z.int().min(1000).max(60_000),
  }),
  z.object({ kind: z.literal('connected'), result: pairingResultSchema }),
  z.object({
    kind: z.literal('failed'),
    message: z.string().min(1).max(1024),
    field: z.string().max(64).optional(),
    canAddAnyway: z.boolean(),
  }),
]);

/** Where a flow stands. */
export type PairingStep = z.output<typeof pairingStepSchema>;

/** Whose flow it is: what `connected` does. */
export const pairingOwnerSchema = z.discriminatedUnion('owner', [
  /** Sign in to an account of a vendor. */
  z.object({ owner: z.literal('account'), vendorId: z.string().min(1).max(64) }),

  /** Recognise a device of a vendor through one of its connections. */
  z.object({
    owner: z.literal('connection'),
    vendorId: z.string().min(1).max(64),
    connectionId: connectionIdSchema,
  }),

  /** Check a device's changed connection: the same hardware must answer. */
  z.object({ owner: z.literal('edit'), deviceId: z.string().min(1).max(64) }),
]);

/** Whose flow it is. */
export type PairingOwner = z.output<typeof pairingOwnerSchema>;

/**
 * `svc.hub.pairing_begin`: whose flow, what the owner typed (secrets sealed by `api`), and the
 * fields the owner chose to take from an account (`fromAccount`, §5.6), as field key to account id.
 */
export const pairingBeginRequestSchema = z.strictObject({
  target: pairingOwnerSchema,
  values: jsonObjectSchema,
  fromAccount: z.record(z.string().min(1).max(64), z.string().min(1).max(256)).default({}),
});

/** `svc.hub.pairing_begin`. */
export type PairingBeginRequest = z.output<typeof pairingBeginRequestSchema>;

/** `svc.hub.pairing_answer`: the answers, or the `action` pressed instead of giving them. */
export const pairingAnswerRequestSchema = z.strictObject({
  flowId: z.uuid(),
  answers: jsonObjectSchema,
  action: pairingActionSchema.shape.id.optional(),
});

/** `svc.hub.pairing_answer`. */
export type PairingAnswerRequest = z.output<typeof pairingAnswerRequestSchema>;

/** `svc.hub.pairing_poll` and `svc.hub.pairing_cancel`: which flow. */
export const pairingFlowRequestSchema = z.strictObject({ flowId: z.uuid() });

/** `svc.hub.pairing_poll` and `svc.hub.pairing_cancel`. */
export type PairingFlowRequest = z.output<typeof pairingFlowRequestSchema>;
