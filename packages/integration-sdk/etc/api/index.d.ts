import { z } from "zod";
//#endregion
//#region ../contracts/dist/json.d.ts
/**
 * A JSON object, the shape most `jsonb` columns actually hold.
 *
 * Written as an index signature rather than `Record<string, JsonValue>` because `Record` is a
 * mapped type, which TypeScript resolves eagerly and therefore cannot use in the recursive
 * definition below (TS2456). The index signature is deferred, so it can.
 */
type JsonObject = {
  [key: string]: JsonValue;
};
/** Any value that survives a JSON round trip unchanged. */
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;
//#endregion
//#region ../contracts/dist/capabilities.d.ts
/** Every capability an entity may declare. */
declare const CAPABILITIES: readonly ["on_off", "level", "color_hs", "color_temp", "effect", "cover", "lock", "thermostat", "sensor_numeric", "sensor_binary", "sensor_text", "media_player", "camera", "button", "update", "lawn_mower", "select", "number", "time_of_day", "date", "datetime", "calendar", "event", "vacuum", "fan", "location", "image", "custom"];
/** The name of a single capability. */
type CapabilityName = (typeof CAPABILITIES)[number];
/**
 * The composite state of an entity: one entry per capability it declares.
 *
 * An entity is rarely one capability. A dimmable colour bulb is `on_off` plus `level` plus
 * `color_hs`, and its state carries all three, which is why this is a partial record rather
 * than a discriminated union - a union could only ever describe one of them at a time.
 */
declare const capabilityStateSchema: z.ZodObject<{
  on_off: z.ZodOptional<z.ZodObject<{
    isOn: z.ZodBoolean;
  }, z.core.$strip>>;
  level: z.ZodOptional<z.ZodObject<{
    level: z.ZodNumber;
  }, z.core.$strip>>;
  color_hs: z.ZodOptional<z.ZodObject<{
    hue: z.ZodNumber;
    saturation: z.ZodNumber;
    white: z.ZodOptional<z.ZodNumber>;
    isActive: z.ZodOptional<z.ZodBoolean>;
  }, z.core.$strip>>;
  color_temp: z.ZodOptional<z.ZodObject<{
    mireds: z.ZodInt;
    isActive: z.ZodOptional<z.ZodBoolean>;
  }, z.core.$strip>>;
  effect: z.ZodOptional<z.ZodObject<{
    effect: z.ZodDefault<z.ZodNullable<z.ZodString>>;
  }, z.core.$strip>>;
  cover: z.ZodOptional<z.ZodObject<{
    position: z.ZodNumber;
    tilt: z.ZodOptional<z.ZodNumber>;
    motion: z.ZodEnum<{
      opening: "opening";
      closing: "closing";
      stopped: "stopped";
    }>;
  }, z.core.$strip>>;
  lock: z.ZodOptional<z.ZodObject<{
    lockState: z.ZodEnum<{
      locked: "locked";
      unlocked: "unlocked";
      jammed: "jammed";
    }>;
    motion: z.ZodOptional<z.ZodEnum<{
      opening: "opening";
      locking: "locking";
      unlocking: "unlocking";
    }>>;
    isOpen: z.ZodOptional<z.ZodBoolean>;
  }, z.core.$strip>>;
  thermostat: z.ZodOptional<z.ZodObject<{
    currentTemperature: z.ZodOptional<z.ZodNumber>;
    targetTemperature: z.ZodNumber;
    targetTemperatureLow: z.ZodOptional<z.ZodNumber>;
    targetTemperatureHigh: z.ZodOptional<z.ZodNumber>;
    mode: z.ZodEnum<{
      off: "off";
      heat: "heat";
      cool: "cool";
      auto: "auto";
      fan_only: "fan_only";
      dry: "dry";
    }>;
    action: z.ZodEnum<{
      fan: "fan";
      off: "off";
      idle: "idle";
      heating: "heating";
      cooling: "cooling";
      drying: "drying";
      preheating: "preheating";
      defrosting: "defrosting";
    }>;
    humidity: z.ZodOptional<z.ZodNumber>;
    targetHumidity: z.ZodOptional<z.ZodNumber>;
    preset: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    fanMode: z.ZodOptional<z.ZodString>;
    swingMode: z.ZodOptional<z.ZodString>;
    swingHorizontalMode: z.ZodOptional<z.ZodString>;
  }, z.core.$strip>>;
  sensor_numeric: z.ZodOptional<z.ZodObject<{
    value: z.ZodNumber;
  }, z.core.$strip>>;
  sensor_binary: z.ZodOptional<z.ZodObject<{
    isOn: z.ZodBoolean;
  }, z.core.$strip>>;
  sensor_text: z.ZodOptional<z.ZodObject<{
    value: z.ZodString;
  }, z.core.$strip>>;
  media_player: z.ZodOptional<z.ZodObject<{
    playback: z.ZodEnum<{
      stopped: "stopped";
      idle: "idle";
      playing: "playing";
      paused: "paused";
      buffering: "buffering";
    }>;
    volume: z.ZodNumber;
    isMuted: z.ZodBoolean;
    source: z.ZodOptional<z.ZodString>;
    soundMode: z.ZodOptional<z.ZodString>;
    isShuffled: z.ZodOptional<z.ZodBoolean>;
    repeat: z.ZodOptional<z.ZodEnum<{
      off: "off";
      all: "all";
      one: "one";
    }>>;
    mediaTitle: z.ZodOptional<z.ZodString>;
    mediaArtist: z.ZodOptional<z.ZodString>;
    mediaAlbum: z.ZodOptional<z.ZodString>;
    mediaImagePath: z.ZodOptional<z.ZodString>;
    mediaDurationSeconds: z.ZodOptional<z.ZodNumber>;
    mediaPositionSeconds: z.ZodOptional<z.ZodNumber>;
  }, z.core.$strip>>;
  camera: z.ZodOptional<z.ZodObject<{
    isStreamAvailable: z.ZodBoolean;
    snapshotPath: z.ZodOptional<z.ZodString>;
    isRecording: z.ZodDefault<z.ZodBoolean>;
    isMotionDetectionOn: z.ZodOptional<z.ZodBoolean>;
  }, z.core.$strip>>;
  button: z.ZodOptional<z.ZodObject<{}, z.core.$strip>>;
  update: z.ZodOptional<z.ZodObject<{
    installedVersion: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    latestVersion: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    isInstalling: z.ZodDefault<z.ZodBoolean>;
    progress: z.ZodDefault<z.ZodNullable<z.ZodNumber>>;
    title: z.ZodOptional<z.ZodString>;
    releaseSummary: z.ZodOptional<z.ZodString>;
    releaseUrl: z.ZodOptional<z.ZodURL>;
  }, z.core.$strip>>;
  lawn_mower: z.ZodOptional<z.ZodObject<{
    activity: z.ZodEnum<{
      error: "error";
      idle: "idle";
      paused: "paused";
      mowing: "mowing";
      returning: "returning";
      docked: "docked";
    }>;
    isResumable: z.ZodDefault<z.ZodBoolean>;
  }, z.core.$strip>>;
  select: z.ZodOptional<z.ZodObject<{
    option: z.ZodDefault<z.ZodNullable<z.ZodString>>;
  }, z.core.$strip>>;
  number: z.ZodOptional<z.ZodObject<{
    value: z.ZodDefault<z.ZodNullable<z.ZodNumber>>;
  }, z.core.$strip>>;
  time_of_day: z.ZodOptional<z.ZodObject<{
    value: z.ZodDefault<z.ZodNullable<z.ZodString>>;
  }, z.core.$strip>>;
  date: z.ZodOptional<z.ZodObject<{
    value: z.ZodDefault<z.ZodNullable<z.ZodISODate>>;
  }, z.core.$strip>>;
  datetime: z.ZodOptional<z.ZodObject<{
    value: z.ZodDefault<z.ZodNullable<z.ZodISODateTime>>;
  }, z.core.$strip>>;
  calendar: z.ZodOptional<z.ZodObject<{
    isActive: z.ZodBoolean;
    current: z.ZodDefault<z.ZodNullable<z.ZodObject<{
      title: z.ZodString;
      icon: z.ZodNullable<z.ZodString>;
      modelId: z.ZodNullable<z.ZodUUID>;
      isAllDay: z.ZodBoolean;
      startsOn: z.ZodNullable<z.ZodISODate>;
      endsOn: z.ZodNullable<z.ZodISODate>;
      startsAt: z.ZodNullable<z.ZodISODateTime>;
      endsAt: z.ZodNullable<z.ZodISODateTime>;
    }, z.core.$strip>>>;
    next: z.ZodDefault<z.ZodNullable<z.ZodObject<{
      title: z.ZodString;
      icon: z.ZodNullable<z.ZodString>;
      modelId: z.ZodNullable<z.ZodUUID>;
      isAllDay: z.ZodBoolean;
      startsOn: z.ZodNullable<z.ZodISODate>;
      endsOn: z.ZodNullable<z.ZodISODate>;
      startsAt: z.ZodNullable<z.ZodISODateTime>;
      endsAt: z.ZodNullable<z.ZodISODateTime>;
    }, z.core.$strip>>>;
    isStale: z.ZodDefault<z.ZodBoolean>;
  }, z.core.$strip>>;
  event: z.ZodOptional<z.ZodObject<{
    eventType: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    at: z.ZodDefault<z.ZodNullable<z.ZodISODateTime>>;
  }, z.core.$strip>>;
  vacuum: z.ZodOptional<z.ZodObject<{
    activity: z.ZodEnum<{
      error: "error";
      idle: "idle";
      paused: "paused";
      returning: "returning";
      docked: "docked";
      cleaning: "cleaning";
    }>;
    rooms: z.ZodDefault<z.ZodArray<z.ZodObject<{
      id: z.ZodString;
      name: z.ZodString;
      outline: z.ZodOptional<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>>;
    }, z.core.$strip>>>;
    isResumable: z.ZodDefault<z.ZodBoolean>;
    fanSpeed: z.ZodOptional<z.ZodString>;
    cleanMode: z.ZodOptional<z.ZodEnum<{
      vacuum: "vacuum";
      mop: "mop";
      vacuum_and_mop: "vacuum_and_mop";
    }>>;
    waterLevel: z.ZodOptional<z.ZodString>;
  }, z.core.$strip>>;
  fan: z.ZodOptional<z.ZodObject<{
    percentage: z.ZodOptional<z.ZodNumber>;
    preset: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    isOscillating: z.ZodOptional<z.ZodBoolean>;
    direction: z.ZodOptional<z.ZodEnum<{
      reverse: "reverse";
      forward: "forward";
    }>>;
  }, z.core.$strip>>;
  location: z.ZodOptional<z.ZodObject<{
    zone: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    latitude: z.ZodOptional<z.ZodNumber>;
    longitude: z.ZodOptional<z.ZodNumber>;
    accuracyMeters: z.ZodOptional<z.ZodNumber>;
    locationName: z.ZodOptional<z.ZodString>;
    distanceKm: z.ZodOptional<z.ZodNumber>;
    ipAddress: z.ZodOptional<z.ZodString>;
    macAddress: z.ZodOptional<z.ZodString>;
    hostName: z.ZodOptional<z.ZodString>;
  }, z.core.$strip>>;
  image: z.ZodOptional<z.ZodObject<{
    contentType: z.ZodEnum<{
      "image/svg+xml": "image/svg+xml";
      "image/png": "image/png";
      "image/jpeg": "image/jpeg";
    }>;
    revision: z.ZodString;
    width: z.ZodOptional<z.ZodInt>;
    height: z.ZodOptional<z.ZodInt>;
  }, z.core.$strip>>;
  custom: z.ZodOptional<z.ZodObject<{
    values: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean, z.ZodNull]>>;
  }, z.core.$strip>>;
}, z.core.$strip>;
/** The composite state of an entity, keyed by capability. */
type CapabilityState = z.output<typeof capabilityStateSchema>;
//#endregion
//#region ../contracts/dist/entity-id.d.ts
/** The kinds of thing an entity can be. The domain is the part before the dot. */
declare const ENTITY_DOMAINS: readonly ["light", "switch", "sensor", "binary_sensor", "cover", "lock", "climate", "media_player", "camera", "button", "event", "update", "lawn_mower", "select", "number", "time", "calendar", "vacuum", "fan", "device_tracker", "geo_location", "image", "custom", "alias"];
/** The kind of thing an entity is. */
type EntityDomain = (typeof ENTITY_DOMAINS)[number];
/**
 * Validates an entity identifier and brands the result.
 *
 * The brand means an `EntityId` cannot be produced from a bare string without going through
 * validation. Identifiers reach the database as primary lookups and NATS as subject tokens, so
 * an unvalidated one does not fail where it was created - it fails somewhere else, later.
 */
declare const entityIdSchema: z.core.$ZodBranded<z.ZodString, "EntityId", "out">;
/** A validated `<domain>.<object_id>` identifier. */
type EntityId = z.output<typeof entityIdSchema>;
//#endregion
//#region ../contracts/dist/bluetooth.d.ts
/** How a scanner listens: passive only hears, active also asks devices for more. */
declare const BLUETOOTH_SCAN_MODES: readonly ["passive", "active"];
/** How a scanner listens. */
type BluetoothScanMode = (typeof BLUETOOTH_SCAN_MODES)[number];
/**
 * One advertisement a scanner heard: what a proxy reports through `sdk.bluetooth.scanner`, and
 * what the local adapter's D-Bus signals are turned into.
 */
