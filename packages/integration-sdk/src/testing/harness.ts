/**
 * A driver under test, driven the way `hub` drives one: a device found is claimed and described,
 * its entities get the identifiers `hub` would give them, what it sends becomes state - the last
 * state of each entity kept, as `hub` keeps it for a command that needs it - and a command
 * becomes the request the transport would perform. No transport and no bus: an integration is
 * pure, so what it does with what it is handed is all there is to test.
 *
 * A declarative driver claims nothing itself: its device is claimed through the connection that
 * reaches it, as `hub` claims it - who the device is read by the connection's identity from what
 * was found (the probe's answer, or the device an identify module answered with), the model code
 * naming the driver.
 *
 * ```ts
 * const harness = driverHarness(integration.driver('panels'));
 * const device = harness.add({ deviceKey: '192.168.1.40', payload: statusJson });
 * harness.receive(statusJson);  // → [{ entityId: 'light.device', state: { on_off: { isOn: true } } }]
 * harness.command(device.entityIds[0], 'on_off', { command: 'turn_on' });
 * ```
 */
import {
  composeEntityId,
  type CapabilityName,
  type CapabilityState,
  type EntityId,
  type JsonObject,
} from '@nebulahome/contracts';
import {
  associateModel,
  claimIdentityOf,
  EntityIds,
  identifySighting,
  type Claim,
  type DeviceDescriptor,
  type Discovered,
  type HistoryRange,
  type Integration,
  type LoadedBundle,
  type LoadedVendor,
  type MappingContext,
  type PastReadings,
  type ReportedState,
  type TransportRequest,
  type TransportSubscription,
} from '@nebulahome/package-runtime';

import { claimedBy } from './identify.js';

/** The most requests one command may take, as the hub allows. */
const MAX_STEPS = 8;

/** The vendor each driver `loadIntegration` loaded is of, by the driver and by its integration. */
const loadedVendors = new WeakMap<object, LoadedVendor>();

/**
 * Remembers the vendor of each of its drivers, so a harness of one finds the connection that
 * reaches it.
 *
 * @param vendor - The vendor `loadIntegration` loaded.
 */
export function rememberDriversOf(vendor: LoadedVendor): void {
  for (const driver of vendor.drivers) {
    loadedVendors.set(driver, vendor);
    loadedVendors.set(driver.integration, vendor);
  }
}

/** What the harness is set up with. */
export type DriverHarnessOptions = {
  /** The instance's options, as the owner set them; checked against the driver's schema. */
  readonly options?: JsonObject;

  /** The device's id, which its entities' identifiers are made from: `device` when not said. */
  readonly deviceId?: string;

  /** The connection a message arrives on, as the transport would key it. */
  readonly sessionKey?: string;

  /**
   * The vendor, for a declarative driver whose devices are claimed through their connection: the
   * one `loadIntegration` loaded the driver with when not said.
   */
  readonly vendor?: LoadedVendor;

  /**
   * The connection a declarative driver's devices are claimed through; the vendor's only one that
   * reaches the driver and recognises devices when not said.
   */
  readonly connection?: string;

  /**
   * Whether the devices added are a gateway's children, read by its `children` rules and reached
   * by their id: false when not said.
   */
  readonly isChild?: boolean;
};

/** A device added through the harness. */
export type HarnessDevice = {
  readonly claim: Claim;

  /** What the driver said the device is. */
  readonly device: DeviceDescriptor;

  /** Each entity's identifier, by its descriptor's `key` and `index`: `entities.get('switch', 2)`. */
  readonly entities: EntityIds;

  /** The identifiers, in the descriptor's order. */
  readonly entityIds: readonly EntityId[];
};

