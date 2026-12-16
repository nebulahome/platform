/**
 * `connections/<id>/connection.json`: one way the vendor's devices are reached and added
 * (ROOT PLAN_INTEGRATIONS_V2.md §5.3).
 *
 * A connection says what the Add device wizard asks (`fields`), how a device is found and
 * recognised (`find`, `identify`), which transports carry it - its own, declared here, or the
 * platform's - and who adds what is found (`adopt`). Its kind fixes which of those it has:
 *
 * - `device`: one address, one device;
 * - `gateway`: one address, the gateway, then every device behind it, added by themselves;
 * - `service`: no address and no recognition, one driver (a weather service);
 * - `cloud`: an account, and every device on it, added by themselves;
 * - `broker`: one of the platform's brokers (Matter, Bluetooth, Modbus, MQTT, serial,
 *   infrared) runs the steps; the vendor adds only its recognition rules.
 *
 * A driver belongs to every connection that lists its transport. The view the interface reads,
 * and the ids and kinds, are the contracts' (`connections.ts`); the file is read here, next to
 * the discovery grammar it reuses.
 */
import { z } from 'zod';

import {
  connectionIdSchema,
  declaredFieldSchema,
  INFRARED_TRANSPORT,
  TRANSPORT_WIRES,
  transportIdSchema,
} from '@nebulahome/contracts';

import { bundlePathSchema } from './bundle.js';
import {
  bluetoothDiscoverySchema,
  BROKER_TRANSPORTS,
  discoveryIdentitySchema,
  discoveryProbeSchema,
  listenSourceSchema,
  matterDiscoverySchema,
  modbusDiscoverySchema,
  mqttDiscoverySchema,
  serialDiscoverySchema,
  type DiscoveryIdentity,
  type VendorDiscovery,
} from './discovery.js';
import { claimConditionSchema } from './profile.js';

/** How many fields one connection may ask. */
const MAXIMUM_FIELDS = 16;

/** How many places one connection may listen at. */
const MAXIMUM_SOURCES = 4;

/** How many conditions one match may hold. */
const MAXIMUM_MATCH = 16;

/** The name of a transport or a stream the vendor ships: `<vendor>/<name>` once loaded. */
const OWN_NAME_PATTERN = /^[a-z][a-z0-9-]{1,31}$/u;

/** A module of the vendor's own, relative to the connection's folder. */
const moduleRefSchema = z.strictObject({ module: bundlePathSchema });

/**
 * A transport a connection's devices are carried on: a transport id - the platform's (`http`,
 * `mqtt-house`) or one of the vendor's own (`acme/lan`) declared in some connection - or a
 * transport of the vendor's own declared here, by name, with its module and the wires it goes
 * over (what the vendor's card shows: HTTP, MQTT, Zigbee).
 */
export const connectionTransportSchema = z.union([
  transportIdSchema,
  z.strictObject({
    name: z.string().regex(OWN_NAME_PATTERN, 'Must be a transport name'),
    module: bundlePathSchema,
    wires: z.array(z.enum(TRANSPORT_WIRES)).min(1).max(TRANSPORT_WIRES.length).optional(),
  }),
]);

/** A transport a connection's devices are carried on. */
export type ConnectionTransport = z.output<typeof connectionTransportSchema>;

/** A stream source of the vendor's own - a camera's - declared with the connection that reaches it. */
export const connectionStreamSchema = z.strictObject({
  name: z.string().regex(OWN_NAME_PATTERN, 'Must be a stream name'),
  module: bundlePathSchema,
});

/**
 * How a device at an address is recognised, declared: today's `discovery.json` `probe`, `match`
 * and `identity`, plus `ask`.
 *
 * `probe` asks the device; `identity` reads its answer - or the announcement, for a device
 * found by listening, when there is no probe. `match` holds of an announcement heard, so that a
 * listened service shared with other vendors (`_http._tcp`) takes only this vendor's devices.
 * `ask` asks the owner for more - a password - when its `when` holds of the answer and one of its
 * fields has no value.
 */
export const identifyRulesSchema = z.strictObject({
  probe: discoveryProbeSchema.optional(),
  match: z.array(claimConditionSchema).max(MAXIMUM_MATCH).default([]),
  identity: discoveryIdentitySchema.default({}),
  ask: z
    .array(
      z.strictObject({
        when: claimConditionSchema,
        fields: z.array(z.string().min(1).max(64)).min(1).max(8),
        message: z.string().min(1).max(512),
      }),
    )
    .max(8)
    .optional(),
});

/** How a device at an address is recognised, declared. */
export type IdentifyRules = z.output<typeof identifyRulesSchema>;

