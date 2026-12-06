/**
 * Hearing from the device an instance was added for, and having `core` complete its row.
 *
 * An owner adds a device by its address. The address says where to listen, not what is there:
 * the serial a printer announces on its broker, the id a relay answers a probe with, is what
 * the row needs before the device has entities. So a started instance listens - with the same
 * scan its transport uses to find things - takes the first device its integration claims,
 * asks `core` to write the serial, the claim and the entities against the row the API created,
 * and binds it. One device per instance: a second one answering is logged and left alone.
 *
 * `core` stays the only writer of the registry. What is asked of it here is an update of a row
 * the API wrote, which is why a row that is not there is an error the loop stops on rather than
 * one it retries: nothing this service can do will make the row appear.
 *
 * Not every device answers on its own. A P1 or an A1 printer reports on change and when asked,
 * and it cannot be asked before its serial is known - so a pass that hears nothing is followed
 * by another almost at once, and only a pass that failed waits the longer while.
 */
import { delay, type BusClient } from '@nebulahome/bus';
import {
  busSubjects,
  CORE_REGISTER_METHOD,
  CORE_SERVICE,
  duplicateOf,
  NotFoundError,
  registerDeviceReplySchema,
  type EntityId,
  type JsonObject,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';
import type { Claim, Integration, Registry, Transport } from '@nebulahome/package-runtime';

import { bindingOf, describeDevice, type DeviceBinding } from '../domain/devices.js';
import { configOf } from '../persistence/devices.js';

/** One started instance whose device is not bound yet, as identification needs to see it. */
export type IdentifiableInstance = {
  readonly instanceId: string;
  readonly integration: Integration;
  readonly options: JsonObject;
  readonly transportId: string;

  /** The transport's settings, secrets opened. */
  readonly transportConfig: JsonObject;

  /**
   * What the row already says the device is, when it was identified before and could not be
   * bound from what was kept. Null for a device nothing has been heard from yet.
   */
  readonly expectedExternalId: string | null;

  /**
   * Reached through a `service` connection: a place or a price zone, nothing on the network that
   * answers for itself. Its id is the one it was added with, so it is bound without listening.
   */
  readonly isService?: boolean;

  /** The connection it was added through; null for a device of a broker, or added before them. */
  readonly connectionId?: string | null;
};

/**
 * Finds a declarative driver's device through its connection: the sighting that recognised it,
 * or its connection's probe at the address it was added with.
 */
export type ConnectionClaimer = (
  instance: IdentifiableInstance,
  signal: AbortSignal,
) => Promise<Claim | undefined>;

/** What identification needs. */
export type IdentificationOptions = {
  readonly client: BusClient;
  readonly transports: Registry<Transport>;
  readonly logger: PlatformLogger;

  /** How long one pass listens before it is counted as having heard nothing. */
  readonly attemptTimeoutMs: number;

  /** How long to wait after a pass that failed - the transport threw, `core` did not answer. */
  readonly retryMs: number;

  /** How long to wait after a pass that heard nothing. Short, for the printers that only answer when asked. */
  readonly pauseMs?: number;

  /**
   * How a declarative driver's device is claimed, since it does not claim by scanning. Without it
   * such a device is never bound.
   */
  readonly claimThroughConnection?: ConnectionClaimer;
};

/** What identifying a device produced. */
export type Identified = {
  readonly binding: DeviceBinding;
  readonly externalId: string;
  readonly entityIds: readonly EntityId[];

  /** The entities `core` wrote for the first time: all of them on a device's first identification. */
  readonly createdEntityIds: readonly EntityId[];
};

/** How long to wait after a pass that heard nothing, when the caller does not say. */
const DEFAULT_PAUSE_MS = 1000;

/** How many of a payload's top-level scalars a log line shows. */
const SUMMARY_FIELDS = 12;

/** How long a summarised string may be. */
const SUMMARY_LENGTH = 64;

/**
 * The top-level scalars of what a device answered, for a log line.
 *
 * Not the payload: a status is kilobytes, and a log line is read by a person looking for the
 * model string a claim compares against.
 *
 * @param payload - What the scan saw.
 * @returns Up to a dozen top-level strings, numbers and booleans, strings cut short.
 */
function summarise(payload: unknown): Record<string, string | number | boolean> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return {};
  }

  const summary: Record<string, string | number | boolean> = {};

  for (const [key, value] of Object.entries(payload)) {
    if (Object.keys(summary).length >= SUMMARY_FIELDS) {
      break;
    }

    if (typeof value === 'string') {
      summary[key] = value.slice(0, SUMMARY_LENGTH);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      summary[key] = value;
    }
  }

  return summary;
}

