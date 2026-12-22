/**
 * What one integration instance owns: its device, its entities, and their last known state.
 *
 * Pure by construction - nothing here opens a connection or publishes anything. That matters
 * because this is where the routing decisions are made, and routing decisions are what you want
 * to be able to test by handing them a captured payload rather than by standing up a broker.
 *
 * The last known state is kept for one reason: it is what lets {@link Integration.toCommand} stay
 * pure. A relative dim or a toggle needs the current value, and `hub` already has it - it is what
 * published it - so the mapper reads it here instead of asking the device.
 */
import {
  composeEntityId,
  type CapabilityState,
  type EntityId,
  type EntityRegistration,
  type JsonObject,
  type StateReport,
} from '@nebulahome/contracts';
import {
  EntityIds,
  type Claim,
  type DeviceDescriptor,
  type DeviceInfo,
  type EntityPlace,
  type Integration,
  type MappingContext,
  type TransportInbound,
  type ReportedState,
} from '@nebulahome/package-runtime';

/** One identified device and the identifiers its entities carry. */
export type DeviceBinding = {
  readonly claim: Claim;

  /** By the descriptor's `key` and `index`. */
  readonly entities: EntityIds;
};

/** A claimed device, described: what to bind, and what to ask `core` to write. */
export type DescribedDevice = {
  readonly claim: Claim;
  readonly descriptor: DeviceDescriptor;
  readonly binding: DeviceBinding;

  /** The entities as `core` registers them, in the descriptor's order. */
  readonly registrations: readonly EntityRegistration[];
};

/**
 * The binding of a device: each entity's id by its key and index.
 *
 * @param claim - The device's claim.
 * @param places - Its entities' keys and indexes, in the descriptor's order.
 * @param entityIds - Their ids, in the same order; an entity without one is left out.
 * @returns The binding.
 */
export function bindingOf(
  claim: Claim,
  places: readonly EntityPlace[],
  entityIds: readonly (EntityId | undefined)[],
): DeviceBinding {
  return {
    claim,
    entities: new EntityIds(
      places.flatMap((place, at) => {
        const entityId = entityIds[at];

        return entityId === undefined ? [] : [[place, entityId] as const];
      }),
    ),
  };
}

/**
 * Describes a claimed device the one way, whether it was just identified or is being bound
 * again from its row.
 *
 * The entity identifiers are composed from the device id - the instance id - and each entity's
 * key and index, rather than from the serial the hardware reports: `switch.relay_lab` reads as the
 * device the owner named, and a replaced relay keeps the automations that name it. They are what
 * `core` creates a new entity with; one it already has keeps its own id (a renamed key), so
 * identification binds with the ids `core` answers, and a restart with the ids it stored.
 *
 * @param deviceId - The device's slug, which is the instance id.
 * @param integration - The integration that claimed it.
 * @param claim - The claim.
 * @param options - The instance's options, handed to `describe`.
 * @returns The device, described.
 */
export function describeDevice(
  deviceId: string,
  integration: Integration,
  claim: Claim,
  options: JsonObject,
): DescribedDevice {
  const descriptor = integration.describe(claim, options);

  const entities = descriptor.entities.map((entity) => ({
    entity,
    entityId: composeEntityId(entity.domain, deviceId, entity.key, entity.index),
  }));

  return {
    claim,
    descriptor,
    binding: bindingOf(
      claim,
      descriptor.entities,
      entities.map(({ entityId }) => entityId),
    ),
    registrations: entities.map(({ entity, entityId }) => ({
      entityId,
      key: entity.key,
      ...(entity.index === undefined ? {} : { index: entity.index }),
      ...(entity.renamedFrom === undefined ? {} : { renamedFrom: [...entity.renamedFrom] }),
      name: entity.name,
      ...(entity.icon === undefined ? {} : { icon: entity.icon }),
      capabilities: entity.capabilities,
      ...(entity.unitOfMeasurement === undefined
        ? {}
        : { unitOfMeasurement: entity.unitOfMeasurement }),
      ...(entity.deviceClass === undefined ? {} : { deviceClass: entity.deviceClass }),
      ...(entity.stateClass === undefined ? {} : { stateClass: entity.stateClass }),
      ...(entity.displayPrecision === undefined
        ? {}
        : { displayPrecision: entity.displayPrecision }),
      ...(entity.display === undefined ? {} : { display: entity.display }),
      // Only Matter's place: a code driver may still say more, which the registration refuses.
      ...(entity.link?.matter === undefined ? {} : { link: { matter: entity.link.matter } }),
      ...(entity.isEnabledByDefault === undefined
        ? {}
        : { isEnabledByDefault: entity.isEnabledByDefault }),
    })),
  };
}

