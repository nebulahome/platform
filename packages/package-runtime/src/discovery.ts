/**
 * How a connection's devices are found without an owner saying where to look, and recognised.
 *
 * Each `connections/<id>/connection.json` says it (`connection.ts`), and the loader composes what
 * it says into one {@link VendorDiscovery} per connection, checked against that connection's
 * drivers into a {@link DiscoveryPlan}. The hub does the same six steps for every plan:
 *
 * 1. **listen** - where the devices announce themselves: an mDNS service the platform browses,
 *    or a module of the vendor's own for a protocol the platform does not speak.
 * 2. **match** - which announcements are the vendor's, when a service is shared.
 * 3. **probe** - what to ask the announced address, through one of the vendor's transports,
 *    when the announcement alone does not say who the device is. Without one the announcement
 *    is what the next step reads.
 * 4. **identity** - where, in what came back, the device says its model, its id and its name.
 * 5. **associate** - which driver takes that model, through the codes each driver maps onto its
 *    models (`modelCodes` in `driver.json`), or failing that the drivers' own claims. Two drivers
 *    may map one code only when the vendor probes: a Shelly 2PM reports the same code whether it
 *    runs as two relays or as a cover, and the drivers' claims read which from the answer.
 * 6. **propose** - the device, its driver and its model, for an owner to adopt - or, for a vendor
 *    that says `"adopt": "automatic"`, for the platform to add at once. A vendor whose module
 *    judges each sighting (`"adopt": { "module" }`) has it asked first, and the device proposed
 *    the way it answers.
 *
 * Steps 1 and 3 may need code; 2, 4 and 5 never do, which is the point: however a vendor hears
 * its devices, the decision about which driver a device belongs to is made by the same rule for
 * every vendor, out of what the bundle declares.
 *
 * The rules are data, held to the same grammar a profile is: conditions from {@link claimConditionSchema},
 * and every expression a path. A module named in `find` is code, at the tier a vendor's own
 * transport is.
 */
import { z } from 'zod';

import {
  BLUETOOTH_TRANSPORT,
  DEVICE_ADOPTIONS,
  jsonObjectSchema,
  MATTER_TRANSPORT,
  MODBUS_TRANSPORT,
  modbusReadSchema,
  MQTT_HOUSE_TRANSPORT,
  normalizeMac,
  transportIdSchema,
  type BluetoothAdvert,
  type DeviceAdoption,
  type JsonObject,
  type SerialUsb,
} from '@nebulahome/contracts';

import type { AccountHandle } from './account.js';
import { bundlePathSchema } from './bundle.js';
import { conditionHolds, resolvePath } from './evaluate.js';
import { pathSchema } from './expression.js';
import type { ClaimIdentity } from './integration.js';
import { claimConditionSchema, type ClaimCondition } from './profile.js';
import type { BundleSdk } from './sdk.js';

/** An mDNS service type, as announcements carry it: `_shelly._tcp`, `_ewelink._tcp`. */
export const MDNS_SERVICE_PATTERN = /^_[a-z0-9][a-z0-9-]{0,62}\._(?:tcp|udp)$/;

/** How many sources one vendor may listen to. */
const MAXIMUM_SOURCES = 4;

/** How many conditions a vendor's match may hold. */
const MAXIMUM_MATCH = 16;

/**
 * Where one identity field is: a path, or several tried in order.
 *
 * Several when the vendor's generations answer the same question in different words - a Shelly
 * Gen1 says `type` and `mac` where later ones say `model` and `id` - so the first path that names
 * a value is the one read.
 */
const identityPathSchema = z.union([pathSchema, z.array(pathSchema).min(1).max(4)]);

/**
 * Where a device says who it is, in what the probe returned or, without one, in the announcement.
 *
 * Every field is optional, because devices say different amounts before they are set up: a
 * Nanoleaf announces its model and a name but gives its serial only to a caller holding its token.
 * What is missing the owner is asked for, or identification learns later.
 */
export const discoveryIdentitySchema = z.strictObject({
  /** What the hardware calls its model, looked up in the drivers' `modelCodes`. */
  model: identityPathSchema.optional(),

  /** What makes the device the same device next time: the same value identification reads. */
  externalId: identityPathSchema.optional(),

  name: identityPathSchema.optional(),
  swVersion: identityPathSchema.optional(),
  hwVersion: identityPathSchema.optional(),

  /** Who made it, for a vendor whose devices carry another make: the vendor's name otherwise. */
  manufacturer: identityPathSchema.optional(),

  /** Its MAC address, written any way the device writes it: what tells it from its twin. */
  mac: identityPathSchema.optional(),
  serialNumber: identityPathSchema.optional(),

  /**
   * The `externalId` of the device it is reached through or part of: the gateway a child is
   * listed by, the inverter an EPS output belongs to. The house groups the two.
   */
  parent: identityPathSchema.optional(),

  /**
   * Where the device says it is behind a password - `auth_en` on a Shelly - so its row says so
   * before anyone tries to add it. True there means a password is needed.
   */
  auth: identityPathSchema.optional(),
});

