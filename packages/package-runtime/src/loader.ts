/**
 * Reading integrations off disk: the loader `hub` runs and the integration SDK checks a bundle
 * with, so that what passes `nebulahome-integration validate` is what `hub` loads.
 *
 * A bundle is a vendor directory (ROOT PLAN_INTEGRATIONS_V2.md §5.1):
 *
 * ```
 * manifest.json, the logo, settings.json?, account.json?
 * connections/<id>/connection.json    one per way its devices are reached, + the modules it names
 * drivers/<id>/driver.json            + options.json, the profile, the code or the Modbus template
 * cards/<id>/card.json                + the card, which the browser loads and the hub never does
 * ```
 *
 * It is read in two steps:
 *
 * 1. {@link readVendorDirectory} reads and checks every file - the schemas, the ids against the
 *    folders, the runtime range, the logo, the containers, that every module named is there, and
 *    the rules across files: an own transport declared once, every driver reached by a connection
 *    - and imports nothing. It is all a source tree needs to be checked.
 * 2. {@link instantiateVendor} imports the code and hands it the {@link BundleSdk}: the vendor's
 *    own transports, stream sources and account, each driver, and each connection's modules. Who
 *    builds the SDK is the caller's - `hub` hands the real one, the SDK's tests a fake.
 *
 * **It is also the seam the catalogue arrives through.** `verify` and `verifyVendor` are called
 * before code is imported, and nothing passes them today. When the catalogue stamps a signature on
 * an approved code bundle, the verifier that checks it is injected there and nothing else changes.
 *
 * One broken driver never stops its siblings, and one broken vendor never stops the others. A
 * failure is collected and reported so the interface can say which directory and why, because
 * the alternative - refusing to start - means one bad download takes the whole house offline.
 * The same goes for a connection and a card: a broken one is reported, and the vendor loads
 * without it.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { satisfies } from 'semver';
import type { z } from 'zod';

import {
  errorMessage,
  integrationSetupSchema,
  modbusTemplateSchema,
  resolveField,
  setupGroupSchema,
  TRANSPORT_WIRES,
  withModbusEntityIds,
  withPollingField,
  type BluetoothProxyProfile,
  type DeclaredField,
  type InfraredProfile,
  type ModbusTemplate,
  type SetupField,
  type SetupGroup,
  type TransportWire,
  type VendorRole,
} from '@nebulahome/contracts';

import {
  accountDeclarationSchema,
  type AccountDeclaration,
  type AccountFactory,
  type AccountModule,
} from './account.js';
import {
  bundleHasCode,
  cardFileSchema,
  driverManifestSchema,
  optionsFileSchema,
  resolveManifest,
  settingsFileSchema,
  vendorManifestSchema,
  type BundleManifest,
  type CardFile,
  type VendorManifest,
} from './bundle.js';
import type { ConnectionModule } from './connection-module.js';
import {
  childrenOf,
  composeChildrenDiscovery,
  composeDiscovery,
  connectionFileSchema,
  connectionModulesOf,
  declaredTransportsOf,
  listsDriver,
  transportsOf,
  type ConnectionFile,
} from './connection.js';
import { containerDependencyProblems } from './containers.js';
import { createDeclarativeIntegration } from './declarative.js';
import {
  resolveDiscovery,
  type AdoptionJudge,
  type DiscoveryIdentity,
  type DiscoveryPlan,
  type DiscoverySource,
  type VendorDiscovery,
} from './discovery.js';
import { createInfraredIntegration } from './infrared-mapping.js';
import { INSTALL_MARKER_FILE, installMarkerSchema, type InstallMarker } from './install-marker.js';
import type { Integration } from './integration.js';
import { createMatterIntegration } from './matter-mapping.js';
import { createModbusIntegration } from './modbus-mapping.js';
import { createMqttIntegration } from './mqtt-mapping.js';
import { integrationProfileSchema, type IntegrationProfile } from './profile.js';
import type { BundleLogger, BundleSdk, StreamFactory, TransportFactory } from './sdk.js';
import type { StreamSource } from './stream.js';
import type { Transport } from './transport.js';

/** The file every vendor is recognised by. */
export const MANIFEST_FILE = 'manifest.json';

/** What every device of the vendor shares and is not a credential: a region, a unit. */
export const SETTINGS_FILE = 'settings.json';

/** The vendor's cloud account or API key, and the module that signs in. */
export const ACCOUNT_FILE = 'account.json';

/** Where the vendor's connections are, one folder each. */
export const CONNECTIONS_DIRECTORY = 'connections';

/** The file every connection is recognised by. */
export const CONNECTION_FILE = 'connection.json';

/** Where the vendor's drivers are, one folder each. */
export const DRIVERS_DIRECTORY = 'drivers';

/** The file every driver is recognised by. */
export const DRIVER_FILE = 'driver.json';

/** Where the vendor's dashboard cards are, one folder each. */
export const CARDS_DIRECTORY = 'cards';

/** The file every card is recognised by. */
export const CARD_FILE = 'card.json';

/**
 * The most a logo may weigh.
 *
 * It rides inside every catalogue reply, base64-encoded, so a large one slows every page that
 * lists vendors. Generous for an SVG mark or a small PNG, and found at startup rather than on
 * somebody's page.
 */
export const LOGO_MAXIMUM_BYTES = 64 * 1024;

/** The image types a logo may be, by the extension the manifest names. */
const LOGO_TYPES: Readonly<Record<string, string>> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

/** A group that asks for nothing: a vendor without settings, a driver without options. */
const NO_FIELDS: SetupGroup = { constants: {}, fields: [] };

/** A driver that loaded. */
export type LoadedBundle = {
  /** The driver's manifest joined with its vendor's, keyed by the kind. */
  readonly manifest: BundleManifest;
  readonly vendorId: string;
  readonly driverId: string;

  /** The driver's own name, without the vendor's in front: `Gen2`, `Printer`. */
  readonly driverName: string;
  readonly integration: Integration;

  /**
   * What the owner may set on one of its devices - `options.json`, standard fields spelled out and
   * `polling` as the `pollInterval` option - for the catalogue to serve and the API to check.
   */
  readonly options: SetupGroup;

  /** The connections that reach its devices: every one that lists its transport. */
  readonly connectionIds: readonly string[];

  /** Where it was read from, for a message that has to name it. */
  readonly directory: string;

  /** The template a Modbus driver reads its devices through, every entity with its id. */
  readonly modbusTemplate?: ModbusTemplate;

  /** That its devices are IR blasters, as its profile declares: what they send, and learn. */
  readonly infrared?: InfraredProfile;

  /** That its devices can be Bluetooth proxies, as its profile declares: how they scan. */
  readonly bluetoothProxy?: BluetoothProxyProfile;
};

/**
 * Which of the two places a vendor was read from.
 *
 * `installed` is the data directory's `hub/integrations`: where the platform installs a vendor
 * from the integrations index or its local folder, and the only place a production hub reads.
 * `development` is a directory of bundles under development - an integration repository's
 * `dist/`, named in the hub's `HUB_DEV_BUNDLE_DIR` - read beside it. `platform` is no place at
 * all: the vendors the hub is itself, `matter` and `mqtt`, built in code.
 */
export type BundleOrigin = 'development' | 'installed' | 'platform';

/** Where a connection's devices announce themselves, ready to listen to. */
export type LoadedListenSource =
  | {
      readonly kind: 'mdns';
      readonly service: string;

      /** Who a device is, read from its announcement; absent to read it as the connection does. */
      readonly identity?: DiscoveryIdentity;
    }
  | {
      readonly kind: 'module';
      readonly file: string;
      readonly source: DiscoverySource;

      /** Whether it listens on the house's network, and is off where the hub cannot hear it. */
      readonly lan: boolean;
    };