/** A driver, driven. */
export type DriverHarness = {
  readonly integration: Integration;

  /** The instance's options, checked. */
  readonly options: JsonObject;

  /**
   * Asks the driver whether a device is its own; for a declarative driver, claims it through its
   * connection as `hub` does.
   *
   * @param discovered - What a scan or a probe found; for a connection with an identify module,
   * the device the module answered with (`ConnectionDevice`).
   * @returns The claim, or null.
   * @throws {Error} When a declarative driver's vendor is not known, or no single connection
   * reaches it.
   */
  claim: (discovered: Discovered) => Claim | null;

  /**
   * Claims a device and describes it: what adding it does.
   *
   * @param discovered - What a scan or a probe found; for a connection with an identify module,
   * the device the module answered with (`ConnectionDevice`).
   * @returns The device, its entities named.
   * @throws {Error} When the driver does not claim it.
   */
  add: (discovered: Discovered) => HarnessDevice;

  /**
   * What the transport must carry for the devices added.
   *
   * @returns The subscriptions.
   */
  subscriptions: () => TransportSubscription[];

  /**
   * Hands the driver a message from a device added, as the transport would.
   *
   * @param payload - What arrived.
   * @param deviceKey - Which device; the one added last when not said.
   * @returns The reports, each entity's last state kept.
   */
  receive: (payload: unknown, deviceKey?: string) => ReportedState[];

  /**
   * Turns a command into the request the transport would perform.
   *
   * @param entityId - The entity.
   * @param capability - The capability.
   * @param command - The command, as `core` validated it.
   * @returns The request.
   */
  command: (entityId: string, capability: CapabilityName, command?: JsonObject) => TransportRequest;

  /**
   * Carries a command through a conversation, as the hub does for a driver with
   * `continueCommand`: each request is answered with the next of `answers`, what the driver's
   * `fromAnswer` reads of each answer is reported, and the driver says what to send next.
   *
   * @param entityId - The entity.
   * @param capability - The capability.
   * @param command - The command, as `core` validated it.
   * @param answers - What the transport answers each request, in turn.
   * @returns Every request the command made, the last one unanswered when `answers` ran out; and
   * as `states`, the reports `fromAnswer` made of the answers, each entity's last state kept.
   */
  converse: (
    entityId: string,
    capability: CapabilityName,
    command: JsonObject,
    answers: readonly unknown[],
  ) => TransportRequest[] & { readonly states: ReportedState[] };

  /**
   * Imports a device's past, as the hub does once it is added, for a driver with `history`: the
   * request the transport would be sent, and the readings the driver reads from its answer. No
   * state changes.
   *
   * @param range - From when and until when, ISO 8601.
   * @param answer - What the transport answers the request.
   * @param deviceKey - Which device; the one added last when not said.
   * @returns The request, and the readings of each entity.
   * @throws {Error} When the driver imports no past.
   */
  importHistory: (
    range: HistoryRange,
    answer: unknown,
    deviceKey?: string,
  ) => { request: TransportRequest; readings: PastReadings[] };

  /**
   * The last state an entity reported.
   *
   * @param entityId - The entity.
   * @returns Its state, or undefined before it reported.
   */
  lastState: (entityId: string) => CapabilityState | undefined;
};

/**
 * Claims a declarative driver's device as `hub` does: through the connection that reaches it.
 *
 * @param integration - The driver.
 * @param discovered - What was found.
 * @param settings - The connection, and whether the device is a gateway's child.
 * @param vendor - The vendor, when it is known.
 * @returns The claim, or null when the connection does not recognise it as this driver's.
 * @throws {Error} When the vendor is not known, or no single connection reaches the driver.
 */