/** Where a device says who it is. */
export type DiscoveryIdentity = z.output<typeof discoveryIdentitySchema>;

/**
 * Where a vendor's devices announce themselves.
 *
 * A union of strict objects, so a source the platform does not have yet - `ssdp` - fails where it
 * is written rather than being listened to by nobody.
 */
export const listenSourceSchema = z.union([
  z.strictObject({
    /** A service the platform browses for over mDNS. */
    mdns: z
      .string()
      .regex(MDNS_SERVICE_PATTERN, 'Must be an mDNS service type, as _name._tcp or _name._udp'),

    /**
     * Who a device is, read from its announcement - `txt.mac`, `instance` - for a connection
     * whose own recognition cannot run on a device merely heard: a module, or a probe that needs a
     * key the owner types when adding it. A device heard here is proposed from the announcement,
     * and not probed.
     */
    identity: discoveryIdentitySchema.optional(),
  }),
  z.strictObject({
    /** A module of the vendor's own, relative to the connection's folder, that listens and reports. */
    module: bundlePathSchema,

    /**
     * Whether the module listens on the house's network. Most do - a multicast scan,
     * an announcement - and are off where the platform cannot hear the network (a container on a
     * bridge). One that listens somewhere the platform always reaches - zigbee2mqtt's list of
     * devices on the platform's own broker - says `false`, and runs regardless.
     */
    lan: z.boolean().default(true),
  }),
]);

/** Where a vendor's devices announce themselves. */
export type ListenSource = z.output<typeof listenSourceSchema>;

/**
 * What to ask an announced address.
 *
 * `op` and `args` are the transport's vocabulary, as in a profile's probe. There is no command to
 * take a value from, so the arguments are literal.
 *
 * `timeoutMs` is how long the answer may take, for devices slower than the platform's few
 * seconds: a Shelly on a weak Wi-Fi link sleeps its radio and takes seconds to answer the first
 * request. It is also handed to the transport as its own `timeoutMs`, so the transport must be one
 * that reads it - `http` and `shelly/rpc` do.
 */
export const discoveryProbeSchema = z.strictObject({
  transport: transportIdSchema,
  op: z.string().min(1).max(32),
  args: jsonObjectSchema.default({}),
  timeoutMs: z.int().min(500).max(30_000).optional(),
});

/** What to ask an announced address. */
export type DiscoveryProbe = z.output<typeof discoveryProbeSchema>;

/**
 * Which of the devices one of the platform's brokers holds are the vendor's: rules on who each
 * says it is, and where it says its model, looked up in the `modelCodes` of the vendor's drivers
 * of that broker's kind.
 *
 * A device is in the house through the broker already - commissioned by the owner, or announced
 * on the house's network - so it is added at once to the one vendor whose rules all hold, or to
 * the platform's own vendor of the broker when none - or more than one - do.
 *
 * @param model - Where a device says its model when the vendor does not say.
 * @returns The schema of one broker's block.
 */
function brokerDiscoverySchema(model: string) {
  return z.strictObject({
    /** Every condition must hold. All-of, and at least one: a vendor does not take every device. */
    match: z.array(claimConditionSchema).min(1).max(MAXIMUM_MATCH),

    /** Where the device says its model. */
    model: identityPathSchema.default(model),
  });
}

/**
 * Which of the house's Matter devices are the vendor's: rules on its `vendorId`, `productName`,
 * `macAddresses`, `deviceTypes`, every field of the platform's `MatterIdentity`; the model is its
 * product id unless said, in the drivers that say `"kind": "matter"`.
 */
export const matterDiscoverySchema = brokerDiscoverySchema('productId');

/**
 * Which of the devices the house's MQTT broker hears are the vendor's: rules on its
 * `manufacturer`, `model`, `originName`, `identifiers`, every field of the platform's
 * `MqttIdentity`; the model is its `model` unless said, in the drivers that say `"kind": "mqtt"`.
 */
export const mqttDiscoverySchema = brokerDiscoverySchema('model');

/** What a Modbus rule may call a value it reads: `serial`, `model`. */
const MODBUS_VALUE_NAME = /^[a-z][a-zA-Z0-9_]{0,31}$/u;

