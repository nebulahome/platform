import { AnchorHTMLAttributes, ComponentType, ReactNode, RefObject } from "react";
//#region ../ui-contract/dist/entities.d.ts
/**
 * Entity identifiers: `<domain>.<object id>`, as the platform writes them everywhere - in its
 * API, on its bus, in automations. A package never composes one by hand: the server's
 * `ctx.entityId` does, and these read one back.
 */
/** The kinds of thing an entity is. */
declare const ENTITY_DOMAINS: readonly ["light", "switch", "sensor", "binary_sensor", "cover", "lock", "climate", "media_player", "camera", "button", "event", "update", "lawn_mower", "select", "number", "time", "calendar", "vacuum", "fan", "device_tracker", "geo_location", "image", "custom", "alias"];
/** The kind of thing an entity is. */
type EntityDomain = (typeof ENTITY_DOMAINS)[number];
/** An entity's identifier: `sensor.weather_temperature`. */
type EntityId = string;
/** What an entity identifier is made of. */
type ParsedEntityId = {
  readonly domain: EntityDomain;
  readonly objectId: string;
};
/**
 * Reads an entity identifier.
 *
 * @param entityId - The identifier.
 * @returns Its domain and object id, or undefined when it is not one.
 */
declare function parseEntityId(entityId: string): ParsedEntityId | undefined;
/**
 * Says whether a value is an entity identifier.
 *
 * @param value - The value.
 * @returns True when it is a string the platform would take as one.
 */
declare function isEntityId(value: unknown): value is EntityId;
//#endregion
//#region ../ui-contract/dist/capabilities.d.ts
/** Every capability an entity may declare. */
type CapabilityName = 'on_off' | 'level' | 'color_hs' | 'color_temp' | 'effect' | 'cover' | 'lock' | 'thermostat' | 'sensor_numeric' | 'sensor_binary' | 'sensor_text' | 'media_player' | 'camera' | 'button' | 'update' | 'lawn_mower' | 'select' | 'number' | 'time_of_day' | 'date' | 'datetime' | 'calendar' | 'event' | 'vacuum' | 'fan' | 'location' | 'image' | 'custom';
/** How a sensor's readings add up, for statistics: a reading, a running total, or a meter. */
type EntityStateClass = 'measurement' | 'total' | 'total_increasing';
/** The modes a thermostat may be set to. */
type ThermostatMode = 'off' | 'heat' | 'cool' | 'auto' | 'fan_only' | 'dry';
/** What a thermostat is doing, which is not the mode it is set to. */
type ThermostatAction = 'off' | 'idle' | 'heating' | 'cooling' | 'drying' | 'fan' | 'preheating' | 'defrosting';
/** What a player is doing. */
type PlaybackState = 'playing' | 'paused' | 'stopped' | 'idle' | 'buffering';
/** How a player repeats what it plays. */
type RepeatMode = 'off' | 'all' | 'one';
/** What a robot mower is doing. */
type LawnMowerActivity = 'mowing' | 'paused' | 'returning' | 'docked' | 'idle' | 'error';
/** What a robot vacuum is doing. */
type VacuumActivity = 'cleaning' | 'paused' | 'returning' | 'docked' | 'idle' | 'error';
/**
 * One room of a robot's map; its outline, when the robot shares its map, in percent of the map's
 * width and height from its top left.
 */