function claimThroughConnection(
  integration: Integration,
  discovered: Discovered,
  settings: DriverHarnessOptions,
  vendor: LoadedVendor | undefined,
): Claim | null {
  const driver = vendor?.drivers.find((each) => each.manifest.id === integration.id);

  if (vendor === undefined || driver === undefined) {
    throw new Error(
      `${integration.id} is claimed through its connection: drive the driver loadIntegration loaded, or say its vendor`,
    );
  }

  const isChild = settings.isChild === true;
  const reaching = vendor.connections.filter((connection) =>
    settings.connection === undefined
      ? connection.driverIds.includes(driver.driverId) &&
        (isChild ? connection.children : connection.plan) !== undefined
      : connection.file.id === settings.connection,
  );
  /**
   * Whether a connection is a service reaching this driver.
   *
   * @param each - The connection.
   * @returns True when it is.
   */
  const isServiceOf = (each: (typeof vendor.connections)[number]): boolean =>
    each.file.kind === 'service' && each.driverIds.includes(driver.driverId);
  const service =
    settings.connection === undefined
      ? reaching.length === 0
        ? vendor.connections.find(isServiceOf)
        : undefined
      : vendor.connections.find(
          (each) => each.file.id === settings.connection && isServiceOf(each),
        );

  if (service !== undefined && !isChild) {
    // Nothing answers for a service's device: the hub binds it with the id it was added with, and
    // the test's device key stands for both.
    return { deviceKey: discovered.deviceKey, externalId: discovered.deviceKey, descriptor: {} };
  }

  const [connection, other] = reaching;
  const plan = isChild ? connection?.children?.plan : connection?.plan;

  if (connection === undefined || other !== undefined || plan === undefined) {
    throw new Error(
      other === undefined
        ? `${integration.id} is reached by no connection that recognises its devices${settings.connection === undefined ? '' : ` as ${settings.connection}`}`
        : `${integration.id} is reached by several connections (${reaching.map((each) => each.file.id).join(', ')}): say which`,
    );
  }

  const hasProbe = plan.discovery.probe !== undefined;
  const identity = identifySighting(plan, discovered.payload);
  // With a probe's answer the drivers' own claims have the last word, as in `hub`.
  const association = associateModel(
    plan,
    identity.modelCode,
    hasProbe ? claimedBy(vendor, discovered) : undefined,
    hasProbe ? discovered : undefined,
  );
  const { externalId } = identity;

  if (externalId === null || association?.driverId !== driver.driverId) {
    return null;
  }

  return {
    // A probe's answer says how the transport reaches the device; a gateway's child, or a
    // cloud's device, is reached by its id; anything else at the address it was found at.
    deviceKey:
      !hasProbe && (isChild || connection.file.kind === 'cloud')
        ? externalId
        : discovered.deviceKey,
    externalId,
    descriptor: discovered.payload,
    identity: claimIdentityOf(identity, association.model),
  };
}

/**
 * Sets a driver up to be driven.
 *
 * @param driver - A driver of an integration loaded with `loadIntegration`, or an integration.
 * @param settings - The instance's options, the device's id, the connection.
 * @returns The harness.
 */
