/**
 * A pairing flow under test: what the Add device wizard's Recognition step makes of what the owner
 * typed, by one of the vendor's connections (ROOT PLAN_INTEGRATIONS_V2.md §5.7).
 *
 * A connection with identify rules is run as the hub runs them: the probe is answered by the test
 * instead of the network, an `ask` whose `when` holds and one of whose fields has no value is a
 * question - answered with the test's next answers, then the device is probed again - and the
 * identity read off the answer is the device `connected`. A connection with an identify module is
 * run through its own `identify`, `answer` and `poll`.
 */
import type { JsonObject } from '@nebulahome/contracts';
import {
  conditionHolds,
  identifySighting,
  type ConnectionDevice,
  type ConnectionModuleStep,
  type DiscoveryProbe,
  type LoadedConnection,
  type LoadedVendor,
} from '@nebulahome/package-runtime';

/** How long the whole Recognition step may take, as the hub allows. */
const RECOGNITION_TIMEOUT_MS = 20_000;

/** The most steps one flow takes before the test is told it goes round in circles. */
const MAXIMUM_STEPS = 16;

/** What a pairing flow under test is run with. */
export type ConnectOptions = {
  /** The connection; the vendor's only one that recognises a device at an address when not said. */
  readonly connection?: string;

  /**
   * What the device answers the identify rules' probe: the answer, or a function of the probe and
   * the values it is asked with - asked again after each question. Undefined or null when nothing
   * answers. Not used for a connection with an identify module, which reaches the device itself.
   */
  readonly answer?: unknown;

  /** What the owner answers each question (`ask`), in turn; the flow stops at a question left. */
  readonly answers?: readonly JsonObject[];

  /** How many times a `link` step is asked again before the flow stops there: 3 when not said. */
  readonly polls?: number;
};

/**
 * The connection a flow runs through.
 *
 * @param vendor - The vendor.
 * @param connectionId - The one named, if any.
 * @returns The connection.
 * @throws {Error} When there is no such connection, or several and none is named.
 */
function connectionOf(vendor: LoadedVendor, connectionId: string | undefined): LoadedConnection {
  const candidates = vendor.connections.filter((connection) =>
    connectionId === undefined
      ? (connection.file.kind === 'device' || connection.file.kind === 'gateway') &&
        connection.file.identify !== undefined
      : connection.file.id === connectionId,
  );
  const [only, other] = candidates;

  if (only === undefined || other !== undefined) {
    throw new Error(
      only === undefined
        ? `${vendor.manifest.id} has no connection ${connectionId ?? 'that recognises a device at an address'} that loaded`
        : `${vendor.manifest.id} has several connections that recognise a device (${candidates.map((each) => each.file.id).join(', ')}): name the one to run`,
    );
  }

  return only;
}

/**
 * Runs a connection's identify module.
 *
 * @param connection - The connection.
 * @param values - What the owner typed.
 * @param options - The answers, and how often to poll.
 * @returns Every step, in order.
 */
async function runModule(
  connection: LoadedConnection,
  values: JsonObject,
  options: ConnectOptions,
): Promise<ConnectionModuleStep[]> {
  const module = connection.identifyModule;
  const context = { signal: AbortSignal.timeout(RECOGNITION_TIMEOUT_MS) };
  const answers = [...(options.answers ?? [])];
  let polls = options.polls ?? 3;
  const steps: ConnectionModuleStep[] = [];
  let step = await module?.identify(values, context);

  while (step !== undefined && steps.length < MAXIMUM_STEPS) {
    steps.push(step);

    const next: JsonObject | undefined = step.kind === 'ask' ? answers.shift() : undefined;

    if (step.kind === 'ask' && next !== undefined) {
      // One after another: each step is the answer to the one before.
      // eslint-disable-next-line no-await-in-loop -- see above
      step = await module?.answer(step.pending, next, context);
    } else if (step.kind === 'link' && polls > 0 && module?.poll !== undefined) {
      polls -= 1;
      // eslint-disable-next-line no-await-in-loop -- see above
      step = await module.poll(step.pending, context);
    } else {
      step = undefined;
    }
  }

  return steps;
}