/** What every connection has. */
const connectionBase = {
  /** Also the connection's folder. */
  id: connectionIdSchema,

  /** In English; absent, the interface names it after its kind ("Local network"). */
  name: z.string().min(1).max(64).optional(),

  /** False for a connection whose devices only arrive by themselves (Zigbee2MQTT's). */
  isAddable: z.boolean().default(true),

  /** What the Add device wizard asks, in the setup grammar, standard fields by `use`. */
  fields: z.array(declaredFieldSchema).max(MAXIMUM_FIELDS).default([]),

  /** Values every device of the connection has, beside the fields. */
  constants: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),

  /** Whether an account of `account.json` is needed, may help (`fromAccount` fields), or neither. */
  account: z.enum(['required', 'optional']).optional(),

  /**
   * Who adds what is found: the owner, from the Found list; every device as soon as it is heard;
   * or a module of the vendor's own deciding device by device (an adoption judge).
   */
  adopt: z.union([z.enum(['owner', 'automatic']), moduleRefSchema]).default('owner'),
};

/** The transports and stream sources a connection carries its devices on. */
const carried = {
  transports: z.array(connectionTransportSchema).min(1).max(8),
  streams: z.array(connectionStreamSchema).max(8).default([]),
};

/** What a device connection and a gateway share: an address, found and recognised. */
const addressed = {
  ...carried,

  /** Where devices of this connection announce themselves. */
  find: z.array(listenSourceSchema).max(MAXIMUM_SOURCES).default([]),

  /** How a device at an address is recognised: the rules, or a module of the vendor's own. */
  identify: z.union([identifyRulesSchema, moduleRefSchema]).optional(),
};

/**
 * The devices behind or inside the connection's own - a gateway's, a relay's channels - each added
 * by itself under the device it belongs to.
 */
const childrenSchema = z.strictObject({
  /** Where they are heard, once the device they belong to is in the house. */
  find: z.array(listenSourceSchema).min(1).max(MAXIMUM_SOURCES),

  /**
   * The drivers that are theirs alone, by folder: never proposed for what the connection itself
   * finds, as the others are never proposed for a child. Absent, every driver is for both.
   */
  drivers: z.array(z.string().min(1).max(64)).min(1).max(64).optional(),
});

/** What a broker connection names its devices by, per broker. */
const brokerConnections = [
  z.strictObject({
    ...connectionBase,
    kind: z.literal('broker'),
    use: z.literal('matter'),
    match: matterDiscoverySchema,
  }),
  z.strictObject({
    ...connectionBase,
    kind: z.literal('broker'),
    use: z.literal('mqtt'),
    match: mqttDiscoverySchema,
  }),
  z.strictObject({
    ...connectionBase,
    kind: z.literal('broker'),
    use: z.literal('modbus'),
    match: modbusDiscoverySchema,
  }),
  z.strictObject({
    ...connectionBase,
    kind: z.literal('broker'),
    use: z.literal('serial'),
    match: serialDiscoverySchema,

    /**
     * The transports spoken over the port the broker hands a device: its own declared here, by
     * name and module, as a device connection declares one.
     */
    transports: z.array(connectionTransportSchema).min(1).max(8),
  }),
  z.strictObject({
    ...connectionBase,
    kind: z.literal('broker'),
    use: z.literal('bluetooth'),
    match: bluetoothDiscoverySchema,
  }),
  // Infrared remotes are learnt, not recognised: the broker needs no rules of the vendor's.
  z.strictObject({ ...connectionBase, kind: z.literal('broker'), use: z.literal('infrared') }),
] as const;

/** The contents of a `connection.json`, before the rules across its fields. */
const connectionShape = z.discriminatedUnion('kind', [
  z.strictObject({
    ...connectionBase,
    kind: z.literal('device'),
    ...addressed,

    /** The parts of a device that are devices of their own; a device may have none. */
    children: childrenSchema.optional(),
  }),
  z.strictObject({
    ...connectionBase,
    kind: z.literal('gateway'),
    ...addressed,

    /** Where the gateway's own devices are heard, once the gateway is in the house. */
    children: childrenSchema,

    /**
     * The gateway's pairing, when the owner opens it from the gateway: the driver and, by entity
     * key, the button that opens it, the one that closes it, and the sensor that says it is open.
     */
    pairing: z
      .strictObject({
        driver: z.string().min(1).max(64),
        open: z.string().min(1).max(64),
        close: z.string().min(1).max(64),
        state: z.string().min(1).max(64),
      })
      .optional(),
  }),
  z.strictObject({ ...connectionBase, kind: z.literal('service'), ...carried }),
  z.strictObject({
    ...connectionBase,
    kind: z.literal('cloud'),
    ...carried,

    /** The account's listener: what lists the devices on the account. */
    find: z.array(listenSourceSchema).min(1).max(MAXIMUM_SOURCES),
  }),
  // The brokers share a kind and differ by `use`, so an error names the field the broker meant.
  z.discriminatedUnion('use', brokerConnections),
]);