/** A connection that loaded: what adding a device through it asks, and how its devices are found. */
export type LoadedConnection = {
  /** Its `connection.json`, as written. */
  readonly file: ConnectionFile;

  /** What the Add device wizard asks, standard fields spelled out. */
  readonly fields: readonly SetupField[];

  /** Values every device of the connection has, beside the fields. */
  readonly constants: SetupGroup['constants'];

  /** The transports it carries its devices on, by id: a broker connection's broker's. */
  readonly transports: readonly string[];

  /** The drivers that loaded whose devices it reaches. */
  readonly driverIds: readonly string[];

  /** Its discovery checked against those drivers; none for a service connection. */
  readonly plan?: DiscoveryPlan;

  /** Where its devices announce themselves: `find`. */
  readonly sources: readonly LoadedListenSource[];

  /**
   * A gateway's children, once the gateway is in the house: their plan, apart from the gateway's
   * own since every child is added by itself (D25), and where they are heard.
   */
  readonly children?: {
    readonly plan: DiscoveryPlan;
    readonly sources: readonly LoadedListenSource[];
  };

  /** The module that recognises a device at an address, when `identify` names one. */
  readonly identifyModule?: ConnectionModule;

  /** Its judge of who adds each device, when `adopt` names a module. */
  readonly judge?: AdoptionJudge;
};

/** A vendor's account: what signing in asks, and the module that does it. */
export type LoadedAccount = {
  readonly declaration: AccountDeclaration;
  readonly module: AccountModule;
};

/** A dashboard card of the vendor's: its `card.json`, checked. Its code is the browser's. */
export type LoadedCard = {
  readonly file: CardFile;

  /** Its folder, for a message that has to name it. */
  readonly directory: string;
};

/** A vendor that loaded, with the drivers and connections of it that did. */
export type LoadedVendor = {
  readonly manifest: VendorManifest;

  /** Which of the two places it was read from. */
  readonly origin: BundleOrigin;

  /** How the platform installed it, for one it did: its marker. */
  readonly install?: InstallMarker;

  /** What setting the vendor up asks (`settings.json`); nothing when it has none. */
  readonly settings: SetupGroup;

  /** The logo as an image data URL, when the bundle ships one. */
  readonly logo?: string;

  /** Every transport one of its drivers speaks, each once, in the drivers' order. */
  readonly transports: readonly string[];

  /** The wires its devices are reached over, for its card: see {@link wiresOf}. */
  readonly wires: readonly TransportWire[];

  /** What its devices can be for the brokers, for its chips: see {@link vendorRolesOf}. */
  readonly roles?: readonly VendorRole[];

  /** The transports the vendor ships itself, ready to register: `shelly/rpc`. */
  readonly ownTransports: readonly Transport[];

  /** The stream sources the vendor ships, ready to register: `bambulab/camera`. */
  readonly streams: readonly StreamSource[];

  /** The ways its devices are reached, in the order of their folders. */
  readonly connections: readonly LoadedConnection[];

  readonly drivers: readonly LoadedBundle[];

  /**
   * The account its devices are reached through, when it has an `account.json` - what
   * signing in asks, and the module that signs in.
   */
  readonly account?: LoadedAccount;

  /** Its dashboard cards. */
  readonly cards: readonly LoadedCard[];

  /** Whether it ships code of its own (`bundleHasCode`): what installing it has to trust. */
  readonly hasCode: boolean;

  /** Where it was read from, for a message that has to name it. */
  readonly directory: string;

  /**
   * Lets go of what the vendor's code holds: every UDP socket it opened.
   *
   * @returns A promise that settles once every port it held is free.
   */
  readonly release: () => Promise<void>;
};

/** A vendor or a driver that did not load, and why. */
export type BundleFailure = {
  readonly directory: string;
  readonly message: string;

  /** The vendor it belongs to - its folder's name - when the failure is inside one. */
  readonly vendorId?: string;
};

/** What was found in a bundle directory. */
export type LoadBundlesResult = {
  readonly vendors: LoadedVendor[];

  /** Every driver that loaded, across vendors: what the runtime keys its registries by. */
  readonly loaded: LoadedBundle[];

  readonly failures: BundleFailure[];
};

/**
 * Finds a module a bundle names.
 *
 * @param directory - The folder the name is relative to.
 * @param file - The name, as the bundle writes it: `./rpc/transport.js`.
 * @returns The module's path, or null when it is not there.
 */
export type ResolveModule = (directory: string, file: string) => Promise<string | null>;

/** What reading a vendor's files takes. */
export type ReadVendorOptions = {
  /** What the vendor must call itself: its folder's name. The directory's own name when absent. */
  readonly expectedId?: string;

  /** The contract version the bundle is checked against; its range is not checked when absent. */
  readonly runtimeVersion?: string;

  /**
   * The version and the runtime range of a vendor read from its sources, where the build writes
   * them rather than the author: the manifest must not say them, and is read with these.
   */
  readonly stamp?: { readonly version: string; readonly sdk: string };

  /** Where a module named in the bundle is; the file itself, when it exists, when absent. */
  readonly resolveModule?: ResolveModule;
};

/** A driver whose files were read, its code not imported yet. */
export type DriverDeclaration = {
  readonly manifest: BundleManifest;
  readonly vendorId: string;
  readonly driverId: string;
  readonly driverName: string;
  readonly options: SetupGroup;
  readonly connectionIds: readonly string[];
  readonly directory: string;

  /** The profile, for a declarative driver. */
  readonly profile?: IntegrationProfile;

  /** The module's path, for a code driver. */
  readonly entry?: string;

  /** The template, for a Modbus driver. */
  readonly modbusTemplate?: ModbusTemplate;
};

/** A module the vendor names, found. */
export type DeclaredModule = {
  /** The name its connection gives it: `rpc`, `camera`. */
  readonly name: string;

  /** Its path. */
  readonly path: string;

  /** For a transport, the wires it goes over, as declared. */
  readonly wires?: readonly TransportWire[];
};

/** A connection whose file was read, its modules found and not imported yet. */
export type ConnectionDeclaration = {
  readonly file: ConnectionFile;
  readonly directory: string;
  readonly fields: readonly SetupField[];
  readonly constants: SetupGroup['constants'];
  readonly transports: readonly string[];

  /** The drivers whose files hold and whose devices it reaches. */
  readonly driverIds: readonly string[];

  /** What it says about finding and recognising its devices; none for a service connection. */
  readonly discovery?: VendorDiscovery;

  /** What a gateway says about finding its children; none for any other connection. */
  readonly childrenDiscovery?: VendorDiscovery;

  /** Each module it names - transports, streams, listeners, judge, identify - by the name written, found. */
  readonly modules: ReadonlyMap<string, string>;
};

/** A vendor whose files were read, its code not imported yet. */
export type VendorDeclaration = {
  readonly manifest: VendorManifest;
  readonly directory: string;

  /** What the vendor must call itself, and what a failure inside it is reported under. */
  readonly vendorId: string;

  readonly settings: SetupGroup;

  /** The logo as an image data URL, when the bundle ships one. */
  readonly logo?: string;

  /** Its own transports and stream sources, from the connections that declare them. */
  readonly transports: readonly DeclaredModule[];
  readonly streams: readonly DeclaredModule[];

  /** Its account, and the module that signs in. */
  readonly account?: { readonly declaration: AccountDeclaration; readonly module: string };

  /** The connections whose files hold. */
  readonly connections: readonly ConnectionDeclaration[];

  /** The drivers whose files hold, each reached by a connection. */
  readonly drivers: readonly DriverDeclaration[];

  /** The cards whose files hold. */
  readonly cards: readonly LoadedCard[];

  /** The drivers, connections and cards whose files do not hold. */
  readonly failures: readonly BundleFailure[];
};

/** What the code of one vendor is handed, and how to let go of what it opened. */
export type VendorSdk = {
  readonly sdk: BundleSdk;

  /** Lets go of what the vendor's code opened through the SDK. */
  readonly release: () => Promise<void>;
};