declare const bluetoothAdvertSchema: z.ZodObject<{
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  addressType: z.ZodEnum<{
    public: "public";
    random: "random";
  }>;
  rssi: z.ZodInt;
  name: z.ZodOptional<z.ZodString>;
  manufacturerData: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>>;
  serviceData: z.ZodOptional<z.ZodRecord<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>>;
  serviceUuids: z.ZodOptional<z.ZodArray<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>>;
  at: z.ZodUnion<readonly [z.ZodDate, z.ZodPipe<z.ZodISODateTime, z.ZodTransform<Date, string>>]>;
}, z.core.$strip>;
/** One advertisement heard, as written. */
type BluetoothAdvertInput = z.input<typeof bluetoothAdvertSchema>;
/** One advertisement heard. */
type BluetoothAdvert = z.output<typeof bluetoothAdvertSchema>;
/**
 * What a device that can be a proxy declares in its profile: the scan modes its radio can run.
 */
declare const bluetoothProxyProfileSchema: z.ZodObject<{
  modes: z.ZodArray<z.ZodEnum<{
    active: "active";
    passive: "passive";
  }>>;
}, z.core.$strict>;
/** What a device that can be a proxy declares. */
type BluetoothProxyProfile = z.output<typeof bluetoothProxyProfileSchema>;
/** Arguments of `bluetooth-proxy.install`. */
declare const bluetoothProxyInstallArgsSchema: z.ZodObject<{
  mode: z.ZodEnum<{
    active: "active";
    passive: "passive";
  }>;
}, z.core.$strip>;
/** Arguments of `bluetooth-proxy.install`: the mode to rest in, which the hub picks. */
type BluetoothProxyInstallArgs = z.output<typeof bluetoothProxyInstallArgsSchema>;
/** Arguments of `bluetooth-proxy.filter`. */
declare const bluetoothProxyFilterArgsSchema: z.ZodObject<{
  addresses: z.ZodUnion<readonly [z.ZodLiteral<"all">, z.ZodArray<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>]>;
  active: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>;
/**
 * Arguments of `bluetooth-proxy.filter`: the addresses to forward, upper case, or `all`, and
 * whether the hub wants it scanning actively now.
 */
type BluetoothProxyFilterArgs = z.output<typeof bluetoothProxyFilterArgsSchema>;
/** What `bluetooth-proxy.state` answers: a device that can be a proxy, and whether it is one. */
declare const bluetoothProxyStateSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
  eligible: z.ZodLiteral<true>;
  installed: z.ZodBoolean;
  version: z.ZodOptional<z.ZodString>;
  shipped: z.ZodString;
  running: z.ZodBoolean;
  connections: z.ZodOptional<z.ZodObject<{
    free: z.ZodInt;
    limit: z.ZodInt;
  }, z.core.$strip>>;
}, z.core.$strip>, z.ZodObject<{
  eligible: z.ZodLiteral<false>;
  reason: z.ZodEnum<{
    battery: "battery";
    gen1: "gen1";
    firmware: "firmware";
    "no-bluetooth": "no-bluetooth";
    unsupported: "unsupported";
  }>;
  update: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>], "eligible">;
/** Whether a device can be a proxy, and whether it is. */
type BluetoothProxyState = z.output<typeof bluetoothProxyStateSchema>;
/** Arguments of `bluetooth-proxy.connect` and `bluetooth-proxy.disconnect`. */
declare const bluetoothProxyLinkArgsSchema: z.ZodObject<{
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
}, z.core.$strip>;
/** Arguments of `bluetooth-proxy.connect` and `bluetooth-proxy.disconnect`: the address. */
type BluetoothProxyLinkArgs = z.output<typeof bluetoothProxyLinkArgsSchema>;
/**
 * A device's services as a proxy that connects found them, for the hub to remember: the handles
 * are the device's, so any proxy can later connect with them and skip the search. The hub keeps
 * them only while they hold together.
 */
declare const bluetoothGattDatabaseSchema: z.ZodArray<z.ZodObject<{
  uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  handle: z.ZodInt;
  characteristics: z.ZodArray<z.ZodObject<{
    uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    handle: z.ZodInt;
    properties: z.ZodInt;
    descriptors: z.ZodArray<z.ZodObject<{
      uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
      handle: z.ZodInt;
    }, z.core.$strip>>;
  }, z.core.$strip>>;
}, z.core.$strip>>;
/** A device's services, as a proxy found them. */
type BluetoothGattDatabase = z.output<typeof bluetoothGattDatabaseSchema>;
/**
 * Arguments of `bluetooth-proxy.connect`: the device, and its services when the hub remembers them.
 * With them the proxy connects without searching and finds characteristics among them.
 */
declare const bluetoothProxyConnectArgsSchema: z.ZodObject<{
  database: z.ZodOptional<z.ZodArray<z.ZodObject<{
    uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    handle: z.ZodInt;
    characteristics: z.ZodArray<z.ZodObject<{
      uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
      handle: z.ZodInt;
      properties: z.ZodInt;
      descriptors: z.ZodArray<z.ZodObject<{
        uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
        handle: z.ZodInt;
      }, z.core.$strip>>;
    }, z.core.$strip>>;
  }, z.core.$strip>>>;
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
}, z.core.$strip>;
/** Arguments of `bluetooth-proxy.connect`. */
type BluetoothProxyConnectArgs = z.output<typeof bluetoothProxyConnectArgsSchema>;
/**
 * What `bluetooth-proxy.connect` answers: the MTU agreed, when the proxy knows it, and the
 * services when it searched them. A proxy that cannot connect without searching ignores the ones
 * it is given and answers with what it found.
 */
declare const bluetoothProxyConnectReplySchema: z.ZodObject<{
  mtu: z.ZodOptional<z.ZodInt>;
  database: z.ZodOptional<z.ZodArray<z.ZodObject<{
    uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    handle: z.ZodInt;
    characteristics: z.ZodArray<z.ZodObject<{
      uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
      handle: z.ZodInt;
      properties: z.ZodInt;
      descriptors: z.ZodArray<z.ZodObject<{
        uuid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
        handle: z.ZodInt;
      }, z.core.$strip>>;
    }, z.core.$strip>>;
  }, z.core.$strip>>>;
}, z.core.$strip>;
/** What `bluetooth-proxy.connect` answers, as a proxy writes it. */
type BluetoothProxyConnectReply = z.input<typeof bluetoothProxyConnectReplySchema>;
/** Arguments of `bluetooth-proxy.read`; it answers {@link bluetoothGattValueSchema}. */
declare const bluetoothProxyReadArgsSchema: z.ZodObject<{
  service: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  characteristic: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
}, z.core.$strip>;
/** Arguments of `bluetooth-proxy.read`. */
type BluetoothProxyReadArgs = z.output<typeof bluetoothProxyReadArgsSchema>;
/** Arguments of `bluetooth-proxy.write`. */
declare const bluetoothProxyWriteArgsSchema: z.ZodObject<{
  data: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  withResponse: z.ZodDefault<z.ZodBoolean>;
  service: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  characteristic: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
}, z.core.$strip>;
/** Arguments of `bluetooth-proxy.write`. */
type BluetoothProxyWriteArgs = z.output<typeof bluetoothProxyWriteArgsSchema>;
/** Arguments of `bluetooth-proxy.exchange`; it answers {@link bluetoothGattValueSchema}. */
declare const bluetoothProxyExchangeArgsSchema: z.ZodObject<{
  notify: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  data: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  withResponse: z.ZodDefault<z.ZodBoolean>;
  timeoutMs: z.ZodDefault<z.ZodInt>;
  service: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  characteristic: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
}, z.core.$strip>;
/** Arguments of `bluetooth-proxy.exchange`. */
type BluetoothProxyExchangeArgs = z.output<typeof bluetoothProxyExchangeArgsSchema>;
/** Arguments of `bluetooth-proxy.notify`. */
declare const bluetoothProxyNotifyArgsSchema: z.ZodObject<{
  isOn: z.ZodBoolean;
  service: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  characteristic: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
}, z.core.$strip>;
/** Arguments of `bluetooth-proxy.notify`. */
type BluetoothProxyNotifyArgs = z.output<typeof bluetoothProxyNotifyArgsSchema>;
/**
 * What a proxy that connects reports through its scanner's `gatt` without being asked: a value a
 * characteristic the hub turned on notified, a link lost - one for each link when its session
 * with the proxy drops - or how many connections it has free now.
 */
declare const bluetoothProxyGattEventSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
  service: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  characteristic: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  data: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  kind: z.ZodLiteral<"notification">;
}, z.core.$strip>, z.ZodObject<{
  reason: z.ZodOptional<z.ZodString>;
  address: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
  kind: z.ZodLiteral<"disconnected">;
}, z.core.$strip>, z.ZodObject<{
  free: z.ZodInt;
  limit: z.ZodInt;
  kind: z.ZodLiteral<"slots">;
}, z.core.$strip>], "kind">;
/** What a proxy reports on the links it holds, as written. */
type BluetoothProxyGattEventInput = z.input<typeof bluetoothProxyGattEventSchema>;
/** What a proxy reports on the links it holds. */
type BluetoothProxyGattEvent = z.output<typeof bluetoothProxyGattEventSchema>;
//#endregion
//#region ../contracts/dist/registration.d.ts
/**
 * How history should aggregate a numeric entity.
 *
 * `total_increasing` is the one that matters: energy consumed over a day is last minus first,
 * not a sum of averages, and only the integration knows which kind of counter it is reading.
 */
declare const ENTITY_STATE_CLASSES: readonly ["measurement", "total", "total_increasing"];
/** How history should aggregate a numeric entity. */
type EntityStateClass = (typeof ENTITY_STATE_CLASSES)[number];
/**
 * What an entity declares it can do, with the device's own limits for each.
 *
 * A partial record rather than a full one: an entity declares the capabilities it has, not every
 * capability that exists. Each capability's parameters are checked against that capability's own
 * schema, because `core` later validates commands against them - `color_temp` without its mired
 * range would be accepted here and then reject every `set_color_temp` for a reason the owner
 * cannot act on.
 */
declare const declaredCapabilitiesSchema: z.ZodRecord<z.ZodEnum<{
  number: "number";
  cover: "cover";
  lock: "lock";
  media_player: "media_player";
  camera: "camera";
  button: "button";
  event: "event";
  update: "update";
  lawn_mower: "lawn_mower";
  select: "select";
  calendar: "calendar";
  vacuum: "vacuum";
  fan: "fan";
  image: "image";
  custom: "custom";
  on_off: "on_off";
  level: "level";
  color_hs: "color_hs";
  color_temp: "color_temp";
  effect: "effect";
  thermostat: "thermostat";
  sensor_numeric: "sensor_numeric";
  sensor_binary: "sensor_binary";
  sensor_text: "sensor_text";
  time_of_day: "time_of_day";
  date: "date";
  datetime: "datetime";
  location: "location";
}> & z.core.$partial, z.ZodType<JsonObject, unknown, z.core.$ZodTypeInternals<JsonObject, unknown>>>;
/** What an entity declares it can do, with the device's own limits for each. */
type DeclaredCapabilities = z.output<typeof declaredCapabilitiesSchema>;
/**
 * What lets an entity be told apart from the same reading reached another way: where it sits in
 * Matter. Its key and index say the rest.
 */
declare const entityLinkHintSchema: z.ZodObject<{
  matter: z.ZodOptional<z.ZodObject<{
    endpoint: z.ZodInt;
    cluster: z.ZodInt;
    attribute: z.ZodInt;
  }, z.core.$strict>>;
}, z.core.$strict>;
/** What lets an entity be told apart from the same reading reached another way. */
type EntityLinkHint = z.output<typeof entityLinkHintSchema>;
//#endregion
//#region ../contracts/dist/entity-state.d.ts
/**
 * What an adapter publishes when a device reports.
 *
 * Deliberately smaller than {@link entityStateSchema}: an adapter reports what it observed, and
 * `core` is the single writer that decides `lastChanged`, resolves the context and persists the
 * result. An adapter that could set `lastChanged` itself would be a second writer of the
 * registry's most load-bearing field.
 */