type VacuumRoom = {
  readonly id: string;
  readonly name: string;
  readonly outline?: readonly (readonly [number, number])[];
};
/** How a robot that can mop cleans. */
type VacuumCleanMode = 'vacuum' | 'mop' | 'vacuum_and_mop';
/** Which way a fan's blades turn. */
type FanDirection = 'forward' | 'reverse';
/** Where a location comes from. */
type LocationSource = 'gps' | 'router' | 'bluetooth' | 'bluetooth_le' | 'event';
/** How a number is set: a slider, a box, or a slider while the steps are few. */
type NumberMode = 'auto' | 'slider' | 'box';
/** One choice of a select. */
type SelectOption = {
  readonly value: string;
  readonly label: string;
};
/** The pictures an image entity may be. */
type ImageContentType = 'image/svg+xml' | 'image/png' | 'image/jpeg';
/** A colour of the tag palette, which a calendar is drawn in too. */
type CalendarColor = 'red' | 'orange' | 'amber' | 'yellow' | 'lime' | 'green' | 'teal' | 'cyan' | 'blue' | 'indigo' | 'violet' | 'pink';
/** One event as a calendar entity tells it: all day it has days, timed it has moments. */
type CalendarEventSummary = {
  readonly title: string;
  readonly icon: string | null;
  readonly modelId: string | null;
  readonly isAllDay: boolean;
  readonly startsOn: string | null;
  readonly endsOn: string | null;
  readonly startsAt: string | null;
  readonly endsAt: string | null;
};
/** A value of a custom entity's field: a scalar, or nothing yet. */
type CustomValue = string | number | boolean | null;
/** Each capability's state, as the house reads it back: every field there. */
type CapabilityStates = {
  readonly on_off: {
    readonly isOn: boolean;
  };
  readonly level: {
    readonly level: number;
  };
  readonly color_hs: {
    readonly hue: number;
    readonly saturation: number;
    readonly white?: number;
    readonly isActive?: boolean;
  };
  readonly color_temp: {
    readonly mireds: number;
    readonly isActive?: boolean;
  };
  readonly effect: {
    readonly effect: string | null;
  };
  readonly cover: {
    readonly position: number;
    readonly tilt?: number;
    readonly motion: 'opening' | 'closing' | 'stopped';
  };
  readonly lock: {
    readonly lockState: 'locked' | 'unlocked' | 'jammed';
    readonly motion?: 'locking' | 'unlocking' | 'opening';
    readonly isOpen?: boolean;
  };
  readonly thermostat: {
    readonly currentTemperature?: number;
    readonly targetTemperature: number;
    readonly targetTemperatureLow?: number;
    readonly targetTemperatureHigh?: number;
    readonly mode: ThermostatMode;
    readonly action: ThermostatAction;
    readonly humidity?: number;
    readonly targetHumidity?: number;
    readonly preset?: string | null;
    readonly fanMode?: string;
    readonly swingMode?: string;
    readonly swingHorizontalMode?: string;
  };
  readonly sensor_numeric: {
    readonly value: number;
  };
  readonly sensor_binary: {
    readonly isOn: boolean;
  };
  readonly sensor_text: {
    readonly value: string;
  };
  readonly media_player: {
    readonly playback: PlaybackState;
    readonly volume: number;
    readonly isMuted: boolean;
    readonly source?: string;
    readonly soundMode?: string;
    readonly isShuffled?: boolean;
    readonly repeat?: RepeatMode;
    readonly mediaTitle?: string;
    readonly mediaArtist?: string;
    readonly mediaAlbum?: string;
    readonly mediaImagePath?: string;
    readonly mediaDurationSeconds?: number;
    readonly mediaPositionSeconds?: number;
  };
  readonly camera: {
    readonly isStreamAvailable: boolean;
    readonly snapshotPath?: string;
    readonly isRecording: boolean;
    readonly isMotionDetectionOn?: boolean;
  };
  readonly button: Readonly<Record<never, never>>;
  readonly update: {
    readonly installedVersion: string | null;
    readonly latestVersion: string | null;
    readonly isInstalling: boolean;
    readonly progress: number | null;
    readonly title?: string;
    readonly releaseSummary?: string;
    readonly releaseUrl?: string;
  };
  readonly lawn_mower: {
    readonly activity: LawnMowerActivity;
    readonly isResumable: boolean;
  };
  readonly select: {
    readonly option: string | null;
  };
  readonly number: {
    readonly value: number | null;
  };
  /** A time of day, `HH:MM` or `HH:MM:SS` on a 24-hour clock in the house's time zone. */
  readonly time_of_day: {
    readonly value: string | null;
  };
  /** A day on the calendar, `YYYY-MM-DD`. */
  readonly date: {
    readonly value: string | null;
  };
  /** A moment, ISO 8601 with its offset: `2026-11-24T07:30:00+01:00`. */
  readonly datetime: {
    readonly value: string | null;
  };
  /** A calendar of the house, which the platform makes: on while one of its events is. */
  readonly calendar: {
    readonly isActive: boolean;
    readonly current: CalendarEventSummary | null;
    readonly next: CalendarEventSummary | null;
    readonly isStale: boolean;
  };
  /**
   * Something that happens and is over: a button pressed twice, the doorbell. The last one's type
   * and its moment, ISO 8601 with its offset, both null before the first; a fresh `at` for each.
   */
  readonly event: {
    readonly eventType: string | null;
    readonly at: string | null;
  };
  readonly vacuum: {
    readonly activity: VacuumActivity;
    readonly rooms: readonly VacuumRoom[];
    readonly isResumable: boolean;
    readonly fanSpeed?: string;
    readonly cleanMode?: VacuumCleanMode;
    readonly waterLevel?: string;
  };
  readonly fan: {
    readonly percentage?: number;
    readonly preset?: string | null;
    readonly isOscillating?: boolean;
    readonly direction?: FanDirection;
  };
  readonly location: {
    readonly zone: string | null;
    readonly latitude?: number;
    readonly longitude?: number;
    readonly accuracyMeters?: number;
    readonly locationName?: string;
    readonly distanceKm?: number;
    readonly ipAddress?: string;
    readonly macAddress?: string;
    readonly hostName?: string;
  };
  readonly image: {
    readonly contentType: ImageContentType;
    readonly revision: string;
    readonly width?: number;
    readonly height?: number;
  };
  readonly custom: {
    readonly values: Readonly<Record<string, CustomValue>>;
  };
};
/** Each capability's state, as a package reports it: what has a default may be left out. */
type ReportedStates = Omit<CapabilityStates, 'effect' | 'camera' | 'update' | 'lawn_mower' | 'select' | 'number' | 'time_of_day' | 'date' | 'datetime' | 'calendar' | 'event' | 'vacuum' | 'location'> & {
  readonly effect: Partial<CapabilityStates['effect']>;
  readonly location: Partial<CapabilityStates['location']>;
  readonly camera: Omit<CapabilityStates['camera'], 'isRecording'> & {
    readonly isRecording?: boolean;
  };
  readonly update: Partial<CapabilityStates['update']>;
  readonly lawn_mower: Omit<CapabilityStates['lawn_mower'], 'isResumable'> & {
    readonly isResumable?: boolean;
  };
  readonly select: Partial<CapabilityStates['select']>;
  readonly number: Partial<CapabilityStates['number']>;
  readonly time_of_day: Partial<CapabilityStates['time_of_day']>;
  readonly date: Partial<CapabilityStates['date']>;
  readonly datetime: Partial<CapabilityStates['datetime']>;
  readonly calendar: Pick<CapabilityStates['calendar'], 'isActive'> & Partial<Omit<CapabilityStates['calendar'], 'isActive'>>;
  readonly event: Partial<CapabilityStates['event']>;
  readonly vacuum: Pick<CapabilityStates['vacuum'], 'activity'> & Partial<Omit<CapabilityStates['vacuum'], 'activity'>>;
};
/** An entity's state, read back: one entry per capability it declares. */
type CapabilityState = { readonly [TName in CapabilityName]?: CapabilityStates[TName]; };
/** An entity's state, as reported: one entry per capability it declares. */
type ReportedCapabilityState = { readonly [TName in CapabilityName]?: ReportedStates[TName]; };
/** Each capability's params: the device's own limits, as an entity declares them. */
type CapabilityParams = {
  readonly on_off: {
    readonly isAssumed?: boolean;
  };
  readonly level: Readonly<Record<never, never>>;
  readonly color_hs: {
    readonly hasWhiteChannel?: boolean;
  };
  readonly color_temp: {
    readonly minMireds: number;
    readonly maxMireds: number;
  };
  readonly effect: {
    readonly effects: readonly string[];
  };
  readonly cover: {
    readonly hasPosition?: boolean;
    readonly hasTilt?: boolean;
  };
  readonly lock: {
    readonly hasCode?: boolean;
    readonly codeLength?: number;
    readonly canOpen?: boolean;
  };
  readonly thermostat: {
    readonly supportedModes: readonly ThermostatMode[];
    readonly minTemperature: number;
    readonly maxTemperature: number;
    readonly temperatureStep?: number;
    readonly hasTargetRange?: boolean;
    readonly hasTargetHumidity?: boolean;
    readonly minHumidity?: number;
    readonly maxHumidity?: number;
    readonly presets?: readonly string[];
    readonly fanModes?: readonly string[];
    readonly swingModes?: readonly string[];
    readonly swingHorizontalModes?: readonly string[];
  };
  readonly sensor_numeric: Readonly<Record<never, never>>;
  readonly sensor_binary: Readonly<Record<never, never>>;
  /**
   * Its values when they are a fixed list; whether the house may write it, its shortest and
   * longest, a pattern the whole text must match, and whether it is a password.
   */
  readonly sensor_text: {
    readonly options?: readonly string[];
    readonly canSet?: boolean;
    readonly minLength?: number;
    readonly maxLength?: number;
    readonly pattern?: string;
    readonly isPassword?: boolean;
  };
  readonly media_player: {
    readonly supportedSources?: readonly string[];
    readonly soundModes?: readonly string[];
    readonly hasSeek?: boolean;
    readonly hasVolume?: boolean;
    readonly hasVolumeStep?: boolean;
    readonly canStop?: boolean;
    readonly canSkip?: boolean;
    readonly hasShuffle?: boolean;
    readonly hasRepeat?: boolean;
  };
  readonly camera: {
    readonly hasSnapshot?: boolean;
    readonly hasStream?: boolean;
    readonly hasRecording?: boolean;
    readonly hasMotionDetection?: boolean;
  };
  readonly button: Readonly<Record<never, never>>;
  readonly update: {
    readonly canInstall?: boolean;
    readonly hasProgress?: boolean;
  };
  readonly lawn_mower: {
    readonly canPause?: boolean;
    readonly canStop?: boolean;
    readonly canDock?: boolean;
    readonly canResume?: boolean;
  };
  readonly select: {
    readonly options: readonly SelectOption[];
  };
  readonly number: {
    readonly min: number;
    readonly max: number;
    readonly step?: number;
    readonly mode?: NumberMode;
  };
  /** Whether the house may set it, in steps of seconds, and its earliest and latest. */
  readonly time_of_day: {
    readonly canSet?: boolean;
    readonly step?: number;
    readonly min?: string;
    readonly max?: string;
  };
  readonly date: {
    readonly canSet?: boolean;
    readonly min?: string;
    readonly max?: string;
  };
  readonly datetime: {
    readonly canSet?: boolean;
    readonly step?: number;
    readonly min?: string;
    readonly max?: string;
  };
  /** Which calendar it is and its colour; null on an alias. */
  readonly calendar: {
    readonly calendarId?: string | null;
    readonly color?: CalendarColor | null;
  };
  /** The types of event it reports, in the device's order. */
  readonly event: {
    readonly eventTypes?: readonly string[];
  };
  readonly vacuum: {
    readonly canPause?: boolean;
    readonly canStop?: boolean;
    readonly canDock?: boolean;
    readonly canLocate?: boolean;
    readonly canCleanRooms?: boolean;
    readonly canResume?: boolean;
    readonly canCleanSpot?: boolean;
    readonly fanSpeeds?: readonly string[];
    readonly cleanModes?: readonly VacuumCleanMode[];
    readonly waterLevels?: readonly string[];
  };
  readonly fan: {
    readonly speedCount?: number;
    readonly presets?: readonly string[];
    readonly canOscillate?: boolean;
    readonly canReverse?: boolean;
  };
  readonly location: {
    readonly source?: LocationSource;
  };
  readonly image: Readonly<Record<never, never>>;
  readonly custom: {
    readonly packageId: string;
    readonly type: string;
  };
};
/** What an entity declares it can do, with the device's own limits for each. */
type DeclaredCapabilities = { readonly [TName in CapabilityName]?: CapabilityParams[TName]; };
/** Each capability's commands, as the platform hands them over: checked, defaults applied. */
type CapabilityCommands = {
  readonly on_off: {
    readonly command: 'turn_on';
  } | {
    readonly command: 'turn_off';
  } | {
    readonly command: 'toggle';
  };
  readonly level: {
    readonly command: 'set_level';
    readonly level: number;
  };
  readonly color_hs: {
    readonly command: 'set_color';
    readonly hue: number;
    readonly saturation: number;
  } | {
    readonly command: 'set_white';
    readonly white: number;
  };
  readonly color_temp: {
    readonly command: 'set_color_temp';
    readonly mireds: number;
  };
  readonly effect: {
    readonly command: 'set_effect';
    readonly effect: string | null;
  };
  readonly cover: {
    readonly command: 'open';
  } | {
    readonly command: 'close';
  } | {
    readonly command: 'stop';
  } | {
    readonly command: 'set_position';
    readonly position: number;
  } | {
    readonly command: 'set_tilt';
    readonly tilt: number;
  };
  readonly lock: {
    readonly command: 'lock';
    readonly code?: string;
  } | {
    readonly command: 'unlock';
    readonly code?: string;
  } | {
    readonly command: 'open';
    readonly code?: string;
  };
  readonly thermostat: {
    readonly command: 'set_target';
    readonly temperature: number;
  } | {
    readonly command: 'set_target_range';
    readonly low: number;
    readonly high: number;
  } | {
    readonly command: 'set_humidity';
    readonly humidity: number;
  } | {
    readonly command: 'set_mode';
    readonly mode: ThermostatMode;
  } | {
    readonly command: 'set_preset';
    readonly preset: string | null;
  } | {
    readonly command: 'set_fan_mode';
    readonly fanMode: string;
  } | {
    readonly command: 'set_swing';
    readonly swingMode: string;
  } | {
    readonly command: 'set_swing_horizontal';
    readonly swingMode: string;
  };
  readonly media_player: {
    readonly command: 'play';
  } | {
    readonly command: 'pause';
  } | {
    readonly command: 'stop';
  } | {
    readonly command: 'next';
  } | {
    readonly command: 'previous';
  } | {
    readonly command: 'seek';
    readonly positionSeconds: number;
  } | {
    readonly command: 'set_volume';
    readonly volume: number;
  } | {
    readonly command: 'volume_up';
  } | {
    readonly command: 'volume_down';
  } | {
    readonly command: 'set_mute';
    readonly isMuted: boolean;
  } | {
    readonly command: 'set_source';
    readonly source: string;
  } | {
    readonly command: 'set_sound_mode';
    readonly soundMode: string;
  } | {
    readonly command: 'set_shuffle';
    readonly isShuffled: boolean;
  } | {
    readonly command: 'set_repeat';
    readonly repeat: RepeatMode;
  };
  readonly camera: {
    readonly command: 'snapshot';
  } | {
    readonly command: 'record';
    readonly durationSeconds: number;
  } | {
    readonly command: 'set_motion_detection';
    readonly isOn: boolean;
  };
  readonly button: {
    readonly command: 'press';
  };
  readonly update: {
    readonly command: 'install';
  };
  readonly lawn_mower: {
    readonly command: 'start';
  } | {
    readonly command: 'pause';
  } | {
    readonly command: 'stop';
  } | {
    readonly command: 'dock';
  } | {
    readonly command: 'resume';
  };
  readonly select: {
    readonly command: 'select_option';
    readonly option: string;
  };
  readonly number: {
    readonly command: 'set_value';
    readonly value: number;
  };
  readonly sensor_text: {
    readonly command: 'set_value';
    readonly value: string;
  };
  readonly time_of_day: {
    readonly command: 'set_value';
    readonly value: string;
  };
  readonly date: {
    readonly command: 'set_value';
    readonly value: string;
  };
  readonly datetime: {
    readonly command: 'set_value';
    readonly value: string;
  };
  readonly vacuum: {
    readonly command: 'start';
  } | {
    readonly command: 'pause';
  } | {
    readonly command: 'stop';
  } | {
    readonly command: 'dock';
  } | {
    readonly command: 'locate';
  } | {
    readonly command: 'resume';
  } | {
    readonly command: 'clean_rooms';
    readonly rooms: readonly string[];
  } | {
    readonly command: 'clean_spot';
  } | {
    readonly command: 'set_fan_speed';
    readonly fanSpeed: string;
  } | {
    readonly command: 'set_clean_mode';
    readonly cleanMode: VacuumCleanMode;
  } | {
    readonly command: 'set_water_level';
    readonly waterLevel: string;
  };
  readonly fan: {
    readonly command: 'set_percentage';
    readonly percentage: number;
  } | {
    readonly command: 'set_preset';
    readonly preset: string;
  } | {
    readonly command: 'set_oscillating';
    readonly isOscillating: boolean;
  } | {
    readonly command: 'set_direction';
    readonly direction: FanDirection;
  };
  readonly custom: {
    readonly command: string;
    readonly args: Readonly<Record<string, CustomValue>>;
  };
};
/** The capabilities that take commands: the others report only. */
type CommandableCapability = keyof CapabilityCommands;
/** A command the platform routed to one of the package's entities, typed by its capability. */
type CapabilityCommand = { readonly [TName in CommandableCapability]: {
  readonly entityId: EntityId;
  readonly capability: TName;
  readonly command: CapabilityCommands[TName];
}; }[CommandableCapability];
//#endregion
//#region ../ui-contract/dist/scope.d.ts
/**
 * Whose a piece of the interface is: a package's, or an integration's (its cards). The interface
 * draws each inside an element marked with the extension's scope, and the build rewrites the
 * extension's stylesheet to apply inside that element only.
 */
