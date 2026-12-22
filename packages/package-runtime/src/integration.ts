/**
 * The integration layer: what a device means, and nothing about how to reach it.
 *
 * **Every method here is pure.** Given the same inputs they return the same result, they perform
 * no I/O, and they hold no state between calls. That is not a style preference - it is the
 * property that lets a declarative bundle implement this same contract by reading a profile. A
 * mapper allowed to open a socket could never be stood in for by a JSON file, and the whole
 * declarative tier would be permanently "to do".
 *
 * The case that looks like it breaks purity does not. When a command needs the current state -
 * a relative dim, a toggle - it is read from {@link MappingContext}, because `hub` already knows
 * the last state: it is what published it. And an integration that genuinely must ask the device
 * something before answering is telling you its transport is too thin, so the question belongs
 * one layer down.
 */
import type { z } from 'zod';

import type {
  CapabilityName,
  CapabilityState,
  DeclaredCapabilities,
  EntityDisplay,
  EntityDomain,
  EntityId,
  EntityLinkHint,
  EntityStateClass,
  JsonObject,
  StateReport,
} from '@nebulahome/contracts';

import type {
  Discovered,
  TransportInbound,
  TransportRequest,
  TransportSubscription,
} from './transport.js';

/** A device an integration has recognised as its own. */
export type Claim = {
  /** How the transport addresses it. */
  readonly deviceKey: string;

  /** How the integration identifies it, stable across restarts. */
  readonly externalId: string;

  /**
   * What the integration recognised it from, kept for {@link Integration.describe}.
   *
   * Raw. For zigbee2mqtt this is the `exposes` tree, for ESPHome the entity list, for Matter the
   * endpoint and cluster tree. All three are self-describing, which is exactly why `describe`
   * can be a pure function of this and why those integrations cover thousands of devices each.
   */
  readonly descriptor: unknown;

  /**
   * Who the device said it is, read by its connection when it was recognised: what a declarative
   * driver describes it with. A code driver reads its own descriptor instead.
   */
  readonly identity?: ClaimIdentity;
};

/** Who a device said it is, as its connection read it. Every field is what the device reported. */
export type ClaimIdentity = {
  readonly name?: string;

  /** Its model, as the catalogue names it, or the code the hardware reported. */
  readonly model?: string;
  readonly swVersion?: string;
  readonly hwVersion?: string;

  /** Who made it, when not the vendor. */
  readonly manufacturer?: string;

  /** Lower case with colons. */
  readonly mac?: string;
  readonly serialNumber?: string;

  /** The `externalId` of the device it is reached through or part of: a gateway, an inverter. */
  readonly parent?: string;
};

/** One entity a device exposes, before `hub` has given it an identifier. */
export type EntityDescriptor = {
  readonly domain: EntityDomain;

  /**
   * What the entity is on its device: `switch`, `power`. The device's main entity uses its domain.
   * Unique on the device whatever the domain, and never ending in `_<digits>` (`entityKeySchema`).
   */
  readonly key: string;

  /** Which repetition of the key, from 1: the human channel number. Only when the key repeats. */
  readonly index?: number;

  /** The keys this entity had before: it keeps its id and its history under the new one. */
  readonly renamedFrom?: readonly string[];

  readonly name: string;

  /** The catalogue icon it starts with, when the bundle names one. */
  readonly icon?: string;
  readonly capabilities: DeclaredCapabilities;
  readonly unitOfMeasurement?: string;
  readonly deviceClass?: string;
  readonly stateClass?: EntityStateClass;
  readonly displayPrecision?: number;

  /**
   * How a numeric sensor's number is shown, where its class's usual unit or decimals would
   * mislead. The unit is its own or any of its class that converts; another is left out.
   */
  readonly display?: EntityDisplay;

  /** What links it to the same reading reached another way. */
  readonly link?: EntityLinkHint;

  /**
   * False for an entity few houses want - a diagnostic, a raw register: it is created disabled,
   * until the owner enables it. The owner's choice outlives every later description.
   */
  readonly isEnabledByDefault?: boolean;
};