/**
 * Reads whether a search has been told to stop.
 *
 * A function rather than the property, because the property is read again after every `await`
 * and the type checker, not knowing an abort can happen meanwhile, would narrow it to false.
 *
 * @param signal - The search's signal.
 * @returns True once it has been aborted.
 */
function stopped(signal: AbortSignal): boolean {
  return signal.aborted;
}

/** Hearing from the device an instance was added for. */
export class IdentificationService {
  readonly #options: IdentificationOptions;

  /**
   * Prepares identification.
   *
   * @param options - Its collaborators and its patience.
   */
  public constructor(options: IdentificationOptions) {
    this.#options = options;
  }

  /**
   * Listens once, for as long as a pass lasts, and completes the device if one is claimed.
   *
   * The scan is left as soon as a device is accepted. A broker subscription never ends on its
   * own, and finishing the pass would hold a second session open for nothing.
   *
   * @param instance - The instance to listen with.
   * @param signal - Ends the pass early.
   * @returns What was identified and bound, or undefined when the pass heard nothing it could
   * take.
   * @throws {Error} When the transport failed, or `core` did not answer or refused.
   */
  public async attempt(
    instance: IdentifiableInstance,
    signal: AbortSignal,
  ): Promise<Identified | undefined> {
    return this.#attempt(instance, signal, []);
  }