declare const stateReportSchema: z.ZodObject<{
  entityId: z.core.$ZodBranded<z.ZodString, "EntityId", "out">;
  state: z.ZodObject<{
    on_off: z.ZodOptional<z.ZodObject<{
      isOn: z.ZodBoolean;
    }, z.core.$strip>>;
    level: z.ZodOptional<z.ZodObject<{
      level: z.ZodNumber;
    }, z.core.$strip>>;
    color_hs: z.ZodOptional<z.ZodObject<{
      hue: z.ZodNumber;
      saturation: z.ZodNumber;
      white: z.ZodOptional<z.ZodNumber>;
      isActive: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strip>>;
    color_temp: z.ZodOptional<z.ZodObject<{
      mireds: z.ZodInt;
      isActive: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strip>>;
    effect: z.ZodOptional<z.ZodObject<{
      effect: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    }, z.core.$strip>>;
    cover: z.ZodOptional<z.ZodObject<{
      position: z.ZodNumber;
      tilt: z.ZodOptional<z.ZodNumber>;
      motion: z.ZodEnum<{
        opening: "opening";
        closing: "closing";
        stopped: "stopped";
      }>;
    }, z.core.$strip>>;
    lock: z.ZodOptional<z.ZodObject<{
      lockState: z.ZodEnum<{
        locked: "locked";
        unlocked: "unlocked";
        jammed: "jammed";
      }>;
      motion: z.ZodOptional<z.ZodEnum<{
        opening: "opening";
        locking: "locking";
        unlocking: "unlocking";
      }>>;
      isOpen: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strip>>;
    thermostat: z.ZodOptional<z.ZodObject<{
      currentTemperature: z.ZodOptional<z.ZodNumber>;
      targetTemperature: z.ZodNumber;
      targetTemperatureLow: z.ZodOptional<z.ZodNumber>;
      targetTemperatureHigh: z.ZodOptional<z.ZodNumber>;
      mode: z.ZodEnum<{
        off: "off";
        heat: "heat";
        cool: "cool";
        auto: "auto";
        fan_only: "fan_only";
        dry: "dry";
      }>;
      action: z.ZodEnum<{
        fan: "fan";
        off: "off";
        idle: "idle";
        heating: "heating";
        cooling: "cooling";
        drying: "drying";
        preheating: "preheating";
        defrosting: "defrosting";
      }>;
      humidity: z.ZodOptional<z.ZodNumber>;
      targetHumidity: z.ZodOptional<z.ZodNumber>;
      preset: z.ZodOptional<z.ZodNullable<z.ZodString>>;
      fanMode: z.ZodOptional<z.ZodString>;
      swingMode: z.ZodOptional<z.ZodString>;
      swingHorizontalMode: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    sensor_numeric: z.ZodOptional<z.ZodObject<{
      value: z.ZodNumber;
    }, z.core.$strip>>;
    sensor_binary: z.ZodOptional<z.ZodObject<{
      isOn: z.ZodBoolean;
    }, z.core.$strip>>;
    sensor_text: z.ZodOptional<z.ZodObject<{
      value: z.ZodString;
    }, z.core.$strip>>;
    media_player: z.ZodOptional<z.ZodObject<{
      playback: z.ZodEnum<{
        stopped: "stopped";
        idle: "idle";
        playing: "playing";
        paused: "paused";
        buffering: "buffering";
      }>;
      volume: z.ZodNumber;
      isMuted: z.ZodBoolean;
      source: z.ZodOptional<z.ZodString>;
      soundMode: z.ZodOptional<z.ZodString>;
      isShuffled: z.ZodOptional<z.ZodBoolean>;
      repeat: z.ZodOptional<z.ZodEnum<{
        off: "off";
        all: "all";
        one: "one";
      }>>;
      mediaTitle: z.ZodOptional<z.ZodString>;
      mediaArtist: z.ZodOptional<z.ZodString>;
      mediaAlbum: z.ZodOptional<z.ZodString>;
      mediaImagePath: z.ZodOptional<z.ZodString>;
      mediaDurationSeconds: z.ZodOptional<z.ZodNumber>;
      mediaPositionSeconds: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    camera: z.ZodOptional<z.ZodObject<{
      isStreamAvailable: z.ZodBoolean;
      snapshotPath: z.ZodOptional<z.ZodString>;
      isRecording: z.ZodDefault<z.ZodBoolean>;
      isMotionDetectionOn: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strip>>;
    button: z.ZodOptional<z.ZodObject<{}, z.core.$strip>>;
    update: z.ZodOptional<z.ZodObject<{
      installedVersion: z.ZodDefault<z.ZodNullable<z.ZodString>>;
      latestVersion: z.ZodDefault<z.ZodNullable<z.ZodString>>;
      isInstalling: z.ZodDefault<z.ZodBoolean>;
      progress: z.ZodDefault<z.ZodNullable<z.ZodNumber>>;
      title: z.ZodOptional<z.ZodString>;
      releaseSummary: z.ZodOptional<z.ZodString>;
      releaseUrl: z.ZodOptional<z.ZodURL>;
    }, z.core.$strip>>;
    lawn_mower: z.ZodOptional<z.ZodObject<{
      activity: z.ZodEnum<{
        error: "error";
        idle: "idle";
        paused: "paused";
        mowing: "mowing";
        returning: "returning";
        docked: "docked";
      }>;
      isResumable: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strip>>;
    select: z.ZodOptional<z.ZodObject<{
      option: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    }, z.core.$strip>>;
    number: z.ZodOptional<z.ZodObject<{
      value: z.ZodDefault<z.ZodNullable<z.ZodNumber>>;
    }, z.core.$strip>>;
    time_of_day: z.ZodOptional<z.ZodObject<{
      value: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    }, z.core.$strip>>;
    date: z.ZodOptional<z.ZodObject<{
      value: z.ZodDefault<z.ZodNullable<z.ZodISODate>>;
    }, z.core.$strip>>;
    datetime: z.ZodOptional<z.ZodObject<{
      value: z.ZodDefault<z.ZodNullable<z.ZodISODateTime>>;
    }, z.core.$strip>>;
    calendar: z.ZodOptional<z.ZodObject<{
      isActive: z.ZodBoolean;
      current: z.ZodDefault<z.ZodNullable<z.ZodObject<{
        title: z.ZodString;
        icon: z.ZodNullable<z.ZodString>;
        modelId: z.ZodNullable<z.ZodUUID>;
        isAllDay: z.ZodBoolean;
        startsOn: z.ZodNullable<z.ZodISODate>;
        endsOn: z.ZodNullable<z.ZodISODate>;
        startsAt: z.ZodNullable<z.ZodISODateTime>;
        endsAt: z.ZodNullable<z.ZodISODateTime>;
      }, z.core.$strip>>>;
      next: z.ZodDefault<z.ZodNullable<z.ZodObject<{
        title: z.ZodString;
        icon: z.ZodNullable<z.ZodString>;
        modelId: z.ZodNullable<z.ZodUUID>;
        isAllDay: z.ZodBoolean;
        startsOn: z.ZodNullable<z.ZodISODate>;
        endsOn: z.ZodNullable<z.ZodISODate>;
        startsAt: z.ZodNullable<z.ZodISODateTime>;
        endsAt: z.ZodNullable<z.ZodISODateTime>;
      }, z.core.$strip>>>;
      isStale: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strip>>;
    event: z.ZodOptional<z.ZodObject<{
      eventType: z.ZodDefault<z.ZodNullable<z.ZodString>>;
      at: z.ZodDefault<z.ZodNullable<z.ZodISODateTime>>;
    }, z.core.$strip>>;
    vacuum: z.ZodOptional<z.ZodObject<{
      activity: z.ZodEnum<{
        error: "error";
        idle: "idle";
        paused: "paused";
        returning: "returning";
        docked: "docked";
        cleaning: "cleaning";
      }>;
      rooms: z.ZodDefault<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        name: z.ZodString;
        outline: z.ZodOptional<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>>;
      }, z.core.$strip>>>;
      isResumable: z.ZodDefault<z.ZodBoolean>;
      fanSpeed: z.ZodOptional<z.ZodString>;
      cleanMode: z.ZodOptional<z.ZodEnum<{
        vacuum: "vacuum";
        mop: "mop";
        vacuum_and_mop: "vacuum_and_mop";
      }>>;
      waterLevel: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    fan: z.ZodOptional<z.ZodObject<{
      percentage: z.ZodOptional<z.ZodNumber>;
      preset: z.ZodOptional<z.ZodNullable<z.ZodString>>;
      isOscillating: z.ZodOptional<z.ZodBoolean>;
      direction: z.ZodOptional<z.ZodEnum<{
        reverse: "reverse";
        forward: "forward";
      }>>;
    }, z.core.$strip>>;
    location: z.ZodOptional<z.ZodObject<{
      zone: z.ZodDefault<z.ZodNullable<z.ZodString>>;
      latitude: z.ZodOptional<z.ZodNumber>;
      longitude: z.ZodOptional<z.ZodNumber>;
      accuracyMeters: z.ZodOptional<z.ZodNumber>;
      locationName: z.ZodOptional<z.ZodString>;
      distanceKm: z.ZodOptional<z.ZodNumber>;
      ipAddress: z.ZodOptional<z.ZodString>;
      macAddress: z.ZodOptional<z.ZodString>;
      hostName: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    image: z.ZodOptional<z.ZodObject<{
      contentType: z.ZodEnum<{
        "image/svg+xml": "image/svg+xml";
        "image/png": "image/png";
        "image/jpeg": "image/jpeg";
      }>;
      revision: z.ZodString;
      width: z.ZodOptional<z.ZodInt>;
      height: z.ZodOptional<z.ZodInt>;
    }, z.core.$strip>>;
    custom: z.ZodOptional<z.ZodObject<{
      values: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean, z.ZodNull]>>;
    }, z.core.$strip>>;
  }, z.core.$strip>;
  attributes: z.ZodOptional<z.ZodType<JsonObject, unknown, z.core.$ZodTypeInternals<JsonObject, unknown>>>;
  isAvailable: z.ZodOptional<z.ZodBoolean>;
  observedAt: z.ZodOptional<z.ZodUnion<readonly [z.ZodDate, z.ZodPipe<z.ZodISODateTime, z.ZodTransform<Date, string>>]>>;
}, z.core.$strip>;
/** What an adapter publishes when a device reports. */
type StateReport = z.output<typeof stateReportSchema>;
//#endregion
//#region ../contracts/dist/infrared.d.ts
/** What a code is sent as: infrared, or radio on 433 MHz. */
declare const INFRARED_SIGNALS: readonly ["ir", "rf"];
/** What a code is sent as. */
type InfraredSignal = (typeof INFRARED_SIGNALS)[number];
/** The protocols the codec recognises a code as; one it does not is raw timings. */
declare const INFRARED_PROTOCOLS: readonly ["nec", "nec-ext", "samsung32", "sirc", "sirc15", "sirc20", "rc5"];
/** A protocol the codec recognises. */
type InfraredProtocolName = (typeof INFRARED_PROTOCOLS)[number];
/** A code recognised as a protocol: its address and command. */
declare const infraredProtocolSchema: z.ZodObject<{
  name: z.ZodEnum<{
    nec: "nec";
    "nec-ext": "nec-ext";
    samsung32: "samsung32";
    sirc: "sirc";
    sirc15: "sirc15";
    sirc20: "sirc20";
    rc5: "rc5";
  }>;
  address: z.ZodInt;
  command: z.ZodInt;
}, z.core.$strip>;
/** A code recognised as a protocol. */
type InfraredProtocol = z.output<typeof infraredProtocolSchema>;
/**
 * A code, whichever blaster learned it: the pulses in microseconds, a mark then a space in turn,
 * starting with a mark; the carrier an IR code is modulated on (0 for RF, which is on-off keyed);
 * an RF code's frequency; and the protocol, when the codec recognises one.
 */
declare const infraredCodeSchema: z.ZodObject<{
  signal: z.ZodEnum<{
    ir: "ir";
    rf: "rf";
  }>;
  carrierHz: z.ZodInt;
  frequencyHz: z.ZodOptional<z.ZodInt>;
  pulses: z.ZodArray<z.ZodInt>;
  protocol: z.ZodOptional<z.ZodObject<{
    name: z.ZodEnum<{
      nec: "nec";
      "nec-ext": "nec-ext";
      samsung32: "samsung32";
      sirc: "sirc";
      sirc15: "sirc15";
      sirc20: "sirc20";
      rc5: "rc5";
    }>;
    address: z.ZodInt;
    command: z.ZodInt;
  }, z.core.$strip>>;
}, z.core.$strip>;
/** A code. */
type InfraredCode = z.output<typeof infraredCodeSchema>;
/** What a blaster declares in its profile: the signals it sends, and whether it can learn. */
declare const infraredProfileSchema: z.ZodObject<{
  signals: z.ZodUnion<readonly [z.ZodTuple<[z.ZodLiteral<"ir">], null>, z.ZodTuple<[z.ZodLiteral<"ir">, z.ZodLiteral<"rf">], null>]>;
  receives: z.ZodBoolean;
}, z.core.$strict>;
/** What a blaster declares. */
type InfraredProfile = z.output<typeof infraredProfileSchema>;
/** Arguments of `infrared.send` ({@link INFRARED_OPS}, in `reserved-ops.ts`). */
declare const infraredSendArgsSchema: z.ZodObject<{
  code: z.ZodObject<{
    signal: z.ZodEnum<{
      ir: "ir";
      rf: "rf";
    }>;
    carrierHz: z.ZodInt;
    frequencyHz: z.ZodOptional<z.ZodInt>;
    pulses: z.ZodArray<z.ZodInt>;
    protocol: z.ZodOptional<z.ZodObject<{
      name: z.ZodEnum<{
        nec: "nec";
        "nec-ext": "nec-ext";
        samsung32: "samsung32";
        sirc: "sirc";
        sirc15: "sirc15";
        sirc20: "sirc20";
        rc5: "rc5";
      }>;
      address: z.ZodInt;
      command: z.ZodInt;
    }, z.core.$strip>>;
  }, z.core.$strip>;
}, z.core.$strip>;
/** Arguments of `infrared.send`. */
type InfraredSendArgs = z.output<typeof infraredSendArgsSchema>;
/** Arguments of `infrared.learn`; it resolves with an {@link infraredCodeSchema}. */
declare const infraredLearnArgsSchema: z.ZodObject<{
  signal: z.ZodEnum<{
    ir: "ir";
    rf: "rf";
  }>;
  timeoutMs: z.ZodInt;
}, z.core.$strip>;
/** Arguments of `infrared.learn`. */
type InfraredLearnArgs = z.output<typeof infraredLearnArgsSchema>;
/** Arguments of `infrared.sweep`. */
declare const infraredSweepArgsSchema: z.ZodObject<{
  timeoutMs: z.ZodInt;
}, z.core.$strip>;
/** Arguments of `infrared.sweep`. */
type InfraredSweepArgs = z.output<typeof infraredSweepArgsSchema>;
/** What `infrared.sweep` resolves with. */
declare const infraredSweepResultSchema: z.ZodObject<{
  frequencyHz: z.ZodInt;
}, z.core.$strip>;
/** What `infrared.sweep` resolves with. */
type InfraredSweepResult = z.output<typeof infraredSweepResultSchema>;
//#endregion
//#region ../contracts/dist/integration-setup.d.ts
/** Validates one field of a group. */
declare const setupFieldSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
  type: z.ZodLiteral<"text">;
  placeholder: z.ZodOptional<z.ZodString>;
  pattern: z.ZodOptional<z.ZodString>;
  patternMessage: z.ZodOptional<z.ZodString>;
  minLength: z.ZodOptional<z.ZodInt>;
  maxLength: z.ZodDefault<z.ZodInt>;
  default: z.ZodOptional<z.ZodString>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
  type: z.ZodLiteral<"secret">;
  pattern: z.ZodOptional<z.ZodString>;
  patternMessage: z.ZodOptional<z.ZodString>;
  minLength: z.ZodOptional<z.ZodInt>;
  maxLength: z.ZodDefault<z.ZodInt>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
  type: z.ZodLiteral<"number">;
  min: z.ZodOptional<z.ZodNumber>;
  max: z.ZodOptional<z.ZodNumber>;
  isInteger: z.ZodDefault<z.ZodBoolean>;
  unit: z.ZodOptional<z.ZodString>;
  default: z.ZodOptional<z.ZodNumber>;
  warnBelow: z.ZodOptional<z.ZodNumber>;
  warning: z.ZodOptional<z.ZodString>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
  type: z.ZodLiteral<"boolean">;
  default: z.ZodOptional<z.ZodBoolean>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
  type: z.ZodLiteral<"choice">;
  choices: z.ZodArray<z.ZodObject<{
    value: z.ZodString;
    label: z.ZodString;
  }, z.core.$strict>>;
  default: z.ZodOptional<z.ZodString>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
  type: z.ZodLiteral<"list">;
  placeholder: z.ZodOptional<z.ZodString>;
  minItems: z.ZodDefault<z.ZodInt>;
  maxItems: z.ZodDefault<z.ZodInt>;
  pattern: z.ZodOptional<z.ZodString>;
  patternMessage: z.ZodOptional<z.ZodString>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
  type: z.ZodLiteral<"entity">;
  domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
    number: "number";
    light: "light";
    switch: "switch";
    sensor: "sensor";
    binary_sensor: "binary_sensor";
    cover: "cover";
    lock: "lock";
    climate: "climate";
    media_player: "media_player";
    camera: "camera";
    button: "button";
    event: "event";
    update: "update";
    lawn_mower: "lawn_mower";
    select: "select";
    time: "time";
    vacuum: "vacuum";
    fan: "fan";
    device_tracker: "device_tracker";
    geo_location: "geo_location";
    image: "image";
    custom: "custom";
    alias: "alias";
  }>>>;
  capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
  type: z.ZodLiteral<"device">;
  vendor: z.ZodOptional<z.ZodString>;
  drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
  models: z.ZodOptional<z.ZodArray<z.ZodString>>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
  type: z.ZodLiteral<"icon">;
  default: z.ZodOptional<z.ZodString>;
  key: z.ZodString;
  use: z.ZodOptional<z.ZodEnum<{
    latitude: "latitude";
    longitude: "longitude";
    password: "password";
    username: "username";
    host: "host";
    port: "port";
    token: "token";
    apiKey: "apiKey";
    serial: "serial";
    unitId: "unitId";
  }>>;
  label: z.ZodString;
  help: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodDefault<z.ZodBoolean>;
  shownWhen: z.ZodOptional<z.ZodObject<{
    key: z.ZodString;
    equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
  }, z.core.$strict>>;
  isLive: z.ZodOptional<z.ZodBoolean>;
  isAdvanced: z.ZodOptional<z.ZodBoolean>;
  fromAccount: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>], "type">;
/** One field of a group. */
type SetupField = z.output<typeof setupFieldSchema>;
//#endregion
//#region ../contracts/dist/pairing.d.ts
/**
 * Something else the owner may do about a question than answer it, as a button under its fields:
 * have another code sent. Pressing it carries the flow on without the fields.
 */
declare const pairingActionSchema: z.ZodObject<{
  id: z.ZodString;
  label: z.ZodString;
}, z.core.$strip>;
/** Something else the owner may do about a question than answer it. */
type PairingAction = z.output<typeof pairingActionSchema>;
//#endregion
//#region ../contracts/dist/serial.d.ts
/** What a device of a `serial` driver keeps in its config: its port, and how it is spoken. */
declare const serialDeviceConfigSchema: z.ZodObject<{
  portId: z.ZodUUID;
  line: z.ZodObject<{
    baudRate: z.ZodInt;
    dataBits: z.ZodDefault<z.ZodUnion<readonly [z.ZodLiteral<5>, z.ZodLiteral<6>, z.ZodLiteral<7>, z.ZodLiteral<8>]>>;
    parity: z.ZodDefault<z.ZodEnum<{
      space: "space";
      none: "none";
      even: "even";
      odd: "odd";
      mark: "mark";
    }>>;
    stopBits: z.ZodDefault<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<1.5>, z.ZodLiteral<2>]>>;
    flowControl: z.ZodDefault<z.ZodEnum<{
      none: "none";
      rtscts: "rtscts";
      xonxoff: "xonxoff";
    }>>;
  }, z.core.$strict>;
}, z.core.$strict>;
/** What a device of a `serial` driver keeps in its config. */
type SerialDeviceConfig = z.output<typeof serialDeviceConfigSchema>;
/** What a USB adapter says it is, from sysfs; null for what it does not say. */
declare const serialUsbSchema: z.ZodObject<{
  vendorId: z.ZodString;
  productId: z.ZodString;
  serialNumber: z.ZodNullable<z.ZodString>;
  manufacturer: z.ZodNullable<z.ZodString>;
  product: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
/** What a USB adapter says it is. */
type SerialUsb = z.output<typeof serialUsbSchema>;
//#endregion
//#region ../contracts/dist/serial-line.d.ts
/**
 * How a port is spoken: the baud rate, and the framing - `9600 8N1` unless said. A driver of kind
 * `serial` gives its defaults in this shape; the owner may change them when adding a device.
 */
declare const serialLineSchema: z.ZodObject<{
  baudRate: z.ZodInt;
  dataBits: z.ZodDefault<z.ZodUnion<readonly [z.ZodLiteral<5>, z.ZodLiteral<6>, z.ZodLiteral<7>, z.ZodLiteral<8>]>>;
  parity: z.ZodDefault<z.ZodEnum<{
    space: "space";
    none: "none";
    even: "even";
    odd: "odd";
    mark: "mark";
  }>>;
  stopBits: z.ZodDefault<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<1.5>, z.ZodLiteral<2>]>>;
  flowControl: z.ZodDefault<z.ZodEnum<{
    none: "none";
    rtscts: "rtscts";
    xonxoff: "xonxoff";
  }>>;
}, z.core.$strict>;
/** How a port is spoken, as written. */
type SerialLineInput = z.input<typeof serialLineSchema>;
/** How a port is spoken. */
type SerialLine = z.output<typeof serialLineSchema>;
//#endregion
//#region ../contracts/dist/reserved-ops.d.ts
/**
 * The ops the hub sends a device that plays a role for one of its brokers - an IR blaster, a
 * Bluetooth proxy, and the GATT a proxy carries out for the house - over its instance's connection,
 * as `{ deviceKey, op, args }`, and the GATT ops the platform transport `bluetooth` carries.
 *
 * A module of its own, importing nothing, because an integration's code imports these names
 * through the SDK: the SDK's entry point is bundled into every module an integration builds, and
 * those validate with the hub's zod (`sdk.z`), never one of their own - so nothing that reaches
 * them may import zod. The arguments' schemas stay with their brokers, in `infrared.ts` and
 * `bluetooth.ts`.
 */
/**
 * The ops the hub sends a blaster over its instance's connection, as `{ deviceKey, op, args }`.
 * Reserved: no integration uses these names for anything else.
 */
export declare const INFRARED_OPS: {
  /** Sends a code. */
  readonly send: "infrared.send";
  /** Listens for one code: resolves with it, or rejects when nothing came in time. */
  readonly learn: "infrared.learn";
  /** Searches the RF frequency of a button held down: resolves with it. */
  readonly sweep: "infrared.sweep";
  /** Stops a learn or a sweep under way. */
  readonly cancel: "infrared.cancel";
};
/**
 * The ops the hub sends a proxy over its instance's connection, as `{ deviceKey, op, args }`.
 * Reserved: no integration uses these names for anything else.
 */
export declare const BLUETOOTH_PROXY_OPS: {
  /** Whether it can be a proxy and whether it is: answers `bluetoothProxyStateSchema`. */
  readonly state: "bluetooth-proxy.state";
  /** Installs the script, or the one shipped now over an older one, and starts it scanning. */
  readonly install: "bluetooth-proxy.install";
  /** Stops the script and removes it. */
  readonly remove: "bluetooth-proxy.remove";
  /** Which addresses it forwards: the house's, or everything while Nearby is open. */
  readonly filter: "bluetooth-proxy.filter";
};
/**
 * The ops the hub sends a proxy that can connect - its `bluetooth-proxy.state` says `connections` -
 * to reach a device for the platform transport `bluetooth`, as `{ deviceKey, op, args }`. The hub
 * decides when to connect and when to let go; the proxy carries each op out on its own radio and
 * reports back through its scanner's `gatt`. Reserved: no integration uses these names for
 * anything else.
 */
export declare const BLUETOOTH_PROXY_GATT_OPS: {
  /**
   * Connects to `{ address, database? }` - with the services the hub remembers, without searching -
   * and answers `{ mtu?, database? }`, the services when it searched them.
   */
  readonly connect: "bluetooth-proxy.connect";
  /** Lets go of `{ address }`; answers null, and never fails. */
  readonly disconnect: "bluetooth-proxy.disconnect";
  /** Reads a characteristic of a connected device; answers `{ data }`. */
  readonly read: "bluetooth-proxy.read";
  readonly write: "bluetooth-proxy.write";
  /** Writes a request and answers `{ data }`, the first value notified back. */
  readonly exchange: "bluetooth-proxy.exchange";
  /** Turns a characteristic's notifications on or off; each value comes through `gatt`. */
  readonly notify: "bluetooth-proxy.notify";
};
/**
 * The `code` of the error a proxy fails a request with when the services it was connected with
 * do not match the device: a characteristic not among them, a handle the device refused. The hub
 * forgets them and, when nothing was answered on the link yet, carries the request out again on a
 * link that searched.
 */
export declare const BLUETOOTH_GATT_STALE = "bluetooth-gatt-stale";
/**
 * The ops the platform transport `bluetooth` carries to a device it connects to, through the
 * server's adapter or a proxy that can connect: the hub picks which.
 */
export declare const BLUETOOTH_GATT_OPS: {
  readonly read: "gatt.read";
  readonly write: "gatt.write";
  readonly notify: "gatt.notify";
  /** Writes a request and answers what the device notifies back. */
  readonly exchange: "gatt.exchange";
};
//#endregion
//#region ../contracts/dist/sensor-classes.d.ts
/**
 * How an integration or a package has its entity's number shown, where the class's own way would
 * mislead: a battery cell's volts to the thousandth. The owner can still change it.
 */
declare const entityDisplaySchema: z.ZodObject<{
  unit: z.ZodOptional<z.ZodString>;
  decimals: z.ZodOptional<z.ZodInt>;
}, z.core.$strict>;
/** How an integration or a package has its entity's number shown. */
type EntityDisplay = z.output<typeof entityDisplaySchema>;
declare namespace infrared_codes_d_exports {
  export { BROADLINK_TICK_US, DEFAULT_IR_CARRIER_HZ, FlipperIrCode, FlipperIrFile, InfraredImportProblem, decodeBroadlink, decodeInfraredProtocol, decodePronto, decodeRawTimings, encodeBroadlink, encodeInfraredProtocol, encodePronto, encodeRawTimings, parseFlipperIr, withInfraredProtocol };
}
/**
 * One Broadlink tick: 8192/269 µs, about 30.45 µs - a duration in µs times 269/8192 is ticks,
 * as measured against real firmware (broadlink-async). The inverse, 32.84 µs, made codes from
 * other sources about 7 % short on the air.
 */
declare const BROADLINK_TICK_US: number;
/** The carrier an infrared code is on when its format does not say: 38 kHz, as most remotes. */
declare const DEFAULT_IR_CARRIER_HZ = 38000;
/**
 * Reads a Broadlink packet, as its app and similar open-source implementations write one: base64
 * of a type byte, a repeat count, the length of what follows, and each pulse in ticks - one byte,
 * or 0x00 and two bytes big-endian for a longer one - closed by 0x0d 0x05.
 *
 * @param text - The base64.
 * @returns The code, its protocol recognised where it can be.
 * @throws {ValidationError} When it is not a packet, or its pulses do not hold.
 */
declare function decodeBroadlink(text: string): InfraredCode;
/**
 * Writes a code as a Broadlink packet: sent once, closed by 0x0d 0x05 and filled out to whole
 * 16-byte blocks, as a Broadlink learns one. Radio goes on 315 MHz for a code nearer that than
 * 433.
 *
 * @param code - The code.
 * @returns The base64.
 */
declare function encodeBroadlink(code: InfraredCode): string;
/**
 * Reads Pronto hex in its learned form: `0000`, the frequency word, the number of pairs sent once
 * and of those repeated, then each pair's mark and space in periods of the carrier. What is sent
 * once comes first, then the repeated part once.
 *
 * @param text - The words, four hex digits each.
 * @returns The code, its protocol recognised where it can be.
 * @throws {ValidationError} When it is not learned Pronto, or its pulses do not hold.
 */
declare function decodePronto(text: string): InfraredCode;
/**
 * Writes a code as learned Pronto hex, every pair sent once; a code ending on a mark gets a pause
 * after it, since Pronto counts pairs.
 *
 * @param code - The code.
 * @returns The words, upper case; null for a radio code, which Pronto cannot carry.
 */
declare function encodePronto(code: InfraredCode): string | null;
/**
 * Reads a list of microseconds: unsigned, a mark and a space in turn - `9000 4500 560 …` - or
 * signed, a mark positive and a space negative - `[9000, -4500, 560, …]` - where two of a kind in
 * a row are one pulse and a leading space is dropped. Spaces, commas, semicolons and brackets all
 * separate.
 *
 * @param text - The list.
 * @param carrierHz - The carrier, which a list does not say.
 * @returns The infrared code, its protocol recognised where it can be.
 * @throws {ValidationError} When a value is not a whole number of microseconds above 0.
 */
declare function decodeRawTimings(text: string, carrierHz?: number): InfraredCode;
/**
 * Writes a code as a signed list: a mark positive, a space negative.
 *
 * @param code - The code.
 * @returns `9000, -4500, 560, …`.
 */
declare function encodeRawTimings(code: InfraredCode): string;
/**
 * Recognises the protocol a train of pulses was sent in.
 *
 * @param pulses - The pulses, a mark first.
 * @returns The protocol with its address and command, or undefined for one not recognised.
 */
declare function decodeInfraredProtocol(pulses: readonly number[]): InfraredProtocol | undefined;
/**
 * A code with its protocol, when its pulses are one the codec recognises.
 *
 * @param code - The code.
 * @returns The code, with `protocol` when an infrared code's pulses are recognised.
 */
declare function withInfraredProtocol(code: InfraredCode): InfraredCode;
/**
 * Writes a protocol's address and command as a code to send: what a Flipper Zero's `parsed` entry
 * becomes.
 *
 * @param protocol - The protocol, its address and its command.
 * @returns The code, on the protocol's carrier, the protocol beside it.
 * @throws {ValidationError} When the address or the command does not fit the protocol.
 */
declare function encodeInfraredProtocol(protocol: InfraredProtocol): InfraredCode;
/** A line of an imported text not understood, and why. */
type InfraredImportProblem = {
  /** The line, counted from 1; null for a problem of the whole text. */
  readonly line: number | null;
  readonly text: string;
  readonly reason: string;
};
/** A code a Flipper Zero file names: its button's name, and the line its entry starts on. */
type FlipperIrCode = {
  readonly name: string;
  readonly line: number;
  readonly code: InfraredCode;
};
/** What reading a Flipper Zero file found: its codes, and the lines it could not use. */
type FlipperIrFile = {
  readonly codes: FlipperIrCode[];
  readonly problems: InfraredImportProblem[];
};
/**
 * Reads a Flipper Zero `.ir` file - one remote's signals, or a library's - every entry a button:
 * `name`, then `type: parsed` with a `protocol`, an `address` and a `command`, or `type: raw` with
 * a `frequency`, a `duty_cycle` and the `data` in microseconds.
 *
 * @param text - The file.
 * @returns The codes, each named as its entry, and every line that could not be used, with why.
 */
declare function parseFlipperIr(text: string): FlipperIrFile;
//#endregion
//#region ../package-runtime/dist/transport.d.ts
/** What an integration asks a transport to do, expressed as data. */
type TransportRequest = {
  /** Which device, in whatever way this transport identifies one. */
  readonly deviceKey: string;
  /** The transport's own verb: `get` and `post` for HTTP, `publish` for MQTT. */
  readonly op: string;
  /** The verb's arguments, in the transport's own vocabulary. */
  readonly args: JsonObject;
};
/**
 * A standing interest an integration has in what a connection carries.
 *
 * No `deviceKey`: a subscription is usually broader than one device - a topic filter, a polling
 * schedule - and the transport reports which device a message came from when it arrives.
 */
type TransportSubscription = {
  readonly op: string;
  readonly args: JsonObject;
};
/** Something a connection delivered without being asked. */
type TransportInbound = {
  readonly sessionKey: string;
  readonly deviceKey: string;
  /** Raw, as it arrived. Making sense of it is the integration's job. */
  readonly payload: unknown;
};
/** Something a scan found, before any integration has claimed it. */
type Discovered = {
  readonly deviceKey: string;
  /**
   * What the scan saw.
   *
   * The blob an integration decides on and, if it claims the device, describes it from. Keeping
   * it raw is what lets `describe` be a pure function of it.
   */
  readonly payload: unknown;
};
/** Whether a connection is currently usable. */
type TransportStatus = 'up' | 'down';
/**
 * What a transport is given when it opens a connection.
 *
 * The transport **calls** these. It is the one holding the socket, so it is the one that knows
 * when something arrived and when the connection dropped; `hub` cannot poll for either.
 */
type TransportContext = {
  readonly logger: BundleLogger;
  /** Called for every message the connection delivered without being asked. */
  deliver: (message: TransportInbound) => void;
  /** Called when the connection comes up or goes down. */
  report: (status: TransportStatus) => void;
  /**
   * The account the connection is for, when its configuration names one
   * (`config.account`) of the transport's own vendor - the session to use, and how to keep a
   * renewed one or say the owner must sign in again. Absent otherwise.
   */
  readonly account?: AccountHandle;
};
/**
 * What a scan or a probe is handed beside its arguments - the account its
 * configuration names (`config.account`), as a connection is handed it. Absent otherwise.
 */
type TransportLookContext = {
  readonly account?: AccountHandle;
};
/** One live connection, shared by every instance whose configuration resolves to it. */
type TransportSession = {
  /** What this connection is shared under. */
  readonly key: string;
  /**
   * Performs one request.
   *
   * @param request - What to do.
   * @param signal - Cancels the request.
   * @returns Whatever the device answered, raw.
   */
  send: (request: TransportRequest, signal: AbortSignal) => Promise<unknown>;
  /**
   * Replaces the set of standing subscriptions.
   *
   * Replaces rather than adds, so that `hub` can recompute the whole set when an instance is
   * added or removed and apply it without tracking what it asked for last time.
   *
   * @param subscriptions - Everything this connection should now carry.
   * @returns A promise that settles once the transport has applied them.
   */
  apply: (subscriptions: readonly TransportSubscription[]) => Promise<void>;
  /**
   * Closes the connection.
   *
   * @returns A promise that settles once it is closed.
   */
  close: () => Promise<void>;
};
/**
 * How a kind of connection is opened, scanned and spoken to.
 *
 * Configuration arrives as `unknown` because this is what a registry holds, and a registry holds
 * transports of every shape. Each one narrows its own with {@link defineTransport}, which is also
 * the single place the settings an owner typed are validated.
 *
 * The alternative - a generic `Transport<TConfig>` - does not survive being put in a collection:
 * a `Transport<HttpConfig>` is not a `Transport<JsonObject>`, because a function taking the
 * narrower type cannot stand in for one taking the wider. Erasing the parameter here and
 * restoring it in the helper keeps both ends honest without a cast anywhere.
 */
type Transport = {
  /** `http`, `mqtt`, `esphome`. */
  readonly id: string;
  /** Validates the connection settings an owner supplied. */
  readonly configSchema: z.ZodType;
  /**
   * What two configurations must agree on to share one connection.
   *
   * Derived from the configuration rather than declared, because the answer is the transport's:
   * two MQTT instances share a connection when the broker matches, two HTTP ones never do.
   *
   * @param config - The connection settings.
   * @returns The key this configuration's connection is shared under.
   */
  sessionKey: (config: unknown) => string;
  /**
   * Opens a connection.
   *
   * @param config - The connection settings.
   * @param context - Where inbound messages and status changes go.
   * @returns The connection, once it is usable.
   */
  open: (config: unknown, context: TransportContext) => Promise<TransportSession>;
  /**
   * Looks for devices this transport can reach.
   *
   * @param config - The connection settings.
   * @param scan - The integration's search terms, in this transport's vocabulary.
   * @param signal - Ends the scan.
   * @param context - The account the configuration names.
   * @returns Candidates as they are found, rather than a list once the scan is over: a scan of a
   * house takes long enough that the interface should be filling in while it runs.
   */
  scan: (config: unknown, scan: JsonObject, signal: AbortSignal, context?: TransportLookContext) => AsyncIterable<Discovered>;
  /**
   * Tries the settings against the world and lets go again.
   *
   * What "Test" in the interface does before an owner saves: open whatever the transport opens
   * - a broker session, a request to each address - then close it, keeping nothing. Resolves
   * with one sentence saying what worked, so the interface can show it; rejects with an error
   * whose message names what did not, in the transport's own words, because "Not authorized"
   * and "ECONNREFUSED" send an owner to different places.
   *
   * @param config - What the owner typed, complete and in the clear.
   * @param signal - Gives up: a host that never answers must not hold the form open.
   * @param context - The account the configuration names.
   */
  probe: (config: unknown, signal: AbortSignal, context?: TransportLookContext) => Promise<string>;
};
/** A transport as its author writes it, with its own configuration type. */
type TransportSpec<TConfig> = {
  readonly id: string;
  readonly configSchema: z.ZodType<TConfig>;
  sessionKey: (config: TConfig) => string;
  open: (config: TConfig, context: TransportContext) => Promise<TransportSession>;
  scan: (config: TConfig, scan: JsonObject, signal: AbortSignal, context?: TransportLookContext) => AsyncIterable<Discovered>;
  probe: (config: TConfig, signal: AbortSignal, context?: TransportLookContext) => Promise<string>;
};
/**
 * Turns a transport written against its own configuration into one a registry can hold.
 *
 * Validation happens here and only here. Everything above receives whatever an owner put in a
 * `jsonb` column and passes it straight through, so a wrong setting fails once, with the
 * transport's own message, instead of being parsed in every caller that happens to remember to.
 *
 * @param spec - The transport, written against the configuration it understands.
 * @returns The same transport, with its configuration parameter erased.
 */
declare function defineTransport<TConfig>(spec: TransportSpec<TConfig>): Transport;
//#endregion
//#region ../package-runtime/dist/integration.d.ts
/** A device an integration has recognised as its own. */
type Claim = {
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
type ClaimIdentity = {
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
type EntityDescriptor = {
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
type DeviceDescriptor = {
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
type EntityPlace = Pick<EntityDescriptor, 'key' | 'index'>;
/**
 * The entity identifiers of one device, found by where each entity sits. An id is composed once,
 * when the entity is created, so a mapper never composes one: it asks here.
 */
type EntityLookup = {
  /**
   * Finds the identifier of the entity at a place.
   *
   * @param key - The descriptor's `key`.
   * @param index - The descriptor's `index`, when it has one.
   * @returns The entity's identifier, or undefined when the device has no such entity.
   */
  get: (key: string, index?: number) => EntityId | undefined;
};
/** What a mapper may look at besides its own arguments. */
type MappingContext = {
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
/** One request of a command already sent, and what the transport answered. */
type CommandStep = {
  readonly request: TransportRequest;
  readonly answer: unknown;
  /** Its place in the command: 0 for the request `toCommand` built. */
  readonly index: number;
};
/** A command, resolved to the device and entity it is for. */
type CommandTarget = {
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
type ImageBlob = {
  readonly contentType: 'image/svg+xml' | 'image/png' | 'image/jpeg';
  /** The picture: an SVG's text, or bytes. */
  readonly data: string | Buffer;
  /** How often at most a new picture of the entity is announced; 2 s unless said. */
  readonly minIntervalMs?: number;
};
/** A report as an integration makes it: the state, and the picture of an image entity. */
type ReportedState = StateReport & {
  readonly blob?: ImageBlob;
};
/** What a kind of device means, in terms of the canonical model. */
type Integration<TOptions = JsonObject> = {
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
  continueCommand?: (target: CommandTarget, step: CommandStep, context: MappingContext) => TransportRequest | null;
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
  fromAnswer?: (target: CommandTarget, step: CommandStep, context: MappingContext) => ReportedState[];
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
type HistoryImport = {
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
type HistoryRange = {
  readonly from: string;
  readonly to: string;
};
/** Past readings of one entity. */
type PastReadings = {
  readonly entityId: EntityId;
  readonly readings: readonly PastReading[];
};
/** One past reading: when it was taken, ISO 8601, and its value. */
type PastReading = {
  readonly at: string;
  readonly value: number;
};
/** How one camera's picture is read: which source, told what. */
type StreamRequest = {
  readonly source: string;
  readonly args: JsonObject;
};
/** What a message says about the device itself. */
type DeviceInfo = {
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
//#endregion
//#region ../package-runtime/dist/stream.d.ts
/** What a stream carries: stills, or H.264 with the codec string its decoder is set up with. */
type StreamTrack = {
  readonly kind: 'jpeg';
} | {
  readonly kind: 'h264';
  readonly codec: string;
};
/** One frame of a stream. */
type StreamFrame = {
  /** A JPEG, or an H.264 access unit in Annex B with its parameter sets before a key frame. */
  readonly data: Uint8Array;
  /** Whether a decoder can start from it. */
  readonly isKey: boolean;
  /** When it was taken, in microseconds from the start of the stream. */
  readonly timestampUs: number;
};
/** Where a source puts what it reads. */
type StreamSink = {
  /** Says what the stream carries; called once, before the first frame. */
  describe: (track: StreamTrack) => void;
  /** Hands over one frame. */
  frame: (frame: StreamFrame) => void;
};
/** How a camera's picture is read. */
type StreamSource = {
  /** `<vendor>/<name>`, as the profile names it. */
  readonly id: string;
  /** Validates the settings it reads the camera with: the instance's transport settings. */
  readonly configSchema: z.ZodType;
  /**
   * Reads the stream until the signal ends it or the camera does.
   *
   * @param config - The instance's transport settings, secrets opened.
   * @param args - What the profile's camera entity says to read.
   * @param sink - Where the track and the frames go.
   * @param signal - Ends the stream.
   * @returns A promise that settles when the stream ended; rejects with why, when it failed.
   */
  open: (config: unknown, args: JsonObject, sink: StreamSink, signal: AbortSignal) => Promise<void>;
};
/** A stream source as its author writes it, with its own configuration type. */
type StreamSourceSpec<TConfig> = {
  readonly id: string;
  readonly configSchema: z.ZodType<TConfig>;
  open: (config: TConfig, args: JsonObject, sink: StreamSink, signal: AbortSignal) => Promise<void>;
};
/**
 * Turns a stream source written against its own configuration into one a registry can hold,
 * validating the settings on the way in as {@link defineTransport} does.
 *
 * @param spec - The source.
 * @returns The same source, its configuration parameter erased.
 */
declare function defineStreamSource<TConfig>(spec: StreamSourceSpec<TConfig>): StreamSource;
/** One access unit an RTSP session delivered. */
type RtspFrame = StreamFrame & {
  /** The codec string of the stream, from its sequence parameters. */
  readonly codec: string;
};
/** What opening an RTSP session takes. */
type RtspOptions = {
  /** `rtsp://user:password@host:port/path`, or `rtsps://` over TLS. */
  readonly url: string;
  /** Whether a TLS camera's certificate must chain to an authority this machine trusts. */
  readonly rejectUnauthorized?: boolean;
  /** Ends the session. */
  readonly signal: AbortSignal;
};
/**
 * Plays an RTSP stream over TCP and yields its H.264 access units.
 *
 * @throws {Error} From the iteration, when the camera refused or the session failed.
 */
type OpenRtsp = (options: RtspOptions) => AsyncIterable<RtspFrame>;
//#endregion
//#region ../package-runtime/dist/sdk.d.ts
/**
 * One level of a bundle's log: fields and a message, or a message alone - pino's way, which is the
 * logger `hub` hands over.
 */
type BundleLogFn = {
  (fields: object, message?: string): void;
  (message: string): void;
};
/**
 * The hub's logger, as far as a bundle's code may use it: named here rather than as the platform's
 * logger type, so that what a bundle is written against says nothing of how the platform logs.
 */
type BundleLogger = {
  readonly trace: BundleLogFn;
  readonly debug: BundleLogFn;
  readonly info: BundleLogFn;
  readonly warn: BundleLogFn;
  readonly error: BundleLogFn;
  readonly fatal: BundleLogFn;
  /**
   * A logger whose every line carries these fields too.
   *
   * @param fields - The fields.
   * @returns The logger.
   */
  child: (fields: Record<string, unknown>) => BundleLogger;
};
/** HTTP headers for a WebSocket's opening handshake. */
type ManagedSocketHeaders = Readonly<Record<string, string>>;
/** What a drop says beyond its reason. */
type ManagedSocketClose = {
  /** The WebSocket close code: the peer's, or 1006 for a socket that ended without one. */
  readonly code?: number;
  /**
   * The HTTP status of a handshake the server refused - 401, 403 - so that credentials it turned
   * down can be told from a network that failed. Absent for any other drop.
   */
  readonly status?: number;
};
/** What opening a managed WebSocket takes. */
type ManagedSocketOptions = {
  /** `ws://host/path` or `wss://…`. */
  readonly url: string;
  /**
   * Headers sent on the opening handshake, the first and every reconnect's, for a
   * server that authenticates the socket by them. Never logged. A function is called before each
   * attempt and may answer with a promise - for a token that expires; one that throws fails that
   * attempt as a refused connection would, and the next comes on the usual schedule.
   */
  readonly headers?: ManagedSocketHeaders | (() => ManagedSocketHeaders | Promise<ManagedSocketHeaders>);
  /**
   * A ping every `everyMs`, and the socket dropped - then reconnected - when no pong
   * comes within `timeoutMs`. For a peer that may say nothing for hours, whose silence would
   * otherwise hide a dead connection. Off unless said.
   */
  readonly ping?: {
    readonly everyMs: number;
    readonly timeoutMs: number;
  };
  /**
   * TLS for a `wss://` server: whether its certificate must chain to an authority
   * this machine trusts (on unless said).
   */
  readonly tls?: {
    readonly rejectUnauthorized?: boolean;
  };
  readonly logger: BundleLogger;
  /** Called after every connection, the first and each one after a drop. */
  readonly onOpen: () => void;
  /** Called with each text frame. */
  readonly onMessage: (text: string) => void;
  /**
   * Called when the socket dropped or failed to connect; the helper reconnects by itself unless
   * the socket is closed here. The hub also says the close code and, for a handshake
   * the server refused, its HTTP status.
   */
  readonly onClose: (reason: string, details?: ManagedSocketClose) => void;
  /**
   * How to come back after a drop: doubling from `minMs` (1 s) to `maxMs` (30 s), reset by a
   * connection that opens. `false` is one attempt and no more, for a probe or a scan.
   */
  readonly reconnect?: {
    readonly minMs?: number;
    readonly maxMs?: number;
  } | false;
};
/** A WebSocket the hub keeps open on a bundle's behalf. */
type ManagedSocket = {
  /** Whether a frame can be sent right now. */
  readonly isOpen: boolean;
  /**
   * Sends one text frame.
   *
   * @throws {Error} When the socket is not open.
   */
  send: (text: string) => void;
  /** Drops the socket so the helper reconnects - after a request that timed out. */
  reset: (reason: string) => void;
  /** Closes for good. */
  close: () => Promise<void>;
};
/** Opens a managed WebSocket. */
type OpenWebSocket = (options: ManagedSocketOptions) => ManagedSocket;
/** Where a datagram came from. */
type UdpPeer = {
  readonly address: string;
  readonly port: number;
};
/** What opening a managed UDP socket takes. */
type ManagedUdpSocketOptions = {
  /** The port to listen on; absent, whatever port the system picks. */
  readonly port?: number;
  /** Whether another socket may bind the same port, as a multicast listener must allow. */
  readonly reuseAddr?: boolean;
  /** A multicast group to join, and whether to hear what this host itself sends to it. */
  readonly multicast?: {
    readonly group: string;
    readonly loopback?: boolean;
  };
  /** Whether the socket may send to a broadcast address. */
  readonly broadcast?: boolean;
  /** Called with each datagram, as bytes: some protocols are text and some are not. */
  readonly onMessage: (message: Buffer, from: UdpPeer) => void;
  /** Called when the socket fails after it opened. The hub has logged it already. */
  readonly onError?: (error: Error) => void;
};
/** A UDP socket the hub holds on a bundle's behalf. */
type ManagedUdpSocket = {
  /** The port it is bound to, known once it has opened. */
  readonly port: number;
  /**
   * Sends one datagram.
   *
   * @throws {Error} When the socket is closed or the send fails.
   */
  send: (message: Buffer | string, port: number, address: string) => Promise<void>;
  /** Closes for good, leaving the group. */
  close: () => Promise<void>;
};
/** Opens a managed UDP socket. */
type OpenUdpSocket = (options: ManagedUdpSocketOptions) => ManagedUdpSocket;
/** What opening a managed MQTT session takes. */
type ManagedMqttOptions = {
  /** `mqtt://host:1883`, or `mqtts://host:8883` behind TLS. */
  readonly url: string;
  /** The client id to connect as; one the client makes up when absent. */
  readonly clientId?: string;
  readonly username?: string;
  readonly password?: string;
  /**
   * TLS for an `mqtts://` broker: a client certificate as a PKCS#12 bundle and its passphrase,
   * for a broker that authenticates the client by certificate, and whether the broker's own
   * certificate must chain to an authority this machine trusts (on unless said).
   */
  readonly tls?: {
    readonly pfx?: Buffer;
    readonly passphrase?: string;
    readonly rejectUnauthorized?: boolean;
  };
  readonly logger: BundleLogger;
  /** Called after every connection, the first and each one after a drop. */
  readonly onConnect?: () => void;
  /** Called with each message on a topic subscribed to. */
  readonly onMessage: (topic: string, payload: Buffer) => void;
  /** Called when the session dropped or failed to come up; the helper reconnects by itself. */
  readonly onClose?: (reason: string) => void;
};
/** An MQTT session the hub keeps up on a bundle's behalf. */
type ManagedMqtt = {
  /** Whether a message can be published right now. */
  readonly isConnected: boolean;
  /** Subscribes, now and after every reconnect, until unsubscribed. */
  subscribe: (topic: string) => void;
  /** Stops hearing a topic. */
  unsubscribe: (topic: string) => void;
  /**
   * Publishes one message, at most once.
   *
   * @throws {Error} When the session is not up.
   */
  publish: (topic: string, payload: string | Buffer) => Promise<void>;
  /** Closes for good. */
  close: () => Promise<void>;
};
/** Opens a managed MQTT session. */
type OpenMqtt = (options: ManagedMqttOptions) => ManagedMqtt;
/** A Modbus server, as a session to it is opened: where it is, and how frames travel. */
type ModbusServerOptions = {
  readonly host: string;
  /** 502 unless said. */
  readonly port?: number;
  /** `tcp` (MBAP) unless said; `rtu` for RTU frames a transparent adapter carries over TCP. */
  readonly framing?: 'tcp' | 'rtu';
};
/** One read: a run of coils, inputs or registers of one unit. */
type ModbusReadOptions = {
  readonly unitId: number;
  readonly function: 1 | 2 | 3 | 4;
  readonly address: number;
  /** How many bits or registers, 1 to 125. */
  readonly count: number;
  /** How long to wait for the answer; 3 s unless said. */
  readonly timeoutMs?: number;
};
/** One write: a coil, a register, coils or registers of one unit. */
type ModbusWriteOptions = {
  readonly unitId: number;
  readonly function: 5 | 6 | 15 | 16;
  readonly address: number;
  /** The word for 05 (0xFF00 on, 0 off) and 06; the bits for 15; the registers for 16. */
  readonly values: readonly number[];
  readonly timeoutMs?: number;
};
/**
 * A session to a Modbus server through the hub's one connection to it: requests of every
 * session to the same server wait their turn, so a gateway that answers one client at a time is
 * never asked twice at once.
 *
 * A failed request rejects with an error whose `name` says why: `ModbusException` - the server
 * refused, its `code` the exception - `ModbusNoConnection` or `ModbusSilence`.
 */
type ModbusSession = {
  /**
   * Reads bits or registers.
   *
   * @returns One number per bit (0 or 1) or register (a 16-bit word).
   */
  read: (options: ModbusReadOptions, signal?: AbortSignal) => Promise<number[]>;
  /** Writes a coil, a register, coils or registers. */
  write: (options: ModbusWriteOptions, signal?: AbortSignal) => Promise<void>;
  /** Lets go of the server; the connection closes once nothing else holds it. */
  close: () => Promise<void>;
};
/** Opens a session to a Modbus server. */
type OpenModbus = (server: ModbusServerOptions) => ModbusSession;
/**
 * A serial port held through the Serial broker, which gives every port exactly one holder: bytes
 * as they come, and bytes to send.
 *
 * Once the port is gone - unplugged, closed by the owner from the Brokers page - `onClose` is
 * called and nothing more arrives; a write then rejects with an error whose `name` is
 * `SerialClosed`.
 */
type SerialSession = {
  /**
   * Sends bytes, resolving once the port took them.
   *
   * @throws {Error} `SerialClosed` once the session is closed.
   */
  write: (bytes: Uint8Array) => Promise<void>;
  /**
   * Hears every chunk the port reads, in order, as it arrives: a chunk is not a message, so a
   * protocol framed by lines or lengths puts the chunks together itself.
   *
   * @returns Stops hearing.
   */
  onData: (listener: (bytes: Uint8Array) => void) => () => void;
  /**
   * Hears the port go: unplugged, taken back by the owner, or closed here. Called once.
   *
   * @returns Stops hearing.
   */
  onClose: (listener: (reason: string) => void) => () => void;
  /** Lets go of the port, so another holder may open it. */
  close: () => Promise<void>;
};
/**
 * Opens a serial port the device holds - the `portId` and `line` its config's `serial` block
 * carries, as the owner picked them when adding it - through the Serial broker.
 *
 * Rejects with an error whose `name` says why: `SerialPortHeld` - another device, a broker, the
 * console or a container holds it - or `SerialPortMissing` - no such port, or it is not plugged in.
 */
type OpenSerial = (portId: string, line: SerialLineInput) => Promise<SerialSession>;
/** Which proxy is reporting: the device it is, as its connection names it. */
type BluetoothScannerOptions = {
  /** The connection the proxy is reached over: its transport's connection key. */
  readonly key: string;
  /** The proxy itself, as that connection names its devices. */
  readonly deviceKey: string;
};
/**
 * A Bluetooth proxy's channel to the Bluetooth broker: what it hears goes in here, and the house
 * sees it as heard by that proxy; and, for a proxy that connects, what happens on its links.
 */
type BluetoothScanner = {
  /**
   * Reports advertisements heard - addresses, how loud, what each carries. The broker checks each
   * and drops one that does not hold; reporting the same one again is how a proxy says it still
   * hears it.
   */
  report: (adverts: readonly BluetoothAdvertInput[]) => void;
  /**
   * Reports what happened on a link the hub opened through the proxy, unasked: a value a
   * characteristic the hub turned on notified, a link lost - each of them when the session with
   * the proxy drops - or how many connections it has free now. One that does not hold is dropped.
   */
  gatt: (event: BluetoothProxyGattEventInput) => void;
  /** Stops reporting: the proxy is no longer one, or its connection went. */
  close: () => void;
};
/** The house's Bluetooth, as a vendor whose devices can be proxies reaches it. */
type BundleBluetooth = {
  /**
   * Opens a proxy's scanner, for a device whose profile declares `bluetoothProxy`. One per proxy:
   * opening it again replaces the first.
   */
  readonly scanner: (options: BluetoothScannerOptions) => BluetoothScanner;
};
/**
 * The house's MQTT broker, as the hub reaches it: the one the hub runs, with the hub's own
 * username - or the broker `NEBULA_MQTT_URL` names. Read again each time it is needed: a session
 * opened while the broker is still coming up retries until it listens.
 */
type PlatformMqtt = {
  readonly url: string;
  readonly username?: string;
  readonly password?: string;
};
/** What the platform offers a bundle beyond the pieces to build a transport from. */
type PlatformServices = {
  /**
   * The house's broker, for a vendor whose devices report through it - zigbee2mqtt - and which
   * runs its own program beside the platform. Null only while the hub cannot run one.
   */
  readonly mqtt: PlatformMqtt | null;
  /**
   * Where one of the vendor's own containers - by its `id` in `manifest.json` - is reached, for
   * a bundle that asks the program it runs beside the platform: the ESPHome Device Builder, for
   * the nodes it holds. Asked again when it is needed rather than kept: the container may move.
   *
   * shortcut: answers only for a container with an `ingress` page; a container without one needs
   * a supervisor method of its own when a vendor asks for it.
   *
   * @param id - The container's id in the vendor's manifest.
   * @returns Its base URL, `http://host:port`; null while it is not running or has no page.
   */
  readonly container: (id: string) => Promise<{
    readonly url: string;
  } | null>;
};
/** One colour of a palette: red, green, blue and, optionally, how opaque, each 0 to 255. */
type PaletteColour = readonly [number, number, number] | readonly [number, number, number, number];
/** A picture of a few colours: a robot's map, one palette index per cell. */
type PalettedPicture = {
  readonly width: number;
  readonly height: number;
  /** At most 256 colours. */
  readonly palette: readonly PaletteColour[];
  /** One index into the palette per pixel, row after row from the top left. */
  readonly pixels: Uint8Array;
};
/**
 * The platform's infrared codec, `infrared-codes.ts`: Broadlink packets, Pronto hex, raw timings
 * and Flipper Zero `.ir` files read into the platform's code and written back out, and the
 * protocols recognised in it. A blaster's integration converts between its own format and the
 * code the `infrared.*` ops carry with it.
 */
type InfraredCodec = typeof infrared_codes_d_exports;
/** What a bundle decoding what its devices send needs, and could not bring as a dependency. */
type BundleCodecs = {
  /**
   * Unpacks an LZMA stream in the alone format (`.lzma`): a 13-byte header - the properties and
   * the size, eight bytes of ones when unknown - then the stream. ECOVACS packs its maps so.
   *
   * @throws {Error} When the stream is corrupt.
   */
  readonly lzma: (bytes: Uint8Array) => Buffer;
  /**
   * The infrared codec: `decodeBroadlink`, `encodeBroadlink`, `decodePronto`, `encodePronto`,
   * `decodeRawTimings`, `encodeRawTimings`, `parseFlipperIr`, `decodeInfraredProtocol`,
   * `encodeInfraredProtocol`, `withInfraredProtocol`. Handed over rather than imported because it
   * validates with zod, which a bundle's code reaches only as `sdk.z`; a code that does not hold
   * throws a `ValidationError`.
   */
  readonly infrared: InfraredCodec;
};
/** Pictures a bundle draws, for an image entity. */
type BundleImages = {
  /**
   * Encodes a paletted picture as a PNG, a colour with an alpha below 255 transparent.
   *
   * @throws {Error} When the size, the palette and the pixels do not fit together.
   */
  readonly png: (picture: PalettedPicture) => Buffer;
};
/** What the hub hands a bundle's transport factory. */
type BundleSdk = {
  /** The runtime version, the same string `manifest.sdk` was matched against. */
  readonly version: string;
  /** The runtime's zod, so a bundle's schemas validate under the one instance the hub uses. */
  readonly z: typeof z;
  /** The hub's logger, for what happens outside a connection: a probe, a scan. */
  readonly logger: BundleLogger;
  readonly defineTransport: typeof defineTransport;
  readonly openWebSocket: OpenWebSocket;
  readonly openUdpSocket: OpenUdpSocket;
  /** An MQTT session, for a vendor whose devices report through a broker of its own. */
  readonly openMqtt: OpenMqtt;
  /** A session to a Modbus server, through the hub's one connection to it. */
  readonly openModbus: OpenModbus;
  /** A serial port a device of the vendor holds, through the Serial broker. */
  readonly openSerial: OpenSerial;
  /** The house's Bluetooth, for a vendor whose devices are proxies. */
  readonly bluetooth: BundleBluetooth;
  /** How a camera's stream source is written, as defineTransport is for a transport. */
  readonly defineStreamSource: typeof defineStreamSource;
  /** An RTSP session over TCP, yielding a camera's H.264 as it comes. */
  readonly openRtsp: OpenRtsp;
  /** What the platform itself runs that a bundle may use - its MQTT broker. */
  readonly platform: PlatformServices;
  /** How an account's sign-in module is written, as defineTransport is for a transport. */
  readonly defineAccount: typeof defineAccount;
  /** How a connection's recognition module is written, as defineAccount is for a sign-in. */
  readonly defineConnection: typeof defineConnection;
  /** Unpacking what a vendor's cloud packs. */
  readonly codecs: BundleCodecs;
  /** Drawing pictures, for an image entity. */
  readonly images: BundleImages;
};
/** What a transport module default-exports. */
type TransportFactory = (sdk: BundleSdk) => Transport;
/** What a stream module default-exports. */
type StreamFactory = (sdk: BundleSdk) => StreamSource;
/**
 * What a code driver may default-export instead of an integration - a function of
 * the SDK, so the driver can build its schemas with the runtime's zod rather than bring its own.
 */
type IntegrationFactory = (sdk: BundleSdk) => Integration;
//#endregion
//#region ../package-runtime/dist/connection-module.d.ts
/**
 * A device a connection module recognised. Also the payload every listener without identify rules
 * reports a device in - a cloud's, a gateway's children's - so there is one device shape (`Sighting`).
 */
type ConnectionDevice = {
  /** What makes it the same device next time: a MAC, a serial, the cloud's id for it. */
  readonly externalId: string;
  /** What the hardware calls its model, looked up in the drivers' `modelCodes`; null when it does not say. */
  readonly modelCode: string | null;
  readonly name?: string;
  readonly mac?: string;
  readonly serialNumber?: string;
  readonly swVersion?: string;
  readonly hwVersion?: string;
  /** Who made it, when not the vendor. */
  readonly manufacturer?: string;
  /** The `externalId` of the device it is reached through: the gateway that listed it. */
  readonly parent?: string;
  /** What the device is added with beyond what was typed: a key the module was handed. */
  readonly values?: JsonObject;
};
/**
 * The device wants something more - a password, a user - asked with these fields. `pending` is
 * whatever the module needs to carry on; it comes back with the answers.
 *
 * `actions` are buttons under the fields, for what the owner may do instead of answering: have
 * another code sent. One pressed comes back to `answer` as `context.action`, with no answers. A
 * platform older than the SDK 2.0.1 does not show them, so a flow must be able to go on without.
 */
type ModuleAskStep = {
  readonly kind: 'ask';
  readonly message: string;
  readonly fields: readonly SetupField[];
  readonly actions?: readonly PairingAction[];
  readonly pending: JsonObject;
};
/**
 * Something to do elsewhere - press the bridge's button, approve on a page - asked again every
 * `pollMs`; `url` when there is a page to open, `code` when there is one to show.
 */
type ModuleLinkStep = {
  readonly kind: 'link';
  readonly message: string;
  readonly url?: string;
  readonly code?: string;
  readonly pollMs: number;
  readonly pending: JsonObject;
};
/** Where a recognition stands, as the module answers it. */
type ConnectionModuleStep = ModuleAskStep | ModuleLinkStep |
/** Done: the device at the address, or the gateway and nothing else yet. */
{
  readonly kind: 'connected';
  readonly devices: readonly ConnectionDevice[];
} |
/**
 * It did not work, and why: `field` is the one to correct, when one is to blame;
 * `canAddAnyway` when the device did not answer and may only be asleep.
 */
{
  readonly kind: 'failed';
  readonly message: string;
  readonly field?: string;
  readonly canAddAnyway: boolean;
};
/** What a step is handed beside its arguments. */
type ConnectionStepContext = {
  /** Ends the step: the owner gave up, or it took too long. */
  readonly signal: AbortSignal;
};
/** What `answer` is handed beside its arguments, in a connection's module and an account's alike. */
type ModuleAnswerContext = {
  /** Ends the step: the owner gave up, or it took too long. */
  readonly signal: AbortSignal;
  /** The action pressed instead of answering, by its id; absent when the fields were answered. */
  readonly action?: string;
};
/** What recognising a device of a connection does, as its module writes it. */
type ConnectionModule = {
  /**
   * Recognises the device with what the owner typed, secrets opened.
   *
   * @returns Where it stands.
   */
  readonly identify: (values: JsonObject, context: ConnectionStepContext) => Promise<ConnectionModuleStep>;
  /**
   * Carries on after a question, with its answers or the action pressed instead (`context.action`).
   *
   * @returns Where it stands now; the same question again, with why, for a wrong answer.
   */
  readonly answer: (pending: JsonObject, answers: JsonObject, context: ModuleAnswerContext) => Promise<ConnectionModuleStep>;
  /**
   * Asks whether what a `link` step waits for has happened.
   *
   * @returns `link` again while it has not.
   */
  readonly poll?: (pending: JsonObject, context: ConnectionStepContext) => Promise<ConnectionModuleStep>;
};
/**
 * Declares how a connection's devices are recognised. The identity function, as `defineAccount`
 * is: what it adds is the type, for a module written in JavaScript.
 *
 * @param module - The steps.
 * @returns The same steps.
 */
declare function defineConnection(module: ConnectionModule): ConnectionModule;
/** What a connection module default-exports: a function of the SDK. */
type ConnectionFactory = (sdk: BundleSdk) => ConnectionModule;
//#endregion
//#region ../package-runtime/dist/account.d.ts
/** Who an account signed in as: the cloud's id for it, and what its card calls it. */
type AccountIdentity = {
  /** Stable across sign-ins: the account's id at the cloud. What a device remembers. */
  readonly id: string;
  /** What its card calls it: the email it was made with. */
  readonly label: string;
};
/**
 * Where a sign-in stands, as the module answers it. `ask` and `link` are a connection module's
 * (`connection-module.ts`): the one pairing engine of the hub runs both (ROOT
 * PLAN_INTEGRATIONS_V2.md §5.7).
 */
type AccountModuleStep =
/** Done: who it is, and what to keep - tokens, a user id - for the next start. */
{
  readonly kind: 'connected';
  readonly identity: AccountIdentity;
  readonly session: JsonObject;
} | ModuleAskStep | ModuleLinkStep |
/** It did not work, and why; `field` is the one to correct, when one is to blame. */
{
  readonly kind: 'failed';
  readonly message: string;
  readonly field?: string;
};
/** The connection field an account is asked to fill, and the connection it is of. */
type AccountFillRequest = {
  readonly connectionId: string;
  readonly field: SetupField;
};
/** What a sign-in step is handed beside its arguments. */
type AccountStepContext = {
  /** Ends the step: the owner gave up, or it took too long. */
  readonly signal: AbortSignal;
};
/** What signing in to a vendor's account does, as its module writes it. */
type AccountModule = {
  /**
   * Signs in with what the owner typed, secrets opened.
   *
   * @returns Where it stands.
   */
  readonly signIn: (values: JsonObject, context: AccountStepContext) => Promise<AccountModuleStep>;
  /**
   * Carries on after a question, with its answers or the action pressed instead (`context.action`).
   *
   * @returns Where it stands now; the same question again, with why, for a wrong answer.
   */
  readonly answer: (pending: JsonObject, answers: JsonObject, context: ModuleAnswerContext) => Promise<AccountModuleStep>;
  /**
   * Asks whether the page the owner was sent to was approved.
   *
   * @returns `link` again while it was not.
   */
  readonly poll?: (pending: JsonObject, context: AccountStepContext) => Promise<AccountModuleStep>;
  /**
   * Tells the cloud the account is forgotten, when the cloud has a way to: a token revoked.
   * Failing is not refusing - the account is forgotten here all the same.
   */
  readonly signOut?: (session: JsonObject, context: AccountStepContext) => Promise<void>;
  /**
   * Fills a connection field the owner chose to take from this account (`fromAccount`, §5.6):
   * a device's local key the cloud knows, a token it hands out.
   *
   * @returns The value, or null when the account has none for it - the owner types it then.
   */
  readonly fill?: (request: AccountFillRequest, session: JsonObject, context: AccountStepContext) => Promise<string | null>;
};
/**
 * Declares what signing in to a vendor's account does. The identity function, as
 * `defineTransport` is: what it adds is the type, for a module written in JavaScript.
 *
 * @param module - The steps.
 * @returns The same steps.
 */
declare function defineAccount(module: AccountModule): AccountModule;
/** What an account module default-exports: a function of the SDK. */
type AccountFactory = (sdk: BundleSdk) => AccountModule;
/**
 * One account signed in to, as a vendor's transport and listener are handed it.
 *
 * `credentials` are what the owner typed, secrets opened - for a module that signs in again with
 * the password when the session expired; `session` is what the last sign-in kept. A transport
 * that finds the session refused signs in again and keeps the new one (`update`); one that cannot
 * - the cloud wants the owner again - says so (`needsSignIn`), and the account's card asks.
 */
type AccountHandle = {
  readonly id: string;
  readonly label: string;
  readonly status: 'connected' | 'needs-sign-in' | 'failed';
  readonly credentials: JsonObject;
  readonly session: JsonObject;
  /**
   * Keeps a new session - tokens renewed - for this run and the next.
   *
   * @returns Once it is stored.
   */
  readonly update: (session: JsonObject) => Promise<void>;
  /**
   * Says the account needs the owner to sign in again, and why; its devices stop until then.
   *
   * @returns Once it is recorded.
   */
  readonly needsSignIn: (message: string) => Promise<void>;
};
//#endregion
//#region ../package-runtime/dist/discovery.d.ts
/** What a vendor's `serial` rules read of a port: the USB strings its adapter gives. */
type SerialSighting = SerialUsb;
/** What a vendor's `bluetooth` rules read: one advertisement a scanner heard. */
type BluetoothSighting = BluetoothAdvert;
/**
 * What a listening source heard: a device, how to reach it, and what it said.
 *
 * `config` is what reaches it in the transport's own terms - `{ host }` - and becomes the
 * device's connection once adopted. `payload` is what identity and match read.
 *
 * Which shape `payload` has depends on the connection that listens. A device or gateway connection
 * with identify rules reads it by the paths of their `identity`. Every other listener - a cloud's,
 * a gateway's children's, one of a connection recognised by a module - reports each device in the
 * one shape a connection module answers `connected` with (`ConnectionDevice`): `externalId`,
 * `modelCode`, and `name`, `mac`, `serialNumber` and `swVersion` when it knows them
 * (`MODULE_SIGHTING_IDENTITY` in `connection.ts`).
 */
type Sighting = {
  readonly config: JsonObject;
  readonly payload: JsonObject;
  /**
   * What the device is reached with that must stay sealed - the gateway's key a child of it is
   * reached with: never listed, and added, sealed, to the device's configuration.
   */
  readonly secrets?: JsonObject;
};
/** A gateway in the house, as its children's listener is handed it. */
type GatewayHandle = {
  /** The gateway's id: what its children say as their `parent`. */
  readonly externalId: string;
  /** Its driver, by folder: what it is, and so what its children can be. */
  readonly driverId: string;
  /** What its owner called it when it was added or last set up, to name its children after. */
  readonly name: string;
  /** What it is reached with, secrets opened. */
  readonly config: JsonObject;
};
/** How a listener is getting on, as the vendor's page says it. */
type ListenerStatus = {
  /** `ok` hears what it listens to; `warning` listens but hears nothing; `error` cannot listen. */
  readonly level: 'ok' | 'warning' | 'error';
  /** A sentence for the owner: where it listens, and what to look at when it hears nothing. */
  readonly message: string;
};
/**
 * A device a listener heard and does not report, and why: one its vendor does not support, one
 * still being paired. The vendor's page lists them, so "why is my device not here" has an answer.
 */
type PassedOverSighting = {
  /** What tells it from the others: its IEEE address, its id on the account. */
  readonly id: string;
  readonly name: string;
  readonly model?: string | null;
  /** Why it is not added, in a sentence: `Zigbee2MQTT is still pairing it`. */
  readonly reason: string;
};
/** What the hub hands a listener beside the signal. */
type DiscoveryListenContext = {
  /**
   * Reads what the owner saved for the vendor - an account, a key - secrets opened, for a
   * listener that asks a cloud which devices the account has. Read it at every pass rather than
   * once: a change the owner saves is then heard without the listener being started again.
   *
   * @returns The vendor's settings; empty while it is not set up.
   */
  readonly settings: () => Promise<JsonObject>;
  /**
   * Says how listening goes - connected to a broker but hearing nothing, unable to
   * reach it - which the vendor's page shows. The last one said stands until the next. Optional
   * for the hub to offer, so a listener calls it as `context.status?.(…)`.
   */
  readonly status?: (status: ListenerStatus) => void;
  /**
   * Every device the listener hears and does not report, the whole list each time -
   * it replaces the last one. Optional for the hub to offer, like `status`.
   */
  readonly passedOver?: (devices: readonly PassedOverSighting[]) => void;
  /**
   * Every account of the vendor signed in to, for a listener that asks each which
   * devices it has. Read it at every pass, like the settings: an account added is heard then.
   *
   * @returns The accounts; none for a vendor without, or before one is signed in to.
   */
  readonly accounts?: () => Promise<readonly AccountHandle[]>;
  /**
   * For a connection's children listener: the vendor's devices in the house added through that
   * connection - its gateways, or the devices with parts - to ask each for its children. Those
   * of `children.drivers` are the children and are not among them. Absent for any other listener.
   */
  readonly gateways?: () => Promise<readonly GatewayHandle[]>;
};
/**
 * A vendor's own listener: a protocol the platform does not speak, a cloud's device list, a
 * gateway's children. Each device it reports is a {@link Sighting}, its payload in the shape that
 * says.
 */
type DiscoverySource = {
  /**
   * Listens until the signal ends it, reporting every device heard.
   *
   * @param signal - Ends the listening.
   * @param context - The vendor's settings, for a listener that needs them.
   * @returns Every sighting, as it happens. The same device may be reported again.
   */
  listen: (signal: AbortSignal, context: DiscoveryListenContext) => AsyncIterable<Sighting>;
  /**
   * Asks the network again now, rather than at the listener's own next pass: what the owner's
   * "look for devices" reaches. Optional, for a listener that only ever hears announcements and
   * has nothing to ask. Answers arrive through `listen`, like every other sighting.
   */
  scan?: () => void;
};
/** What a discovery module default-exports. */
type DiscoverySourceFactory = (sdk: BundleSdk) => DiscoverySource;
/**
 * What a vendor's judge says of one sighting: the owner adopts it, or the platform adds it at
 * once with `config` merged over the sighting's own - a key the judge knows. `config` holds only
 * fields the driver's setup declares; it is never listed with the found device, only used when
 * it is added, and the fields the setup declares secret are stored sealed.
 */
declare const adoptionVerdictSchema: z.ZodUnion<readonly [z.ZodObject<{
  adopt: z.ZodLiteral<"owner">;
}, z.core.$strict>, z.ZodObject<{
  adopt: z.ZodLiteral<"automatic">;
  config: z.ZodDefault<z.ZodType<JsonObject, unknown, z.core.$ZodTypeInternals<JsonObject, unknown>>>;
}, z.core.$strict>]>;
/** What a vendor's judge says of one sighting. */
type AdoptionVerdict = z.input<typeof adoptionVerdictSchema>;
/**
 * A vendor's own judge of who adds each device found, for a vendor some of whose devices were
 * already chosen somewhere else. The hub asks it of every sighting that matches, from every
 * source, before the device is proposed - so a device it adopts is never shown to the owner to
 * adopt by hand - and trusts the answer for a while.
 */
type AdoptionJudge = {
  /**
   * Decides who adds one device.
   *
   * @param sighting - How to reach it, and what it said.
   * @param signal - Ends the question when the hub stops waiting.
   * @returns The verdict. A judge that throws - what it asks is not there yet - is taken as
   * `owner` and asked again soon.
   */
  judge: (sighting: Sighting, signal: AbortSignal) => Promise<AdoptionVerdict>;
};
/** What a vendor's adoption module default-exports. */
type AdoptionJudgeFactory = (sdk: BundleSdk) => AdoptionJudge;
/**
 * What the platform's mDNS source reports, which a vendor's match and identity read.
 *
 * `txt` holds the service's TXT record as text; a key with no value reads as an empty string.
 */
type MdnsAnnouncement = {
  readonly service: string;
  readonly instance: string;
  readonly host: string;
  readonly address: string;
  readonly port: number;
  readonly txt: Readonly<Record<string, string>>;
};
//#endregion
//#region src/modules.d.ts
/**
 * Types a transport module: a `connection.json`'s `transports` entry `{ "name", "module" }`. The
 * transport it builds must call itself `<vendor>/<name>`, the name the connection gives it.
 *
 * @param factory - Builds the transport from the SDK, with `sdk.defineTransport`.
 * @returns The factory, as the module's default export.
 */
export declare function defineTransportModule(factory: TransportFactory): TransportFactory;
/**
 * Types a code driver's module: `driver.json`'s `entry`, for a driver whose entities depend on
 * what the device says.
 *
 * @param factory - Builds the integration from the SDK.
 * @returns The factory, as the module's default export.
 */
export declare function defineDriverModule(factory: IntegrationFactory): IntegrationFactory;
/**
 * Types a listener module: a `connection.json`'s `find` entry `{ "module": "./find.js" }`, a
 * listener of the vendor's own for a protocol the platform does not speak - or a cloud's, which
 * lists the devices on the account.
 *
 * @param factory - Builds what listens, from the SDK.
 * @returns The factory, as the module's default export.
 */
export declare function defineDiscoveryModule(factory: DiscoverySourceFactory): DiscoverySourceFactory;
/**
 * Types an adoption module: a `connection.json`'s `"adopt": { "module": "./adopt.js" }`, a judge of
 * the vendor's own that says, device by device, whether the platform adds it at once - and with
 * what - or the owner adopts it.
 *
 * @param factory - Builds the judge from the SDK.
 * @returns The factory, as the module's default export.
 */
export declare function defineAdoptionModule(factory: AdoptionJudgeFactory): AdoptionJudgeFactory;
/**
 * Types an account module: `account.json`'s `module`, which signs in to the account the
 * vendor's devices are reached through.
 *
 * @param factory - Builds the sign-in from the SDK, with `sdk.defineAccount`.
 * @returns The factory, as the module's default export.
 */
export declare function defineAccountModule(factory: AccountFactory): AccountFactory;
/**
 * Types a connection module: a `connection.json`'s `"identify": { "module": "./identify.js" }`,
 * the steps that recognise the device at an address when rules cannot - a button to press, a
 * code to type, a device with no model to report.
 *
 * @param factory - Builds the steps from the SDK, with `sdk.defineConnection`.
 * @returns The factory, as the module's default export.
 */
export declare function defineConnectionModule(factory: ConnectionFactory): ConnectionFactory;
/**
 * Types a stream module: a `connection.json`'s `streams` entry, a camera's source. It must call
 * itself `<vendor>/<name>`.
 *
 * @param factory - Builds the source from the SDK, with `sdk.defineStreamSource`.
 * @returns The factory, as the module's default export.
 */
export declare function defineStreamModule(factory: StreamFactory): StreamFactory;
//#endregion
export type { AccountFactory, AccountHandle, AccountIdentity, AccountModule, AccountModuleStep, AccountStepContext, AdoptionJudge, AdoptionJudgeFactory, AdoptionVerdict, BluetoothAdvert, BluetoothAdvertInput, BluetoothGattDatabase, BluetoothProxyConnectArgs, BluetoothProxyConnectReply, BluetoothProxyExchangeArgs, BluetoothProxyFilterArgs, BluetoothProxyGattEvent, BluetoothProxyGattEventInput, BluetoothProxyInstallArgs, BluetoothProxyLinkArgs, BluetoothProxyNotifyArgs, BluetoothProxyProfile, BluetoothProxyReadArgs, BluetoothProxyState, BluetoothProxyWriteArgs, BluetoothScanMode, BluetoothScanner, BluetoothScannerOptions, BluetoothSighting, BundleBluetooth, BundleCodecs, BundleImages, BundleLogFn, BundleLogger, BundleSdk, Claim, CommandStep, CommandTarget, ConnectionDevice, ConnectionFactory, ConnectionModule, ConnectionModuleStep, ConnectionStepContext, DeviceDescriptor, DeviceInfo, Discovered, DiscoveryListenContext, DiscoverySource, DiscoverySourceFactory, EntityDescriptor, EntityLookup, EntityPlace, FlipperIrCode, FlipperIrFile, GatewayHandle, HistoryImport, HistoryRange, ImageBlob, InfraredCode, InfraredCodec, InfraredImportProblem, InfraredLearnArgs, InfraredProfile, InfraredProtocol, InfraredProtocolName, InfraredSendArgs, InfraredSignal, InfraredSweepArgs, InfraredSweepResult, Integration, IntegrationFactory, ListenerStatus, ManagedMqtt, ManagedMqttOptions, ManagedSocket, ManagedSocketClose, ManagedSocketHeaders, ManagedSocketOptions, ManagedUdpSocket, ManagedUdpSocketOptions, MappingContext, MdnsAnnouncement, ModuleAnswerContext, ModuleAskStep, ModuleLinkStep, OpenMqtt, OpenRtsp, OpenSerial, OpenUdpSocket, OpenWebSocket, PaletteColour, PalettedPicture, PassedOverSighting, PastReading, PastReadings, PlatformMqtt, PlatformServices, ReportedState, RtspFrame, RtspOptions, SerialDeviceConfig, SerialLine, SerialLineInput, SerialSession, SerialSighting, Sighting, StreamFactory, StreamFrame, StreamRequest, StreamSink, StreamSource, StreamSourceSpec, StreamTrack, Transport, TransportContext, TransportFactory, TransportInbound, TransportLookContext, TransportRequest, TransportSession, TransportSpec, TransportStatus, TransportSubscription, UdpPeer };