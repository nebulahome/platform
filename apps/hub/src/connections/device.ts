/**
 * A `device` connection: one address, one device (ROOT PLAN_INTEGRATIONS_V2.md §5.3, §5.7).
 *
 * The device at what the owner typed is recognised by the connection's `identify`: its rules -
 * the probe discovery asks a device it heard, read the same way, and `ask` for a field the answer
 * says is wanted - or the vendor's own module, whose steps run as they come. A `gateway` is
 * recognised the same way (`gateway.ts`).
 */
import { normalizeMac, ValidationError, type JsonObject } from '@nebulahome/contracts';
import {
  associateModel,
  conditionHolds,
  type ConnectionDevice,
  type ConnectionModule,
  type ConnectionModuleStep,
  type IdentifyRules,
} from '@nebulahome/package-runtime';

import type { OwnerStep, PairingRunner } from '../services/pairing.js';

import {
  placeOf,
  RECOGNITION_TIMEOUT_MS,
  type ConnectionContext,
  type OnRecognised,
  type Recognised,
} from './candidates.js';

/**
 * Whether a field has no value.
 *
 * @param value - What was typed, if anything.
 * @returns True when nothing was.
 */
function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

/**
 * Recognises the device at an address by the connection's identify rules: the probe, read as
 * discovery reads a device it heard, the drivers' own claims having the last word. Several
 * transports' probes would run side by side; the rules have one probe.
 *
 * @param context - The connection.
 * @param rules - Its identify rules.
 * @param onRecognised - What the flow's owner makes of the device.
 * @returns The runner.
 * @throws {ValidationError} When the rules do not probe: a typed address has no announcement.
 */
function rulesRunner(
  context: ConnectionContext,
  rules: IdentifyRules,
  onRecognised: OnRecognised,
): PairingRunner {
  const { vendor, connection, discovery } = context;
  const vendorId = vendor.manifest.id;
  const { probe } = rules;

  if (probe === undefined) {
    throw new ValidationError('This connection cannot recognise a device at an address', {
      details: { vendorId, connectionId: connection.file.id },
    });
  }

  /**
   * Asks the address, then asks the owner what the answer says is wanted, then recognises.
   *
   * @param values - What the owner typed and answered, secrets opened.
   * @param signal - Ends the step.
   * @returns Where it stands.
   */
  const recognise = async (values: JsonObject, signal: AbortSignal): Promise<OwnerStep> => {
    const config = { ...connection.constants, ...values };
    const found = await discovery.probeAt(vendorId, probe, config, signal);

    if (found === undefined) {
      return {
        kind: 'failed',
        message: `Nothing answered at ${placeOf(config)}`,
        canAddAnyway: true,
      };
    }

    const wanted = rules.ask?.find(
      (ask) =>
        conditionHolds(ask.when, found.payload) && ask.fields.some((key) => isEmpty(values[key])),
    );

    if (wanted !== undefined) {
      return {
        kind: 'ask',
        message: wanted.message,
        // Required: an empty answer would only ask again.
        fields: connection.fields
          .filter((field) => wanted.fields.includes(field.key))
          .map((field) => ({ ...field, isRequired: true })),
        pending: values,
      };
    }

    const read = discovery.recognise(vendorId, connection.file.id, found);

    if (read === undefined) {
      throw new Error(`${vendorId} ${connection.file.id} has no plan to read the answer with`);
    }

    return {
      kind: 'connected',

      /**
       * Hands the device to the flow's owner.
       *
       * @param sealed - What was typed and answered, sealed.
       * @returns The last step.
       */
      finish: async (sealed) =>
        onRecognised(
          [{ ...read, claimedFrom: { deviceKey: found.deviceKey, descriptor: found.payload } }],
          sealed,
        ),
    };
  };

  return {
    vendorId,
    stepTimeoutMs: RECOGNITION_TIMEOUT_MS,
    canAddAnywayOnError: true,
    begin: recognise,

    /**
     * Asks the address again with the answers: a password may be what the device answers with.
     *
     * @param pending - What was typed before.
     * @param answers - The answers, opened.
     * @param signal - Ends the step.
     * @returns Where it stands.
     */
    answer: async (pending, answers, signal) => recognise({ ...pending, ...answers }, signal),
  };
}