/** How many values a Modbus rule may read: every one is a request to a server that is not yet known. */
const MAXIMUM_MODBUS_READS = 8;

/**
 * Which of the Modbus servers found on the network are the vendor's: the values to read from
 * them - registers, as a template reads them - and rules on `values.<name>`, `host`, `port` and
 * `unitId`; the model is `values.model` unless said, in the drivers that say `"kind": "modbus"`.
 *
 * The platform recognises no server on its own: a server is named only by an integration whose
 * rules hold.
 */
export const modbusDiscoverySchema = brokerDiscoverySchema('values.model').extend({
  /** The unit asked; the one a server answers for on its own unless said. */
  unitId: z.int().min(1).max(247).default(1),

  /** What to read, by the name the rules use. */
  read: z
    .record(z.string().regex(MODBUS_VALUE_NAME, 'A name of letters and digits'), modbusReadSchema)
    .refine((read) => Object.keys(read).length <= MAXIMUM_MODBUS_READS, {
      message: `At most ${String(MAXIMUM_MODBUS_READS)} values`,
    })
    .default({}),
});

/**
 * Which of the serial ports the server sees are the vendor's: rules on the USB strings its adapter
 * gives (a {@link SerialSighting}) - `vendorId` and `productId`, four lower-case hex digits
 * (`10c4`, `ea60`), `manufacturer`, `product` and `serialNumber`; the model is `product` unless
 * said, in the drivers that say `"kind": "serial"`.
 *
 * A port the rules take is suggested for the vendor - "Use with …?" - and never taken on its own:
 * the owner says which device it is.
 */
export const serialDiscoverySchema = brokerDiscoverySchema('product');

/** How many rule sets a vendor's `bluetooth` block may list. */
const MAXIMUM_RULE_SETS = 4;

/**
 * Some bytes of the hex at a path, read as a model: `bytes` is `[start, length]`, a start below
 * zero counted from the end, and `mask` is ANDed with every byte. What it reads is the bytes in
 * lower-case hex - `48` for a model letter `H` - and nothing when the data is shorter.
 */
const bytePlaceSchema = z.strictObject({
  path: pathSchema,
  bytes: z.tuple([z.int().min(-32).max(31), z.int().min(1).max(8)]),
  mask: z.int().min(0).max(255).optional(),
});

/** Where an advertisement says its model: a path, or some of the bytes at one. */
const modelPlaceSchema = z.union([pathSchema, bytePlaceSchema]);

/** One way a vendor's devices advertise: the rules on it, and where it says its model. */
const bluetoothRulesSchema = z.strictObject({
  /** Every condition must hold. All-of, and at least one: a vendor does not take every device. */
  match: z.array(claimConditionSchema).min(1).max(MAXIMUM_MATCH),

  /** Where the device says its model; several are tried in order. */
  model: z.union([modelPlaceSchema, z.array(modelPlaceSchema).min(1).max(4)]).default('name'),
});

/** Where an advertisement says its model. */
export type ModelPlace = z.output<typeof modelPlaceSchema>;

/**
 * Which of the devices the house's Bluetooth hears are the vendor's: rules on one advertisement (a
 * {@link BluetoothSighting}) - its `name`; `manufacturerData.'<company id>'`, the id in decimal,
 * that `exists` or `startsWith` the data's first bytes in hex; `serviceUuids`, which `contains` a
 * UUID in lower case; `serviceData.'<uuid>'`, that `exists`. The model is `name` unless said, in
 * the drivers on the `bluetooth` transport, or some bytes of the data: `{ "path", "bytes": [start,
 * length], "mask" }`.
 *
 * One rule set, or a list of up to four for a vendor whose devices advertise in more than one way:
 * the first whose rules hold is the one whose model is read. Of several places for the model, the
 * first that reads a code one of the vendor's drivers maps is the model.
 *
 * A device the rules take is listed as found for the vendor, and added only by the owner: what a
 * neighbour's sensor advertises is heard as well as the house's own.
 */
export const bluetoothDiscoverySchema = z
  .union([bluetoothRulesSchema, z.array(bluetoothRulesSchema).min(1).max(MAXIMUM_RULE_SETS)])
  .transform((rules) => (Array.isArray(rules) ? rules : [rules]));

/** Which of a broker's devices are the vendor's. */
export type BrokerDiscovery = z.output<typeof matterDiscoverySchema>;

/** Which of the Modbus servers found are the vendor's. */
export type ModbusDiscovery = z.output<typeof modbusDiscoverySchema>;

/** What a vendor's `serial` rules read of a port: the USB strings its adapter gives. */
export type SerialSighting = SerialUsb;

