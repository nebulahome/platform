/**
 * What `hub`'s discovery makes of a device it heard, by the rules of one of the vendor's
 * connections: whether the announcement is the vendor's (`match`), who the device says it is
 * (`identity`), and which driver and model that names (`modelCodes`, then the drivers' own claims
 * on the probe's answer). The same functions `hub` runs, so a test of a vendor's discovery is a
 * test of what the house will propose.
 *
 * Each helper reads the connection it is told, or the vendor's one connection it applies to.
 */
import type { Discovered, DiscoveryPlan, LoadedVendor } from '@nebulahome/package-runtime';
import {
  associateBroker,
  associateModel,
  identifySighting,
  matchesAnnouncement,
  matchesBroker,
  type Association,
  type SightingIdentity,
} from '@nebulahome/package-runtime';

/**
 * The plan of the connection a helper reads: the one named, or the vendor's only one it applies to.
 *
 * @param vendor - The vendor, loaded with `loadIntegration`.
 * @param applies - Whether a connection's plan is one the helper reads.
 * @param what - What such a connection is, for a message: `with matter rules`.
 * @param connectionId - The connection to read; the vendor's only one that applies when not said.
 * @returns The plan.
 * @throws {Error} When there is no such connection that loaded, or several and none is named.
 */
function planOf(
  vendor: LoadedVendor,
  applies: (plan: DiscoveryPlan) => boolean,
  what: string,
  connectionId: string | undefined,
): DiscoveryPlan {
  const plans = vendor.connections.flatMap((connection) =>
    connection.plan !== undefined &&
    (connectionId === undefined ? applies(connection.plan) : connection.file.id === connectionId)
      ? [{ id: connection.file.id, plan: connection.plan }]
      : [],
  );
  const [only, other] = plans;

  if (only === undefined) {
    throw new Error(
      connectionId === undefined
        ? `${vendor.manifest.id} has no connection ${what} that loaded`
        : `${vendor.manifest.id} has no connection ${connectionId} that loaded`,
    );
  }

  if (other !== undefined) {
    throw new Error(
      `${vendor.manifest.id} has several connections ${what} (${plans.map((each) => each.id).join(', ')}): name the one to read`,
    );
  }

  return only.plan;
}

/** What discovery made of what it heard. */
export type Identification = {
  /** Whether the announcement is the vendor's: every `match` condition holds. */
  readonly matches: boolean;

  /** Who the device says it is, by the paths of `identity`. */
  readonly identity: SightingIdentity;

  /** The driver and the model it names; null when no driver takes the device. */
  readonly association: Association | null;
};

/**
 * Says what discovery makes of a device heard.
 *
 * @param vendor - The vendor, loaded with `loadIntegration`.
 * @param heard - What was heard: the announcement `match` reads, and the probe's answer that
 * `identity` and the drivers' claims read - the announcement itself for a vendor without a probe.
 * @param heard.announcement - The announcement: an mDNS record, what a listener reported.
 * @param heard.probed - The probe's answer, for a vendor that probes; the announcement when not
 * said.
 * @param heard.deviceKey - How the device is reached, for the drivers' claims: `192.0.2.10` when
 * not said.
 * @param connectionId - The connection whose rules to read; the vendor's only one that listens or
 * probes when not said.
 * @returns What discovery makes of it.
 * @throws {Error} When there is no such connection that loaded.
 */
export function identify(
  vendor: LoadedVendor,
  heard: { readonly announcement: unknown; readonly probed?: unknown; readonly deviceKey?: string },
  connectionId?: string,
): Identification {
  const plan = planOf(
    vendor,
    ({ discovery }) => discovery.listen.length > 0 || discovery.probe !== undefined,
    'that listens or probes',
    connectionId,
  );

  // An announcement its mDNS source reads itself is not probed, as in the hub.
  const service =
    typeof heard.announcement === 'object' && heard.announcement !== null
      ? (heard.announcement as { readonly service?: unknown }).service
      : undefined;
  const heardAs =
    heard.probed === undefined
      ? plan.discovery.listen.find(
          (source) => 'mdns' in source && source.mdns === service && source.identity !== undefined,
        )
      : undefined;
  const heardIdentity = heardAs !== undefined && 'mdns' in heardAs ? heardAs.identity : undefined;
  const isProbed = plan.discovery.probe !== undefined && heardIdentity === undefined;
  // A vendor without a probe reads the announcement itself, as the hub does.
  const answer = isProbed ? (heard.probed ?? heard.announcement) : heard.announcement;
  const identity = identifySighting(
    heardIdentity === undefined
      ? plan
      : { ...plan, discovery: { ...plan.discovery, identity: heardIdentity } },
    answer,
  );
  const discovered: Discovered = { deviceKey: heard.deviceKey ?? '192.0.2.10', payload: answer };

  return {
    matches: matchesAnnouncement(plan, heard.announcement),
    identity,
    association: associateModel(
      plan,
      identity.modelCode,
      isProbed ? claimedBy(vendor, discovered) : undefined,
      isProbed ? discovered : undefined,
    ),
  };
}