/** What importing a vendor's code takes. */
export type InstantiateVendorOptions = {
  readonly sdk: BundleSdk;

  /** Lets go of what the vendor's code opened, when it is released or fails to load. */
  readonly release: () => Promise<void>;

  /** Which of the two places it was read from; `installed` when not said. */
  readonly origin?: BundleOrigin;

  /** How the platform installed it, for one it did. */
  readonly install?: InstallMarker;

  /** How a module is imported: `import()` of its file URL when absent. */
  readonly importModule?: (file: string) => Promise<unknown>;

  /**
   * Decides whether a driver may be loaded at all.
   *
   * Absent means anything found locally is loaded, which is the state before a catalogue signs.
   *
   * @param manifest - What the driver says about itself, joined with its vendor.
   * @param directory - Where it was read from.
   * @returns Nothing, or a promise that settles, when it may be loaded.
   */
  readonly verify?: (manifest: BundleManifest, directory: string) => void | Promise<void>;

  /**
   * Decides whether a vendor's own code - every module it ships: transports, streams, its account,
   * its connections' listeners, judges and identify modules, its code drivers - may be loaded at
   * all. Asked once, before any of it is imported. Absent means anything found is loaded.
   *
   * @param vendor - What the vendor says about itself.
   * @param directory - Where it was read from.
   * @returns Nothing, or a promise that settles, when it may be loaded.
   */
  readonly verifyVendor?: (vendor: VendorManifest, directory: string) => void | Promise<void>;
};

/** What loading the vendors of a directory takes. */
export type LoadBundleDirectoryOptions = Omit<
  InstantiateVendorOptions,
  'sdk' | 'release' | 'install'
> &
  Omit<ReadVendorOptions, 'expectedId' | 'stamp'> & {
    /** Where the vendors are. Missing is not an error: a fresh installation has none. */
    readonly directory: string;

    /**
     * Builds what one vendor's code is handed.
     *
     * @param manifest - The vendor, checked.
     * @returns The SDK, and how to let go of what the vendor opens through it.
     */
    readonly createSdk: (manifest: VendorManifest) => VendorSdk;
  };

/**
 * Reads and parses one JSON file of a bundle. A `$schema` at its top - which an editor reads, and
 * which a bundle's sources carry for one - is not the bundle's and is dropped.
 *
 * @param directory - The bundle.
 * @param file - The file, relative to it.
 * @returns Whatever the file held.
 * @throws {Error} When the file cannot be read or is not JSON.
 */
export async function readBundleJson(directory: string, file: string): Promise<unknown> {
  const parsed = JSON.parse(await readFile(path.join(directory, file), 'utf8')) as unknown;

  if (
    parsed !== null &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    '$schema' in parsed
  ) {
    return Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== '$schema'));
  }

  return parsed;
}

/** How many of a schema's complaints a message names. */
const ISSUES_NAMED = 4;

/**
 * A file's name as a message says it: `relay/setup.json`, not `./setup.json` or a Windows path.
 *
 * @param file - The name, as the bundle writes it.
 * @returns It, tidied.
 */
function nameOf(file: string): string {
  return path.normalize(file).split(path.sep).join('/');
}

/**
 * Reads one JSON file of a bundle and checks it, saying which file and which field when it does
 * not hold - a sentence an author can act on, rather than a dump of the schema's findings.
 *
 * @param schema - What the file must be.
 * @param directory - The folder it is in.
 * @param file - The file, relative to it.
 * @returns What it holds, checked.
 * @throws {Error} When it is not there, is not JSON, or does not hold.
 */
async function readBundleFile<TSchema extends z.ZodType>(
  schema: TSchema,
  directory: string,
  file: string,
): Promise<z.output<TSchema>> {
  let raw: unknown;

  try {
    raw = await readBundleJson(directory, file);
  } catch (error: unknown) {
    const code = (error as { readonly code?: unknown } | null)?.code;

    throw new Error(
      code === 'ENOENT'
        ? `${nameOf(file)} is missing`
        : `${nameOf(file)} could not be read: ${errorMessage(error)}`,
      { cause: error },
    );
  }

  return parseBundleValue(schema, raw, file);
}

/**
 * Checks what one file of a bundle holds, saying which file and which field when it does not.
 *
 * @param schema - What it must be.
 * @param value - What it holds.
 * @param file - The file, for the message.
 * @returns The value, checked.
 * @throws {Error} When it does not hold.
 */
function parseBundleValue<TSchema extends z.ZodType>(
  schema: TSchema,
  value: unknown,
  file: string,
): z.output<TSchema> {
  const parsed = schema.safeParse(value);

  if (parsed.success) {
    return parsed.data;
  }

  const { issues } = parsed.error;
  const named = issues
    .slice(0, ISSUES_NAMED)
    .map((issue) =>
      issue.path.length === 0
        ? issue.message
        : `${issue.path.map(String).join('.')}: ${issue.message}`,
    );
  const more =
    issues.length > ISSUES_NAMED ? `; and ${String(issues.length - ISSUES_NAMED)} more` : '';

  throw new Error(`${nameOf(file)}: ${named.join('; ')}${more}`, { cause: parsed.error });
}

/**
 * Whether a file is there to be read.
 *
 * @param file - The file.
 * @returns True when it is a file.
 */
async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/**
 * The subdirectories of one directory.
 *
 * @param directory - Where to look.
 * @returns Their names, or none when the directory does not exist.
 */
async function subdirectories(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });

    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * Finds a module where the bundle says it is, as an installed or built bundle holds it.
 *
 * @param directory - The folder the name is relative to.
 * @param file - The name.
 * @returns Its path, or null when it is not there.
 */
const fileAsNamed: ResolveModule = async (directory, file) => {
  const found = path.join(directory, file);

  return (await isFile(found)) ? found : null;
};

/**
 * Reads a vendor's logo as a data URL.
 *
 * @param directory - The vendor.
 * @param file - The logo, relative to it, as the manifest names it.
 * @returns The data URL.
 * @throws {Error} When the file is not an SVG or a PNG, is too large, or cannot be read.
 */
async function readLogo(directory: string, file: string): Promise<string> {
  const type = LOGO_TYPES[path.extname(file).toLowerCase()];

  if (type === undefined) {
    throw new Error(`The logo ${file} must be an .svg or a .png`);
  }

  const bytes = await readFile(path.join(directory, file));

  if (bytes.byteLength > LOGO_MAXIMUM_BYTES) {
    throw new Error(
      `The logo ${file} is ${String(bytes.byteLength)} bytes, and the most a logo may be is ${String(LOGO_MAXIMUM_BYTES)}`,
    );
  }

  return `data:${type};base64,${bytes.toString('base64')}`;
}

/**
 * Finds a module the bundle names, or says it is not there.
 *
 * @param resolve - How modules are found.
 * @param directory - The folder the name is relative to.
 * @param file - The name.
 * @param what - What names it, for the message.
 * @returns The module's path.
 * @throws {Error} When it is not there.
 */
async function moduleOf(
  resolve: ResolveModule,
  directory: string,
  file: string,
  what: string,
): Promise<string> {
  const found = await resolve(directory, file);

  if (found === null) {
    throw new Error(`${what} names ${file}, which is not in the bundle`);
  }

  return found;
}

/**
 * The wires a vendor's devices are reached over: each platform transport a driver speaks that is
 * a wire itself - `http`, `mqtt` - and what each of the vendor's own transports a driver speaks is
 * declared to go over, since `shelly/rpc` says nothing to a person and HTTP does.
 *
 * @param vendorId - The vendor.
 * @param own - Its own transports, as its connections declare them.
 * @param transports - The transport of every driver.
 * @returns The wires, each once, in {@link TRANSPORT_WIRES}' order.
 */
export function wiresOf(
  vendorId: string,
  own: readonly Pick<DeclaredModule, 'name' | 'wires'>[],
  transports: readonly string[],
): TransportWire[] {
  const found = new Set<string>();

  for (const transport of transports) {
    const declared = own.find((each) => `${vendorId}/${each.name}` === transport);

    if (declared === undefined) {
      found.add(transport);
    } else {
      for (const wire of declared.wires ?? []) {
        found.add(wire);
      }
    }
  }

  return TRANSPORT_WIRES.filter((wire) => found.has(wire));
}

/**
 * What a vendor's devices can be for the platform's brokers: an IR blaster when one of its
 * drivers' profiles declares `infrared`, a Bluetooth proxy when one declares `bluetoothProxy`.
 *
 * @param drivers - Its drivers that loaded.
 * @returns The roles, each once, in the order the contracts list them.
 */