/** What a vendor's `bluetooth` rules read: one advertisement a scanner heard. */
export type BluetoothSighting = BluetoothAdvert;

/**
 * The platform's brokers a vendor may take devices of, and the transport each reaches them on.
 * Serial has none of its own: its devices are reached over their vendor's transport, through the
 * port the broker hands it, so its drivers are the ones that say `"kind": "serial"`.
 */
export const BROKER_TRANSPORTS = {
  matter: MATTER_TRANSPORT,
  mqtt: MQTT_HOUSE_TRANSPORT,
  modbus: MODBUS_TRANSPORT,
  bluetooth: BLUETOOTH_TRANSPORT,
} as const;

/** Where each broker's device says its model, when the vendor's block does not say. */
const BROKER_MODELS = {
  matter: 'productId',
  mqtt: 'model',
  modbus: 'values.model',
  serial: 'product',
  bluetooth: 'name',
} as const;

/** One of the platform's brokers whose devices discovery adds as it hears them. */
export type BrokerSource = 'matter' | 'mqtt' | 'modbus';

/**
 * One of the platform's brokers a vendor's rules name devices of: those, and the serial ports and
 * Bluetooth devices the Serial and Bluetooth brokers propose to the owner.
 */
export type RuleSource = BrokerSource | 'serial' | 'bluetooth';

/**
 * One connection's discovery, in the shape the matching reads: no file holds it. The loader
 * composes it from a `connection.json` (`composeDiscovery`) - `listen` from `find`, `match`,
 * `probe` and `identity` from the identify rules, a broker's block from `use` and `match` - and a
 * test or the platform's own vendors parse it here for its defaults.
 */
export const vendorDiscoverySchema = z.strictObject({
  /** Where the vendor's devices announce themselves; none for one found only through a broker. */
  listen: z.array(listenSourceSchema).max(MAXIMUM_SOURCES).default([]),

  /** Every condition must hold of an announcement for it to be the vendor's. All-of. */
  match: z.array(claimConditionSchema).max(MAXIMUM_MATCH).default([]),

  probe: discoveryProbeSchema.optional(),
  identity: discoveryIdentitySchema.default({}),

  matter: matterDiscoverySchema.optional(),
  mqtt: mqttDiscoverySchema.optional(),
  modbus: modbusDiscoverySchema.optional(),
  serial: serialDiscoverySchema.optional(),
  bluetooth: bluetoothDiscoverySchema.optional(),

  /**
   * Who adds a device found. `owner` - the default - proposes it on the vendor's
   * page; `automatic` adds it as soon as it is heard, for devices the owner already chose
   * somewhere else: a Zigbee device paired with Zigbee2MQTT. A module of the vendor's own - a
   * judge, see {@link AdoptionJudge} - decides device by device, for a vendor some of whose
   * devices were chosen somewhere else: an ESPHome node written in the vendor's own Device
   * Builder, among others on the network.
   */
  adopt: z
    .union([z.enum(DEVICE_ADOPTIONS), z.strictObject({ module: bundlePathSchema })])
    .default('owner'),

  /**
   * The entities pairing is run by, for a gateway whose devices are paired through it - a
   * driver of the vendor and, by entity `key` in its profile, the button that
   * opens pairing, the one that closes it, and the text sensor saying `enabled` while it is
   * open, with when it closes by itself in its `endsAt` attribute. The vendor's page offers it
   * in place of looking for devices.
   */
  pairing: z
    .strictObject({
      driver: z.string().min(1).max(64),
      open: z.string().min(1).max(64),
      close: z.string().min(1).max(64),
      state: z.string().min(1).max(64),
    })
    .optional(),
});

/** One connection's discovery, in the shape the matching reads. */
export type VendorDiscovery = z.output<typeof vendorDiscoverySchema>;

/** A driver, as far as discovery needs one: its name, its models and their codes. */
export type DiscoveryDriver = {
  readonly id: string;

  /** The driver's own name, offered as its one model when it lists none. */
  readonly name: string;

  /** How it is written: a `serial` driver takes the ports the Serial broker proposes. */
  readonly kind?: string;

  /**
   * What reaches its devices. A driver on a broker's transport - `matter`, `mqtt-house` - takes
   * only that broker's devices, and no other driver does.
   */
  readonly transport: string;

  readonly models: readonly string[];
  readonly modelCodes?: Readonly<Record<string, string | readonly string[]>> | undefined;

  /** What a probe's answer must say for it to take the device (its `driver.json` `match`). */
  readonly match?: readonly ClaimCondition[] | undefined;
};