/**
 * Whether each of a vendor's drivers takes a probe's answer, as `hub` asks: a declarative driver
 * always - it claims nothing itself, its model codes chose it - a code driver by its own claim.
 *
 * @param vendor - The vendor.
 * @param discovered - The probe's answer.
 * @returns Whether a driver, by its folder's name, takes it.
 */
export function claimedBy(
  vendor: LoadedVendor,
  discovered: Discovered,
): (driverId: string) => boolean {
  return (driverId) => {
    const driver = vendor.drivers.find((candidate) => candidate.driverId === driverId);

    return (
      driver?.integration.bindsThroughConnection === true ||
      driver?.integration.claim(discovered, {}) != null
    );
  };
}

/** What discovery makes of one of the house's Matter devices. */
export type MatterIdentification = {
  /** Whether the vendor's `matter` rules take it: every condition holds. */
  readonly matches: boolean;

  /** The Matter driver and the model it names; null when no driver takes the device. */
  readonly association: Association | null;
};

/**
 * Says what discovery makes of one of the house's Matter devices, by the vendor's `matter` rules.
 * A device that another vendor's rules take too is the platform's own instead, which one vendor's
 * test cannot see.
 *
 * @param vendor - The vendor, loaded with `loadIntegration`.
 * @param identity - Who the device says it is: `vendorId`, `productId`, `vendorName`,
 * `isBridged` and the rest of the fields FILES.md lists; a field left out is one it does not say.
 * @param connectionId - The connection whose rules to read; the vendor's only one with matter rules
 * when not said.
 * @returns What discovery makes of it.
 * @throws {Error} When there is no such connection that loaded.
 */
export function identifyMatter(
  vendor: LoadedVendor,
  identity: Readonly<Record<string, unknown>>,
  connectionId?: string,
): MatterIdentification {
  const plan = planOf(
    vendor,
    ({ discovery }) => discovery.matter !== undefined,
    'with matter rules',
    connectionId,
  );
  const matches = matchesBroker(plan, 'matter', identity);

  return { matches, association: matches ? associateBroker(plan, 'matter', identity) : null };
}

/** What discovery makes of one of the devices the house's MQTT broker hears. */
export type MqttIdentification = {
  /** Whether the vendor's `mqtt` rules take it: every condition holds. */
  readonly matches: boolean;

  /** The MQTT driver and the model it names; null when no driver takes the device. */
  readonly association: Association | null;
};

/**
 * Says what discovery makes of one of the devices the house's MQTT broker hears - one that
 * announced itself, or one the owner mapped - by the vendor's `mqtt` rules. A device that another
 * vendor's rules take too is the platform's own instead, which one vendor's test cannot see.
 *
 * @param vendor - The vendor, loaded with `loadIntegration`.
 * @param identity - Who the device says it is: `manufacturer`, `model`, `originName`,
 * `identifiers` and the rest of the fields FILES.md lists; a field left out is one it does not say.
 * @param connectionId - The connection whose rules to read; the vendor's only one with mqtt rules
 * when not said.
 * @returns What discovery makes of it.
 * @throws {Error} When there is no such connection that loaded.
 */
export function identifyMqtt(
  vendor: LoadedVendor,
  identity: Readonly<Record<string, unknown>>,
  connectionId?: string,
): MqttIdentification {
  const plan = planOf(
    vendor,
    ({ discovery }) => discovery.mqtt !== undefined,
    'with mqtt rules',
    connectionId,
  );
  const matches = matchesBroker(plan, 'mqtt', identity);

  return { matches, association: matches ? associateBroker(plan, 'mqtt', identity) : null };
}

/** What discovery makes of one of the Modbus servers the house's network search found. */
export type ModbusIdentification = {
  /** Whether the vendor's `modbus` rules take it: every condition holds. */
  readonly matches: boolean;

  /** The Modbus driver and the model it names; null when no driver takes the server. */
  readonly association: Association | null;
};