/** What a claimed device turns out to be. */
export type DeviceDescriptor = {
  readonly externalId: string;
  readonly name: string;
  readonly manufacturer?: string;
  readonly model?: string;
  readonly swVersion?: string;
  readonly hwVersion?: string;

  /** The hardware's MAC address, lower case with colons, when it says one. */
  readonly mac?: string;
  readonly serialNumber?: string;

  /**
   * The device this one is reached through, named the way this integration names devices.
   *
   * A BLE thermometer reached through an ESPHome proxy names the proxy here. It is what lets the
   * interface answer "why did six things go offline at once" with the one that actually did.
   */
  readonly viaExternalId?: string;

  /**
   * The device this one is part of, by its `externalId`: the inverter an EPS output belongs to.
   * Same vendor, one level. The house groups the two and removes the child with its parent.
   */
  readonly parentExternalId?: string;

  readonly entities: readonly EntityDescriptor[];
};

/** Where an entity sits on its device: what it is, and which repetition. */
export type EntityPlace = Pick<EntityDescriptor, 'key' | 'index'>;

/**
 * The entity identifiers of one device, found by where each entity sits. An id is composed once,
 * when the entity is created, so a mapper never composes one: it asks here.
 */
export type EntityLookup = {
  /**
   * Finds the identifier of the entity at a place.
   *
   * @param key - The descriptor's `key`.
   * @param index - The descriptor's `index`, when it has one.
   * @returns The entity's identifier, or undefined when the device has no such entity.
   */
  get: (key: string, index?: number) => EntityId | undefined;
};

/** The {@link EntityLookup} `hub` and the test harness build from a device's registered entities. */
export class EntityIds implements EntityLookup {
  readonly #ids: ReadonlyMap<string, EntityId>;

  /**
   * Holds a device's identifiers.
   *
   * @param entries - Each entity's place and its identifier.
   */
  constructor(entries: Iterable<readonly [EntityPlace, EntityId]>) {
    this.#ids = new Map([...entries].map(([place, id]) => [nameOf(place.key, place.index), id]));
  }

  /**
   * Finds the identifier of the entity at a place.
   *
   * @param key - The descriptor's `key`.
   * @param index - The descriptor's `index`, when it has one.
   * @returns The entity's identifier, or undefined when the device has no such entity.
   */
  get(key: string, index?: number): EntityId | undefined {
    return this.#ids.get(nameOf(key, index));
  }

  /**
   * Lists the device's identifiers.
   *
   * @returns Every identifier of the device.
   */
  values(): IterableIterator<EntityId> {
    return this.#ids.values();
  }
}

/**
 * One name per place, as `keys.lock.json` writes it: `key`, or `key#<index>`.
 *
 * @param key - The key.
 * @param index - The index, when there is one.
 * @returns The name.
 */
function nameOf(key: string, index: number | undefined): string {
  return index === undefined ? key : `${key}#${String(index)}`;
}

/** What a mapper may look at besides its own arguments. */
export type MappingContext = {
  /** The instance's own settings, already validated against the integration's schema. */
  readonly options: JsonObject;

  /** The device being mapped. */
  readonly claim: Claim;

  /** The entity identifiers `hub` gave this device, found by descriptor `key` and `index`. */
  readonly entities: EntityLookup;

  /**
   * The last state `hub` published for an entity.
   *
   * Present so that a command needing the current value can be built without asking the device.
   * Undefined before the entity has ever reported.
   *
   * @param entityId - The entity to look up.
   * @returns Its last known state, or undefined.
   */
  lastState: (entityId: EntityId) => CapabilityState | undefined;
};

/** The most requests one command may take, `toCommand`'s first among them. */
export const MAX_COMMAND_STEPS = 8;

/** One request of a command already sent, and what the transport answered. */
export type CommandStep = {
  readonly request: TransportRequest;
  readonly answer: unknown;

  /** Its place in the command: 0 for the request `toCommand` built. */
  readonly index: number;
};

/** A command, resolved to the device and entity it is for. */
export type CommandTarget = {
  readonly entityId: EntityId;
  readonly capability: CapabilityName;

  /** Already validated by `core` against the capability's command schema. */
  readonly command: JsonObject;
};

/**
 * The picture an image entity's report carries beside its state - an SVG, a PNG - which
 * the hub keeps and never publishes: the state says which picture it is (`revision`), and the
 * bytes are asked for by whoever shows it.
 */