/**
 * A whole `connection.json`, with the rules that hold across its fields:
 *
 * - a broker connection asks nothing, and its devices are added as they are heard or chosen in
 *   the broker's own flow;
 * - a cloud connection always needs the account, and adds every device on it (D25);
 * - an addable device or gateway connection is recognised - by rules that probe, since a typed
 *   address has no announcement to read, or by a module;
 * - a connection that listens without probing reads the model from the announcement;
 * - `ask` names only fields the connection has.
 */
export const connectionFileSchema = connectionShape.superRefine((connection, ctx) => {
  const fieldKeys = new Set(connection.fields.map((field) => field.key));

  if (connection.kind === 'broker' && connection.fields.length > 0) {
    ctx.addIssue({ code: 'custom', path: ['fields'], message: 'A broker connection asks nothing' });
  }

  if (connection.kind === 'cloud' && connection.account === 'optional') {
    ctx.addIssue({
      code: 'custom',
      path: ['account'],
      message: 'A cloud connection always needs its account',
    });
  }

  if (connection.kind !== 'device' && connection.kind !== 'gateway') {
    return;
  }

  const rules =
    connection.identify !== undefined && !('module' in connection.identify)
      ? connection.identify
      : undefined;

  if (connection.isAddable && connection.identify === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['identify'],
      message:
        'An addable connection recognises the device at an address: rules, or a module that may answer with no model',
    });
  }

  if (connection.isAddable && rules !== undefined && rules.probe === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['identify', 'probe'],
      message: 'A typed address has no announcement to read: the rules must probe the device',
    });
  }

  if (
    connection.find.length > 0 &&
    rules !== undefined &&
    rules.probe === undefined &&
    rules.identity.model === undefined
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['identify', 'identity', 'model'],
      message:
        'A connection that listens and does not probe must say where the announcement names the model',
    });
  }

  for (const [at, ask] of (rules?.ask ?? []).entries()) {
    for (const key of ask.fields) {
      if (!fieldKeys.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['identify', 'ask', at, 'fields'],
          message: `${key} is not a field of the connection`,
        });
      }
    }
  }
});

/** A whole `connection.json`. */
export type ConnectionFile = z.output<typeof connectionFileSchema>;

/** A broker connection. */
type BrokerConnection = Extract<ConnectionFile, { readonly kind: 'broker' }>;

/** A driver, as far as which connections reach it goes. */
type ConnectedDriver = { readonly kind: string; readonly transport: string };

/**
 * Where a sighting says who the device is when its connection has no identify rules to say it - a
 * cloud's devices, a gateway recognised by a module: the fields of a device a connection module
 * answers `connected` with, which such a connection's listeners report their sightings in.
 */
export const MODULE_SIGHTING_IDENTITY: DiscoveryIdentity = {
  externalId: 'externalId',
  model: 'modelCode',
  name: 'name',
  swVersion: 'swVersion',
  hwVersion: 'hwVersion',
  manufacturer: 'manufacturer',
  mac: 'mac',
  serialNumber: 'serialNumber',
  parent: 'parent',
};

/**
 * The transport entries a connection lists, as written: every kind but a broker lists them, and so
 * does the serial broker - what is spoken over the port it hands a device.
 *
 * @param connection - The connection.
 * @returns Its entries; none for a broker of another kind, whose transport is the platform's.
 */
export function declaredTransportsOf(connection: ConnectionFile): readonly ConnectionTransport[] {
  return connection.kind !== 'broker' || connection.use === 'serial' ? connection.transports : [];
}

/**
 * The transports a connection carries its devices on, by id: those it lists - its own qualified by
 * the vendor - or, for a broker connection other than serial, its broker's.
 *
 * @param vendorId - The vendor, which qualifies a transport declared here.
 * @param connection - The connection.
 * @returns The ids, each once.
 */
export function transportsOf(vendorId: string, connection: ConnectionFile): string[] {
  if (connection.kind === 'broker' && connection.use !== 'serial') {
    return [connection.use === 'infrared' ? INFRARED_TRANSPORT : BROKER_TRANSPORTS[connection.use]];
  }

  return [
    ...new Set(
      declaredTransportsOf(connection).map((entry) =>
        typeof entry === 'string' ? entry : `${vendorId}/${entry.name}`,
      ),
    ),
  ];
}

/**
 * Whether a connection reaches a driver's devices: it lists the driver's transport, or it is the
 * broker the driver's kind is run by (a `serial` driver through the serial broker, an `infrared`
 * one through the infrared broker).
 *
 * @param vendorId - The vendor.
 * @param connection - The connection.
 * @param driver - The driver.
 * @returns True when it does.
 */