/**
 * Says what discovery makes of one of the Modbus servers the network search found, by the
 * vendor's `modbus` rules. The test says what the server answered to each value the block reads:
 * the platform reads them through the house's Modbus client and matches the rules on
 * `values.<name>`, `host`, `port` and `unitId`.
 *
 * @param vendor - The vendor, loaded with `loadIntegration`.
 * @param identity - The server: `{ host, port, unitId, values: { serial: 'H34A10I1234567' } }`.
 * @param connectionId - The connection whose rules to read; the vendor's only one with modbus rules
 * when not said.
 * @returns What discovery makes of it.
 * @throws {Error} When there is no such connection that loaded.
 */
export function identifyModbus(
  vendor: LoadedVendor,
  identity: Readonly<Record<string, unknown>>,
  connectionId?: string,
): ModbusIdentification {
  const plan = planOf(
    vendor,
    ({ discovery }) => discovery.modbus !== undefined,
    'with modbus rules',
    connectionId,
  );
  const matches = matchesBroker(plan, 'modbus', identity);

  return { matches, association: matches ? associateBroker(plan, 'modbus', identity) : null };
}

/** What discovery makes of one of the serial ports the server sees. */
export type SerialIdentification = {
  /** Whether the vendor's `serial` rules take it: every condition holds. */
  readonly matches: boolean;

  /** The `serial` driver and the model it names; null when no driver takes the port. */
  readonly association: Association | null;
};

/**
 * Says what discovery makes of one of the serial ports the server sees, by the vendor's `serial`
 * rules: whether the Serial broker suggests it for the vendor - "Use with …?" - and as which of its
 * drivers of kind `serial`. A port is never added on its own: the owner says which device it is.
 *
 * @param vendor - The vendor, loaded with `loadIntegration`.
 * @param usb - What the port's USB adapter says it is: `{ vendorId: '10c4', productId: 'ea60',
 * manufacturer, product, serialNumber }`, the ids four lower-case hex digits; a field left out is
 * one it does not say.
 * @param connectionId - The connection whose rules to read; the vendor's only one with serial rules
 * when not said.
 * @returns What discovery makes of it.
 * @throws {Error} When there is no such connection that loaded.
 */
export function identifySerial(
  vendor: LoadedVendor,
  usb: Readonly<Record<string, unknown>>,
  connectionId?: string,
): SerialIdentification {
  const plan = planOf(
    vendor,
    ({ discovery }) => discovery.serial !== undefined,
    'with serial rules',
    connectionId,
  );
  const matches = matchesBroker(plan, 'serial', usb);

  return { matches, association: matches ? associateBroker(plan, 'serial', usb) : null };
}

/** What discovery makes of one of the devices the house's Bluetooth hears. */
export type BluetoothIdentification = {
  /** Whether the vendor's `bluetooth` rules take it: every condition holds. */
  readonly matches: boolean;

  /** The driver on the `bluetooth` transport and the model it names; null when none takes it. */
  readonly association: Association | null;
};

/**
 * Says what discovery makes of one advertisement the house's Bluetooth heard - from the server's
 * adapter or a proxy - by the vendor's `bluetooth` rules: whether the device is listed as found for
 * the vendor, and as which of its drivers on the `bluetooth` transport. The owner adds it.
 *
 * @param vendor - The vendor, loaded with `loadIntegration`.
 * @param advert - The advertisement, as the house keeps it: `address` upper case, `name`,
 * `manufacturerData` by decimal company id, `serviceData` and `serviceUuids` lower case, a 16-bit
 * UUID short (`fcd2`), every value hex in lower case; a field left out is one it does not carry.
 * @param connectionId - The connection whose rules to read; the vendor's only one with bluetooth rules
 * when not said.
 * @returns What discovery makes of it.
 * @throws {Error} When there is no such connection that loaded.
 */
export function identifyBluetooth(
  vendor: LoadedVendor,
  advert: Readonly<Record<string, unknown>>,
  connectionId?: string,
): BluetoothIdentification {
  const plan = planOf(
    vendor,
    ({ discovery }) => discovery.bluetooth !== undefined,
    'with bluetooth rules',
    connectionId,
  );
  const matches = matchesBroker(plan, 'bluetooth', advert);

  return { matches, association: matches ? associateBroker(plan, 'bluetooth', advert) : null };
}
