/**
 * What the platform hands a package's `start`: the context (PACKAGES_DOCS.md 5.3).
 *
 * The SDK declares it and the platform implements it - `@nebulahome/package-host` builds the
 * object, and is type-checked against this declaration - so a package bundles none of it.
 */
import type {
  CapabilityCommand,
  CapabilityName,
  CapabilityState,
  DeclaredCapabilities,
  EntityDomain,
  EntityId,
  EntityStateClass,
  HistorySeries,
  JsonObject,
  JsonValue,
  ReportedCapabilityState,
  StateHistoryPoint,
  TelemetryPoint,
  TelemetryResolution,
} from '@nebulahome/ui-contract';

import type {
  ArgsOf,
  CommandsOf,
  EntityTypeDefinition,
  ValuesOf,
} from '../definitions/entity-type.js';
import type { SettingsDefinition, SettingsOf } from '../definitions/settings.js';
import type { Schema } from '../schema.js';

/** A value, or a promise of one. */
export type Awaitable<TValue> = TValue | Promise<TValue>;

/** Stops what a registration started: a handler, a subscription. */
export type Unsubscribe = () => void;

/** One log method: `(fields, message?)` or `(message)`. */
export type LogMethod = {
  (fields: object, message?: string): void;
  (message: string): void;
};

/** The package's logger: its lines are the package's log on its page. */
export type Logger = {
  readonly trace: LogMethod;
  readonly debug: LogMethod;
  readonly info: LogMethod;
  readonly warn: LogMethod;
  readonly error: LogMethod;
  readonly fatal: LogMethod;

  /**
   * A logger whose every line carries these fields too.
   *
   * @param fields - What each line adds.
   * @returns The logger.
   */
  readonly child: (fields: Record<string, unknown>) => Logger;
};

/** One entity of a platform capability, as `devices.sync` takes it. */
export type CapabilityEntityInput = {
  /** What follows the package's prefix in its id: `temperature` → `sensor.weather_temperature`. */
  readonly objectId: string;

  readonly name: string;
  readonly domain: EntityDomain;
  readonly capabilities: DeclaredCapabilities;
  readonly icon?: string;

  /**
   * The unit the device gives its numbers in. For a sensor of a class the platform knows, the
   * platform registers the class's own unit and converts every number reported - kW to W, °F to
   * °C - so report what the device says, as it says it.
   */
  readonly unitOfMeasurement?: string;

  /**
   * What the number measures: `temperature`, `power`, `energy`. A unit the class cannot be
   * converted from drops the class, and the number is kept as it comes.
   */
  readonly deviceClass?: string;

  /** How its numbers add up; the class's own when not said. */
  readonly stateClass?: EntityStateClass;

  /** How many decimals a number without a class is shown with. */
  readonly displayPrecision?: number;

  /**
   * How a numeric sensor's number is shown, where its class's usual unit or decimals would
   * mislead: `{ unit: 'V', decimals: 3 }` for a battery cell. The unit is its own or any of its
   * class that converts; another is left out, with a warning. The owner can still change it.
   */
  readonly display?: { readonly unit?: string; readonly decimals?: number };
};

/** One entity of one of the package's own entity types, as `devices.sync` takes it. */
export type CustomEntityInput = {
  readonly objectId: string;
  readonly name: string;

  /** The entity type: its domain is `custom`, its capability the type's. */
  readonly type: EntityTypeDefinition;

  readonly icon?: string;
};

/** One entity, as `devices.sync` takes it. */
export type EntityInput = CapabilityEntityInput | CustomEntityInput;

/** One device, as `devices.sync` takes it. */
export type DeviceInput = {
  /** Its own id at the package: stable, what finds it again after a restart. */
  readonly externalId: string;

  /** What it starts as called; the owner's name, once given, outlives it. */
  readonly name: string;

  readonly icon?: string;
  readonly manufacturer?: string;
  readonly model?: string;
  readonly swVersion?: string;
  readonly entities: readonly EntityInput[];
};

/** What the platform did with the package's devices. */
export type SyncResult = {
  readonly devices: readonly {
    readonly deviceId: string;
    readonly externalId: string;
    readonly entityIds: readonly EntityId[];
  }[];

  /** Entities written by no one, and why: log them. */
  readonly refused: readonly { readonly entityId: string; readonly reason: string }[];

  /** Devices gone from the list but kept, because an alias reads one of their entities. */
  readonly kept: readonly string[];
};