export function vendorRolesOf(
  drivers: readonly Pick<LoadedBundle, 'infrared' | 'bluetoothProxy'>[],
): VendorRole[] {
  return [
    ...(drivers.some((driver) => driver.infrared !== undefined) ? (['ir-blaster'] as const) : []),
    ...(drivers.some((driver) => driver.bluetoothProxy !== undefined)
      ? (['bluetooth-proxy'] as const)
      : []),
  ];
}

/**
 * Reads a file a bundle may leave out.
 *
 * @param schema - What the file must be.
 * @param directory - The folder it is in.
 * @param file - The file, relative to it.
 * @returns What it holds, checked; undefined when it is not there.
 * @throws {Error} When it is there and does not hold.
 */
async function readOptionalFile<TSchema extends z.ZodType>(
  schema: TSchema,
  directory: string,
  file: string,
): Promise<z.output<TSchema> | undefined> {
  return (await isFile(path.join(directory, file)))
    ? readBundleFile(schema, directory, file)
    : undefined;
}

/**
 * Spells out a group's standard fields and checks the group as a whole: no key twice, none both a
 * constant and a field, every `shownWhen` one a form can meet.
 *
 * @param group - The constants and the fields, as a file declares them.
 * @param group.constants - Values every device has, beside the fields.
 * @param group.fields - The fields, standard ones by `use`.
 * @param file - The file, for the message.
 * @returns The group, as a form draws it.
 * @throws {Error} When it does not hold.
 */
function resolveGroup(
  group: {
    readonly constants: SetupGroup['constants'];
    readonly fields: readonly DeclaredField[];
  },
  file: string,
): SetupGroup {
  return parseBundleValue(
    setupGroupSchema,
    { constants: group.constants, fields: group.fields.map(resolveField) },
    file,
  );
}

/**
 * Reads a driver's `options.json`: its fields spelled out, and its `polling` served as the option
 * it stands for, so nothing past the loader has to know it.
 *
 * @param directory - The driver.
 * @param file - The file, as `driver.json` names it.
 * @returns The options, `pollInterval` last among them for a polled driver.
 * @throws {Error} When the file is missing or does not hold.
 */
async function readOptions(directory: string, file: string): Promise<SetupGroup> {
  const declared = await readBundleFile(optionsFileSchema, directory, file);
  // The contracts' setup schema is what refuses a `pollInterval` field beside `polling`.
  const setup = parseBundleValue(
    integrationSetupSchema,
    {
      transport: NO_FIELDS,
      options: { constants: declared.constants, fields: declared.fields.map(resolveField) },
      ...(declared.polling === undefined ? {} : { polling: declared.polling }),
    },
    file,
  );

  return withPollingField(setup).options;
}

/**
 * Reads every folder of a directory that holds its file - a connection, a driver, a card - each on
 * its own: one that does not hold is a failure, and its siblings are read all the same. A folder
 * without the file is not one anybody meant to install - notes, an editor's leftovers, a build's
 * chunks - and is passed over rather than reported as broken.
 *
 * @param directory - Where the folders are.
 * @param file - The file each is recognised by.
 * @param vendorId - The vendor, for a failure.
 * @param read - Reads one folder.
 * @returns What was read, and what did not hold.
 */
async function readFolders<TRead>(
  directory: string,
  file: string,
  vendorId: string,
  read: (folder: string) => Promise<TRead>,
): Promise<{ readonly found: TRead[]; readonly failures: BundleFailure[] }> {
  const results = await Promise.all(
    (await subdirectories(directory)).map(
      async (name): Promise<{ readonly read: TRead } | BundleFailure | null> => {
        const folder = path.join(directory, name);

        if (!(await isFile(path.join(folder, file)))) {
          return null;
        }

        try {
          return { read: await read(folder) };
        } catch (error: unknown) {
          return { directory: folder, message: errorMessage(error), vendorId };
        }
      },
    ),
  );

  return {
    found: results.flatMap((result) => (result !== null && 'read' in result ? [result.read] : [])),
    failures: results.flatMap((result) => (result !== null && 'message' in result ? [result] : [])),
  };
}

/**
 * Reads one driver directory.
 *
 * @param vendor - The vendor it belongs to, already checked.
 * @param directory - The driver.
 * @param resolve - How modules are found.
 * @param own - The transports the vendor ships, by id.
 * @returns What its files say; which connections reach it is the caller's to say.
 * @throws {Error} When the driver is malformed or cannot be read.
 */
async function readDriver(
  vendor: VendorManifest,
  directory: string,
  resolve: ResolveModule,
  own: ReadonlySet<string>,
): Promise<DriverDeclaration> {
  const driver = await readBundleFile(driverManifestSchema, directory, DRIVER_FILE);

  if (driver.id !== path.basename(directory)) {
    throw new Error(
      `The driver in ${path.basename(directory)} calls itself ${driver.id}; the two must agree`,
    );
  }

  const manifest = resolveManifest(vendor, driver);

  if (manifest.transport.startsWith(`${vendor.id}/`) && !own.has(manifest.transport)) {
    throw new Error(
      `${manifest.id} names ${manifest.transport}, which no connection of the vendor declares`,
    );
  }

  const options =
    manifest.options === undefined ? NO_FIELDS : await readOptions(directory, manifest.options);
  const identity = {
    manifest,
    vendorId: vendor.id,
    driverId: driver.id,
    driverName: driver.name,
    options,
    connectionIds: [],
    directory,
  };

  if (manifest.kind === 'declarative') {
    const profile = await readBundleFile(
      integrationProfileSchema,
      directory,
      manifest.profile ?? '',
    );

    return { ...identity, profile };
  }

  if (manifest.kind === 'matter' || manifest.kind === 'mqtt' || manifest.kind === 'infrared') {
    return identity;
  }

  if (manifest.kind === 'modbus') {
    const template = await readBundleFile(modbusTemplateSchema, directory, manifest.template ?? '');

    return { ...identity, modbusTemplate: withModbusEntityIds(template) };
  }

  return {
    ...identity,
    entry: await moduleOf(resolve, directory, manifest.entry ?? '', manifest.id),
  };
}

/** A connection whose own file was read, before what it reaches is known. */
type ConnectionRead = Omit<ConnectionDeclaration, 'transports' | 'driverIds' | 'discovery'>;

/**
 * Reads one connection directory, and finds every module it names, relative to its folder.
 *
 * @param vendorId - The vendor it belongs to.
 * @param directory - The connection.
 * @param resolve - How modules are found.
 * @returns What its file says.
 * @throws {Error} When the file is malformed, names another folder, or names a module that is not
 * there.
 */
async function readConnection(
  vendorId: string,
  directory: string,
  resolve: ResolveModule,
): Promise<ConnectionRead> {
  const file = await readBundleFile(connectionFileSchema, directory, CONNECTION_FILE);

  if (file.id !== path.basename(directory)) {
    throw new Error(
      `The connection in ${path.basename(directory)} calls itself ${file.id}; the two must agree`,
    );
  }

  const group = resolveGroup(file, CONNECTION_FILE);
  const modules = await Promise.all(
    connectionModulesOf(file).map(
      async (name) =>
        [
          name,
          await moduleOf(resolve, directory, name, `${vendorId}'s connection ${file.id}`),
        ] as const,
    ),
  );

  return {
    file,
    directory,
    fields: group.fields,
    constants: group.constants,
    modules: new Map(modules),
  };
}

/**
 * The transports and stream sources the vendor ships, from the connections that declare them. Each
 * is declared once: another connection that carries its devices over it names it by its id.
 *
 * @param vendorId - The vendor.
 * @param connections - Its connections whose files hold.
 * @returns Its own transports and stream sources, found.
 * @throws {Error} When two connections declare one name.
 */