/** An extension of the interface: a package, or an integration, by id. */
type ExtensionSource = {
  readonly kind: 'package' | 'integration';
  readonly id: string;
};
//#endregion
//#region ../ui-contract/dist/card.d.ts
/** The cells a card can cover: 1×1, 2×1, 2×2 and 2×3. */
type CardSize = 'small' | 'wide' | 'medium' | 'large';
/** What a card is given. */
type CardProps<TOptions extends object = Readonly<Record<string, unknown>>, TSize extends CardSize = CardSize> = {
  /** Whose card it is: the package or the integration that adds it. */
  readonly source: ExtensionSource;
  readonly cardId: string;
  /** The card's declared name. */
  readonly name: string;
  /** What the owner titled this card, if anything. */
  readonly title: string | null;
  /** The size it is drawn at now. */
  readonly size: TSize;
  /** What its inspector asked, defaults applied. */
  readonly options: TOptions;
  /** Whether the dashboard is being edited: no interaction is expected. */
  readonly isEditing: boolean;
  /**
   * Whether it is drawn as a sample in the Add card catalogue, for a card that declares `preview`:
   * draw sample values, open no stream or subscription, send no command.
   */
  readonly isPreview: boolean;
};
/** Which entities an `entity` option, or an entity field, offers: those that pass every filter. */
type EntityFieldFilter = {
  /** Only entities of these domains; any when not said. */
  readonly domains?: readonly EntityDomain[] | undefined;
  /** Only entities that have every one of these capabilities. */
  readonly capabilities?: readonly CapabilityName[] | undefined;
};
/**
 * Which devices a `device` option, or a device field, offers: those that pass every filter. An
 * integration's card may name only its own vendor.
 */