/** A connection's discovery, checked against its drivers and ready to answer. */
export type DiscoveryPlan = {
  readonly vendorId: string;
  readonly discovery: VendorDiscovery;
  readonly drivers: readonly DiscoveryDriver[];

  /** Every code any driver maps, and the drivers and models it names, in load order. */
  readonly codes: ReadonlyMap<string, readonly CodedModels[]>;
};

/** What one driver maps one code onto. */
export type CodedModels = { readonly driverId: string; readonly models: readonly string[] };

/**
 * Checks a vendor's discovery against its drivers, once, at load.
 *
 * @param vendorId - The vendor the file belongs to.
 * @param discovery - The parsed file.
 * @param drivers - The vendor's drivers, in the order they were loaded.
 * @returns The plan the hub answers announcements with.
 * @throws {Error} When the probe names another vendor's transport, one code is mapped by two
 * drivers of a vendor that does not probe - nothing but load order could then tell them apart -
 * or pairing names a driver the vendor does not have.
 */
export function resolveDiscovery(
  vendorId: string,
  discovery: VendorDiscovery,
  drivers: readonly DiscoveryDriver[],
): DiscoveryPlan {
  const transport = discovery.probe?.transport;
  const slash = transport?.indexOf('/') ?? -1;

  if (transport !== undefined && slash !== -1 && transport.slice(0, slash) !== vendorId) {
    throw new Error(
      `${vendorId} probes with ${transport}, which belongs to another vendor; discovery uses the platform's transports or its own vendor's`,
    );
  }

  const pairing = discovery.pairing?.driver;

  if (pairing !== undefined && !drivers.some((driver) => driver.id === pairing)) {
    throw new Error(`${vendorId} pairs through ${pairing}, which is not one of its drivers`);
  }

  const codes = new Map<string, CodedModels[]>();

  for (const driver of drivers) {
    for (const [code, named] of Object.entries(driver.modelCodes ?? {})) {
      const taken = codes.get(code) ?? [];
      const [first] = taken;

      if (first !== undefined && discovery.probe === undefined) {
        throw new Error(
          `${vendorId}: ${code} is mapped by both ${first.driverId} and ${driver.id}, and without a probe nothing tells the two apart`,
        );
      }

      codes.set(code, [
        ...taken,
        { driverId: driver.id, models: typeof named === 'string' ? [named] : named },
      ]);
    }
  }

  return { vendorId, discovery, drivers, codes };
}

/**
 * Whether an announcement is the vendor's.
 *
 * @param plan - The vendor's discovery.
 * @param record - What the source heard.
 * @returns True when every condition of the vendor's match holds, and always for a vendor that
 * asks for none.
 */
export function matchesAnnouncement(plan: DiscoveryPlan, record: unknown): boolean {
  return plan.discovery.match.every((condition) => conditionHolds(condition, record));
}

/** Who a sighted device says it is. Each field is null when it did not say. */
export type SightingIdentity = {
  readonly externalId: string | null;
  readonly name: string | null;
  readonly modelCode: string | null;
  readonly swVersion: string | null;
  readonly hwVersion: string | null;
  readonly manufacturer: string | null;

  /** Lower case with colons. */
  readonly mac: string | null;
  readonly serialNumber: string | null;

  /** The `externalId` of the device it is reached through or part of; null when it did not say. */
  readonly parent: string | null;

  /** Whether it said it is behind a password; false when it did not say. */
  readonly needsPassword: boolean;
};

/**
 * Reads one identity field as text.
 *
 * @param payload - What came back.
 * @param path - Where the vendor says the field is, if anywhere: one path, or several in order.
 * @returns The text of the first path that names one, a number spelled out, or null for anything
 * else. A serial reported as a number is still a serial.
 */
function textAt(payload: unknown, path: string | readonly string[] | undefined): string | null {
  if (path === undefined) {
    return null;
  }

  for (const each of typeof path === 'string' ? [path] : path) {
    const value = resolvePath(payload, each);

    if (typeof value === 'string' && value.length > 0) {
      return value;
    }

    if (typeof value === 'number') {
      return String(value);
    }
  }

  return null;
}

/**
 * Reads who a device is from where the vendor says.
 *
 * @param plan - The vendor's discovery.
 * @param payload - What the probe returned, or the announcement when there was none.
 * @returns The identity, with null wherever the device did not say.
 */
export function identifySighting(plan: DiscoveryPlan, payload: unknown): SightingIdentity {
  const { identity } = plan.discovery;

  const auth = identity.auth === undefined ? [] : [identity.auth].flat();

  return {
    externalId: textAt(payload, identity.externalId),
    name: textAt(payload, identity.name),
    modelCode: textAt(payload, identity.model),
    swVersion: textAt(payload, identity.swVersion),
    hwVersion: textAt(payload, identity.hwVersion),
    manufacturer: textAt(payload, identity.manufacturer),
    mac: normalizeMac(textAt(payload, identity.mac)),
    serialNumber: textAt(payload, identity.serialNumber),
    parent: textAt(payload, identity.parent),
    needsPassword: auth.some((path) => resolvePath(payload, path) === true),
  };
}