function ownModulesOf(
  vendorId: string,
  connections: readonly ConnectionRead[],
): { readonly transports: DeclaredModule[]; readonly streams: DeclaredModule[] } {
  const declared = {
    transport: new Map<string, { readonly by: string; readonly module: DeclaredModule }>(),
    stream: new Map<string, { readonly by: string; readonly module: DeclaredModule }>(),
  };

  for (const connection of connections) {
    const { file } = connection;
    const entries = [
      ...declaredTransportsOf(file).flatMap((entry) =>
        typeof entry === 'string' ? [] : [{ what: 'transport' as const, ...entry }],
      ),
      ...(file.kind === 'broker' ? [] : file.streams).map((stream) => ({
        what: 'stream' as const,
        ...stream,
      })),
    ];

    for (const entry of entries) {
      const taken = declared[entry.what].get(entry.name);

      if (taken !== undefined) {
        throw new Error(
          `The ${entry.what} ${vendorId}/${entry.name} is declared by both ${taken.by} and ${file.id}: declare it once, and name it by its id in the other`,
        );
      }

      declared[entry.what].set(entry.name, {
        by: file.id,
        module: {
          name: entry.name,
          path: connection.modules.get(entry.module) ?? '',
          ...('wires' in entry && entry.wires !== undefined ? { wires: entry.wires } : {}),
        },
      });
    }
  }

  return {
    transports: [...declared.transport.values()].map((each) => each.module),
    streams: [...declared.stream.values()].map((each) => each.module),
  };
}

/**
 * Refuses a connection that names a transport of the vendor's that no connection declares, or one
 * of another vendor's - to carry its devices on, or to probe them with. Vendors load in no
 * particular order, so leaning on another's transport would work or not by luck; the platform's
 * transports are unqualified and always there.
 *
 * @param vendorId - The vendor.
 * @param file - The connection.
 * @param own - The transports the vendor ships, by id.
 * @throws {Error} When it does.
 */
function checkNamedTransports(
  vendorId: string,
  file: ConnectionFile,
  own: ReadonlySet<string>,
): void {
  const probe =
    (file.kind === 'device' || file.kind === 'gateway') &&
    file.identify !== undefined &&
    !('module' in file.identify)
      ? file.identify.probe?.transport
      : undefined;
  const named = [
    ...declaredTransportsOf(file).filter((entry): entry is string => typeof entry === 'string'),
    ...(probe === undefined ? [] : [probe]),
  ];

  for (const transport of named) {
    const slash = transport.indexOf('/');

    if (slash !== -1 && transport.slice(0, slash) !== vendorId) {
      throw new Error(
        `${file.id} names ${transport}, which belongs to another vendor; a connection uses the platform's transports or its own vendor's`,
      );
    }

    if (slash !== -1 && !own.has(transport)) {
      throw new Error(`${file.id} names ${transport}, which no connection of the vendor declares`);
    }
  }
}

/**
 * A connection's drivers by what they are for: what it finds itself, and its children. The two
 * share every driver unless `children.drivers` sets the children's apart.
 *
 * @param file - The connection.
 * @param reached - The drivers it reaches.
 * @returns Each side's drivers.
 */
function driversBySide<TDriver extends { readonly driverId: string }>(
  file: ConnectionFile,
  reached: readonly TDriver[],
): { readonly own: readonly TDriver[]; readonly children: readonly TDriver[] } {
  const named = childrenOf(file)?.drivers;

  return named === undefined
    ? { own: reached, children: reached }
    : {
        own: reached.filter((driver) => !named.includes(driver.driverId)),
        children: reached.filter((driver) => named.includes(driver.driverId)),
      };
}

/**
 * Checks a connection's discovery against its drivers: one code mapped by two drivers of a
 * connection that does not probe, pairing through a driver it does not reach.
 *
 * @param vendorId - The vendor.
 * @param discovery - What the connection says.
 * @param drivers - The drivers it reaches.
 * @returns The plan.
 * @throws {Error} When it does not hold.
 */
function planDiscovery(
  vendorId: string,
  discovery: VendorDiscovery,
  drivers: readonly Pick<DriverDeclaration, 'driverId' | 'driverName' | 'manifest'>[],
): DiscoveryPlan {
  return resolveDiscovery(
    vendorId,
    discovery,
    drivers.map((driver) => ({
      id: driver.driverId,
      name: driver.driverName,
      kind: driver.manifest.kind,
      transport: driver.manifest.transport,
      models: driver.manifest.models,
      modelCodes: driver.manifest.modelCodes,
      match: driver.manifest.match,
    })),
  );
}

/**
 * Completes a connection with the drivers it reaches: its transports, its drivers, and its
 * discovery, checked against them.
 *
 * @param vendorId - The vendor.
 * @param connection - The connection, its file read.
 * @param drivers - The vendor's drivers, each with the connections that reach it.
 * @returns The connection.
 * @throws {Error} When a service connection does not reach exactly one driver, or its discovery
 * does not hold against its drivers.
 */
function declareConnection(
  vendorId: string,
  connection: ConnectionRead,
  drivers: readonly DriverDeclaration[],
): ConnectionDeclaration {
  const { file } = connection;
  const reached = drivers.filter((driver) => driver.connectionIds.includes(file.id));

  if (file.kind === 'service' && reached.length !== 1) {
    // Its fields are that one driver's: with two, nothing would say which a device is.
    throw new Error(
      `A service connection reaches exactly one driver, and ${file.id} reaches ${String(reached.length)}`,
    );
  }

  const unknown = (childrenOf(file)?.drivers ?? []).filter(
    (id) => !reached.some((driver) => driver.driverId === id),
  );

  if (unknown.length > 0) {
    throw new Error(
      `children.drivers names ${unknown.join(', ')}, which ${file.id} does not reach: a driver's folder, of a transport the connection lists`,
    );
  }

  const discovery = composeDiscovery(file);
  const childrenDiscovery = composeChildrenDiscovery(file);
  const sides = driversBySide(file, reached);

  if (discovery !== undefined) {
    planDiscovery(vendorId, discovery, sides.own);
  }

  if (childrenDiscovery !== undefined) {
    planDiscovery(vendorId, childrenDiscovery, sides.children);
  }

  return {
    ...connection,
    transports: transportsOf(vendorId, file),
    driverIds: reached.map((driver) => driver.driverId),
    ...(discovery === undefined ? {} : { discovery }),
    ...(childrenDiscovery === undefined ? {} : { childrenDiscovery }),
  };
}

/**
 * Reads one card directory: its `card.json`, never its code.
 *
 * @param directory - The card.
 * @returns The card.
 * @throws {Error} When the file is malformed or names another folder.
 */
async function readCard(directory: string): Promise<LoadedCard> {
  const file = await readBundleFile(cardFileSchema, directory, CARD_FILE);

  if (file.id !== path.basename(directory)) {
    throw new Error(
      `The card in ${path.basename(directory)} calls itself ${file.id}; the two must agree`,
    );
  }

  return { file, directory };
}

/**
 * Reads every file of one vendor directory and checks it, importing nothing.
 *
 * Beside each file's own schema, the rules across files: an own transport or stream declared by
 * one connection only, every transport of the vendor's a connection names declared, every driver
 * reached by a connection, a service connection with exactly one driver, `twinsPrefer` naming
 * connections.
 *
 * @param directory - The vendor.
 * @param options - What it must call itself, the runtime it is checked against, the version a
 * source tree is read with, and how modules are found.
 * @returns What the vendor declares, with the drivers, connections and cards that do not hold.
 * @throws {Error} When the vendor itself is malformed: its manifest, its logo, its settings, its
 * account, its runtime range, its containers, a transport declared twice, `twinsPrefer`, a module
 * it names, or a directory with no driver in it.
 */