type DeviceFieldFilter = {
  /** Only devices of this vendor (`acme`); any when not said. */
  readonly vendor?: string | undefined;
  /** Only devices of these drivers, by id (`duo`). */
  readonly drivers?: readonly string[] | undefined;
  /** Only devices of these models, by code (`DUO-2`). */
  readonly models?: readonly string[] | undefined;
};
//#endregion
//#region ../ui-contract/dist/json.d.ts
/**
 * JSON, as the platform passes it between a package and everything else: settings, attributes,
 * the input and output of a method.
 */
/** A JSON scalar. */
type JsonPrimitive = string | number | boolean | null;
/** Any JSON value. */
type JsonValue = JsonPrimitive | readonly JsonValue[] | JsonObject;
/** A JSON object. */
type JsonObject = {
  readonly [key: string]: JsonValue;
};
//#endregion
//#region ../ui-contract/dist/history.d.ts
/** How finely readings are read: every one, or a bucket of a minute, an hour or a day. */
type TelemetryResolution = 'raw' | '1m' | '1h' | '1d';
/** What caused a change, when the platform knows it. */
type ChangeCause = {
  readonly type: 'automation' | 'scene' | 'user' | 'device' | 'alias' | 'startup';
  /** Which run, scene or person; absent for a device and at startup. */
  readonly id?: string;
};
/** One change of an entity's state. */
type StateHistoryPoint = {
  /** When it changed, ISO 8601. */
  readonly time: string;
  /** What it became. */
  readonly state: CapabilityState;
  /** What it was; null for the first report the platform recorded. */
  readonly previousState: CapabilityState | null;
  readonly attributes: JsonObject;
  readonly isAvailable: boolean;
  /** Which package, integration or engine reported it. */
  readonly source: string;
  readonly cause?: ChangeCause;
};
/** One reading, or one bucket of readings. */
type TelemetryPoint = {
  /** The reading's time, or the bucket's start, ISO 8601. */
  readonly time: string;
  /** The reading, or the bucket's average. */
  readonly value: number;
  /** A bucket's lowest, highest and how many readings it holds; absent for raw readings. */
  readonly min?: number;
  readonly max?: number;
  readonly count?: number;
};
/** Each entity's points, oldest first: an entity never recorded, or not readable, has none. */
type HistorySeries<TPoint> = Readonly<Record<EntityId, readonly TPoint[]>>;
//#endregion
//#region ../ui-contract/dist/hooks/types.d.ts
/** One entity of the house, as the interface shows it. */
type EntityView = {
  readonly entityId: EntityId;
  readonly domain: EntityDomain;
  readonly name: string;
  readonly icon: string | null;
  /** Its device, by the id `useDevice` takes; null for an entity of no device. */
  readonly deviceId: string | null;
  /**
   * What it is on its device - `power`, `outlet` - as its integration declares it; for a
   * package's entity, its object id. Null for an alias, a calendar, a system or a container
   * entity.
   */
  readonly key: string | null;
  /** Which repetition of its key it is, from 1; null for a key its device has once. */
  readonly index: number | null;
  /** Its area's key - the entity's own, else its device's - as {@link AreaView} `key` says it. */
  readonly areaId: string | null;
  /**
   * What it declares it can do, with the device's limits: a cover's tilt, a thermostat's range
   * and modes, a select's options.
   */
  readonly capabilities: DeclaredCapabilities;
  readonly state: CapabilityState;
  readonly attributes: JsonObject;
  readonly isAvailable: boolean;
  readonly lastChanged: string;
  /**
   * The unit its number is stored in, whatever the unit it is read in: what to compute with.
   * `useFormatReading` writes it as the house reads it.
   */
  readonly unitOfMeasurement: string | null;
  readonly deviceClass: string | null;
  /** The decimals of a number without a class, when its integration says. */
  readonly displayPrecision: number | null;
};
/** A reading, written as the interface writes it. */
type ReadingText = {
  /** The number, in the viewer's language: "1.5"; a dash when there is none. */
  readonly figure: string;
  /** Its unit: "GB"; null when it has none. */
  readonly unit: string | null;
  /** Both: "1.5 GB", "62%". */
  readonly text: string;
};
/** Writes the numbers of entities as the whole interface does. */
type FormatReading = {
  /**
   * Writes a number of an entity - a numeric sensor's, a thermostat's temperature - in the closest
   * unit of its scale, or in the unit and the decimals its owner chose, and in the units of the
   * house. A number a person sets, a `number` entity's, is written in its own unit. Other entities
   * have no number: left without a `value`, they are written as a dash.
   *
   * @param entity - The entity.
   * @param value - The number, as the entity stores it: in its `unitOfMeasurement`, or in °C for a
   * thermostat. Its reading now when left out.
   * @param unit - The unit to write it in, to keep the numbers of one chart alike: that of the
   * largest of them, `format(entity, largest).unit`.
   * @returns The reading.
   */
  (entity: EntityView, value?: number, unit?: string | null): ReadingText;
  /**
   * Writes how far a reading moved: 0.5 °C is 0.9 °F, where the temperature 0.5 °C is 32.9.
   *
   * @param entity - The entity.
   * @param change - The difference between two of its numbers as it stores them, whatever its sign.
   * @returns It without its sign, in the unit it reads best in; null when it rounds to nothing.
   */
  readonly change: (entity: EntityView, change: number) => ReadingText | null;
};
/**
 * One device of the house, live, as a card reads it: what it is, and its entities by their key
 * and index. A device reached more than one way is one device: its entities are those that lead.
 */