/**
 * Who a device said it is, as a claim carries it to a declarative driver's `describe`.
 *
 * @param identity - What its connection read.
 * @param model - The model its code names in the catalogue, when certain.
 * @returns The fields it said, each once.
 */
export function claimIdentityOf(identity: SightingIdentity, model: string | null): ClaimIdentity {
  const named = model ?? identity.modelCode;

  return {
    ...(identity.name === null ? {} : { name: identity.name }),
    ...(named === null ? {} : { model: named }),
    ...(identity.swVersion === null ? {} : { swVersion: identity.swVersion }),
    ...(identity.hwVersion === null ? {} : { hwVersion: identity.hwVersion }),
    ...(identity.manufacturer === null ? {} : { manufacturer: identity.manufacturer }),
    ...(identity.mac === null ? {} : { mac: identity.mac }),
    ...(identity.serialNumber === null ? {} : { serialNumber: identity.serialNumber }),
    ...(identity.parent === null ? {} : { parent: identity.parent }),
  };
}

/** The driver a device belongs to, and which of its models it is. */
export type Association = {
  readonly driverId: string;

  /** The model, when it is certain; null when the owner has to pick among the choices. */
  readonly model: string | null;

  /** What the owner may pick from: the family a code names, or every model of the driver. */
  readonly modelChoices: readonly string[];
};

/**
 * The models an owner adding a device of a driver picks from.
 *
 * @param driver - The driver.
 * @returns Its models, or its own name when it lists none - the same rule the add form follows.
 */
function choicesOf(driver: DiscoveryDriver): readonly string[] {
  return driver.models.length === 0 ? [driver.name] : driver.models;
}

/**
 * Finds the driver a device belongs to, and its model.
 *
 * The code the hardware reports is looked up in the drivers' `modelCodes` first; with a probe's
 * answer the drivers' own claims confirm it, and decide between two drivers that map it. When no
 * driver maps it, the drivers' own claims
 * decide, in the order the drivers were loaded - the claim identification already makes, so a
 * vendor whose drivers claim by model needs no codes at all.
 *
 * A declarative driver has no claim of its own: its `match` reads the probe's answer instead,
 * and a device whose code no driver maps goes to one whose `match` holds, or to the connection's
 * only driver.
 *
 * @param plan - The vendor's discovery.
 * @param modelCode - What the hardware calls its model, when it said.
 * @param claimedBy - Whether a code driver's own claim takes what the probe returned. Absent when
 * there was no probe: the claims were written for that answer and read nothing else.
 * @param answer - What the probe returned; absent when there was no probe.
 * @param answer.payload - The answer, which a declarative driver's `match` reads.
 * @returns The association, or null when no driver of the vendor takes the device.
 */
export function associateModel(
  plan: DiscoveryPlan,
  modelCode: string | null,
  claimedBy?: (driverId: string) => boolean,
  answer?: { readonly payload: unknown },
): Association | null {
  const brokers: readonly string[] = Object.values(BROKER_TRANSPORTS);
  const reached = new Set(
    plan.drivers
      .filter((driver) => !brokers.includes(driver.transport) && driver.kind !== 'serial')
      .map(({ id }) => id),
  );
  const coded =
    modelCode === null
      ? []
      : (plan.codes.get(modelCode) ?? []).filter((entry) => reached.has(entry.driverId));
  const reachable = plan.drivers.filter((driver) => reached.has(driver.id));
  const asked = claimedBy !== undefined || answer !== undefined;

  /**
   * Whether a driver takes the probe's answer: a declarative one by its `match`, a code one by
   * its own claim.
   *
   * @param driverId - The driver.
   * @returns True when it takes it.
   */
  const takes = (driverId: string): boolean => {
    const driver = reachable.find(({ id }) => id === driverId);

    if (driver?.kind === 'declarative') {
      return (driver.match ?? []).every((condition) => conditionHolds(condition, answer?.payload));
    }

    return claimedBy?.(driverId) === true;
  };

  if (coded.length > 0) {
    // With a probe's answer, the driver's own claim has the last word even when the code names
    // one driver: a Pro 3EM reports one code in either of its profiles, and only its triphase one
    // is the driver's. Without one there is nothing for a claim to read, and the code decides.
    const found = !asked
      ? coded.length === 1
        ? coded[0]
        : undefined
      : coded.find((entry) => takes(entry.driverId));

    return found === undefined
      ? null
      : {
          driverId: found.driverId,
          model: found.models.length === 1 ? (found.models[0] ?? null) : null,
          modelChoices: found.models,
        };
  }

  // No code names it: heard without a probe, it goes to the only driver its connection reaches;
  // with a probe's answer, a declarative driver takes it only by conditions of its own, or as that
  // only driver - never as the first of several.
  const driver = !asked
    ? reachable.length === 1
      ? reachable[0]
      : undefined
    : reachable.find((candidate) =>
        candidate.kind === 'declarative'
          ? (candidate.match ?? []).length > 0
            ? takes(candidate.id)
            : reachable.length === 1
          : takes(candidate.id),
      );

  if (driver === undefined) {
    return null;
  }

  const choices = choicesOf(driver);
  const named = modelCode !== null && choices.includes(modelCode) ? modelCode : null;

  return {
    driverId: driver.id,
    model: named ?? (choices.length === 1 ? (choices[0] ?? null) : null),
    modelChoices: choices,
  };
}

