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
  entityKeySchema,
  type CapabilityState,
  type EntityId,
  type EntityDomain,
  type EntityRegistration,
  type JsonObject,
  type StateReport,
} from '@nebulahome/contracts';
import type {
  Claim,
  DeviceDescriptor,
  DeviceInfo,
  EntityDescriptor,
  Integration,
  MappingContext,
  TransportInbound,
  ReportedState,
} from '@nebulahome/package-runtime';

/** One identified device and the identifiers its entities carry. */
export type DeviceBinding = {
  readonly claim: Claim;

  /** Keyed by the descriptor's `objectId`, or the empty string for a device with one entity. */
  readonly entities: ReadonlyMap<string, EntityId>;
};

/** A claimed device, described: what to bind, and what to ask `core` to write. */
export type DescribedDevice = {
  readonly claim: Claim;
  readonly descriptor: DeviceDescriptor;
  readonly binding: DeviceBinding;

  /** The entities as `core` registers them, in the descriptor's order. */
  readonly registrations: readonly EntityRegistration[];
};

/** What an entity is on its device: its key, and which repetition of it. */
type EntityPlace = { readonly key: string; readonly index?: number };

/** The longest a key is, as {@link entityKeySchema} has it. */
const MAXIMUM_KEY_LENGTH = 32;

/**
 * The key and index an entity is registered with, read off the runtime descriptor's object id.
 *
 * No object id is the device's main entity, keyed by its domain; `switch_2` is the second
 * `switch`. An object id the key rules refuse - an infrared button's uuid, Matter's `switch_0` -
 * is cleaned into one they take rather than failing the whole device's registration.
 *
 * @param domain - The entity's domain.
 * @param objectId - Its object id, when it has one.
 * @returns Where it sits on the device.
 */
function placeOf(domain: EntityDomain, objectId: string | undefined): EntityPlace {
  if (objectId === undefined) {
    return { key: domain };
  }

  const repeated = /^(.+)_(\d+)$/u.exec(objectId);
  const index = Number(repeated?.[2]);

  if (
    repeated?.[1] !== undefined &&
    index >= 1 &&
    index <= 999 &&
    entityKeySchema.safeParse(repeated[1]).success
  ) {
    return { key: repeated[1], index };
  }

  if (entityKeySchema.safeParse(objectId).success) {
    return { key: objectId };
  }

  const lower = objectId.toLowerCase().replaceAll(/[^a-z0-9_]+/gu, '_');
  const lettered = /^[a-z]/u.test(lower) ? lower : `k${lower}`;

  // Dropping the underscore before trailing digits keeps them part of the key, not an index.
  return { key: lettered.slice(0, MAXIMUM_KEY_LENGTH).replace(/_+(\d+)$/u, '$1') };
}

/**
 * The key and index of every entity of one device, held to the key rules.
 *
 * Each entity is placed on its own first ({@link placeOf}). A key that repeats must repeat with
 * distinct indexes, and does not when the object ids were `button` next to `button_2`, or two
 * were cleaned into the same key: then each of its entities keeps its index when no other entity
 * of the key has it, and gets the lowest free one otherwise.
 *
 * @param entities - The device's entities, in the descriptor's order.
 * @returns Their places, in the same order.
 */
export function placesOf(entities: readonly EntityDescriptor[]): EntityPlace[] {
  const places = entities.map((entity) => placeOf(entity.domain, entity.objectId));

  const perKey = new Map<string, number>();
  const perPlace = new Map<string, number>();

  for (const { key, index } of places) {
    perKey.set(key, (perKey.get(key) ?? 0) + 1);
    perPlace.set(`${key}#${String(index)}`, (perPlace.get(`${key}#${String(index)}`) ?? 0) + 1);
  }

  // An index no other entity of the key has is kept; the rest are handed the lowest free one.
  const isKept = places.map(
    ({ key, index }) => index !== undefined && perPlace.get(`${key}#${String(index)}`) === 1,
  );
  const used = new Map<string, Set<number>>();

  places.forEach(({ key, index }, at) => {
    if (index !== undefined && isKept[at] === true) {
      used.set(key, (used.get(key) ?? new Set()).add(index));
    }
  });

  return places.map((place, at) => {
    if (perKey.get(place.key) === 1 || isKept[at] === true) {
      return place;
    }

    const taken = used.get(place.key) ?? new Set<number>();
    let index = 1;

    while (taken.has(index)) {
      index += 1;
    }

    used.set(place.key, taken.add(index));
    return { key: place.key, index };
  });
}

/**
 * Describes a claimed device the one way, whether it was just identified or is being bound
 * again from its row.
 *
 * The entity identifiers are composed from the device id - the instance id - rather than from
 * the serial the hardware reports: `switch.relay_lab` reads as the device the owner named, and
 * a replaced relay keeps the automations that name it. Composed here, once, so that the
 * identifiers registered and the identifiers bound after a restart are the same by construction.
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

  // shortcut: key/index derived from objectId until the runtime descriptors carry them (F2)
  const places = placesOf(descriptor.entities);
  const entities = descriptor.entities.map((entity, at) => ({
    entity,
    place: places[at] ?? placeOf(entity.domain, entity.objectId),

    // The object id whole, as before the key: the ids a device was bound to stay the same, and an
    // index handed out to settle a clash (`button` next to `button_2`) does not move one.
    entityId: composeEntityId(entity.domain, deviceId, entity.objectId ?? entity.domain),
  }));

  return {
    claim,
    descriptor,
    binding: {
      claim,
      entities: new Map(entities.map(({ entity, entityId }) => [entity.objectId ?? '', entityId])),
    },
    registrations: entities.map(({ entity, place, entityId }) => ({
      entityId,
      key: place.key,
      ...(place.index === undefined ? {} : { index: place.index }),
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
      // Only Matter's place: a code driver built before the key may still say `link.key`, which
      // the registration no longer takes.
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