type DeviceView = {
  /** Its id: what a `device` option holds, the slug for an integration's device. */
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;
  /** Its room's key, as {@link AreaView} `key` says it; null for a device in no room. */
  readonly areaId: string | null;
  readonly vendorId: string;
  readonly driverId: string;
  /** The model it was recognised as, or the owner picked; null when neither happened. */
  readonly model: string | null;
  /** Whether the platform reaches it now. */
  readonly isAvailable: boolean;
  /**
   * One of its entities by its key: `entity('temperature')`, or `entity('power', 2)` for the
   * second of a repeated key.
   *
   * @param key - The key its integration declares.
   * @param index - Which repetition, from 1; none for a key the device has once.
   * @returns The entity, or undefined when the device has none by that key.
   */
  readonly entity: (key: string, index?: number) => EntityView | undefined;
  /**
   * Every entity of one key: each outlet of a power strip.
   *
   * @param key - The key its integration declares.
   * @returns Them, ordered by index; empty when there is none.
   */
  readonly entities: (key: string) => readonly EntityView[];
};
/** A window of the past: between two moments (ISO 8601), or the last so many milliseconds. */
type HistoryWindow = {
  readonly from: string;
  readonly to: string;
} | {
  readonly lastMs: number;
};
/** Which entities' past `useStateHistory` reads, over which window. */
type HistoryQuery = {
  /** At most 64. */
  readonly entityIds: readonly EntityId[];
  readonly window: HistoryWindow;
  /** False holds the read back. */
  readonly isEnabled?: boolean;
  /** Reads it again every so often; a window of the last so many milliseconds moves with it. */
  readonly refetchIntervalMs?: number;
};
/** Which entities' readings `useTelemetry` reads: `auto` picks the resolution by the window. */
type TelemetryQuery = HistoryQuery & {
  readonly resolution?: TelemetryResolution | 'auto';
};
/** A read of the past, as it stands. */
type History<TPoint> = {
  /** Each entity's points, oldest first; empty while it loads. */
  readonly series: HistorySeries<TPoint>;
  /** The window read, in milliseconds since the epoch; undefined before the first answer. */
  readonly window: {
    readonly from: number;
    readonly to: number;
  } | undefined;
  /** The entities whose window held more than one read returns: their oldest points are gone. */
  readonly truncated: readonly EntityId[];
  readonly isLoading: boolean;
  readonly error: Error | null;
  /** Reads it again. */
  readonly refetch: () => void;
};
/** A read of readings, and the resolution it was read at. */
type Telemetry = History<TelemetryPoint> & {
  readonly resolution: TelemetryResolution;
};
/** What kind of place an area is. */
type AreaKind = 'house' | 'floor' | 'room';
/** One area of the house: the house itself, a floor, a room. */
type AreaView = {
  /** What `EntityView.areaId` names it by. */
  readonly key: string;
  readonly name: string;
  readonly kind: AreaKind;
  /** The floor a room is on, the house a floor is in; null for the house. */
  readonly parentKey: string | null;
  readonly icon: string | null;
  readonly sortOrder: number;
  /** A floor's storey: 0 the ground floor, -1 the one below; null for the rest. */
  readonly level: number | null;
  /** The house's position, when the owner has set it; null for the rest. */
  readonly latitude: number | null;
  readonly longitude: number | null;
};
/** A floor or a room to add to the house. */
type AreaDraft = {
  readonly kind: 'floor' | 'room';
  readonly name: string;
  /** The house a floor is in, the floor a room is on. */
  readonly parentKey: string;
  /** A floor's storey: 0 the ground floor, -1 the one below. */
  readonly level?: number;
};
/** Changes to the house's areas, with the viewer's permissions. */
type AreaActions = {
  /** Whether the viewer may change the areas (`area:write`). */
  readonly canEdit: boolean;
  /** Adds a floor or a room; its key comes from its name. */
  readonly create: (draft: AreaDraft) => Promise<AreaView>;
  readonly rename: (key: string, name: string) => Promise<void>;
  /** Moves a floor to another storey. */
  readonly setLevel: (key: string, level: number) => Promise<void>;
  /** Removes an area and everything under it. */
  readonly remove: (key: string) => Promise<void>;
};
/** How a picture is fetched. */
type PictureOptions = {
  /** A camera's still is fetched again this often; 15 seconds when not said, at least 2. */
  readonly refreshMs?: number;
  /** False holds it back. */
  readonly isEnabled?: boolean;
};
/** A camera's latest still, or an image entity's picture, as an address an `<img>` shows. */
type EntityPicture = {
  /** Null before there is one, or when the entity has none. */
  readonly url: string | null;
  readonly isLoading: boolean;
  readonly error: Error | null;
};
/** Which entities `useEntities` reads. */
type EntitiesFilter = {
  /** Whose: the extension's own (the default), anyone's, or a package's by id. */
  readonly owner?: 'self' | 'any' | (string & Record<never, never>);
  readonly domain?: EntityDomain;
  readonly entityIds?: readonly EntityId[];
};
/** What sending a command takes. */
type SendCommand = <TName extends CommandableCapability>(entityId: EntityId, capability: TName, command: CapabilityCommands[TName]) => Promise<void>;
/** Who is looking. */
type Viewer = {
  readonly userId: string;
  readonly username: string;
  readonly role: string;
  /**
   * Says whether the viewer holds a permission.
   *
   * @param permission - Its name: `package:configure`, `entity:control`.
   * @returns True when they do.
   */
  readonly can: (permission: string) => boolean;
};
/** The viewer's language and time zone, for `Intl`. */
type Locale = {
  readonly locale: string;
  readonly timeZone: string;
};
/** A plural's English: the form for one, and the form for any other number. */
type PluralEnglish = {
  readonly one: string;
  readonly other: string;
};
/** What fills a string's `{{placeholders}}`; `count` also picks a plural's form. */
type TranslationValues = Readonly<Record<string, string | number>>;
/**
 * Says one of the extension's strings in the viewer's language.
 *
 * The key is looked up in the extension's catalogue for that language (`locales/it.json`); when it
 * is not there, the English given here is said instead. A plural takes its English as
 * `{ one, other }` and the number as `count`: each language's catalogue holds the forms it needs.
 */