export async function readVendorDirectory(
  directory: string,
  options: ReadVendorOptions = {},
): Promise<VendorDeclaration> {
  const resolve = options.resolveModule ?? fileAsNamed;
  const expectedId = options.expectedId ?? path.basename(directory);
  const raw = await readBundleJson(directory, MANIFEST_FILE);
  let source = raw;

  if (options.stamp !== undefined && raw !== null && typeof raw === 'object') {
    const written = Object.keys(raw).filter((key) =>
      ['version', 'sdk', 'integrity', 'signature'].includes(key),
    );

    if (written.length > 0) {
      throw new Error(
        `${MANIFEST_FILE} says ${written.join(' and ')}, which the build writes: remove ${written.length === 1 ? 'it' : 'them'}`,
      );
    }

    source = { ...raw, ...options.stamp };
  }

  const manifest = parseBundleValue(vendorManifestSchema, source, MANIFEST_FILE);

  if (manifest.id !== expectedId) {
    throw new Error(`The vendor in ${expectedId} calls itself ${manifest.id}; the two must agree`);
  }

  if (options.runtimeVersion !== undefined && !satisfies(options.runtimeVersion, manifest.sdk)) {
    // Both versions named, because "expected string, received number" three files deeper is not
    // something the owner reading it can do anything about.
    throw new Error(
      `${manifest.id} needs a runtime matching ${manifest.sdk}, and this one is ${options.runtimeVersion}`,
    );
  }

  const declaredSettings = await readOptionalFile(settingsFileSchema, directory, SETTINGS_FILE);
  const settings =
    declaredSettings === undefined ? NO_FIELDS : resolveGroup(declaredSettings, SETTINGS_FILE);
  const declaredAccount = await readOptionalFile(accountDeclarationSchema, directory, ACCOUNT_FILE);
  const account =
    declaredAccount === undefined
      ? undefined
      : {
          declaration: declaredAccount,
          module: await moduleOf(
            resolve,
            directory,
            declaredAccount.module,
            `${manifest.id}'s account`,
          ),
        };
  const logo =
    manifest.logo === undefined ? undefined : await readLogo(directory, manifest.logo.path);
  const containerProblems = containerDependencyProblems(manifest.containers, settings);

  if (containerProblems.length > 0) {
    throw new Error(containerProblems.join('; '));
  }

  const read = await readFolders(
    path.join(directory, CONNECTIONS_DIRECTORY),
    CONNECTION_FILE,
    expectedId,
    async (folder) => readConnection(manifest.id, folder, resolve),
  );
  const failures: BundleFailure[] = [...read.failures];
  const connectionIds = new Set([
    ...read.found.map((connection) => connection.file.id),
    ...read.failures.map((failure) => path.basename(failure.directory)),
  ]);

  for (const id of manifest.twinsPrefer ?? []) {
    if (!connectionIds.has(id)) {
      throw new Error(`twinsPrefer names ${id}, which is not one of ${manifest.id}'s connections`);
    }
  }

  const { transports, streams } = ownModulesOf(manifest.id, read.found);
  const own = new Set(transports.map((transport) => `${manifest.id}/${transport.name}`));
  const checked = read.found.filter((connection) => {
    try {
      checkNamedTransports(manifest.id, connection.file, own);

      return true;
    } catch (error: unknown) {
      failures.push({
        directory: connection.directory,
        message: errorMessage(error),
        vendorId: expectedId,
      });

      return false;
    }
  });
  const driversRead = await readFolders(
    path.join(directory, DRIVERS_DIRECTORY),
    DRIVER_FILE,
    expectedId,
    async (folder) => readDriver(manifest, folder, resolve, own),
  );

  if (driversRead.found.length === 0 && driversRead.failures.length === 0) {
    throw new Error(`${manifest.id} ships no driver, so there is nothing to add a device with`);
  }

  failures.push(...driversRead.failures);

  const drivers: DriverDeclaration[] = [];

  for (const driver of driversRead.found) {
    const reachedBy = checked
      .filter((connection) => listsDriver(manifest.id, connection.file, driver.manifest))
      .map((connection) => connection.file.id);

    if (reachedBy.length === 0) {
      // Nothing could add a device of it: no wizard step asks for it, no broker hands it one.
      failures.push({
        directory: driver.directory,
        message: `${driver.manifest.id} runs on ${driver.manifest.transport}, which no connection lists`,
        vendorId: expectedId,
      });
    } else {
      drivers.push({ ...driver, connectionIds: reachedBy });
    }
  }

  const connections: ConnectionDeclaration[] = [];

  for (const connection of checked) {
    try {
      connections.push(declareConnection(manifest.id, connection, drivers));
    } catch (error: unknown) {
      failures.push({
        directory: connection.directory,
        message: errorMessage(error),
        vendorId: expectedId,
      });
    }
  }

  const cards = await readFolders(
    path.join(directory, CARDS_DIRECTORY),
    CARD_FILE,
    expectedId,
    readCard,
  );

  failures.push(...cards.failures);

  return {
    manifest,
    directory,
    vendorId: expectedId,
    settings,
    ...(logo === undefined ? {} : { logo }),
    transports,
    streams,
    ...(account === undefined ? {} : { account }),
    connections,
    drivers,
    cards: cards.found,
    failures,
  };
}

/**
 * The default export of a module, imported.
 *
 * @param importModule - How a module is imported.
 * @param file - The module.
 * @returns What it exports by default.
 */
async function defaultOf(
  importModule: (file: string) => Promise<unknown>,
  file: string,
): Promise<unknown> {
  const module = await importModule(file);

  return (module as { readonly default?: unknown } | null)?.default;
}

/**
 * Imports a module by its path, as `hub` does.
 *
 * @param file - The module.
 * @returns The module.
 */
async function importFile(file: string): Promise<unknown> {
  return import(pathToFileURL(file).href);
}

/**
 * Builds one driver: a declarative one from its profile, a code one from its module.
 *
 * @param driver - What its files say.
 * @param sdk - What the vendor's code is handed, a code driver's among it.
 * @param options - How to verify and import.
 * @returns The driver, loaded.
 * @throws {Error} When it may not be loaded, or its module is not an integration.
 */
async function instantiateDriver(
  driver: DriverDeclaration,
  sdk: BundleSdk,
  options: InstantiateVendorOptions,
): Promise<LoadedBundle> {
  const { profile, entry, ...identity } = driver;

  await options.verify?.(driver.manifest, driver.directory);

  if (profile !== undefined) {
    return {
      ...identity,
      ...(profile.infrared === undefined ? {} : { infrared: profile.infrared }),
      ...(profile.bluetoothProxy === undefined ? {} : { bluetoothProxy: profile.bluetoothProxy }),
      integration: createDeclarativeIntegration(driver.manifest, profile),
    };
  }

  if (driver.manifest.kind === 'matter') {
    return { ...identity, integration: createMatterIntegration(driver.manifest) };
  }

  if (driver.manifest.kind === 'mqtt') {
    return { ...identity, integration: createMqttIntegration(driver.manifest) };
  }

  if (driver.manifest.kind === 'modbus') {
    return { ...identity, integration: createModbusIntegration(driver.manifest) };
  }

  if (driver.manifest.kind === 'infrared') {
    return { ...identity, integration: createInfraredIntegration(driver.manifest) };
  }

  const exported = await defaultOf(options.importModule ?? importFile, entry ?? '');

  // A code driver may export a function of the SDK, which builds its schemas with the
  // runtime's zod; an object is still an integration as it stands.
  const integration: unknown =
    typeof exported === 'function' ? (exported as (given: BundleSdk) => unknown)(sdk) : exported;

  if (integration === null || typeof integration !== 'object') {
    throw new Error(`${driver.manifest.id} does not default-export an integration`);
  }

  return {
    ...identity,
    ...(driver.manifest.infrared === undefined ? {} : { infrared: driver.manifest.infrared }),
    ...(driver.manifest.bluetoothProxy === undefined
      ? {}
      : { bluetoothProxy: driver.manifest.bluetoothProxy }),
    integration: integration as Integration,
  };
}

/**
 * Builds a vendor's own transports or stream sources from their modules, each checked to call
 * itself what the manifest calls it.
 *
 * @param vendor - The vendor's manifest.
 * @param modules - The modules, by name.
 * @param what - `transport` or `stream`, for the messages.
 * @param build - Calls a factory.
 * @param importModule - How a module is imported.
 * @returns What the factories built.
 * @throws {Error} When a module exports no factory, or what it builds names itself otherwise.
 */
async function instantiateNamed<TBuilt extends { readonly id: string }>(
  vendor: VendorManifest,
  modules: readonly DeclaredModule[],
  what: 'transport' | 'stream',
  build: (factory: unknown) => TBuilt,
  importModule: (file: string) => Promise<unknown>,
): Promise<TBuilt[]> {
  return Promise.all(
    modules.map(async (module) => {
      const factory = await defaultOf(importModule, module.path);

      if (typeof factory !== 'function') {
        throw new Error(`${vendor.id} ${what} ${module.name} does not default-export a factory`);
      }

      const built = build(factory);
      const expected = `${vendor.id}/${module.name}`;

      if (built.id !== expected) {
        throw new Error(
          `The ${what} ${vendor.id} ships as ${module.name} calls itself ${built.id}; it must be ${expected}`,
        );
      }

      return built;
    }),
  );
}