/**
 * Whether a device of one of the platform's brokers is the vendor's, by the rules of its block.
 *
 * @param plan - The vendor's discovery.
 * @param broker - Which broker holds the device: `matter`, `mqtt`, `serial`.
 * @param identity - Who the device says it is.
 * @returns True when the vendor has the broker's block and every one of its conditions holds.
 */
export function matchesBroker(plan: DiscoveryPlan, broker: RuleSource, identity: unknown): boolean {
  return rulesOf(plan, broker).some((rules) => holds(rules, identity));
}

/** One set of a broker block's rules: Bluetooth may list several, the others have one. */
type BrokerRules = {
  readonly match: readonly ClaimCondition[];
  readonly model: ModelPlace | ModelPlace[];
};

/**
 * The rule sets of the vendor's block for a broker.
 *
 * @param plan - The vendor's discovery.
 * @param broker - Which broker.
 * @returns Bluetooth's list, the one block of another broker, or none without a block.
 */
function rulesOf(plan: DiscoveryPlan, broker: RuleSource): readonly BrokerRules[] {
  const block = plan.discovery[broker];

  return block === undefined ? [] : Array.isArray(block) ? block : [block];
}

/**
 * Whether every condition of a rule set holds.
 *
 * @param rules - The rule set.
 * @param identity - Who the device says it is.
 * @returns True when they all hold.
 */
function holds(rules: BrokerRules, identity: unknown): boolean {
  return rules.match.every((condition) => conditionHolds(condition, identity));
}

/**
 * Reads a model from one place.
 *
 * @param identity - Who the device says it is.
 * @param place - A path, or some bytes of the hex at one.
 * @returns The text, the bytes in lower-case hex, or null when there is none.
 */
function modelAt(identity: unknown, place: ModelPlace): string | null {
  if (typeof place === 'string') {
    return textAt(identity, place);
  }

  const hex = resolvePath(identity, place.path);

  if (typeof hex !== 'string' || !/^(?:[0-9a-f]{2})+$/iu.test(hex)) {
    return null;
  }

  const [first, length] = place.bytes;
  const start = first < 0 ? hex.length / 2 + first : first;

  if (start < 0 || (start + length) * 2 > hex.length) {
    return null;
  }

  let text = '';

  for (let at = start * 2; at < (start + length) * 2; at += 2) {
    const byte = Number.parseInt(hex.slice(at, at + 2), 16) & (place.mask ?? 0xff);

    text += byte.toString(16).padStart(2, '0');
  }

  return text;
}

/**
 * Finds the driver of the vendor's that runs a device of one of the platform's brokers, and its
 * model.
 *
 * The model the device says is looked up in the `modelCodes` of the vendor's drivers on that
 * broker's transport - for serial, its drivers of kind `serial` - and one it does not map goes to
 * the vendor's driver there when it has only one. Of several places for the model, the first that
 * reads a mapped code wins; Bluetooth reads the places of its first rule set that holds.
 *
 * @param plan - The vendor's discovery.
 * @param broker - Which broker holds the device: `matter`, `mqtt`, `serial`.
 * @param identity - Who the device says it is.
 * @returns The association, or null when no driver of the vendor on the broker takes it.
 */