/**
 * Who a device a module recognised is, as the drivers' model codes name it (the module's devices
 * say a model code, and have no probe answer for a driver's claim to read).
 *
 * @param context - The connection.
 * @param device - What the module said.
 * @returns The device recognised; no association when no driver maps its code.
 */
function recognisedOf(context: ConnectionContext, device: ConnectionDevice): Recognised {
  const { plan } = context.connection;

  return {
    identity: {
      externalId: device.externalId,
      name: device.name ?? null,
      modelCode: device.modelCode,
      swVersion: device.swVersion ?? null,
      mac: normalizeMac(device.mac),
      serialNumber: device.serialNumber ?? null,
      parent: device.parent ?? null,
      hwVersion: device.hwVersion ?? null,
      manufacturer: device.manufacturer ?? null,
      needsPassword: false,
    },
    association: plan === undefined ? null : associateModel(plan, device.modelCode),
    ...(device.values === undefined ? {} : { values: device.values }),
    claimedFrom: { descriptor: device },
  };
}

/**
 * Runs the vendor's own recognition module, one step at a time.
 *
 * @param context - The connection.
 * @param module - Its identify module.
 * @param onRecognised - What the flow's owner makes of the devices.
 * @returns The runner.
 */
function moduleRunner(
  context: ConnectionContext,
  module: ConnectionModule,
  onRecognised: OnRecognised,
): PairingRunner {
  const { poll } = module;

  /**
   * Turns what the module answered into the engine's step.
   *
   * @param step - What it answered.
   * @returns The step.
   */
  const ownerStep = (step: ConnectionModuleStep): OwnerStep =>
    step.kind === 'connected'
      ? {
          kind: 'connected',

          /**
           * Hands the devices to the flow's owner.
           *
           * @param sealed - What was typed and answered, sealed.
           * @returns The last step.
           */
          finish: async (sealed) =>
            onRecognised(
              step.devices.map((device) => recognisedOf(context, device)),
              sealed,
            ),
        }
      : step;

  return {
    vendorId: context.vendor.manifest.id,
    stepTimeoutMs: RECOGNITION_TIMEOUT_MS,
    canAddAnywayOnError: true,

    /**
     * Has the module recognise what was typed.
     *
     * @param values - What was typed, opened.
     * @param signal - Ends the step.
     * @returns Where it stands.
     */
    begin: async (values, signal) => ownerStep(await module.identify(values, { signal })),

    /**
     * Carries the module on after a question.
     *
     * @param pending - What the module kept.
     * @param answers - The answers, opened.
     * @param signal - Ends the step.
     * @param action - The action pressed instead of answering.
     * @returns Where it stands.
     */
    answer: async (pending, answers, signal, action) =>
      ownerStep(
        await module.answer(pending, answers, {
          signal,
          ...(action === undefined ? {} : { action }),
        }),
      ),
    ...(poll === undefined
      ? {}
      : {
          /**
           * Asks the module whether what a `link` step waits for happened.
           *
           * @param pending - What the module kept.
           * @param signal - Ends the step.
           * @returns Where it stands.
           */
          poll: async (pending: JsonObject, signal: AbortSignal) =>
            ownerStep(await poll(pending, { signal })),
        }),
  };
}

/**
 * What recognises the device at an address through a `device` connection: its rules, or its
 * module.
 *
 * @param context - The connection.
 * @param onRecognised - What the flow's owner makes of the devices.
 * @returns The runner.
 * @throws {ValidationError} When the connection cannot recognise a device at an address.
 */
export function deviceRunner(
  context: ConnectionContext,
  onRecognised: OnRecognised,
): PairingRunner {
  const { file, identifyModule } = context.connection;

  if (identifyModule !== undefined) {
    return moduleRunner(context, identifyModule, onRecognised);
  }

  const rules =
    (file.kind === 'device' || file.kind === 'gateway') &&
    file.identify !== undefined &&
    !('module' in file.identify)
      ? file.identify
      : undefined;

  if (rules === undefined) {
    throw new ValidationError('This connection cannot recognise a device at an address', {
      details: { vendorId: context.vendor.manifest.id, connectionId: file.id },
    });
  }

  return rulesRunner(context, rules, onRecognised);
}