/**
 * Builds the modules a connection names - its listeners, its judge, its identify module - and its
 * plan, against the drivers of it that loaded.
 *
 * @param vendorId - The vendor.
 * @param connection - What its file says, its modules found.
 * @param drivers - The vendor's drivers that loaded.
 * @param sdk - What a module is handed.
 * @param importModule - How a module is imported.
 * @returns The connection, ready to add and find devices with.
 * @throws {Error} When the plan does not hold against the drivers that loaded, or a module does
 * not export a factory of what it must build.
 */
async function instantiateConnection(
  vendorId: string,
  connection: ConnectionDeclaration,
  drivers: readonly LoadedBundle[],
  sdk: BundleSdk,
  importModule: (file: string) => Promise<unknown>,
): Promise<LoadedConnection> {
  const { file, discovery, childrenDiscovery } = connection;
  const reached = drivers.filter((driver) => connection.driverIds.includes(driver.driverId));
  // Again, against the drivers that loaded: a kind that did not is not proposed.
  const sides = driversBySide(file, reached);
  const plan = discovery === undefined ? undefined : planDiscovery(vendorId, discovery, sides.own);
  const childrenPlan =
    childrenDiscovery === undefined
      ? undefined
      : planDiscovery(vendorId, childrenDiscovery, sides.children);

  /**
   * Builds one module of the connection: its default export, called with the SDK.
   *
   * @param module - Its name, as the connection writes it.
   * @param what - What it is, for the messages: `discovery module`.
   * @param methods - What it must have.
   * @param returns - What it must return, for the message: `a judge`.
   * @returns What it built.
   * @throws {Error} When it exports no factory, or builds something without the methods.
   */
  const build = async (
    module: string,
    what: string,
    methods: readonly string[],
    returns: string,
  ): Promise<unknown> => {
    const factory = await defaultOf(importModule, connection.modules.get(module) ?? '');

    if (typeof factory !== 'function') {
      throw new Error(`${vendorId} ${what} ${module} does not default-export a factory`);
    }

    const built: unknown = (factory as (given: BundleSdk) => unknown)(sdk);

    if (
      built === null ||
      typeof built !== 'object' ||
      methods.some(
        (method) => typeof (built as Readonly<Record<string, unknown>>)[method] !== 'function',
      )
    ) {
      throw new Error(`${vendorId} ${what} ${module} does not return ${returns}`);
    }

    return built;
  };

  /**
   * Builds where a plan listens: the platform's mDNS browser, or a module of the vendor's.
   *
   * @param listen - Its sources, as written.
   * @returns Them, ready to listen to.
   */
  const sourcesOf = async (listen: VendorDiscovery['listen']): Promise<LoadedListenSource[]> =>
    Promise.all(
      listen.map(async (listened): Promise<LoadedListenSource> => {
        if ('mdns' in listened) {
          return {
            kind: 'mdns',
            service: listened.mdns,
            ...(listened.identity === undefined ? {} : { identity: listened.identity }),
          };
        }

        const source = await build(
          listened.module,
          'discovery module',
          ['listen'],
          'something to listen with',
        );

        return {
          kind: 'module',
          file: listened.module,
          source: source as DiscoverySource,
          lan: listened.lan,
        };
      }),
    );
  const sources = await sourcesOf(discovery?.listen ?? []);
  const children =
    childrenPlan === undefined
      ? undefined
      : { plan: childrenPlan, sources: await sourcesOf(childrenPlan.discovery.listen) };
  // A cloud's devices are added by themselves whatever `adopt` says (D25): no judge to ask.
  const judge =
    typeof file.adopt === 'string' || file.kind === 'cloud'
      ? undefined
      : ((await build(
          file.adopt.module,
          'adoption module',
          ['judge'],
          'a judge',
        )) as AdoptionJudge);
  const identify =
    (file.kind === 'device' || file.kind === 'gateway') &&
    file.identify !== undefined &&
    'module' in file.identify
      ? file.identify.module
      : undefined;
  const identifyModule =
    identify === undefined
      ? undefined
      : ((await build(
          identify,
          'identify module',
          ['identify', 'answer'],
          'an identify and an answer',
        )) as ConnectionModule);

  return {
    file,
    fields: connection.fields,
    constants: connection.constants,
    transports: connection.transports,
    driverIds: reached.map((driver) => driver.driverId),
    ...(plan === undefined ? {} : { plan }),
    sources,
    ...(children === undefined ? {} : { children }),
    ...(identifyModule === undefined ? {} : { identifyModule }),
    ...(judge === undefined ? {} : { judge }),
  };
}

/**
 * Whether a vendor's files say it runs code of its own (`bundleHasCode`): what installing it has
 * to trust.
 *
 * @param declaration - What the vendor's files say.
 * @returns True when anything in it is code: a code driver, a connection's module, an account
 * module, a card.
 */
export function vendorHasCode(declaration: VendorDeclaration): boolean {
  return bundleHasCode({
    driverKinds: declaration.drivers.map((driver) => driver.manifest.kind),
    connectionModules: declaration.connections.reduce(
      (count, connection) => count + connection.modules.size,
      0,
    ),
    hasAccountModule: declaration.account !== undefined,
    cards: declaration.cards.length,
  });
}

/**
 * Whether anything of the vendor's is imported into the hub: every module it ships but its
 * cards, which only the browser loads.
 *
 * @param declaration - What the vendor's files say.
 * @returns True when there is.
 */
function importsCode(declaration: VendorDeclaration): boolean {
  return (
    declaration.transports.length > 0 ||
    declaration.streams.length > 0 ||
    declaration.account !== undefined ||
    declaration.connections.some((connection) => connection.modules.size > 0) ||
    declaration.drivers.some((driver) => driver.entry !== undefined)
  );
}

/**
 * Imports a vendor's code and hands it the SDK: its own transports, stream sources and account
 * first - a driver is only as loadable as the transport it opens - then each driver, then the
 * modules of each connection.
 *
 * @param declaration - What the vendor's files say.
 * @param options - The SDK, how to verify and import, where it came from.
 * @returns The vendor, when at least one driver loaded, and every failure below it.
 * @throws {Error} When the vendor's own code may not be loaded or does not build.
 */