/** What a report may say besides the state. */
export type ReportOptions = {
  /** What no capability covers, as JSON. */
  readonly attributes?: JsonObject;

  /** False while the thing the entity stands for cannot be reached. */
  readonly isAvailable?: boolean;
};

/** One entity of the house, as it stands. */
export type EntitySnapshot = {
  readonly entityId: EntityId;
  readonly state: CapabilityState;
  readonly attributes: JsonObject;
  readonly isAvailable: boolean;

  /** When its state last differed, ISO 8601. */
  readonly lastChanged: string;

  /** When it was last reported, ISO 8601. */
  readonly lastUpdated: string;
};

/** A change of an entity's state. */
export type StateChange = {
  readonly entityId: EntityId;
  readonly current: EntitySnapshot;

  /** What it was; absent on the first report after the platform started. */
  readonly previous?: EntitySnapshot;
};

/** Which entities: of a domain, or by id. Neither is every entity. */
export type EntityFilter = {
  readonly domain?: EntityDomain;
  readonly entityIds?: readonly EntityId[];
};

/** One floor, room or the house itself, as the owner arranged them. Since 1.8. */
export type HouseArea = {
  readonly id: string;
  readonly name: string;

  /** `house`, `floor` or `room`. */
  readonly kind: string;

  /** The house a floor is in, or the floor a room is on. */
  readonly parentId: string | null;

  /** Which storey a floor is: 0 the ground, 1 the one above. Null for the rest. */
  readonly level: number | null;
  readonly icon: string | null;
  readonly sortOrder: number;
};

/** One device of the house. Since 1.8. */
export type HouseDevice = {
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;
  readonly manufacturer: string | null;
  readonly model: string | null;
  readonly swVersion: string | null;

  /** The owner's own id for it: the serial, the id the relay answers with. */
  readonly externalId: string | null;
  readonly areaId: string | null;

  /** The package or the integration (its vendor's id) that brought it. */
  readonly owner: string | null;
};

/** One entity of the house, as the owner sees it. Since 1.8. */
export type HouseEntity = {
  readonly entityId: EntityId;
  readonly name: string;
  readonly icon: string | null;

  /** What the owner shows it as, when not its address's domain: a relay as a light. */
  readonly shownDomain: string | null;
  readonly deviceId: string | null;

  /** Its own room, else its device's. */
  readonly areaId: string | null;
  readonly deviceClass: string | null;
  readonly unitOfMeasurement: string | null;
  readonly isHidden: boolean;

  /** The package or the integration (its vendor's id) that brought it; `derived` or `system` else. */
  readonly owner: string;

  /** Each declared capability and the device's own limits for it: a lamp's mired range. */
  readonly capabilities: Readonly<Record<string, JsonObject>>;
};

/** The house, whole: what `ctx.house.read` answers. Since 1.8. */
export type House = {
  readonly areas: readonly HouseArea[];
  readonly devices: readonly HouseDevice[];

  /** The enabled entities; linked ones are read through the entity they are linked to. */
  readonly entities: readonly HouseEntity[];
};

/** Where one of the containers the package declares stands. Since 1.12. */
export type ContainerStatus = {
  /** The id given in `defineContainer`. */
  readonly id: string;

  /**
   * `pulling` while its image downloads; `missing` before it is made, or when its download or
   * start failed, which `error` then says; else Docker's own state of it.
   */
  readonly state:
    | 'missing'
    | 'pulling'
    | 'created'
    | 'running'
    | 'paused'
    | 'restarting'
    | 'removing'
    | 'exited'
    | 'dead';

  /** The release of its image installed, once there is one. */
  readonly version: string | null;

  /** Why it is not running, in English. */
  readonly error: string | null;
};

/** Which entities' past `ctx.history` reads, over which window. Since 1.2. */
export type HistoryRead = {
  /** At most 64. */
  readonly entityIds: readonly EntityId[];

  /** Inclusive: a `Date` or ISO 8601. */
  readonly from: Date | string;

  /** Exclusive. */
  readonly to: Date | string;

  /** The most points of one entity, at most 10 000 (the default): the newest are kept. */
  readonly limit?: number;
};

/** Which entities' readings `ctx.history.telemetry` reads: `auto` picks by the window's length. */
export type TelemetryRead = HistoryRead & {
  readonly resolution?: TelemetryResolution | 'auto';
};