/** What one integration instance owns. */
export class DeviceBook {
  readonly #byDeviceKey = new Map<string, DeviceBinding>();
  readonly #byEntityId = new Map<EntityId, DeviceBinding>();
  readonly #lastState = new Map<EntityId, CapabilityState>();

  /** What each device last said about its firmware, as text to compare, by its key. */
  readonly #info = new Map<string, string>();

  /**
   * How many devices are bound.
   *
   * @returns The number of adopted devices.
   */
  public get size(): number {
    return this.#byDeviceKey.size;
  }

  /**
   * Every device bound now.
   *
   * @returns The bindings.
   */
  public bindings(): DeviceBinding[] {
    return [...this.#byDeviceKey.values()];
  }

  /**
   * Records a device this instance owns.
   *
   * @param binding - The device and its entity identifiers.
   */
  public bind(binding: DeviceBinding): void {
    this.#byDeviceKey.set(binding.claim.deviceKey, binding);

    for (const entityId of binding.entities.values()) {
      this.#byEntityId.set(entityId, binding);
    }
  }

  /**
   * Forgets a device and everything it reported.
   *
   * @param deviceKey - How the transport addressed it.
   * @returns True when it was there to forget.
   */
  public unbind(deviceKey: string): boolean {
    const binding = this.#byDeviceKey.get(deviceKey);

    if (binding === undefined) {
      return false;
    }

    for (const entityId of binding.entities.values()) {
      this.#byEntityId.delete(entityId);
      this.#lastState.delete(entityId);
    }

    this.#info.delete(deviceKey);

    return this.#byDeviceKey.delete(deviceKey);
  }

  /**
   * Finds the device an entity belongs to.
   *
   * @param entityId - The entity being addressed.
   * @returns Its device, or undefined when this instance does not own it.
   */
  public byEntityId(entityId: EntityId): DeviceBinding | undefined {
    return this.#byEntityId.get(entityId);
  }

  /**
   * Lists every device, which is what the subscription plan is built from.
   *
   * @returns The claims, in the order they were bound.
   */
  public claims(): Claim[] {
    return [...this.#byDeviceKey.values()].map((binding) => binding.claim);
  }

  /**
   * Lists every entity that has reported at least once.
   *
   * @returns Those entity identifiers. Deliberately not every entity this instance owns: a
   * resynchronisation must not invent a state for a device that has not answered since startup,
   * and `core` marks those unavailable itself when nobody speaks for them.
   */
  public known(): EntityId[] {
    return [...this.#lastState.keys()];
  }

  /**
   * Reads what an entity last reported.
   *
   * @param entityId - The entity to look up.
   * @returns Its last state, or undefined before it has ever reported.
   */
  public lastState(entityId: EntityId): CapabilityState | undefined {
    return this.#lastState.get(entityId);
  }

  /**
   * Rebuilds the report for an entity from what it last said.
   *
   * @param entityId - The entity to describe.
   * @returns The report, or undefined when it has never reported.
   */
  public replay(entityId: EntityId): StateReport | undefined {
    const state = this.#lastState.get(entityId);

    return state === undefined ? undefined : { entityId, state, attributes: {}, isAvailable: true };
  }

  /**
   * Rebuilds the report of every entity that has reported, as reachable or not: what the hub
   * says when the connection its devices are reached over drops, and when it comes back.
   *
   * @param isAvailable - Whether they can be reached now.
   * @returns One report per entity that has reported; none for one that never did.
   */
  public withAvailability(isAvailable: boolean): StateReport[] {
    return [...this.#lastState].map(([entityId, state]) => ({
      entityId,
      state,
      attributes: {},
      isAvailable,
    }));
  }

  /**
   * Turns something a connection delivered into canonical reports.
   *
   * @param integration - The integration that owns these devices.
   * @param options - The instance's settings.
   * @param message - What arrived.
   * @returns One report per entity the message spoke about. Empty when the message belongs to
   * some other instance sharing the same connection, which is most of what arrives on a shared
   * one and is not worth a line in the log each time.
   */
  public ingest(
    integration: Integration,
    options: JsonObject,
    message: TransportInbound,
  ): ReportedState[] {
    const binding = this.#byDeviceKey.get(message.deviceKey);

    if (binding === undefined) {
      return [];
    }

    return this.record(integration.toState(message, this.contextFor(binding, options)));
  }

  /**
   * Keeps what reports say as each entity's last state: a message's, and what a command's answers
   * say of the device.
   *
   * @param reports - The reports.
   * @returns The same reports.
   */
  public record(reports: ReportedState[]): ReportedState[] {
    for (const report of reports) {
      this.#lastState.set(report.entityId, report.state);
    }

    return reports;
  }

  /**
   * Reads what a message says about its device: its firmware, when it says something new, and how
   * it is set up, whenever it says.
   *
   * The firmware is new since the last time this book heard it, not new to the registry: the
   * first message after a start is always new here, and `core` - which holds what the row says -
   * decides whether it changed anything. After that, a device repeating the same versions in
   * every status is not asked about again.
   *
   * @param integration - The integration that owns these devices.
   * @param options - The instance's settings.
   * @param message - What arrived.
   * @returns The firmware, and the claim with the descriptor the device says it is now - `isNew`
   * when that is not the claim's; undefined when it says neither or belongs to nobody here.
   */
  public infoOf(
    integration: Integration,
    options: JsonObject,
    message: TransportInbound,
  ):
    | {
        readonly firmware?: DeviceInfo;
        readonly setUp?: { readonly claim: Claim; readonly isNew: boolean };
      }
    | undefined {
    const binding = this.#byDeviceKey.get(message.deviceKey);

    if (binding === undefined || integration.deviceInfo === undefined) {
      return undefined;
    }

    const info = integration.deviceInfo(message, this.contextFor(binding, options));

    if (info === undefined) {
      return undefined;
    }

    const { descriptor, ...firmware } = info;
    const heard = JSON.stringify(firmware);
    const isFirmwareNew =
      Object.keys(firmware).length > 0 && this.#info.get(message.deviceKey) !== heard;

    if (!isFirmwareNew && descriptor === undefined) {
      return undefined;
    }

    if (isFirmwareNew) {
      this.#info.set(message.deviceKey, heard);
    }

    return {
      ...(isFirmwareNew ? { firmware } : {}),
      ...(descriptor === undefined
        ? {}
        : {
            setUp: {
              claim: { ...binding.claim, descriptor },
              isNew: JSON.stringify(descriptor) !== JSON.stringify(binding.claim.descriptor),
            },
          }),
    };
  }

  /**
   * Builds what a mapper is allowed to look at besides its own arguments.
   *
   * @param binding - The device being mapped.
   * @param options - The instance's settings.
   * @returns The context.
   */
  public contextFor(binding: DeviceBinding, options: JsonObject): MappingContext {
    return {
      options,
      claim: binding.claim,
      entities: binding.entities,

      /**
       * Reads what an entity last reported.
       *
       * @param entityId - The entity to look up.
       * @returns Its last state, or undefined before it has ever reported.
       */
      lastState: (entityId: EntityId): CapabilityState | undefined => this.#lastState.get(entityId),
    };
  }
}