export function driverHarness(
  driver: LoadedBundle | Integration,
  settings: DriverHarnessOptions = {},
): DriverHarness {
  const integration = 'integration' in driver ? driver.integration : driver;
  const vendor = settings.vendor ?? loadedVendors.get(driver) ?? loadedVendors.get(integration);
  const options = integration.optionsSchema.parse(settings.options ?? {});
  const deviceId = settings.deviceId ?? 'device';
  const sessionKey = settings.sessionKey ?? 'test';
  const devices = new Map<string, HarnessDevice>();
  const lastStates = new Map<EntityId, CapabilityState>();
  let lastAdded: string | undefined;

  /**
   * What a mapper of a device is handed.
   *
   * @param device - The device.
   * @returns The context.
   */
  const contextFor = (device: HarnessDevice): MappingContext => ({
    options,
    claim: device.claim,
    entities: device.entities,

    /**
     * The last state an entity reported.
     *
     * @param entityId - The entity.
     * @returns Its state.
     */
    lastState: (entityId) => lastStates.get(entityId),
  });

  /**
   * Claims a device as `hub` would: through its connection for a declarative driver.
   *
   * @param discovered - What was found.
   * @returns The claim, or null.
   */
  const claimOf = (discovered: Discovered): Claim | null =>
    integration.bindsThroughConnection === true
      ? claimThroughConnection(integration, discovered, settings, vendor)
      : integration.claim(discovered, options);

  /**
   * The device added that has an entity.
   *
   * @param entityId - The entity.
   * @returns The device.
   * @throws {Error} When none has it.
   */
  const deviceWith = (entityId: string): HarnessDevice => {
    const device = [...devices.values()].find((candidate) =>
      candidate.entityIds.includes(entityId as EntityId),
    );

    if (device === undefined) {
      throw new Error(`No device added has the entity ${entityId}`);
    }

    return device;
  };

  /**
   * The device added with a key.
   *
   * @param deviceKey - The key; the one added last when not said.
   * @returns The device.
   * @throws {Error} When none was added with it.
   */
  const deviceOf = (deviceKey: string | undefined): HarnessDevice => {
    const device = devices.get(deviceKey ?? lastAdded ?? '');

    if (device === undefined) {
      throw new Error(
        deviceKey === undefined
          ? 'No device was added: call add() first'
          : `No device was added as ${deviceKey}`,
      );
    }

    return device;
  };

  return {
    integration,
    options,

    /**
     * Asks the driver whether a device is its own.
     *
     * @param discovered - What was found.
     * @returns The claim, or null.
     */
    claim: claimOf,

    /**
     * Claims a device and describes it.
     *
     * @param discovered - What was found.
     * @returns The device.
     * @throws {Error} When the driver does not claim it.
     */
    add: (discovered) => {
      const claim = claimOf(discovered);

      if (claim === null) {
        throw new Error(`${integration.id} does not claim ${discovered.deviceKey}`);
      }

      const device = integration.describe(claim, options);
      const entities = device.entities.map(
        (entity) =>
          [entity, composeEntityId(entity.domain, deviceId, entity.key, entity.index)] as const,
      );
      const added: HarnessDevice = {
        claim,
        device,
        entities: new EntityIds(entities),
        entityIds: entities.map(([, entityId]) => entityId),
      };

      devices.set(claim.deviceKey, added);
      lastAdded = claim.deviceKey;

      return added;
    },

    /**
     * What the transport must carry.
     *
     * @returns The subscriptions.
     */
    subscriptions: () =>
      integration.subscriptions(
        [...devices.values()].map((device) => device.claim),
        options,
      ),

    /**
     * Hands the driver a message.
     *
     * @param payload - What arrived.
     * @param deviceKey - Which device.
     * @returns The reports.
     */
    receive: (payload, deviceKey) => {
      const device = deviceOf(deviceKey);
      const reports = integration.toState(
        { sessionKey, deviceKey: device.claim.deviceKey, payload },
        contextFor(device),
      );

      for (const report of reports) {
        lastStates.set(report.entityId, report.state);
      }

      return reports;
    },

    /**
     * Turns a command into a request.
     *
     * @param entityId - The entity.
     * @param capability - The capability.
     * @param command - The command.
     * @returns The request.
     * @throws {Error} When no device added has the entity.
     */
    command: (entityId, capability, command = {}) => {
      const device = deviceWith(entityId);

      return integration.toCommand(
        { entityId: entityId as EntityId, capability, command },
        contextFor(device),
      );
    },

    /**
     * Carries a command through its conversation.
     *
     * @param entityId - The entity.
     * @param capability - The capability.
     * @param command - The command.
     * @param answers - The transport's answers, in turn.
     * @returns The requests, and the states the answers reported.
     * @throws {Error} When no device added has the entity, or past eight requests; and what
     * `fromAnswer` throws, which the hub only logs: here a test sees it.
     */
    converse: (entityId, capability, command, answers) => {
      const context = contextFor(deviceWith(entityId));
      const target = { entityId: entityId as EntityId, capability, command };
      const requests = [integration.toCommand(target, context)];
      const states: ReportedState[] = [];

      for (const [index, answer] of answers.entries()) {
        const request = requests[index];

        if (request === undefined) {
          break;
        }

        const step = { request, answer, index };

        for (const report of integration.fromAnswer?.(target, step, context) ?? []) {
          lastStates.set(report.entityId, report.state);
          states.push(report);
        }

        const next = integration.continueCommand?.(target, step, context);

        if (next === null || next === undefined) {
          break;
        }

        if (requests.length === MAX_STEPS) {
          throw new Error(`The command asked for more than ${String(MAX_STEPS)} requests`);
        }

        requests.push(next);
      }

      // Not enumerable, so a test comparing the requests with toEqual still sees only them.
      return Object.defineProperty(requests, 'states', { value: states }) as TransportRequest[] & {
        readonly states: ReportedState[];
      };
    },

    /**
     * Imports a device's past.
     *
     * @param range - From when and until when.
     * @param answer - The transport's answer.
     * @param deviceKey - Which device.
     * @returns The request and the readings.
     * @throws {Error} When the driver imports no past, or no device was added.
     */
    importHistory: (range, answer, deviceKey) => {
      const { history } = integration;

      if (history === undefined) {
        throw new Error(`${integration.id} imports no past: it has no history`);
      }

      const context = contextFor(deviceOf(deviceKey));

      return {
        request: history.request(range, context),
        readings: history.toReadings(answer, context),
      };
    },

    /**
     * The last state an entity reported.
     *
     * @param entityId - The entity.
     * @returns Its state.
     */
    lastState: (entityId) => lastStates.get(entityId as EntityId),
  };
}