/** What a read of the past found. */
export type HistoryAnswer<TPoint> = {
  /** Each entity's points, oldest first. */
  readonly series: HistorySeries<TPoint>;

  /** The entities whose window held more than the limit: their oldest points are gone. */
  readonly truncated: readonly EntityId[];
};

/** Who may call a method: whoever may read packages, or whoever may configure them. */
export type RpcAccess = 'read' | 'configure';

/** Who called a method of the package's interface. */
export type RpcCaller = {
  readonly userId: string;
  readonly username: string;
  readonly role: string;
};

/** What a method's handler is told besides its input. */
export type RpcCall = {
  readonly caller: RpcCaller;
};

/** What a service's handler is told besides its input. */
export type ServiceCall = {
  /** The package or service that called, by its id. */
  readonly caller: string;
};

/** A change of the package's settings that reached the running process. */
export type SettingsChange<TValues> = {
  /** Every setting, as it stands now. */
  readonly values: TValues;

  /** The keys that changed. */
  readonly changed: readonly (keyof TValues & string)[];
};

/** The values of the settings a server declared, or plain JSON when it declared none. */
export type ServerSettings<TSettings> = [TSettings] extends [SettingsDefinition]
  ? SettingsOf<TSettings>
  : JsonObject;

/** A command of one of the package's entity types, as its handler is given it. */
export type CustomCommand<TArgs> = {
  readonly entityId: EntityId;
  readonly objectId: string;
  readonly args: TArgs;
};

/** The entities of one of the package's entity types, typed by its declaration. */
export type CustomEntities<TType extends EntityTypeDefinition> = {
  /**
   * The id of one of the package's entities of this type.
   *
   * @param objectId - What follows the package's prefix.
   * @returns `custom.<prefix>_<objectId>`.
   */
  readonly entityId: (objectId: string) => EntityId;

  /**
   * Reports some or all of an entity's values; an optional field may be null.
   *
   * @param entityId - The entity.
   * @param values - The values that changed, or all of them.
   * @param options - Its attributes and availability.
   */
  readonly report: (
    entityId: EntityId,
    values: Partial<ValuesOf<TType>>,
    options?: ReportOptions,
  ) => void;

  /**
   * Handles one of the type's commands; a throw is the command's failure.
   *
   * @param command - The command's id.
   * @param handler - What it does with the entity and the arguments.
   * @returns What stops the handler.
   * @throws {Error} When the command has a handler already.
   */
  readonly onCommand: <TCommand extends CommandsOf<TType>>(
    command: TCommand,
    handler: (command: CustomCommand<ArgsOf<TType, TCommand>>) => Awaitable<void>,
  ) => Unsubscribe;
};

/** Registering a method of the package's interface. */
export type RpcMethod = {
  (
    name: string,
    options: { readonly access: RpcAccess },
    handler: (input: JsonValue | undefined, call: RpcCall) => Awaitable<JsonValue | undefined>,
  ): void;
  <TInput>(
    name: string,
    options: { readonly access: RpcAccess; readonly input: Schema<TInput> },
    handler: (input: TInput, call: RpcCall) => Awaitable<JsonValue | undefined>,
  ): void;
};

/** How a live message is sent. Since 1.5. */
export type LivePublishOptions = {
  /**
   * Kept by the platform, and handed at once to an interface that follows the topic later, until
   * the next retained message on it replaces it: for the state a page draws. Off by default.
   */
  readonly isRetained?: boolean;
};

/** What a live message's handler is told besides the message: who sent it. Since 1.5. */
export type LiveCall = {
  readonly caller: RpcCaller;

  /**
   * The page it came from, as `usePageId` and `ctx.live.onPresence` name it. Absent on a platform
   * before 1.18, and from a client that is not a page. Since 1.18.
   */
  readonly pageId?: string;
};

/**
 * One open interface of the package - its page, a card, its background, a floating window, each
 * in one tab - opened or closed. Since 1.18.
 */
export type PagePresence = {
  /** The page, as its interface reads it with `usePageId`; new each time it mounts. */
  readonly pageId: string;

  /**
   * `open` when it mounts; `closed` as soon as it unmounts or its socket closes - the tab closed,
   * reloaded or lost its network. Its socket is also replaced every few minutes, when its access
   * token is refreshed: `closed` then `open` again for the same `pageId` within a moment, so wait
   * a little before acting on a `closed` that is costly to undo.
   */
  readonly state: 'open' | 'closed';

  /** Whose tab it is in. */
  readonly caller: RpcCaller;
};