type Translate = (key: string, english: string | PluralEnglish, values?: TranslationValues) => string;
/** The extension's strings, in the viewer's language. */
type Translation = {
  readonly t: Translate;
  /** The language they are said in, `it`: the viewer's, whether or not the extension has it. */
  readonly locale: string;
};
/** Which theme the interface draws in. */
type Theme = {
  readonly scheme: 'light' | 'dark';
};
/** A sheet an entity's card may open with: its settings, or its history. */
type EntityCardView = 'settings' | 'history';
/**
 * A place of the platform, named by what it is: its address is the platform's. An entity opens
 * as its card, over the page that is open; `view` raises one of its sheets.
 */
type PlatformTarget = {
  readonly kind: 'entity';
  readonly entityId: EntityId;
  readonly view?: EntityCardView;
} | {
  readonly kind: 'device';
  readonly deviceId: string;
} | {
  readonly kind: 'dashboard';
  readonly dashboardId?: string;
};
/** Goes to a place of the platform. */
type PlatformNavigate = (target: PlatformTarget) => void;
/**
 * Opens an entity's card - the dialog the platform draws for every entity, with its controls,
 * history and settings - over the page that is open, as a tap on an entity anywhere in the
 * interface does.
 */
type OpenEntityCard = (entityId: EntityId, options?: {
  readonly view?: EntityCardView;
}) => void;
/** What a link takes besides where it goes: an anchor's attributes, but its address. */
type LinkAttributes = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  readonly children?: ReactNode;
};
/** A link to a place of the platform. */
type PlatformLinkProps = LinkAttributes & {
  readonly to: PlatformTarget;
};
/**
 * The interface's colours, as drawn where the extension is - its page's scheme included - each
 * one an `rgb()` or `color()` a canvas takes: `{ '--color-primary': 'rgb(124, 134, 255)' }`.
 */