export type ImageBlob = {
  readonly contentType: 'image/svg+xml' | 'image/png' | 'image/jpeg';

  /** The picture: an SVG's text, or bytes. */
  readonly data: string | Buffer;

  /** How often at most a new picture of the entity is announced; 2 s unless said. */
  readonly minIntervalMs?: number;
};

/** A report as an integration makes it: the state, and the picture of an image entity. */
export type ReportedState = StateReport & { readonly blob?: ImageBlob };

/** What a kind of device means, in terms of the canonical model. */
export type Integration<TOptions = JsonObject> = {
  /** The bundle kind: `zigbee2mqtt`, `shelly-gen2`. An instance of it gets its own id. */
  readonly id: string;

  /** Which transport carries it. */
  readonly transport: string;

  /** Validates the settings an owner supplied for an instance. */
  readonly optionsSchema: z.ZodType<TOptions>;

  /**
   * What to tell the transport to look for during a scan.
   *
   * The transport's own vocabulary - an mDNS service name, an MQTT topic filter - and opaque
   * here. An empty object means "whatever you would find anyway", which is what a code
   * integration on a transport that enumerates broadly uses.
   */
  readonly discovery: JsonObject;

  /**
   * Decides whether a discovered device is this integration's to own.
   *
   * @param discovered - What the scan found.
   * @param options - The instance's settings.
   * @returns The claim, or null when the device belongs to someone else.
   */
  claim: (discovered: Discovered, options: TOptions) => Claim | null;

  /**
   * True for a declarative driver: it has no discovery or claim of its own, and `hub` claims its
   * devices through their connection - the probe or the sighting that recognised them. Its
   * `claim` takes nothing, and a model code alone chooses it.
   */
  readonly bindsThroughConnection?: boolean;

  /**
   * States what the transport must carry for these devices.
   *
   * Data rather than an action: `hub` collects the answers from every instance sharing a
   * connection, deduplicates them, and applies the set once.
   *
   * @param claims - The devices this instance owns.
   * @param options - The instance's settings.
   * @returns Everything the transport should subscribe to or poll.
   */
  subscriptions: (claims: readonly Claim[], options: TOptions) => TransportSubscription[];

  /**
   * Says what a claimed device is and what it exposes.
   *
   * @param claim - The device.
   * @param options - The instance's settings.
   * @returns Its identity and its entities.
   */
  describe: (claim: Claim, options: TOptions) => DeviceDescriptor;

  /**
   * Turns something the device sent into canonical state.
   *
   * @param message - What arrived.
   * @param context - The claim, the settings and the last known state.
   * @returns One report per entity the message says something about, which may be none.
   */
  toState: (message: TransportInbound, context: MappingContext) => ReportedState[];

  /**
   * Turns a canonical command into something the transport can perform.
   *
   * @param target - The entity, the capability and the command.
   * @param context - The claim, the settings and the last known state.
   * @returns The request. Performing it is the transport's job.
   */
  toCommand: (target: CommandTarget, context: MappingContext) => TransportRequest;

  /**
   * Carries a command on once the transport answered its last request - for a device spoken to in
   * a conversation: a Bluetooth lock asked for a session first, then sent the command sealed with
   * it. Each step is a pure function of what came back; the hub sends what it returns, at most
   * {@link MAX_COMMAND_STEPS} requests in all, and stops at null. A throw fails the command with
   * its message.
   *
   * Optional: without it a command is the one request `toCommand` builds.
   *
   * @param target - The entity, the capability and the command.
   * @param step - The request just sent, what the transport answered, and its place (0 first).
   * @param context - The claim, the settings and the last known state.
   * @returns The next request, or null when the command is done.
   */
  continueCommand?: (
    target: CommandTarget,
    step: CommandStep,
    context: MappingContext,
  ) => TransportRequest | null;

  /**
   * What an answer to one of a command's requests says about the device: a plug that answers
   * "on" to "turn on", a Bot asked for its info right after. Reported as `toState`'s are. The hub
   * reads each answer here before `continueCommand` sees it; a throw is logged and the command
   * goes on, since the device did what it was asked.
   *
   * Optional: without it a command's answers only lead to the next request.
   *
   * @param target - The entity, the capability and the command.
   * @param step - The request just sent, what the transport answered, and its place (0 first).
   * @param context - The claim, the settings and the last known state.
   * @returns One report per entity the answer says something about, which may be none.
   */
  fromAnswer?: (
    target: CommandTarget,
    step: CommandStep,
    context: MappingContext,
  ) => ReportedState[];

  /**
   * Reads what a message says about the device itself, beyond its entities: the firmware it runs
   * now, which changes when it is updated and is otherwise only known from when it was found;
   * and how it is set up, when that decides its entities (`descriptor`).
   *
   * Optional: an integration whose messages say nothing of the kind leaves it out.
   *
   * @param message - What arrived.
   * @param context - The claim, the settings and the last known state.
   * @returns What the message says, field by field; undefined, or a field left out, when it says
   * nothing about it.
   */
  deviceInfo?: (message: TransportInbound, context: MappingContext) => DeviceInfo | undefined;

  /**
   * Says how a camera entity's picture is read, when it is one.
   *
   * Optional: an integration with no camera leaves it out.
   *
   * @param entityId - The entity.
   * @param context - The claim, the settings and the last known state.
   * @returns The stream source and what it is told to read, or undefined for an entity with none.
   */
  streamOf?: (entityId: EntityId, context: MappingContext) => StreamRequest | undefined;

  /**
   * What a device can tell of its past numeric readings - prices already published, a meter's
   * stored records - and how they are asked for. The hub asks once, right after the device's
   * entities are first registered - the device added by hand or adopted from those found: one
   * request for the last `days`, sent through the transport like a command, and what comes back
   * goes into those entities' history, never into their state.
   *
   * Optional: without it a device's history starts when it is added.
   */
  history?: HistoryImport;
};