export function associateBroker(
  plan: DiscoveryPlan,
  broker: RuleSource,
  identity: unknown,
): Association | null {
  const drivers = plan.drivers.filter((driver) =>
    broker === 'serial' ? driver.kind === 'serial' : driver.transport === BROKER_TRANSPORTS[broker],
  );
  const sets = rulesOf(plan, broker);
  const places = (sets.find((rules) => holds(rules, identity)) ?? sets[0])?.model;
  /**
   * The vendor's drivers on the broker that map a code.
   *
   * @param code - What the device says its model is.
   * @returns Their entries.
   */
  const codedOf = (code: string) =>
    (plan.codes.get(code) ?? []).filter((entry) =>
      drivers.some((driver) => driver.id === entry.driverId),
    );
  const read = (Array.isArray(places) ? places : [places ?? BROKER_MODELS[broker]])
    .map((place) => modelAt(identity, place))
    .filter((code) => code !== null);
  const modelCode = read.find((code) => codedOf(code).length > 0) ?? read[0] ?? null;
  const coded = modelCode === null ? [] : codedOf(modelCode);
  const [first] = coded;

  if (first !== undefined) {
    return {
      driverId: first.driverId,
      model: first.models.length === 1 ? (first.models[0] ?? null) : null,
      modelChoices: first.models,
    };
  }

  const [only, other] = drivers;

  if (only === undefined || other !== undefined) {
    return null;
  }

  const choices = choicesOf(only);

  return {
    driverId: only.id,
    model:
      modelCode !== null && choices.includes(modelCode)
        ? modelCode
        : choices.length === 1
          ? (choices[0] ?? null)
          : null,
    modelChoices: choices,
  };
}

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
export type Sighting = {
  readonly config: JsonObject;
  readonly payload: JsonObject;

  /**
   * What the device is reached with that must stay sealed - the gateway's key a child of it is
   * reached with: never listed, and added, sealed, to the device's configuration.
   */
  readonly secrets?: JsonObject;
};

/** A gateway in the house, as its children's listener is handed it. */
export type GatewayHandle = {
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
export type ListenerStatus = {
  /** `ok` hears what it listens to; `warning` listens but hears nothing; `error` cannot listen. */
  readonly level: 'ok' | 'warning' | 'error';

  /** A sentence for the owner: where it listens, and what to look at when it hears nothing. */
  readonly message: string;
};

/**
 * A device a listener heard and does not report, and why: one its vendor does not support, one
 * still being paired. The vendor's page lists them, so "why is my device not here" has an answer.
 */
export type PassedOverSighting = {
  /** What tells it from the others: its IEEE address, its id on the account. */
  readonly id: string;
  readonly name: string;
  readonly model?: string | null;

  /** Why it is not added, in a sentence: `Zigbee2MQTT is still pairing it`. */
  readonly reason: string;
};

/** What the hub hands a listener beside the signal. */
export type DiscoveryListenContext = {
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
export type DiscoverySource = {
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
export type DiscoverySourceFactory = (sdk: BundleSdk) => DiscoverySource;

/**
 * What a vendor's judge says of one sighting: the owner adopts it, or the platform adds it at
 * once with `config` merged over the sighting's own - a key the judge knows. `config` holds only
 * fields the driver's setup declares; it is never listed with the found device, only used when
 * it is added, and the fields the setup declares secret are stored sealed.
 */
export const adoptionVerdictSchema = z.union([
  z.strictObject({ adopt: z.literal('owner') }),
  z.strictObject({ adopt: z.literal('automatic'), config: jsonObjectSchema.default({}) }),
]);

/** What a vendor's judge says of one sighting. */
export type AdoptionVerdict = z.input<typeof adoptionVerdictSchema>;

/**
 * A vendor's own judge of who adds each device found, for a vendor some of whose devices were
 * already chosen somewhere else. The hub asks it of every sighting that matches, from every
 * source, before the device is proposed - so a device it adopts is never shown to the owner to
 * adopt by hand - and trusts the answer for a while.
 */
export type AdoptionJudge = {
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
export type AdoptionJudgeFactory = (sdk: BundleSdk) => AdoptionJudge;

/**
 * Who adds a vendor's devices, as its page says it: a vendor whose judge decides device by device
 * still has devices for the owner to adopt, so it is `owner` there.
 *
 * @param discovery - The vendor's `discovery.json`.
 * @returns Who adds them.
 */
export function vendorAdoption(discovery: VendorDiscovery): DeviceAdoption {
  return typeof discovery.adopt === 'string' ? discovery.adopt : 'owner';
}

/**
 * What the platform's mDNS source reports, which a vendor's match and identity read.
 *
 * `txt` holds the service's TXT record as text; a key with no value reads as an empty string.
 */
export type MdnsAnnouncement = {
  readonly service: string;
  readonly instance: string;
  readonly host: string;
  readonly address: string;
  readonly port: number;
  readonly txt: Readonly<Record<string, string>>;
};