/**
 * Runs a connection's identify rules, the probe answered by the test.
 *
 * @param connection - The connection.
 * @param values - What the owner typed.
 * @param options - The device's answer, and the owner's.
 * @returns Every step, in order.
 * @throws {Error} When the connection has no rules that probe.
 */
function runRules(
  connection: LoadedConnection,
  values: JsonObject,
  options: ConnectOptions,
): ConnectionModuleStep[] {
  const { file, plan } = connection;
  const rules =
    (file.kind === 'device' || file.kind === 'gateway') &&
    file.identify !== undefined &&
    !('module' in file.identify)
      ? file.identify
      : undefined;
  const probe: DiscoveryProbe | undefined = rules?.probe;

  if (rules === undefined || probe === undefined || plan === undefined) {
    throw new Error(`${file.id} has no identify rules that probe a device at an address`);
  }

  const answers = [...(options.answers ?? [])];
  const steps: ConnectionModuleStep[] = [];
  let current: JsonObject = { ...connection.constants, ...values };

  while (steps.length < MAXIMUM_STEPS) {
    const answer: unknown =
      typeof options.answer === 'function'
        ? (options.answer as (asked: DiscoveryProbe, typed: JsonObject) => unknown)(probe, current)
        : options.answer;

    if (answer === undefined || answer === null) {
      const field = connection.fields[0]?.key;

      steps.push({
        kind: 'failed',
        message: 'Nothing answered at this address.',
        ...(field === undefined ? {} : { field }),
        canAddAnyway: true,
      });

      return steps;
    }

    const asked = (rules.ask ?? []).find(
      (ask) =>
        conditionHolds(ask.when, answer) &&
        ask.fields.some((key) => current[key] === undefined || current[key] === ''),
    );

    if (asked !== undefined) {
      steps.push({
        kind: 'ask',
        message: asked.message,
        fields: connection.fields.filter((field) => asked.fields.includes(field.key)),
        pending: current,
      });

      const next = answers.shift();

      if (next === undefined) {
        return steps;
      }

      current = { ...current, ...next };
      continue;
    }

    const identity = identifySighting(plan, answer);
    const externalId = identity.externalId ?? identity.mac;

    if (externalId === null) {
      steps.push({
        kind: 'failed',
        message: 'The device answered without saying who it is.',
        canAddAnyway: false,
      });

      return steps;
    }

    const device: ConnectionDevice = {
      externalId,
      modelCode: identity.modelCode,
      ...(identity.name === null ? {} : { name: identity.name }),
      ...(identity.mac === null ? {} : { mac: identity.mac }),
      ...(identity.serialNumber === null ? {} : { serialNumber: identity.serialNumber }),
      ...(identity.swVersion === null ? {} : { swVersion: identity.swVersion }),
      ...(identity.parent === null ? {} : { parent: identity.parent }),
    };

    steps.push({ kind: 'connected', devices: [device] });

    return steps;
  }

  return steps;
}

/**
 * Runs the pairing flow of one of a vendor's connections with what the owner typed.
 *
 * @param vendor - The vendor, loaded with `loadIntegration`.
 * @param values - What the owner typed in the connection's fields.
 * @param options - The connection, the device's answer to the probe, the owner's answers.
 * @returns Every step the flow took, in order: the last is `connected`, `failed`, or the question
 * or link the flow stopped at.
 * @throws {Error} When there is no such connection, or it recognises no device at an address.
 */
export async function connectWith(
  vendor: LoadedVendor,
  values: JsonObject,
  options: ConnectOptions = {},
): Promise<ConnectionModuleStep[]> {
  const connection = connectionOf(vendor, options.connection);

  return connection.identifyModule === undefined
    ? runRules(connection, values, options)
    : runModule(connection, values, options);
}