export async function instantiateVendor(
  declaration: VendorDeclaration,
  options: InstantiateVendorOptions,
): Promise<{ readonly vendor: LoadedVendor | null; readonly failures: BundleFailure[] }> {
  const { manifest, directory } = declaration;
  const { sdk } = options;
  const importModule = options.importModule ?? importFile;
  const failures: BundleFailure[] = [...declaration.failures];

  if (importsCode(declaration)) {
    // One tier for every module the vendor ships: a stream source, an account module or a
    // listener is as much its code as a transport is, so each is asked about before any import.
    await options.verifyVendor?.(manifest, directory);
  }

  const ownTransports = await instantiateNamed(
    manifest,
    declaration.transports,
    'transport',
    (factory) => (factory as TransportFactory)(sdk),
    importModule,
  );
  const streams = await instantiateNamed(
    manifest,
    declaration.streams,
    'stream',
    (factory) => (factory as StreamFactory)(sdk),
    importModule,
  );
  let account: LoadedAccount | undefined;

  if (declaration.account !== undefined) {
    const factory = await defaultOf(importModule, declaration.account.module);

    if (typeof factory !== 'function') {
      throw new Error(`${manifest.id}'s account module does not default-export a factory`);
    }

    const module = (factory as AccountFactory)(sdk);

    if (typeof module.signIn !== 'function' || typeof module.answer !== 'function') {
      throw new Error(`${manifest.id}'s account module has no signIn and answer`);
    }

    account = { declaration: declaration.account.declaration, module };
  }

  const built = await Promise.all(
    declaration.drivers.map(async (driver): Promise<LoadedBundle | BundleFailure> => {
      try {
        return await instantiateDriver(driver, sdk, options);
      } catch (error: unknown) {
        return {
          directory: driver.directory,
          message: errorMessage(error),
          vendorId: declaration.vendorId,
        };
      }
    }),
  );
  const drivers = built.filter((result): result is LoadedBundle => 'integration' in result);

  failures.push(...built.filter((result): result is BundleFailure => 'message' in result));

  if (drivers.length === 0) {
    // The drivers' failures already say what went wrong. A vendor with nothing to add a device
    // with would only be a card that sends the owner to a page that cannot do anything.
    await options.release();

    return { vendor: null, failures };
  }

  const connected = await Promise.all(
    declaration.connections.map(async (connection): Promise<LoadedConnection | BundleFailure> => {
      try {
        return await instantiateConnection(manifest.id, connection, drivers, sdk, importModule);
      } catch (error: unknown) {
        return {
          directory: connection.directory,
          message: errorMessage(error),
          vendorId: declaration.vendorId,
        };
      }
    }),
  );
  const connections = connected.filter(
    (result): result is LoadedConnection => 'driverIds' in result,
  );

  failures.push(...connected.filter((result): result is BundleFailure => 'message' in result));

  const transports = drivers.map((driver) => driver.manifest.transport);

  return {
    vendor: {
      manifest,
      origin: options.origin ?? 'installed',
      ...(options.install === undefined ? {} : { install: options.install }),
      settings: declaration.settings,
      ...(declaration.logo === undefined ? {} : { logo: declaration.logo }),
      transports: [...new Set(transports)],
      wires: wiresOf(manifest.id, declaration.transports, transports),
      roles: vendorRolesOf(drivers),
      ownTransports,
      streams,
      connections,
      // The connections that loaded, not the ones declared: a broken one reaches nothing.
      drivers: drivers.map((driver) => ({
        ...driver,
        connectionIds: connections
          .filter((connection) => connection.driverIds.includes(driver.driverId))
          .map((connection) => connection.file.id),
      })),
      ...(account === undefined ? {} : { account }),
      cards: declaration.cards,
      hasCode: vendorHasCode(declaration),
      directory,
      release: options.release,
    },
    failures,
  };
}

/** Where one vendor of a directory is read from, and how the platform installed it. */
export type VendorFolder = {
  /** The folder's name: what the vendor must call itself. */
  readonly vendorId: string;

  /** The folder its files are in: the folder itself, or the build its marker names. */
  readonly directory: string;

  /** Its marker, for a vendor the platform installed. */
  readonly install?: InstallMarker;
};

/**
 * Finds where one vendor of a directory is: its own folder when the manifest is there - a bundle
 * under development, or one put there by hand - or the build its install marker names.
 *
 * @param root - The directory of vendors.
 * @param vendorId - The vendor's folder.
 * @returns Where it is, or null when the folder is not a vendor.
 * @throws {Error} When its marker is malformed, or names a build that is not there.
 */
export async function findVendorFolder(
  root: string,
  vendorId: string,
): Promise<VendorFolder | null> {
  const folder = path.join(root, vendorId);

  if (await isFile(path.join(folder, MANIFEST_FILE))) {
    return { vendorId, directory: folder };
  }

  const markerFile = path.join(folder, INSTALL_MARKER_FILE);

  if (!(await isFile(markerFile))) {
    return null;
  }

  const install = await readBundleFile(installMarkerSchema, folder, INSTALL_MARKER_FILE);
  const directory = path.join(folder, install.build);

  if (!(await isFile(path.join(directory, MANIFEST_FILE)))) {
    throw new Error(
      `${vendorId}'s install marker names the build ${install.build}, which is not there`,
    );
  }

  return { vendorId, directory, install };
}

/**
 * Reads, checks and builds the vendor of one folder of a directory.
 *
 * @param root - The directory of vendors.
 * @param vendorId - The vendor's folder.
 * @param options - The runtime, the SDK, how to verify and import.
 * @param install - A build to read rather than the one the marker names: one unpacked and not
 * marked yet, which `hub` loads before the packet-manager says it is the current one.
 * @returns The vendor and its drivers' failures, the vendor's own failure, or null when the folder
 * is not a vendor.
 */
export async function loadVendorFolder(
  root: string,
  vendorId: string,
  options: Omit<LoadBundleDirectoryOptions, 'directory'>,
  install?: InstallMarker,
): Promise<{ readonly vendor: LoadedVendor | null; readonly failures: BundleFailure[] } | null> {
  let folder: VendorFolder | null;

  try {
    folder =
      install === undefined
        ? await findVendorFolder(root, vendorId)
        : { vendorId, directory: path.join(root, vendorId, install.build), install };
  } catch (error: unknown) {
    return {
      vendor: null,
      failures: [{ directory: path.join(root, vendorId), message: errorMessage(error), vendorId }],
    };
  }

  if (folder === null) {
    return null;
  }

  const { directory } = folder;

  try {
    const declaration = await readVendorDirectory(directory, {
      expectedId: vendorId,
      ...(options.runtimeVersion === undefined ? {} : { runtimeVersion: options.runtimeVersion }),
      ...(options.resolveModule === undefined ? {} : { resolveModule: options.resolveModule }),
    });
    const { sdk, release } = options.createSdk(declaration.manifest);

    try {
      return await instantiateVendor(declaration, {
        ...options,
        sdk,
        release,
        ...(folder.install === undefined ? {} : { install: folder.install }),
      });
    } catch (error: unknown) {
      await release();

      throw error;
    }
  } catch (error: unknown) {
    return { vendor: null, failures: [{ directory, message: errorMessage(error), vendorId }] };
  }
}

/**
 * Reads every vendor of a directory.
 *
 * @param options - Where to look, the runtime to check against, the SDK, how to verify.
 * @returns The vendors and drivers that loaded, and what did not with the reason.
 */
export async function loadBundleDirectory(
  options: LoadBundleDirectoryOptions,
): Promise<LoadBundlesResult> {
  const results = await Promise.all(
    (await subdirectories(options.directory)).map(async (name) =>
      loadVendorFolder(options.directory, name, options),
    ),
  );
  const found = results.filter((result) => result !== null);
  const vendors = found
    .map((result) => result.vendor)
    .filter((vendor): vendor is LoadedVendor => vendor !== null);

  return {
    vendors,
    loaded: vendors.flatMap((vendor) => vendor.drivers),
    failures: found.flatMap((result) => result.failures),
  };
}

/**
 * Puts together what several places held, the later winning.
 *
 * An installed vendor replaces a development one with the same id, whole - drivers, transports
 * and all - because it is what somebody put in the data directory on purpose, and mixing the
 * drivers of two copies of one vendor would run a driver against a transport it was not written
 * for. The replacement is logged naming both directories, so that an edit in the repository that
 * seems to have no effect explains itself. An installed copy that failed to load replaces
 * nothing: its failure is reported, and the development one keeps working.
 *
 * @param development - What the development directory held.
 * @param installed - What the data directory held.
 * @param logger - Where a replacement is reported.
 * @returns One result, as if read from one directory.
 */
export function mergeBundleResults(
  development: LoadBundlesResult,
  installed: LoadBundlesResult,
  logger: Pick<BundleLogger, 'warn'>,
): LoadBundlesResult {
  const byId = new Map<string, LoadedVendor>();

  for (const vendor of development.vendors) {
    byId.set(vendor.manifest.id, vendor);
  }

  for (const vendor of installed.vendors) {
    const replaced = byId.get(vendor.manifest.id);

    if (replaced !== undefined) {
      logger.warn(
        {
          vendor: vendor.manifest.id,
          installed: vendor.directory,
          development: replaced.directory,
        },
        replaced.origin === vendor.origin
          ? 'A later directory of bundles replaces a vendor of an earlier one'
          : 'An installed integration replaces the one under development',
      );

      // Whatever the replaced copy's code opened while it loaded is let go of: it will never run.
      replaced.release().catch((error: unknown) => {
        logger.warn(
          { err: error, vendor: vendor.manifest.id },
          'Could not release a replaced vendor',
        );
      });
    }

    byId.set(vendor.manifest.id, vendor);
  }

  const vendors = [...byId.values()];

  return {
    vendors,
    loaded: vendors.flatMap((vendor) => vendor.drivers),
    failures: [...development.failures, ...installed.failures],
  };
}