  /**
   * One pass, noting what was heard that could not be taken.
   *
   * @param instance - The instance to listen with.
   * @param signal - Ends the pass early.
   * @param heard - Filled with why each device heard was not taken, in an owner's words.
   * @returns What was identified and bound, or undefined when the pass took nothing.
   * @throws {Error} When the transport failed, or `core` did not answer or refused.
   */
  async #attempt(
    instance: IdentifiableInstance,
    signal: AbortSignal,
    heard: string[],
  ): Promise<Identified | undefined> {
    const { transports, logger, attemptTimeoutMs } = this.#options;
    const transport = transports.require(instance.transportId);
    const pass = AbortSignal.any([signal, AbortSignal.timeout(attemptTimeoutMs)]);
    let claimed: Claim | undefined =
      instance.isService === true && instance.expectedExternalId !== null
        ? {
            // Where the transport reaches it: the service's address when the connection gives one
            // (an HTTP transport's device is its host), else the instance itself.
            deviceKey:
              typeof instance.transportConfig['host'] === 'string'
                ? instance.transportConfig['host']
                : instance.instanceId,
            externalId: instance.expectedExternalId,
            descriptor: {},
          }
        : undefined;

    if (claimed === undefined && instance.integration.bindsThroughConnection === true) {
      const found = await this.#options.claimThroughConnection?.(instance, pass);

      if (found === undefined) {
        heard.push('Its connection has not recognised it yet');

        return undefined;
      }

      if (
        instance.expectedExternalId !== null &&
        found.externalId !== instance.expectedExternalId
      ) {
        heard.unshift(
          `${found.deviceKey} answered as ${found.externalId}, not as ${instance.expectedExternalId} it was added as`,
        );

        return undefined;
      }

      claimed = found;
    }

    for await (const found of claimed === undefined
      ? transport.scan(instance.transportConfig, instance.integration.discovery, pass)
      : []) {
      const claim = instance.integration.claim(found, instance.options);

      if (claim === null) {
        const answered = summarise(found.payload);

        // At debug: a scan of a shared bus - Zigbee2MQTT's device list - hears every other
        // device too, and one line each for every device identified is N squared lines. What
        // was heard is kept and said once, if identification fails.
        logger.debug(
          { instanceId: instance.instanceId, deviceKey: found.deviceKey, answered },
          'Heard from a device the driver did not claim',
        );
        heard.push(
          `${found.deviceKey} answered, but not as a device this driver takes${
            typeof answered['model'] === 'string' ? ` (model ${answered['model']})` : ''
          }`,
        );

        continue;
      }

      if (
        instance.expectedExternalId !== null &&
        claim.externalId !== instance.expectedExternalId
      ) {
        // At debug for the reason above: on a shared bus the other devices are the usual case.
        logger.debug(
          {
            instanceId: instance.instanceId,
            externalId: claim.externalId,
            expectedExternalId: instance.expectedExternalId,
          },
          'Heard from a device that is not the one on the row; ignored',
        );
        // First: of what was heard, a device that is almost the one added says the most.
        heard.unshift(
          `${found.deviceKey} answered as ${claim.externalId}, not as ${instance.expectedExternalId} it was added as`,
        );

        continue;
      }

      claimed = claim;

      break;
    }

    if (claimed === undefined || stopped(signal)) {
      return undefined;
    }

    const described = describeDevice(
      instance.instanceId,
      instance.integration,
      claimed,
      instance.options,
    );
    const { descriptor } = described;

    // Nothing the driver can read yet - a Matter node not read since the hub started - would be
    // a row with no entities, which `core` refuses: it is waited for, and said, instead.
    if (described.registrations.length === 0) {
      heard.unshift(`${claimed.externalId} answered, but with nothing to read yet`);

      return undefined;
    }

    const reply = await this.#options.client.request(
      busSubjects.service(CORE_SERVICE, CORE_REGISTER_METHOD),
      {
        integrationId: instance.instanceId,
        externalId: descriptor.externalId,
        ...(descriptor.manufacturer === undefined ? {} : { manufacturer: descriptor.manufacturer }),
        ...(descriptor.model === undefined ? {} : { model: descriptor.model }),
        ...(descriptor.swVersion === undefined ? {} : { swVersion: descriptor.swVersion }),
        ...(descriptor.hwVersion === undefined ? {} : { hwVersion: descriptor.hwVersion }),
        ...(descriptor.mac === undefined ? {} : { mac: descriptor.mac }),
        ...(descriptor.serialNumber === undefined
          ? {}
          : { serialNumber: descriptor.serialNumber.slice(0, 256) }),
        ...(descriptor.parentExternalId === undefined
          ? {}
          : { parentExternalId: descriptor.parentExternalId.slice(0, 256) }),

        // The claim goes with the row, so the instance can bind this device again on its next
        // start instead of listening for it a second time.
        config: configOf(claimed),
        entities: described.registrations,
      },
      registerDeviceReplySchema,
    );

    // `core` answers one id per entity, in the order sent: the one composed for a new entity, the
    // one it already had for an entity it found by its key, or by a key it was renamed from.
    const isAnswered = reply.entityIds.length === described.registrations.length;

    if (!isAnswered) {
      // Sanity: `core` refuses a request it cannot write whole, so this means one side changed.
      // The composed ids are bound instead, which are right for every entity not renamed.
      logger.warn(
        {
          instanceId: instance.instanceId,
          sent: described.registrations.length,
          written: reply.entityIds.length,
        },
        'core wrote a different number of entities than were sent',
      );
    }

    const entityIds = isAnswered
      ? reply.entityIds
      : described.registrations.map(({ entityId }) => entityId);

    return {
      binding: bindingOf(claimed, descriptor.entities, entityIds),
      externalId: descriptor.externalId,
      entityIds,
      createdEntityIds: reply.createdEntityIds,
    };
  }

  /**
   * Listens until the device is identified, or until told to stop.
   *
   * Never rejects. A pass that heard nothing is followed by another almost at once, and the pause
   * doubles with each further quiet pass up to the retry wait: a device that is off, or unplugged,
   * is otherwise asked once a second forever, each time over a socket of its own, and a device
   * that accepts only a few connections at once can refuse its real one for it. A pass that failed
   * waits the longer while and says why. A row that is not there ends the search: nothing
   * this service can do makes the API's row appear, and the state stays `identifying` for the
   * owner to see.
   *
   * @param instance - The instance to listen with.
   * @param signal - Ends the search.
   * @param onQuiet - Told why the device is not identified yet, each time the reason changes.
   * @returns What was identified, or undefined when stopped or given up.
   */
  public async identify(
    instance: IdentifiableInstance,
    signal: AbortSignal,
    onQuiet?: (reason: string) => void,
  ): Promise<Identified | undefined> {
    const { logger, retryMs } = this.#options;
    const pauseMs = this.#options.pauseMs ?? DEFAULT_PAUSE_MS;
    let quietMs = pauseMs;
    let lastReason: string | undefined;
    let askedAtMs = Number.NEGATIVE_INFINITY;

    /**
     * Says why the device is still not identified, once per reason: at info in the log, since a
     * search that never ends and says nothing is what an owner cannot act on, and to whoever
     * shows it next to the device.
     *
     * @param reason - Why, in an owner's words.
     * @param pass - Which pass found it.
     */
    const tell = (reason: string, pass: number): void => {
      if (reason === lastReason) {
        return;
      }

      lastReason = reason;
      logger.info({ instanceId: instance.instanceId, pass, reason }, 'Device not identified yet');
      onQuiet?.(reason);
    };

    logger.info(
      {
        instanceId: instance.instanceId,
        kind: instance.integration.id,
        expectedExternalId: instance.expectedExternalId,
      },
      'Listening for the device',
    );

    for (let pass = 1; !stopped(signal); pass += 1) {
      try {
        const heard: string[] = [];
        // Each pass exists because the one before it heard nothing, so they are sequential by
        // nature; the wait between them is what the loop is for.
        // eslint-disable-next-line no-await-in-loop -- see above
        const found = await this.#attempt(instance, signal, heard);

        if (found !== undefined) {
          logger.info(
            {
              instanceId: instance.instanceId,
              externalId: found.externalId,
              entities: found.entityIds.length,
              pass,
            },
            'Device identified',
          );

          return found;
        }

        if (stopped(signal)) {
          break;
        }

        const [first] = heard;

        if (first !== undefined) {
          tell(first, pass);
        } else if (Date.now() - askedAtMs >= retryMs) {
          // A pass that heard nothing says nothing about why: the scans swallow their errors,
          // since for discovery silence is the ordinary answer. The transport's own test says
          // why - refused, unreachable, timed out - and is asked at most once a retry wait, so
          // a device that is off is not asked twice as often as it would be anyway.
          askedAtMs = Date.now();
          // eslint-disable-next-line no-await-in-loop -- the one question, same reason
          tell(await this.#whyQuiet(instance, signal), pass);
        }

        logger.debug(
          { instanceId: instance.instanceId, pass, nextInMs: quietMs },
          'Nothing heard in this pass',
        );
        // eslint-disable-next-line no-await-in-loop -- a pause before listening again, same reason
        await delay(quietMs, signal, { shouldUnref: true });
        quietMs = Math.min(quietMs * 2, Math.max(retryMs, pauseMs));
      } catch (error: unknown) {
        if (stopped(signal)) {
          break;
        }

        if (error instanceof NotFoundError) {
          logger.error(
            { instanceId: instance.instanceId, err: error },
            'core has no device row for this instance; it was not created through the API',
          );

          return undefined;
        }

        // The hardware is in the house already: asking again would be refused again, forever.
        if (duplicateOf(error) !== undefined) {
          throw error;
        }

        logger.warn(
          { instanceId: instance.instanceId, pass, retryMs, err: error },
          'Identification pass failed; will try again',
        );
        tell(error instanceof Error ? error.message : String(error), pass);
        // eslint-disable-next-line no-await-in-loop -- the longer pause after a failure, same reason
        await delay(retryMs, signal, { shouldUnref: true });
      }
    }

    logger.debug({ instanceId: instance.instanceId }, 'Identification stopped');

    return undefined;
  }

  /**
   * Asks the transport's own test why a pass heard nothing.
   *
   * @param instance - The instance.
   * @param signal - Ends the question early.
   * @returns Why, in the transport's words: what refused or did not answer, or - when the test
   * passed - that the device answers a test but not the question identification asks.
   */
  async #whyQuiet(instance: IdentifiableInstance, signal: AbortSignal): Promise<string> {
    const { transports, attemptTimeoutMs } = this.#options;

    try {
      const answered = await transports
        .require(instance.transportId)
        .probe(
          instance.transportConfig,
          AbortSignal.any([signal, AbortSignal.timeout(attemptTimeoutMs)]),
        );

      return `${answered}, but did not say who it is yet; asking again`;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : String(error);
    }
  }
}