export function listsDriver(
  vendorId: string,
  connection: ConnectionFile,
  driver: ConnectedDriver,
): boolean {
  if (
    connection.kind === 'broker' &&
    (connection.use === 'serial' || connection.use === 'infrared')
  ) {
    return driver.kind === connection.use;
  }

  return transportsOf(vendorId, connection).includes(driver.transport);
}

/**
 * A broker connection's rules, as the block of its broker the matching reads.
 *
 * @param connection - The broker connection.
 * @returns The block; none for infrared, whose remotes are learnt rather than recognised.
 */
function brokerBlock(connection: BrokerConnection): Partial<VendorDiscovery> {
  switch (connection.use) {
    case 'matter':
      return { matter: connection.match };
    case 'mqtt':
      return { mqtt: connection.match };
    case 'modbus':
      return { modbus: connection.match };
    case 'serial':
      return { serial: connection.match };
    case 'bluetooth':
      return { bluetooth: connection.match };
    case 'infrared':
      return {};
  }
}

/**
 * What a connection says about finding and recognising its devices, in the shape the matching
 * reads: `find` as where to listen, the identify rules' `match`, `probe` and `identity`, a
 * broker's rules as its block, `adopt`, and a gateway's pairing. A gateway's children are a plan
 * of their own ({@link composeChildrenDiscovery}).
 *
 * A cloud's devices are added by themselves (D25), whatever its `adopt` says.
 *
 * @param connection - The connection.
 * @returns The discovery; undefined for a service connection, which finds and recognises nothing.
 */
export function composeDiscovery(connection: ConnectionFile): VendorDiscovery | undefined {
  switch (connection.kind) {
    case 'service':
      return undefined;
    case 'broker':
      return {
        listen: [],
        match: [],
        identity: {},
        adopt: connection.adopt,
        ...brokerBlock(connection),
      };
    case 'cloud':
      return {
        listen: connection.find,
        match: [],
        identity: MODULE_SIGHTING_IDENTITY,
        adopt: 'automatic',
      };
    case 'device':
    case 'gateway': {
      const rules =
        connection.identify === undefined || 'module' in connection.identify
          ? undefined
          : connection.identify;

      return {
        listen: connection.find,
        match: rules?.match ?? [],
        ...(rules?.probe === undefined ? {} : { probe: rules.probe }),
        identity: rules?.identity ?? MODULE_SIGHTING_IDENTITY,
        adopt: connection.adopt,
        ...(connection.kind === 'gateway' && connection.pairing !== undefined
          ? { pairing: connection.pairing }
          : {}),
      };
    }
  }
}

/**
 * What a gateway, or a device with parts, says about finding its children once it is in the house:
 * its `children.find` as where to listen, each device read by the fields a module answers with, and
 * every one added by itself (D25) - the owner added the gateway, and its devices with it.
 *
 * @param connection - The connection.
 * @returns The children's discovery; undefined for a connection that has none.
 */
export function composeChildrenDiscovery(connection: ConnectionFile): VendorDiscovery | undefined {
  const children = childrenOf(connection);

  return children === undefined
    ? undefined
    : {
        listen: children.find,
        match: [],
        identity: MODULE_SIGHTING_IDENTITY,
        adopt: 'automatic',
      };
}

/**
 * What a connection says of its children.
 *
 * @param connection - The connection.
 * @returns Its `children`; undefined for a connection that has none.
 */
export function childrenOf(
  connection: ConnectionFile,
): z.output<typeof childrenSchema> | undefined {
  return connection.kind === 'gateway' || connection.kind === 'device'
    ? connection.children
    : undefined;
}

/**
 * Every module a connection names, relative to its folder: its own transports and streams, its
 * listeners (a gateway's children's too), its judge and its identify module.
 *
 * @param connection - The connection.
 * @returns The names as written, each once.
 */
export function connectionModulesOf(connection: ConnectionFile): string[] {
  const named: string[] = typeof connection.adopt === 'string' ? [] : [connection.adopt.module];

  named.push(
    ...declaredTransportsOf(connection).flatMap((entry) =>
      typeof entry === 'string' ? [] : [entry.module],
    ),
  );

  if (connection.kind === 'broker') {
    return [...new Set(named)];
  }

  named.push(...connection.streams.map((stream) => stream.module));

  if (connection.kind === 'service') {
    return [...new Set(named)];
  }

  const sources = [...connection.find, ...(childrenOf(connection)?.find ?? [])];

  named.push(...sources.flatMap((source) => ('module' in source ? [source.module] : [])));

  if (
    connection.kind !== 'cloud' &&
    connection.identify !== undefined &&
    'module' in connection.identify
  ) {
    named.push(connection.identify.module);
  }

  return [...new Set(named)];
}