/** How a driver imports a device's past readings when it is added. */
export type HistoryImport = {
  /**
   * How far back to ask, in days: at most 7 - bringing the hub's summaries up to date over the
   * stretch recomputes them for the whole house, and costs more the further back it goes. More is
   * asked as 7.
   */
  readonly days: number;

  /**
   * The request asking for the past.
   *
   * @param range - From when and until when, ISO 8601: until is when the hub asks, moments after
   * the entities were registered.
   * @param context - The claim, the settings and the entities' ids.
   * @returns The request, which the transport performs like a command's.
   */
  request: (range: HistoryRange, context: MappingContext) => TransportRequest;

  /**
   * Reads the past readings an answer holds, entity by entity. Left out: readings of an entity
   * that is not a numeric sensor, is linked to another or was registered before; a reading whose
   * time is not ISO 8601 with its zone or whose value is not a finite number; one at or after its
   * entity was registered, or older than 7 days (less when the hub keeps raw readings for less).
   *
   * @param answer - What the transport answered.
   * @param context - The claim, the settings and the entities' ids.
   * @returns The readings of each entity.
   */
  toReadings: (answer: unknown, context: MappingContext) => PastReadings[];
};

/** A stretch of the past, ISO 8601. */
export type HistoryRange = {
  readonly from: string;
  readonly to: string;
};

/** Past readings of one entity. */
export type PastReadings = {
  readonly entityId: EntityId;
  readonly readings: readonly PastReading[];
};

/** One past reading: when it was taken, ISO 8601, and its value. */
export type PastReading = {
  readonly at: string;
  readonly value: number;
};

/** How one camera's picture is read: which source, told what. */
export type StreamRequest = {
  readonly source: string;
  readonly args: JsonObject;
};

/** What a message says about the device itself. */
export type DeviceInfo = {
  readonly swVersion?: string;
  readonly hwVersion?: string;

  /**
   * What the device is now, for a device whose entities depend on how it is set up - a Bot in
   * switch or in press mode: the claim's own descriptor while it is still that, a new one to
   * describe it from once it changed. Left out when the message does not say.
   *
   * A new one is taken when the device still says it thirty seconds later - a message saying
   * the claim's own again drops it. The device is then described again: an entity
   * described both times stays, with its history; one no longer described is removed, with its
   * history; one described only now is added.
   */
  readonly descriptor?: unknown;
};

/** How long a device must keep saying it is set up differently before it is described again. */
export const REDESCRIBE_AFTER_MS = 30_000;