/** Hearing one topic of the package's interfaces' live messages. Since 1.5. */
export type LiveOnMessage = {
  (topic: string, handler: (data: JsonValue, call: LiveCall) => Awaitable<void>): Unsubscribe;
  <TInput>(
    topic: string,
    options: { readonly input: Schema<TInput> },
    handler: (data: TInput, call: LiveCall) => Awaitable<void>,
  ): Unsubscribe;
};

/** Offering a service. */
export type ServiceProvide = {
  (
    name: string,
    handler: (input: unknown, call: ServiceCall) => Awaitable<JsonValue | undefined>,
  ): void;
  <TInput>(
    name: string,
    options: { readonly input: Schema<TInput> },
    handler: (input: TInput, call: ServiceCall) => Awaitable<JsonValue | undefined>,
  ): void;
};

/** Calling a service. */
export type ServiceCallFunction = {
  (
    target: string,
    name: string,
    input?: JsonValue,
    options?: { readonly timeoutMs?: number },
  ): Promise<unknown>;
  <TOutput>(
    target: string,
    name: string,
    input: JsonValue,
    options: { readonly timeoutMs?: number; readonly output: Schema<TOutput> },
  ): Promise<TOutput>;
};

/** What the platform hands `start`. */
export type ServerContext<TSettings = undefined> = {
  /** The package's id. */
  readonly id: string;

  /** The release running. */
  readonly version: string;

  readonly platform: { readonly version: string };

  /** The SDK version the platform implements. */
  readonly sdk: { readonly version: string };

  /** What the owner saved, defaults applied, secrets open. Current after a live change. */
  readonly settings: ServerSettings<TSettings>;

  /**
   * Hears a change of live settings, which reaches the process instead of restarting it.
   *
   * @param handler - What to do with the settings as they now stand.
   * @returns What stops it hearing.
   */
  readonly onSettingsChange: (
    handler: (change: SettingsChange<ServerSettings<TSettings>>) => Awaitable<void>,
  ) => Unsubscribe;

  /** `packages/<id>/data/`: what it keeps, in every backup. */
  readonly dataDir: string;

  /** `cache/packages/<id>/`: what it can make again, in no backup. */
  readonly cacheDir: string;

  /** Aborted when the package is asked to stop. */
  readonly signal: AbortSignal;

  readonly logger: Logger;

  /**
   * One of its entities' ids.
   *
   * @param domain - The entity's domain.
   * @param objectId - What follows the package's prefix.
   * @returns `<domain>.<prefix>_<objectId>`.
   */
  readonly entityId: (domain: EntityDomain, objectId: string) => EntityId;

  /**
   * The object id of one of its own entities.
   *
   * @param entityId - The entity.
   * @returns What follows the package's prefix, or undefined for anyone else's entity.
   */
  readonly objectIdOf: (entityId: string) => string | undefined;

  readonly devices: {
    /**
     * Registers every device and entity the package has, whole: what is left out is removed.
     *
     * @param devices - Every device, with its entities.
     * @param options - How long the platform has to answer.
     * @param options.timeoutMs - In milliseconds; 15 seconds when not said.
     * @returns What it wrote, and what it refused.
     */
    readonly sync: (
      devices: readonly DeviceInput[],
      options?: { readonly timeoutMs?: number },
    ) => Promise<SyncResult>;

    /**
     * Reports an entity's state, through the pipeline every report goes through.
     *
     * @param entityId - The entity.
     * @param state - One entry per capability.
     * @param options - Its attributes and availability.
     */
    readonly report: (
      entityId: EntityId,
      state: ReportedCapabilityState,
      options?: ReportOptions,
    ) => void;

    /**
     * Handles the commands routed to its entities; a throw is the command's failure.
     *
     * @param handler - What it does with one.
     * @returns What stops the handler.
     * @throws {Error} When there is a handler already.
     */
    readonly onCommand: (handler: (command: CapabilityCommand) => Awaitable<void>) => Unsubscribe;
  };

  /**
   * The entities of one of its entity types, typed.
   *
   * @param type - The entity type.
   * @returns Its entities' ids, reports and commands.
   */
  readonly custom: <TType extends EntityTypeDefinition>(type: TType) => CustomEntities<TType>;

  /** The rest of the house, read only. */
  readonly entities: {
    /**
     * One entity, as it stands.
     *
     * @param entityId - The entity.
     * @returns It, or undefined when there is none.
     */
    readonly get: (entityId: EntityId) => Promise<EntitySnapshot | undefined>;

    /**
     * Every entity, or those of a domain or by id.
     *
     * @param filter - Which.
     * @returns Them.
     */
    readonly list: (filter?: EntityFilter) => Promise<readonly EntitySnapshot[]>;

    /**
     * Hears every change of the entities a filter names.
     *
     * @param filter - Which.
     * @param handler - What to do with a change.
     * @returns What stops it hearing.
     */
    readonly subscribe: (
      filter: EntityFilter,
      handler: (change: StateChange) => Awaitable<void>,
    ) => Unsubscribe;

    /**
     * Sends a command to any entity of the house, checked as one a person sends: for a package
     * that acts for the house, such as a bridge to a voice assistant. Since 1.8.
     *
     * @param entityId - The entity.
     * @param capability - Which of its capabilities: `on_off`, `level`, `cover`.
     * @param command - The command and its arguments: `{ command: 'set_level', level: 40 }`.
     * @returns Once the entity's owner has accepted it.
     * @throws {Error} When the entity is unknown, cannot be asked this, or did not answer.
     */
    readonly command: (
      entityId: EntityId,
      capability: CapabilityName,
      command: JsonObject,
    ) => Promise<void>;
  };

  /**
   * The house as the owner arranged it: floors and rooms, devices, entities with their names and
   * capabilities. Read whole, when needed: it does not follow edits by itself. Since 1.8.
   */
  readonly house: {
    /**
     * Reads the house.
     *
     * @returns Its areas, devices and entities.
     */
    readonly read: () => Promise<House>;
  };

  /**
   * The past of the house's entities, read only, with the house's authority as `entities` has.
   * Since 1.2.
   */
  readonly history: {
    /**
     * The recorded changes of some entities over a window.
     *
     * @param read - Which entities, which window, how many points each at most.
     * @returns Each entity's changes, oldest first.
     */
    readonly states: (read: HistoryRead) => Promise<HistoryAnswer<StateHistoryPoint>>;

    /**
     * The numeric readings of some entities over a window, raw or in buckets.
     *
     * @param read - Which entities, which window, which resolution.
     * @returns Each entity's readings, oldest first, and the resolution read.
     */
    readonly telemetry: (
      read: TelemetryRead,
    ) => Promise<HistoryAnswer<TelemetryPoint> & { readonly resolution: TelemetryResolution }>;
  };

  /** The containers the package declares with `defineContainer`, as they run. Since 1.12. */
  readonly containers: {
    /**
     * Where each of them stands now, asked of the platform at each call.
     *
     * @returns One entry per container, in the order declared; empty for a package that declares
     * none, or while the platform has not yet taken them in (it is starting).
     * @throws {Error} When the platform's supervisor does not answer within 5 seconds: Docker is
     * not reachable, or the platform runs without it.
     */
    readonly status: () => Promise<readonly ContainerStatus[]>;
  };

  readonly rpc: {
    /** Registers a method its interface calls; a name registered twice throws. */
    readonly method: RpcMethod;
  };

  /**
   * The live channel to its open interfaces, over the interface's own socket: no polling, no
   * HTTP rate limit. Whoever may read packages hears it and may send to it. Since 1.5.
   */
  readonly live: {
    /**
     * Sends a message to every open interface following the topic. A topic is a letter, then
     * letters, digits and `.`, `_`, `:`, `-` (128 at most); a message is at most 1 MB as JSON.
     * One that is not is logged, not sent.
     */
    readonly publish: (topic: string, data: JsonValue, options?: LivePublishOptions) => void;

    /**
     * Hears what its interfaces send on a topic (`usePackageSend`); a topic heard twice throws.
     * A message its schema refuses is logged and dropped: nobody waits for an answer.
     */
    readonly onMessage: LiveOnMessage;

    /**
     * Hears its pages open and close (see {@link PagePresence}). The pages open when it is called
     * are told at once, as `open`, and so are those already open when the package (re)starts:
     * the platform says them again to a process that starts.
     *
     * Absent on a platform before 1.18: check `typeof ctx.live.onPresence === 'function'`, so the
     * package still runs there. Since 1.18.
     */
    readonly onPresence?: (handler: (presence: PagePresence) => Awaitable<void>) => Unsubscribe;
  };

  readonly services: {
    /** Answers a service other packages call; a name provided twice, or reserved, throws. */
    readonly provide: ServiceProvide;

    /** Calls another package's or the platform's service. */
    readonly call: ServiceCallFunction;
  };
};
