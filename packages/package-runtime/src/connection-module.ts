/**
 * A connection's recognition written as code: `identify: { "module": "./identify.js" }` in a
 * `connection.json` (ROOT PLAN_INTEGRATIONS_V2.md §5.7).
 *
 * For a device the identify rules cannot read - one that wants a button pressed, a code typed, or
 * that has no model to report - the vendor writes the steps, with {@link defineConnection}. The
 * hub runs them as one pairing flow: each call answers a {@link ConnectionModuleStep}, the same
 * step names an account's sign-in answers (`ask`, `link`, `connected`, `failed`), and what the
 * module keeps between steps (`pending`) the hub holds in memory only, since it may hold a
 * password.
 */
import type { JsonObject, PairingAction, SetupField } from '@nebulahome/contracts';

import type { BundleSdk } from './sdk.js';

/**
 * A device a connection module recognised. Also the payload every listener without identify rules
 * reports a device in - a cloud's, a gateway's children's - so there is one device shape (`Sighting`).
 */
export type ConnectionDevice = {
  /** What makes it the same device next time: a MAC, a serial, the cloud's id for it. */
  readonly externalId: string;

  /** What the hardware calls its model, looked up in the drivers' `modelCodes`; null when it does not say. */
  readonly modelCode: string | null;

  readonly name?: string;
  readonly mac?: string;
  readonly serialNumber?: string;
  readonly swVersion?: string;
  readonly hwVersion?: string;

  /** Who made it, when not the vendor. */
  readonly manufacturer?: string;

  /** The `externalId` of the device it is reached through: the gateway that listed it. */
  readonly parent?: string;

  /** What the device is added with beyond what was typed: a key the module was handed. */
  readonly values?: JsonObject;
};

/**
 * The device wants something more - a password, a user - asked with these fields. `pending` is
 * whatever the module needs to carry on; it comes back with the answers.
 *
 * `actions` are buttons under the fields, for what the owner may do instead of answering: have
 * another code sent. One pressed comes back to `answer` as `context.action`, with no answers. A
 * platform older than the SDK 2.0.1 does not show them, so a flow must be able to go on without.
 */
export type ModuleAskStep = {
  readonly kind: 'ask';
  readonly message: string;
  readonly fields: readonly SetupField[];
  readonly actions?: readonly PairingAction[];
  readonly pending: JsonObject;
};

/**
 * Something to do elsewhere - press the bridge's button, approve on a page - asked again every
 * `pollMs`; `url` when there is a page to open, `code` when there is one to show.
 */
export type ModuleLinkStep = {
  readonly kind: 'link';
  readonly message: string;
  readonly url?: string;
  readonly code?: string;
  readonly pollMs: number;
  readonly pending: JsonObject;
};

/** Where a recognition stands, as the module answers it. */
export type ConnectionModuleStep =
  | ModuleAskStep
  | ModuleLinkStep
  /** Done: the device at the address, or the gateway and nothing else yet. */
  | { readonly kind: 'connected'; readonly devices: readonly ConnectionDevice[] }
  /**
   * It did not work, and why: `field` is the one to correct, when one is to blame;
   * `canAddAnyway` when the device did not answer and may only be asleep.
   */
  | {
      readonly kind: 'failed';
      readonly message: string;
      readonly field?: string;
      readonly canAddAnyway: boolean;
    };

/** What a step is handed beside its arguments. */
export type ConnectionStepContext = {
  /** Ends the step: the owner gave up, or it took too long. */
  readonly signal: AbortSignal;
};

/** What `answer` is handed beside its arguments, in a connection's module and an account's alike. */
export type ModuleAnswerContext = {
  /** Ends the step: the owner gave up, or it took too long. */
  readonly signal: AbortSignal;

  /** The action pressed instead of answering, by its id; absent when the fields were answered. */
  readonly action?: string;
};

/** What recognising a device of a connection does, as its module writes it. */
export type ConnectionModule = {
  /**
   * Recognises the device with what the owner typed, secrets opened.
   *
   * @returns Where it stands.
   */
  readonly identify: (
    values: JsonObject,
    context: ConnectionStepContext,
  ) => Promise<ConnectionModuleStep>;

  /**
   * Carries on after a question, with its answers or the action pressed instead (`context.action`).
   *
   * @returns Where it stands now; the same question again, with why, for a wrong answer.
   */
  readonly answer: (
    pending: JsonObject,
    answers: JsonObject,
    context: ModuleAnswerContext,
  ) => Promise<ConnectionModuleStep>;

  /**
   * Asks whether what a `link` step waits for has happened.
   *
   * @returns `link` again while it has not.
   */
  readonly poll?: (
    pending: JsonObject,
    context: ConnectionStepContext,
  ) => Promise<ConnectionModuleStep>;
};

/**
 * Declares how a connection's devices are recognised. The identity function, as `defineAccount`
 * is: what it adds is the type, for a module written in JavaScript.
 *
 * @param module - The steps.
 * @returns The same steps.
 */
export function defineConnection(module: ConnectionModule): ConnectionModule {
  return module;
}

/** What a connection module default-exports: a function of the SDK. */
export type ConnectionFactory = (sdk: BundleSdk) => ConnectionModule;
