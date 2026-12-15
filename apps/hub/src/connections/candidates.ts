/**
 * What every connection's recognition ends in (ROOT PLAN_INTEGRATIONS_V2.md §5.7, §5.8).
 *
 * A connection's runner - its identify rules, its module, a service's nothing - says who answered
 * at what the owner typed: a {@link Recognised} device, or several. What that turns into is the
 * flow's owner's: adding a device makes each a typed candidate the wizard adopts
 * ({@link candidatesOf}), changing a device's connection checks that the same hardware answered
 * ({@link editCheckOf}). Both read the values the engine hands `finish`, secrets sealed.
 */
import type { JsonObject, PairingStep, SetupField } from '@nebulahome/contracts';
import { isSealed, sealSecrets } from '@nebulahome/db';
import type { Association, SightingIdentity } from '@nebulahome/package-runtime';

import { addressOf } from '../domain/taken.js';
import type { EditedDevice } from '../persistence/devices.js';
import type { LoadedConnection, LoadedVendor } from '../services/bundles.js';
import type { ClaimedFrom, DiscoveryService } from '../services/discovery.js';
import type { OwnerStep, PairingRunner } from '../services/pairing.js';

/** How long recognising the device at an address may take before it fails (§5.3). */
export const RECOGNITION_TIMEOUT_MS = 20_000;

/** One device a connection recognised. */
export type Recognised = {
  /** Who it said it is. */
  readonly identity: SightingIdentity;

  /** The driver and model it names; null when no driver takes what it said. */
  readonly association: Association | null;

  /** What it is added with beyond what was typed: a key a connection module was handed. */
  readonly values?: JsonObject;

  /** What it was recognised from: the probe's answer, or what the module said. */
  readonly claimedFrom?: ClaimedFrom;
};

/**
 * What a flow's owner makes of the devices recognised.
 *
 * @param recognised - The devices, at least one.
 * @param values - What the owner typed and answered, secrets sealed.
 * @returns The flow's last step.
 */
export type OnRecognised = (
  recognised: readonly Recognised[],
  values: JsonObject,
) => Promise<PairingStep>;

/** The connection a flow runs through, and what runs it. */
export type ConnectionContext = {
  readonly vendor: LoadedVendor;
  readonly connection: LoadedConnection;

  /** Where the address is asked and the candidates are kept. */
  readonly discovery: DiscoveryService;

  /** Seals what a module handed over beside what was typed. */
  readonly secretsKey: Buffer;
};

/** Who a device said it is when it said nothing: what a service's device is. */
export const NO_IDENTITY: SightingIdentity = {
  externalId: null,
  name: null,
  modelCode: null,
  swVersion: null,
  mac: null,
  serialNumber: null,
  parent: null,
  hwVersion: null,
  manufacturer: null,
  needsPassword: false,
};

/**
 * The keys of the fields that are secrets.
 *
 * @param fields - The fields.
 * @returns Their keys.
 */
export function secretKeysOf(fields: readonly SetupField[]): string[] {
  return fields.filter((field) => field.type === 'secret').map((field) => field.key);
}

/**
 * The driver and model of a device recognised without one (D2): the connection's first driver,
 * every model of its drivers to choose from, the one model when there is only one. A service's
 * device is always this: its connection has exactly one driver.
 *
 * @param vendor - The vendor.
 * @param connection - The connection.
 * @returns The association; its driver is the one the model the owner picks names (F4).
 * @throws {Error} When the connection reaches no driver that loaded.
 */
export function unknownModelOf(vendor: LoadedVendor, connection: LoadedConnection): Association {
  const drivers = vendor.drivers.filter((driver) => connection.driverIds.includes(driver.driverId));
  const [first] = drivers;

  if (first === undefined) {
    throw new Error(`${connection.file.id} reaches no driver that loaded`);
  }

  const choices = [
    ...new Set(
      drivers.flatMap((driver) =>
        driver.manifest.models.length > 0 ? driver.manifest.models : [driver.driverName],
      ),
    ),
  ].slice(0, 64);

  return {
    driverId: first.driverId,
    model: choices.length === 1 ? (choices[0] ?? null) : null,
    modelChoices: choices,
  };
}

/**
 * Keeps every device recognised as a typed candidate: what adding a device through a connection
 * ends in. The candidate lists how it is reached without a secret; what it is added with - the
 * connection's constants, what was typed and answered, what the module handed over - stays
 * sealed in the hub until `svc.hub.discovered_config` serves it at adoption.
 *
 * @param context - The connection.
 * @returns The owner's half of `connected`.
 */
export function candidatesOf(context: ConnectionContext): OnRecognised {
  const { vendor, connection, discovery, secretsKey } = context;
  const secrets = secretKeysOf(connection.fields);

  return async (recognised, values) => {
    if (recognised.length === 0) {
      return {
        kind: 'failed',
        message: 'Nothing was found at this address',
        canAddAnyway: true,
      };
    }

    const config = { ...connection.constants, ...values };
    const listed = Object.fromEntries(
      Object.entries(config).filter(([key, value]) => !secrets.includes(key) && !isSealed(value)),
    );
    const candidates = await Promise.all(
      recognised.map(async (device) =>
        discovery.addTyped({
          vendorId: vendor.manifest.id,
          connectionId: connection.file.id,
          identity: device.identity,
          association: device.association ?? unknownModelOf(vendor, connection),
          transportConfig: listed,
          // Every value a module handed over is sealed: a key the device gave is a secret
          // whether or not a field of the connection names it.
          adoptConfig: {
            ...config,
            ...sealSecrets(device.values ?? {}, Object.keys(device.values ?? {}), secretsKey),
          },
          ...(device.claimedFrom === undefined ? {} : { claimedFrom: device.claimedFrom }),
        }),
      ),
    );

    return { kind: 'connected', result: { type: 'candidates', candidates } };
  };
}