type ThemeColors = Readonly<Record<`--color-${string}`, string>>;
/** What a toast says. */
type ToastMessage = {
  /** A few words, no full stop. */
  readonly title: string;
  /** One or two lines. */
  readonly message?: string;
  /** The one thing to do about it; doing it closes the toast. */
  readonly action?: {
    readonly label: string;
    readonly onSelect: () => void;
  };
};
/**
 * Shows one of the interface's toasts, one function per kind: bottom right, three at a time, the
 * rest waiting their turn; the same toast twice is shown once.
 */
type Toasts = {
  /** Confirms what was just done; stays 4 s. */
  readonly success: (message: ToastMessage) => void;
  /** Something that needs a look, not right now; stays 8 s. */
  readonly warning: (message: ToastMessage) => void;
  /** Something that failed; stays 10 s. */
  readonly error: (message: ToastMessage) => void;
  /** Something that started or changed; stays 6 s. */
  readonly info: (message: ToastMessage) => void;
};
/**
 * What a press may land in without being one outside: one element, or several that count as
 * inside together - a panel and the button that opens it.
 */
type OutsideTarget = RefObject<Element | null> | readonly RefObject<Element | null>[];
/** What the interface lends to implement the hooks and links both SDKs share. */
type UiHooksHost = {
  readonly useEntity: (entityId: EntityId) => EntityView | undefined;
  readonly useEntities: (filter?: EntitiesFilter) => readonly EntityView[];
  readonly useDevice: (deviceId: string) => DeviceView | undefined;
  readonly useCommand: () => SendCommand;
  readonly useStateHistory: (query: HistoryQuery) => History<StateHistoryPoint>;
  readonly useTelemetry: (query: TelemetryQuery) => Telemetry;
  readonly useAreas: () => readonly AreaView[];
  readonly useAreaActions: () => AreaActions;
  readonly useEntityPicture: (entityId: EntityId, options?: PictureOptions) => EntityPicture;
  readonly useTranslation: () => Translation;
  readonly useLocale: () => Locale;
  readonly useFormatReading: () => FormatReading;
  readonly useTheme: () => Theme;
  readonly useThemeColors: () => ThemeColors;
  readonly useViewer: () => Viewer;
  readonly useToast: () => Toasts;
  readonly usePlatformNavigate: () => PlatformNavigate;
  readonly PlatformLink: ComponentType<PlatformLinkProps>;
  readonly usePortalContainer: () => HTMLElement | null;
  readonly useEntityCard: () => OpenEntityCard;
  readonly useClickOutside: (target: OutsideTarget, onOutside: () => void, isEnabled?: boolean) => void;
  readonly useEscape: (onEscape: () => void, isEnabled?: boolean) => void;
  readonly useNow: (everyMs?: number) => number;
  readonly useReducedMotion: () => boolean;
  readonly useUnsavedGuard: (isDirty: boolean) => void;
};
//#endregion
export { CapabilityState as $, Translation as A, JsonPrimitive as B, Telemetry as C, ToastMessage as D, ThemeColors as E, HistorySeries as F, EntityFieldFilter as G, CardProps as H, StateHistoryPoint as I, CalendarEventSummary as J, ExtensionSource as K, TelemetryPoint as L, UiHooksHost as M, Viewer as N, Toasts as O, ChangeCause as P, CapabilityParams as Q, TelemetryResolution as R, SendCommand as S, Theme as T, CardSize as U, JsonValue as V, DeviceFieldFilter as W, CapabilityCommands as X, CapabilityCommand as Y, CapabilityName as Z, OutsideTarget as _, EntityId as _t, DeviceView as a, ImageContentType as at, PluralEnglish as b, parseEntityId as bt, EntityPicture as c, ReportedCapabilityState as ct, History as d, ThermostatAction as dt, CapabilityStates as et, HistoryQuery as f, ThermostatMode as ft, OpenEntityCard as g, EntityDomain as gt, Locale as h, ENTITY_DOMAINS as ht, AreaView as i, EntityStateClass as it, TranslationValues as j, Translate as k, EntityView as l, ReportedStates as lt, LinkAttributes as m, VacuumRoom as mt, AreaDraft as n, CustomValue as nt, EntitiesFilter as o, LawnMowerActivity as ot, HistoryWindow as p, VacuumActivity as pt, CalendarColor as q, AreaKind as r, DeclaredCapabilities as rt, EntityCardView as s, PlaybackState as st, AreaActions as t, CommandableCapability as tt, FormatReading as u, SelectOption as ut, PictureOptions as v, ParsedEntityId as vt, TelemetryQuery as w, ReadingText as x, PlatformTarget as y, isEntityId as yt, JsonObject as z };