/**
 * Checks that what answered at a device's changed connection is that device (D13): the same
 * `externalId`, or any device for one never identified. The hub only checks; `api` saves the
 * values it sent, with the answers it relayed, and restarts the device (F4), since the hub may not
 * write the device's row. What the hub filled from an account `api` never saw, so it travels back,
 * sealed, in the result.
 *
 * @param device - The device being changed.
 * @param fillable - The keys of the connection's fields an account can fill (`fromAccount`).
 * @returns The owner's half of `connected`.
 */
export function editCheckOf(device: EditedDevice, fillable: readonly string[] = []): OnRecognised {
  return (recognised, values) => {
    const [first] = recognised;

    if (
      device.externalId === null ||
      recognised.some((each) => each.identity.externalId === device.externalId)
    ) {
      return Promise.resolve({
        kind: 'connected',
        result: {
          type: 'updated',
          deviceId: device.deviceId,
          values: Object.fromEntries(
            Object.entries(values).filter(([key]) => fillable.includes(key)),
          ),
        },
      });
    }

    const other =
      first?.identity.name ??
      first?.association?.model ??
      first?.identity.modelCode ??
      'something else';

    return Promise.resolve({
      kind: 'failed',
      message: `This address is another device (${other})`,
      canAddAnyway: false,
    });
  };
}

/**
 * The address a configuration reaches, for a message.
 *
 * @param config - The configuration.
 * @returns The host, or a stand-in when it names none.
 */
export function placeOf(config: JsonObject): string {
  return addressOf(config) ?? 'this address';
}

/** A field to take from an account, and what asks the account for it. */
export type AccountField = {
  readonly field: SetupField;

  /**
   * Asks the account for the field's value.
   *
   * @param signal - Ends the question.
   * @returns The value; null when the account has none.
   */
  readonly fill: (signal: AbortSignal) => Promise<string | null>;
};

/**
 * A runner that first fills the fields the owner chose to take from an account (`fromAccount`,
 * §5.6), then runs as it would with them typed. What was filled is added to what `finish` keeps,
 * sealed when the field is a secret.
 *
 * @param runner - The runner.
 * @param fields - The fields to fill, each with what asks the account for it.
 * @param secretsKey - Seals a filled secret.
 * @returns The runner that fills first; the runner itself when there is nothing to fill.
 */
export function fillingFromAccount(
  runner: PairingRunner,
  fields: readonly AccountField[],
  secretsKey: Buffer,
): PairingRunner {
  if (fields.length === 0) {
    return runner;
  }

  const secrets = secretKeysOf(fields.map(({ field }) => field));
  const { poll } = runner;
  let filled: JsonObject = {};

  /**
   * Adds what was filled to what a `connected` step keeps.
   *
   * @param step - The step.
   * @returns It, finishing with what was filled.
   */
  const withFilled = (step: OwnerStep): OwnerStep =>
    step.kind === 'connected'
      ? {
          kind: 'connected',

          /**
           * Finishes with what was filled beside what was typed.
           *
           * @param values - What was typed and answered, sealed.
           * @returns The last step.
           */
          finish: async (values) =>
            step.finish({ ...values, ...sealSecrets(filled, secrets, secretsKey) }),
        }
      : step;

  return {
    ...runner,

    /**
     * Fills the fields, then begins with them.
     *
     * @param values - What was typed, opened.
     * @param signal - Ends the step.
     * @returns Where it stands.
     */
    begin: async (values, signal) => {
      for (const { field, fill } of fields) {
        // One after another: the account's cloud is asked once at a time.
        // eslint-disable-next-line no-await-in-loop -- see above
        const value = await fill(signal);

        if (value === null) {
          return {
            kind: 'failed',
            field: field.key,
            message: 'The account has no value for this field; type it',
            canAddAnyway: false,
          };
        }

        filled = { ...filled, [field.key]: value };
      }

      return withFilled(await runner.begin({ ...values, ...filled }, signal));
    },

    /**
     * Carries on after a question.
     *
     * @param pending - What the last step kept.
     * @param answers - The answers, opened.
     * @param signal - Ends the step.
     * @param action - The action pressed instead of answering.
     * @returns Where it stands.
     */
    answer: async (pending, answers, signal, action) =>
      withFilled(await runner.answer(pending, answers, signal, action)),
    ...(poll === undefined
      ? {}
      : {
          /**
           * Asks whether what a `link` step waits for happened.
           *
           * @param pending - What the last step kept.
           * @param signal - Ends the step.
           * @returns Where it stands.
           */
          poll: async (pending: JsonObject, signal: AbortSignal) =>
            withFilled(await poll(pending, signal)),
        }),
  };
}
