/**
 * Discovery: the devices that announce themselves, proposed for an owner to adopt.
 *
 * Every vendor with a `discovery.json` is heard the same way, in the six steps the runtime's
 * `discovery.ts` describes: listen, match, probe, identify, associate, propose. The listening is
 * the platform's mDNS browser for the services the vendors declared, and each vendor's own module
 * for a protocol the platform does not speak; everything after that is the same for every vendor.
 *
 * **Discovery proposes; it never adds.** A candidate is held in memory, with nothing written: the
 * owner adopts it through the API, which adds the device the way it adds one typed in by hand, and
 * the hub then identifies it the way it identifies any device. One instance is still one device.
 *
 * **Nothing is swept.** The hub listens, asks mDNS the question mDNS exists to answer, and probes
 * only an address a device announced - and a given address at most once in a while, however often
 * it announces itself, with a few probes in flight at a time. A device already added is not
 * proposed again: known by its id, or by its address when it has no id or the instance there has
 * not been identified yet - another device at an identified address still is. One not heard from
 * for a while is forgotten.
 */
import { createHash, randomUUID } from 'node:crypto';

import { delay } from '@nebulahome/bus';
import {
  BLUETOOTH_VENDOR,
  DISCOVERY_NEW_FOR_MS,
  MATTER_VENDOR,
  MODBUS_VENDOR,
  MQTT_VENDOR,
  normalizeMac,
  type DiscoveredDevice,
  type DiscoverReply,
  type DiscoverySource,
  type JsonObject,
  type PassedOverDevice,
  type TwinFact,
  type VendorListener,
} from '@nebulahome/contracts';
import { sealSecrets } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';
import {
  adoptionVerdictSchema,
  associateBroker,
  associateModel,
  identifySighting,
  matchesAnnouncement,
  matchesBroker,
  nameOf,
  vendorAdoption,
  type AdoptionJudge,
  type Association,
  type GatewayHandle,
  claimIdentityOf,
  type Claim,
  type BrokerSource,
  type Discovered,
  type DiscoveryIdentity,
  type DiscoveryPlan,
  type DiscoveryProbe,
  type Integration,
  type AccountHandle,
  type LoadedVendor,
  type ListenerStatus,
  type MdnsAnnouncement,
  type PassedOverSighting,
  type Registry,
  type Sighting,
  type SightingIdentity,
  type Transport,
} from '@nebulahome/package-runtime';

import type { BluetoothSighting } from '../bluetooth/broker.js';
import { isPrivateIpv4, type MdnsSource } from '../discovery/mdns-source.js';
import { addressOf as reachedAt, NOTHING_TAKEN, type TakenDevices } from '../domain/taken.js';
import type { InfraredSighting } from '../infrared/broker.js';
import type { MatterSighting } from '../matter/broker.js';
import type { ModbusSighting } from '../modbus/broker.js';
import type { MqttSighting } from '../mqtt/broker.js';
import type { DismissalStore } from '../persistence/dismissed.js';

import type { LoadedListenSource } from './bundles.js';

/** How one connection's devices are found: its plan, where it listens, and its judge. */
export type ConnectionDiscovery = {
  readonly plan: DiscoveryPlan;
  readonly sources: readonly LoadedListenSource[];

  /** Its judge of who adds each device, when `adopt` names a module. */
  readonly judge?: AdoptionJudge;
};

/** How the devices a plan hears came: listened for, listed by an account, reported by a gateway. */
export type HeardOrigin = Extract<DiscoveredDevice['origin'], 'listen' | 'account' | 'gateway'>;

/**
 * One plan of a vendor's connection that can be discovered: the vendor's id - what everything heard
 * is keyed by - the connection's, and its loaded discovery.
 */
export type DiscoveryVendor = {
  readonly id: string;
  readonly connectionId: string;
  readonly discovery: ConnectionDiscovery;

  /** How its candidates came; `listen` when not said. */
  readonly origin?: HeardOrigin;

  /** What makes two of the vendor's devices one (its manifest's `twins`); none when not said. */
  readonly twins?: readonly TwinFact[];
};

/**
 * Every plan of a vendor that finds or recognises devices, as discovery registers it: one per
 * connection - a cloud's devices listed by its account - and one more for a gateway's children; a
 * service connection has none.
 *
 * @param vendor - The vendor, loaded.
 * @returns Its entries.
 */
export function discoveryVendorsOf(vendor: LoadedVendor): DiscoveryVendor[] {
  const twins = vendor.manifest.twins ?? [];

  return vendor.connections.flatMap((connection): DiscoveryVendor[] => {
    const base = { id: vendor.manifest.id, connectionId: connection.file.id, twins };
    const { plan, children } = connection;

    return [
      ...(plan === undefined
        ? []
        : [
            {
              ...base,
              origin: connection.file.kind === 'cloud' ? ('account' as const) : ('listen' as const),
              discovery: {
                plan,
                sources: connection.sources,
                ...(connection.judge === undefined ? {} : { judge: connection.judge }),
              },
            },
          ]),
      ...(children === undefined
        ? []
        : [{ ...base, origin: 'gateway' as const, discovery: { ...children } }]),
    ];
  });
}

/**
 * A device recognised through a connection in the wizard, as {@link DiscoveryService.addTyped}
 * keeps it: who it said it is, the driver and model that names, and how it is reached.
 */
export type TypedCandidate = {
  readonly vendorId: string;
  readonly connectionId: string;
  readonly identity: SightingIdentity;
  readonly association: Association;

  /** How to reach it, without a secret: what the candidate lists. */
  readonly transportConfig: JsonObject;

  /** Everything it is added with - what was typed, constants, the module's own - secrets sealed. */
  readonly adoptConfig: JsonObject;

  /** What it was recognised from; absent when nothing answered for it. */
  readonly claimedFrom?: ClaimedFrom;
};

/**
 * What a device was recognised from: the probe's answer at an address, or what a module said. A
 * declarative driver's device is claimed with it (plan §5.14).
 */
export type ClaimedFrom = {
  /** How the transport addresses it, when the answer said; else its address, or its id. */
  readonly deviceKey?: string;
  readonly descriptor: unknown;
};

/** A sighting, and who its source reads it as, when the source says. */
type HeardSighting = Sighting & { readonly identity?: DiscoveryIdentity };

/** What a candidate keeps to claim its device with, once added. */
type KeptClaim = Omit<Claim, 'externalId'>;

/**
 * How the transport addresses a device recognised without a probe: a child of a gateway or of an
 * account by its id, anything else by the host it was heard at, or by its id when it has none.
 *
 * @param origin - Who heard it.
 * @param config - How it is reached.
 * @param externalId - Its id.
 * @returns The device key.
 */
function deviceKeyOf(origin: string, config: JsonObject, externalId: string): string {
  const host = config['host'];

  return origin === 'gateway' || origin === 'account' || typeof host !== 'string'
    ? externalId
    : host;
}

/** What discovery needs. */
export type DiscoveryServiceOptions = {
  readonly vendors: readonly DiscoveryVendor[];
  readonly mdns: MdnsSource;
  readonly transports: Registry<Transport>;
  readonly integrations: Registry<Integration>;
  readonly logger: PlatformLogger;

  /**
   * Reads what the owner saved for a vendor, which a probe is asked with beneath the address.
   *
   * @param vendorId - The vendor.
   * @returns Its saved settings, secrets opened; empty when there are none.
   */
  readonly vendorSettings: (vendorId: string) => Promise<JsonObject>;

  /**
   * Reads the accounts of a vendor signed in to, which its listener asks for its devices.
   *
   * @param vendorId - The vendor.
   * @returns The accounts; none when the vendor has none, or none is signed in.
   */
  readonly vendorAccounts?: (vendorId: string) => Promise<readonly AccountHandle[]>;

  /**
   * Reads a vendor's gateways in the house added through one connection, for its children's
   * listener.
   *
   * @param vendorId - The vendor.
   * @param connectionId - The gateway connection.
   * @returns The gateways, secrets opened; none when there is none.
   */
  readonly vendorGateways?: (
    vendorId: string,
    connectionId: string,
  ) => Promise<readonly GatewayHandle[]>;

  /** Seals what a sighting says must stay secret; without it a sighting's secrets are dropped. */
  readonly secretsKey?: Buffer;

  /**
   * Reads what is already added.
   *
   * @returns The external ids and addresses of every instance.
   */
  readonly taken: () => Promise<TakenDevices>;

  /** Where the candidates set aside are kept; in memory only when absent. */
  readonly dismissals?: DismissalStore;

  /**
   * Announces that the proposed devices changed.
   *
   * @param count - How many there now are.
   */
  readonly publishChanged: (count: number) => void;

  /** How often mDNS is asked again. */
  readonly queryIntervalMs: number;

  /** How long a device stays proposed without being heard again. */
  readonly ttlMs: number;

  /** How long an address's answer to a probe is trusted before it is asked again. */
  readonly probeIntervalMs: number;

  /** How long one probe may take. */
  readonly probeTimeoutMs?: number;

  /**
   * How long an address that did not answer waits before each timed retry; the ladder in
   * {@link PROBE_RETRY_MS} when not said.
   */
  readonly probeRetryMs?: number;

  /** How many probes may be in flight at once. */
  readonly probeConcurrency?: number;

  /** How long a vendor's judge may take over one sighting; {@link JUDGE_TIMEOUT_MS} when not said. */
  readonly judgeTimeoutMs?: number;

  /**
   * How long a sighting the judge could not decide waits before it is judged again; the ladder in
   * {@link JUDGE_RETRY_MS} when not said.
   */
  readonly judgeRetryMs?: number;

  /** How long a vendor's module is left before it is listened with again, after it stopped. */
  readonly moduleRestartMs?: number;

  /** The clock, in milliseconds; the wall clock when not said. */
  readonly now?: () => number;

  /**
   * The house's Matter fabric, for a hub that holds one: every device of every node not removed
   * from the house, told again whenever the nodes change, and the platform's own vendor, which
   * takes a device no other vendor's rules - or more than one's - take.
   */
  readonly matter?: BrokerFeed<MatterSighting>;

  /**
   * The house's MQTT broker: every device it hears not removed from the house - announced, mapped
   * by the owner, or its own - told again once a burst of them has settled, and the platform's own
   * vendor, which takes a device no other vendor's rules - or more than one's - take.
   */
  readonly mqtt?: BrokerFeed<MqttSighting>;

  /**
   * The house's Modbus broker: every device the owner added - a template at an address - told
   * again whenever one changes. Each says the driver it is read as - the platform's own, or the
   * integration whose template it is - so no vendor's rules are asked.
   */
  readonly modbus?: BrokerFeed<ModbusSighting>;

  /**
   * The house's Bluetooth broker: every address the owner is adding, told again whenever one
   * comes or goes. Each says the driver that recognised it, so no vendor's rules are asked again.
   */
  readonly bluetooth?: BrokerFeed<BluetoothSighting>;

  /**
   * The house's Infrared broker: every remote the owner made, told again whenever one changes.
   * Each names its driver, `infrared/remote`; no vendor has rules for it.
   */
  readonly infrared?: BrokerFeed<InfraredSighting>;
};

/** One of the platform's brokers, as discovery hears it. */
export type BrokerFeed<TSighting> = {
  readonly devices: () => readonly TSighting[];
  readonly onChange: (listener: () => void) => () => void;
  readonly vendor: DiscoveryVendor;
};

/** A device one of the platform's brokers holds, as discovery proposes it. */
type BrokerDevice = {
  readonly deviceKey: string;

  /** Who it says it is, which the vendors' rules read. */
  readonly identity: unknown;
  readonly name: string;
  readonly modelCode: string | null;
  readonly swVersion: string | null;
  readonly macs: readonly string[];

  /** The driver it is read as, when the broker says it rather than the vendors' rules. */
  readonly kind?: string;
};

/** A broker whose devices vendors' rules may take: Bluetooth's are the ones being added. */
type RuledSource = BrokerSource | 'bluetooth';

/** A broker whose devices discovery adds as it hears them: Infrared's remotes take no rules. */
type FeedSource = RuledSource | 'infrared';

/** The platform's brokers, in the order they are heard. */
const BROKER_SOURCES = [
  'matter',
  'mqtt',
  'modbus',
  'bluetooth',
  'infrared',
] as const satisfies readonly FeedSource[];

/** How each broker's devices are named where the owner sees them. */
const BROKER_LABELS: Readonly<Record<FeedSource, string>> = {
  matter: 'Matter',
  mqtt: 'MQTT',
  modbus: 'Modbus',
  bluetooth: 'Bluetooth',
  infrared: 'Infrared',
};

/** Each broker's own vendor: what takes a device no integration's rules take. */
const BROKER_VENDORS: Readonly<Record<RuledSource, string>> = {
  matter: MATTER_VENDOR,
  mqtt: MQTT_VENDOR,
  modbus: MODBUS_VENDOR,
  bluetooth: BLUETOOTH_VENDOR,
};

/**
 * A proposed device, when it was last heard, as a number to compare, and what its vendor's judge
 * gave it to be added with - kept here, off the device, so it is never listed.
 */
type Candidate = {
  readonly device: DiscoveredDevice;
  readonly heardAtMs: number;
  readonly adoptConfig: JsonObject;

  /** The serial it said, which a twin is told by beside its MAC; never listed. */
  readonly serialNumber: string | null;

  /** What claims its device once added, for a declarative driver; null for a broker's device. */
  readonly claim: KeptClaim | null;
};

/** A device heard that no driver of its vendor takes, and when it was last heard. */
type Unclaimed = {
  readonly vendorId: string;
  readonly device: PassedOverDevice;
  readonly heardAtMs: number;
};

/** What the hub knows of how one vendor's devices are being heard, for the vendor's page. */
export type VendorHearing = {
  /** How the vendor's own listener last said it was getting on; null before it said. */
  readonly listener: VendorListener | null;

  /** The devices heard and not added, latest first, at most {@link MAXIMUM_PASSED_OVER}. */
  readonly passedOver: PassedOverDevice[];
};

/** How many devices heard and not added a vendor's page is told of. */
const MAXIMUM_PASSED_OVER = 100;

/**
 * What a probe of one address last found, and when.
 *
 * `isAnswered` tells an address that said who it is - proposed, or taken by no driver - from one
 * that said nothing. The first is trusted for the probe interval; the second only for a short
 * while, since a device that was busy or rebooting when it was first asked is the usual reason,
 * and it should not wait ten minutes to be asked again.
 */
type Probed = {
  readonly atMs: number;
  readonly candidateId: string | null;
  readonly isAnswered: boolean;

  /** How many probes in a row found nothing; 0 once one answered. */
  readonly misses: number;
};

/** Who adds a sighting, as a vendor's judge said, with what it is added with. */
type Verdict = ReturnType<typeof adoptionVerdictSchema.parse>;

/**
 * A promise that fails when a signal ends, for racing a call that does not honour it.
 *
 * @param signal - The signal.
 * @returns A promise rejected with the signal's reason, never resolved.
 */
function rejectedWhen(signal: AbortSignal): Promise<never> {
  return new Promise((unused, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
      },
      { once: true },
    );
  });
}

/**
 * What a vendor's judge last said of one sighting, and for how long it is trusted: a while when
 * it answered, a short ladder when it could not ({@link JUDGE_RETRY_MS}).
 */
type Judged = {
  readonly atMs: number;
  readonly trustMs: number;
  readonly verdict: Verdict;

  /** How many times in a row it could not decide; 0 once it did. */
  readonly misses: number;
};

/** How long a judge's verdict is trusted before the sighting is judged again. */
const JUDGE_TRUST_MS = 60_000;

/** How long a judge may take over one sighting, when not said. */
const JUDGE_TIMEOUT_MS = 15_000;

/**
 * When a sighting the judge could not decide is judged again, after each miss: what it asks - the
 * vendor's own container - may still be starting. Proposed to the owner meanwhile. After the last,
 * it is left to the next time the device is heard.
 */
const JUDGE_RETRY_MS: readonly number[] = [5000, 15_000, 30_000, 60_000];

/** A dotted-quad IPv4 address, which is what the private-address check applies to. */
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** How many probes may be in flight at once, when not said. */
const DEFAULT_PROBE_CONCURRENCY = 8;

/**
 * How long one probe may take, when not said.
 *
 * A device on the house network answers in tens of milliseconds; four seconds is a device that is
 * not going to, and a slot a real one could have had.
 */
const DEFAULT_PROBE_TIMEOUT_MS = 4000;

/** How long an address that did not answer a probe waits before it is asked again. */
const UNANSWERED_PROBE_RETRY_MS = 30_000;

/**
 * When an address that did not answer a probe is asked again, on a timer, after each miss.
 *
 * The first soon: a device on a weak Wi-Fi link sleeps its radio, and the probe that timed out is
 * what woke it - a Shelly at -80 dBm was measured taking eight seconds to answer the first request
 * and ninety milliseconds the next. Then later, for a device that was rebooting. After the last,
 * it is left to the next time it announces itself rather than asked forever.
 */
const PROBE_RETRY_MS: readonly number[] = [5000, 30_000, 60_000];

/**
 * When mDNS is asked again after the first question on start, in milliseconds from it.
 *
 * One question over multicast can be lost - a device busy, a Wi-Fi access point dropping one
 * frame, a device that answers only its second querier - and would then wait a whole query
 * interval. RFC 6762 asks a querier to repeat itself at growing intervals: this ladder covers the
 * first minute, after which the configured interval takes over.
 */
const START_ASK_MS: readonly number[] = [1000, 3000, 8000, 15_000, 30_000, 60_000];

/**
 * When mDNS is asked again after the first question of a search the owner asked for.
 *
 * Every second or two, for thirty seconds. Shelly advises listening 15 to 30 seconds for every
 * device to answer, and a device whose radio sleeps between beacons hears multicast late: five
 * Shelly dimmers at -76 to -80 dBm stayed silent to every question for up to twenty seconds and
 * then answered every one, all together. A person watching a spinner will not wait much longer.
 */
const SCAN_ASK_MS: readonly number[] = [
  1000, 2000, 3000, 4500, 6000, 8000, 10_000, 12_500, 15_000, 17_500, 20_000, 22_500, 25_000,
  27_500, 30_000,
];

/**
 * When mDNS is asked again after a device was removed: a few times over ten seconds, enough for
 * a device whose radio sleeps to hear one of them, and not a search's thirty seconds.
 */
const RELEASE_ASK_MS: readonly number[] = [1000, 3000, 6000, 10_000];

/**
 * How long a search the owner asked for lasts, in milliseconds: the last question, and time for
 * its answers to be probed.
 */
export const SCAN_DURATION_MS = 33_000;

/** How long a vendor's saved settings are reused between probes before being read again. */
const SETTINGS_TTL_MS = 10_000;

/** How long a vendor's module is left before it is listened with again, when not said. */
const DEFAULT_MODULE_RESTART_MS = 30_000;

/** How long stopping waits for a vendor's module to honour the abort before leaving it behind. */
const MODULE_STOP_MS = 5000;

/** How often the proposals are swept for devices gone quiet, at most. */
const MAXIMUM_SWEEP_MS = 30_000;

/**
 * The address a device is reached at, as the card shows it.
 *
 * @param config - How to reach it, in its transport's terms.
 * @returns The host, or the configuration as text when it has none.
 */
function addressOf(config: JsonObject): string {
  return reachedAt(config) ?? JSON.stringify(config);
}

/**
 * Whether a signal has fired, read through a call so that a loop guarded by it is read again.
 *
 * @param signal - The signal.
 * @returns True once it has been aborted.
 */
function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

/**
 * What a list of devices passed over says, without when each was first heard.
 *
 * @param list - The devices.
 * @returns Text that differs exactly when the list does.
 */
function signatureOf(list: readonly PassedOverDevice[]): string {
  return JSON.stringify(list.map(({ id, name, model, reason }) => [id, name, model, reason]));
}

/**
 * Whether two devices said the same MAC or serial.
 *
 * @param one - What one said; null when it said nothing.
 * @param other - What the other said.
 * @returns True when both said it, alike but for case.
 */
function isSameFact(one: string | null, other: string | null): boolean {
  return one !== null && other !== null && one.toLowerCase() === other.toLowerCase();
}

/** The candidate fields its dismissal is kept by. */
type Dismissable = Pick<DiscoveredDevice, 'vendorId' | 'externalId' | 'address'>;

/**
 * What a candidate is set aside by within its vendor: its `externalId`, or `@` and its address
 * when it has none. The same device heard again, or after a restart, has the same.
 *
 * @param device - The candidate.
 * @returns The key `registry.discovery_dismissed` keeps.
 */
function identityOf(device: Dismissable): string {
  return device.externalId ?? `@${device.address}`;
}

/**
 * What a candidate is set aside by, with its vendor: `vendor\nexternalId` or `vendor\n@address`,
 * the form `TakenDevices.externalIds` has.
 *
 * @param device - The candidate.
 * @returns The key.
 */
function dismissalKeyOf(device: Dismissable): string {
  return `${device.vendorId}\n${identityOf(device)}`;
}

/** Proposes the devices that announce themselves. */
export class DiscoveryService {
  readonly #options: DiscoveryServiceOptions;
  readonly #candidates = new Map<string, Candidate>();

  /**
   * The candidates the owner set aside, by vendor and identity ({@link dismissalKeyOf}), with
   * when. Kept while the candidate is quiet, so heard again it is still aside.
   */
  #dismissed = new Map<string, Date>();

  /** The MAC addresses of the fabric's devices, by each vendor whose rules take them. */
  #matterMacs = new Map<string, Set<string>>();
  readonly #probed = new Map<string, Probed>();
  readonly #inFlight = new Set<string>();

  /** What each vendor's judge last said, by `vendor\nconfig`; and the questions it is on now. */
  readonly #judged = new Map<string, Judged>();
  readonly #judging = new Set<string>();

  /** The last reason each vendor's judge could not decide, so the log says it once. */
  readonly #judgeFailures = new Map<string, string>();
  readonly #queue: (() => Promise<void>)[] = [];
  readonly #timers: NodeJS.Timeout[] = [];
  readonly #modules: {
    readonly vendorId: string;
    readonly file: string;
    readonly done: Promise<void>;
  }[] = [];
  readonly #repeats = new Set<NodeJS.Timeout>();
  readonly #unclaimed = new Set<string>();
  readonly #noDriver = new Map<string, Unclaimed>();
  readonly #listeners = new Map<string, VendorListener>();
  readonly #passedOver = new Map<string, readonly PassedOverDevice[]>();
  readonly #settings = new Map<
    string,
    { readonly atMs: number; readonly value: Promise<JsonObject> }
  >();
  #abort = new AbortController();
  #active = 0;
  #isListening = false;

  /** Whether the house's network can be heard, as opposed to only a broker. */
  #isLanListening = true;
  #taken: TakenDevices = NOTHING_TAKEN;
  #signature = '[]';
  #stopBrokers: (() => void)[] = [];

  /**
   * Prepares discovery without listening.
   *
   * @param options - Its collaborators and its patience.
   */
  public constructor(options: DiscoveryServiceOptions) {
    this.#options = options;
  }

  /**
   * Starts listening: the mDNS services the vendors declared, and each vendor's own module.
   *
   * @param options - Whether the hub can hear the house's network. Where it cannot - a container
   * on a bridge - only the modules that listen elsewhere (`lan: false`, a broker) run.
   * @param options.lan - True where the house's network can be heard.
   * @returns A promise that settles once it is listening.
   */
  public async start(options: { readonly lan: boolean } = { lan: true }): Promise<void> {
    const { vendors, mdns, queryIntervalMs, ttlMs } = this.#options;

    this.#abort = new AbortController();
    this.#isListening = true;
    this.#isLanListening = options.lan;
    this.#taken = await this.#options.taken();
    await this.#loadDismissed();

    const services = [
      ...new Set(
        vendors.flatMap((vendor) =>
          vendor.discovery.sources.flatMap((source) =>
            source.kind === 'mdns' ? [source.service] : [],
          ),
        ),
      ),
    ];

    if (services.length > 0 && options.lan) {
      mdns.start(services, (announcement) => {
        this.#onAnnouncement(announcement);
      });
      this.#ask(START_ASK_MS);

      const querying = setInterval(() => {
        mdns.query();
      }, queryIntervalMs);

      querying.unref();
      this.#timers.push(querying);
    }

    for (const vendor of vendors) {
      for (const source of vendor.discovery.sources) {
        if (source.kind === 'module' && this.#hears(source)) {
          this.#modules.push({
            vendorId: vendor.id,
            file: source.file,
            done: this.#listenWith(vendor, source),
          });
        }
      }
    }

    for (const source of BROKER_SOURCES) {
      const feed = this.#options[source];

      if (feed !== undefined) {
        this.#stopBrokers.push(
          feed.onChange(() => {
            this.#hearBroker(source);
          }),
        );
        this.#hearBroker(source);
      }
    }

    const sweeping = setInterval(
      () => {
        this.#sweep();
      },
      Math.max(10, Math.min(ttlMs / 2, MAXIMUM_SWEEP_MS)),
    );

    sweeping.unref();
    this.#timers.push(sweeping);
  }

  /**
   * Stops listening, and ends every probe and module.
   *
   * @returns A promise that settles once nothing is left running.
   */
  public async stop(): Promise<void> {
    this.#abort.abort();
    this.#isListening = false;
    for (const stop of this.#stopBrokers) {
      stop();
    }

    this.#stopBrokers = [];

    for (const timer of this.#timers) {
      clearInterval(timer);
    }

    for (const repeat of this.#repeats) {
      clearTimeout(repeat);
    }

    this.#timers.length = 0;
    this.#repeats.clear();
    this.#queue.length = 0;
    await this.#options.mdns.stop();
    // Bounded: a vendor's module that ignores the abort would otherwise hold up every later swap.
    await Promise.all(
      this.#modules.map(async ({ vendorId, file, done }) => {
        let timer: NodeJS.Timeout | undefined;
        const isLate = await Promise.race([
          done.then(() => false),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => {
              resolve(true);
            }, MODULE_STOP_MS);
          }),
        ]);

        clearTimeout(timer);

        if (isLate) {
          this.#options.logger.warn(
            { vendor: vendorId, module: file },
            'A discovery module did not stop when asked; left behind',
          );
        }
      }),
    );
    this.#modules.length = 0;
  }

  /**
   * Whether a source listens where the hub can hear now.
   *
   * @param source - The source.
   * @returns True for any source on a hub that hears the network, and for a module that listens
   * elsewhere on one that does not.
   */
  #hears(source: LoadedListenSource): boolean {
    return this.#isLanListening || (source.kind === 'module' && !source.lan);
  }

  /**
   * The devices proposed now, oldest first.
   *
   * @returns Every device heard, not yet added and not gone quiet.
   */
  public list(): DiscoveredDevice[] {
    const nowMs = this.#now();

    return this.#visible().map(({ device }) => ({
      ...device,
      notes: [
        ...(nowMs - device.firstSeenAt.getTime() < DISCOVERY_NEW_FOR_MS ? (['new'] as const) : []),
        ...(device.mac !== null && this.#matterMacs.get(device.vendorId)?.has(device.mac) === true
          ? (['also-on-matter'] as const)
          : []),
        ...device.notes,
      ],
      isDismissed: this.#dismissed.has(dismissalKeyOf(device)),
      dismissedAt: this.#dismissed.get(dismissalKeyOf(device)) ?? null,
    }));
  }

  /**
   * Sets heard devices aside, or brings them back. A device set aside stays aside, across
   * silences and restarts, until the owner brings it back or adds it and removes it again.
   *
   * @param ids - The devices, as listed.
   * @param isDismissed - Whether to set them aside.
   * @returns How many of them the hub still had.
   */
  public async dismiss(ids: readonly string[], isDismissed: boolean): Promise<number> {
    const known = ids.flatMap((id) => {
      const candidate = this.#candidates.get(id);

      return candidate === undefined ? [] : [candidate.device];
    });

    // Saved first: a dismissal the database did not keep would come back at the next restart.
    await this.#options.dismissals?.set(
      known.map((device) => ({ vendorId: device.vendorId, key: identityOf(device) })),
      isDismissed,
    );

    for (const device of known) {
      if (isDismissed) {
        this.#dismissed.set(dismissalKeyOf(device), new Date(this.#now()));
      } else {
        this.#dismissed.delete(dismissalKeyOf(device));
      }
    }

    this.#signature = '';
    this.#publishIfChanged();

    return known.length;
  }

  /** Reads the candidates set aside from where they are kept, when they are kept somewhere. */
  async #loadDismissed(): Promise<void> {
    const store = this.#options.dismissals;

    if (store === undefined) {
      return;
    }

    try {
      this.#dismissed = new Map(
        (await store.list()).map((row) => [`${row.vendorId}\n${row.key}`, row.dismissedAt]),
      );
    } catch (error: unknown) {
      this.#options.logger.warn({ err: error }, 'Could not read the found devices set aside');
    }
  }

  /**
   * How one vendor's devices are being heard: what its own listener last said, and the devices
   * heard and not added - those its listener passed over and those no driver of it takes.
   *
   * @param vendorId - The vendor.
   * @returns What its page says when its devices do not come.
   */
  public hearingOf(vendorId: string): VendorHearing {
    const noDriver = [...this.#noDriver.values()]
      .filter((each) => each.vendorId === vendorId)
      .map((each) => each.device);
    const byListener = this.#passedOver.get(vendorId) ?? [];
    const seen = new Set(byListener.map((device) => device.id));

    return {
      listener: this.#listeners.get(vendorId) ?? null,
      passedOver: [...byListener, ...noDriver.filter((device) => !seen.has(device.id))]
        .sort((a, b) => b.heardAt.getTime() - a.heardAt.getTime())
        .slice(0, MAXIMUM_PASSED_OVER),
    };
  }

  /**
   * Looks for one vendor's devices now, rather than at the next scheduled question.
   *
   * What a vendor page's "Discover devices" asks. Forgets what the vendor's addresses answered to
   * their last probes, so every device heard is asked again, then asks mDNS - repeating itself
   * for {@link SCAN_DURATION_MS} - and asks the vendor's module, when it can ask. What answers
   * arrives the ordinary way, over those seconds.
   *
   * @param vendorId - The vendor.
   * @returns The vendor, when it is being looked for, and for how long: nothing and 0 when it
   * cannot be found on the network, or discovery is not listening.
   */
  public rescan(vendorId: string): DiscoverReply {
    if (!this.#isListening) {
      return { vendors: [], lookingForMs: 0 };
    }

    const vendors = this.#options.vendors.filter(
      (vendor) =>
        vendor.id === vendorId && vendor.discovery.sources.some((source) => this.#hears(source)),
    );

    if (vendors.length === 0) {
      return { vendors: [], lookingForMs: 0 };
    }

    for (const key of [...this.#probed.keys()]) {
      if (vendors.some((vendor) => key.startsWith(`${vendor.id}\n`))) {
        this.#probed.delete(key);
      }
    }

    const services = [
      ...new Set(
        vendors.flatMap((vendor) =>
          vendor.discovery.sources.flatMap((source) =>
            source.kind === 'mdns' ? [source.service] : [],
          ),
        ),
      ),
    ];

    if (services.length > 0 && this.#isLanListening) {
      this.#ask(SCAN_ASK_MS, services);
    }

    for (const vendor of vendors) {
      for (const source of vendor.discovery.sources) {
        if (source.kind === 'module' && this.#hears(source)) {
          try {
            source.source.scan?.();
          } catch (error: unknown) {
            this.#options.logger.warn(
              { err: error, vendor: vendor.id, module: source.file },
              'A discovery module could not scan',
            );
          }
        }
      }
    }

    this.#options.logger.info({ vendor: vendorId }, 'Looking for devices');

    return {
      vendors: [...new Set(vendors.map((vendor) => vendor.id))],
      lookingForMs: SCAN_DURATION_MS,
    };
  }

  /**
   * Forgets the children heard of a device the owner is removing: added by themselves, they would
   * be back before the device is gone. Heard again, if the device stays, they are proposed again.
   *
   * @param vendorId - The vendor.
   * @param externalId - The device.
   */
  public forgetChildrenOf(vendorId: string, externalId: string): void {
    for (const [id, { device, claim }] of this.#candidates) {
      if (
        device.origin === 'gateway' &&
        device.vendorId === vendorId &&
        claim?.identity?.parent === externalId
      ) {
        this.#candidates.delete(id);
      }
    }
  }

  /**
   * Reads again what is already added, after an instance was added, removed or identified.
   *
   * @returns A promise that settles once the proposals reflect it.
   */
  public async refresh(): Promise<void> {
    this.#taken = await this.#options.taken();
    this.#publishIfChanged();
  }

  /**
   * Reads again what is added after a device was removed, and looks for it again at once.
   *
   * A removed device is on the network as it was, and an owner who removed it by mistake - or to
   * add it again under another driver - expects to find it straight away, not after the next
   * scheduled question minutes away. So what the vendor's addresses answered is forgotten, and
   * the vendor is asked for the way a search the owner asked for would, only more briefly.
   *
   * @param vendorId - The vendor the device was of; every vendor when it is not known.
   * @returns A promise that settles once the proposals reflect the removal.
   */
  public async release(vendorId?: string): Promise<void> {
    const before = this.#taken.externalIds;

    this.#taken = await this.#options.taken();
    await this.#forgetDismissalsOfRemoved(before);

    for (const key of [...this.#probed.keys()]) {
      if (vendorId === undefined || key.startsWith(`${vendorId}\n`)) {
        this.#probed.delete(key);
      }
    }

    this.#publishIfChanged();

    if (!this.#isListening) {
      return;
    }

    const vendors = this.#options.vendors.filter(
      (vendor) =>
        (vendorId === undefined || vendor.id === vendorId) && vendor.discovery.sources.length > 0,
    );
    const services = [
      ...new Set(
        vendors.flatMap((vendor) =>
          vendor.discovery.sources.flatMap((source) =>
            source.kind === 'mdns' ? [source.service] : [],
          ),
        ),
      ),
    ];

    if (services.length > 0) {
      this.#ask(RELEASE_ASK_MS, services);
    }

    for (const vendor of vendors) {
      for (const source of vendor.discovery.sources) {
        if (source.kind === 'module') {
          try {
            source.source.scan?.();
          } catch (error: unknown) {
            this.#options.logger.debug(
              { err: error, vendor: vendor.id, module: source.file },
              'A discovery module could not scan',
            );
          }
        }
      }
    }
  }

  /**
   * Asks an address what a connection's identify rules say to ask it: the owner typed it in the
   * wizard. Asked as discovery asks an address it heard, the vendor's settings beneath.
   *
   * @param vendorId - The vendor.
   * @param probe - What to ask, through which transport.
   * @param config - How to reach it: the connection's constants and what the owner typed.
   * @param signal - Ends the question: the owner gave up, or the step took too long.
   * @returns The first answer, or undefined when nothing answered.
   */
  public async probeAt(
    vendorId: string,
    probe: DiscoveryProbe,
    config: JsonObject,
    signal: AbortSignal,
  ): Promise<Discovered | undefined> {
    return this.#probe(vendorId, probe, config, signal);
  }

  /**
   * The claim a declarative driver's device was recognised by, while it is still a candidate: it
   * was heard, or recognised in the wizard, moments before it was added.
   *
   * @param vendorId - Its vendor.
   * @param externalId - The id it was added with.
   * @returns The claim, or undefined when no candidate of that id keeps one.
   */
  public claimOf(vendorId: string, externalId: string): Claim | undefined {
    for (const candidate of this.#candidates.values()) {
      if (
        candidate.claim !== null &&
        candidate.device.vendorId === vendorId &&
        candidate.device.externalId === externalId
      ) {
        return { ...candidate.claim, externalId };
      }
    }

    return undefined;
  }

  /**
   * Reads who a probed device is, and which driver takes it, by one connection's rules - the
   * drivers' own claims having the last word, as for a device heard.
   *
   * @param vendorId - The vendor.
   * @param connectionId - The connection whose rules read it.
   * @param discovered - The probe's answer.
   * @returns The identity, and the association or null when no driver takes it; undefined when
   * the connection recognises nothing.
   */
  public recognise(
    vendorId: string,
    connectionId: string,
    discovered: Discovered,
  ): { readonly identity: SightingIdentity; readonly association: Association | null } | undefined {
    const vendor = this.#options.vendors.find(
      (each) =>
        each.id === vendorId && each.connectionId === connectionId && each.origin !== 'gateway',
    );

    return vendor === undefined
      ? undefined
      : this.#associate(vendor, discovered.payload, discovered);
  }

  /**
   * Keeps a device the owner typed the address of and recognised in the wizard, as a candidate
   * of its own: in the same list as the devices heard, for as long, never shown in the Found list
   * (`isListed: false`), and adopted the same way - what it is added with read once, sealed, by
   * `svc.hub.discovered_config`.
   *
   * @param typed - The device, and how it is reached.
   * @returns The candidate, with the device it already is or is a twin of.
   */
  public async addTyped(typed: TypedCandidate): Promise<DiscoveredDevice> {
    const { vendorId, identity, association } = typed;

    // Read now, not at the last change: "already in the house" is what the owner is told. Kept
    // apart from what the list reads, which `release` compares with what it reads next.
    const taken = await this.#options.taken();

    const id = createHash('sha256')
      .update(`typed\n${vendorId}\n${typed.connectionId}\n${identity.externalId ?? randomUUID()}`)
      .digest('hex')
      .slice(0, 16);
    const nowMs = this.#now();
    const candidate: Candidate = {
      device: {
        id,
        vendorId,
        driverId: association.driverId,
        kind: `${vendorId}/${association.driverId}`,
        // Nothing heard it: `origin` says it was typed.
        source: null,
        address: addressOf(typed.transportConfig).slice(0, 256),
        externalId: identity.externalId?.slice(0, 256) ?? null,
        name: identity.name?.slice(0, 256) ?? null,
        model: association.model,
        modelChoices: association.modelChoices.slice(0, 64),
        modelCode: identity.modelCode?.slice(0, 64) ?? null,
        swVersion: identity.swVersion?.slice(0, 64) ?? null,
        transportConfig: typed.transportConfig,
        adoption: 'owner',
        movedFrom: null,
        mac: identity.mac,
        notes: identity.needsPassword ? ['password'] : [],
        isDismissed: false,
        dismissedAt: null,
        origin: 'typed',
        connectionId: typed.connectionId,
        twinOf: null,
        existingDevice: null,
        isListed: false,
        firstSeenAt: new Date(nowMs),
        lastSeenAt: new Date(nowMs),
      },
      heardAtMs: nowMs,
      adoptConfig: typed.adoptConfig,
      serialNumber: identity.serialNumber,
      claim:
        identity.externalId === null
          ? null
          : {
              deviceKey:
                typed.claimedFrom?.deviceKey ??
                deviceKeyOf('typed', typed.transportConfig, identity.externalId),
              descriptor: typed.claimedFrom?.descriptor ?? {},
              identity: claimIdentityOf(identity, association.model),
            },
    };

    this.#candidates.set(id, candidate);

    return this.#placed(candidate, taken).device;
  }

  /**
   * Asks mDNS now, and again along a ladder, unless discovery stops first.
   *
   * @param ladder - When to ask again, in milliseconds from now.
   * @param services - Only these service types; every one browsed for when absent.
   */
  #ask(ladder: readonly number[], services?: readonly string[]): void {
    const { mdns } = this.#options;

    mdns.query(services);

    for (const afterMs of ladder) {
      this.#later(afterMs, () => {
        mdns.query(services);
      });
    }
  }

  /**
   * Runs something once, later, unless discovery stops first.
   *
   * @param afterMs - How long from now.
   * @param run - What to run.
   */
  #later(afterMs: number, run: () => void): void {
    const timer: NodeJS.Timeout = setTimeout(() => {
      this.#repeats.delete(timer);

      if (!this.#abort.signal.aborted) {
        run();
      }
    }, afterMs);

    timer.unref();
    this.#repeats.add(timer);
  }

  /**
   * Hands an mDNS announcement to every vendor listening for its service.
   *
   * @param announcement - What the browser heard.
   */
  #onAnnouncement(announcement: MdnsAnnouncement): void {
    const config: JsonObject = {
      host:
        announcement.port === 80
          ? announcement.address
          : `${announcement.address}:${String(announcement.port)}`,
    };

    for (const vendor of this.#options.vendors) {
      const heard = vendor.discovery.sources.find(
        (source) => source.kind === 'mdns' && source.service === announcement.service,
      );

      if (heard?.kind === 'mdns') {
        this.#onSighting(vendor, 'mdns', {
          config,
          payload: announcement,
          ...(heard.identity === undefined ? {} : { identity: heard.identity }),
        });
      }
    }
  }

  /**
   * Listens with a vendor's own module until discovery stops, listening again if it ends.
   *
   * @param vendor - The vendor.
   * @param source - Its module.
   * @returns A promise that settles once discovery stops.
   */
  async #listenWith(
    vendor: DiscoveryVendor,
    source: Extract<LoadedListenSource, { kind: 'module' }>,
  ): Promise<void> {
    const signal = this.#abort.signal;
    const restartMs = this.#options.moduleRestartMs ?? DEFAULT_MODULE_RESTART_MS;

    while (!isAborted(signal)) {
      try {
        // One listening at a time, by design: the module is listened with again only once it has
        // stopped, and after a pause, so a module that fails at once does not spin.
        // eslint-disable-next-line no-await-in-loop -- see above
        for await (const sighting of source.source.listen(signal, {
          /**
           * Reads the vendor's settings, for a listener that signs in to a cloud with them.
           *
           * @returns The settings, secrets opened.
           */
          settings: async () => this.#settingsOf(vendor.id),

          /**
           * Reads the vendor's accounts signed in to, for a listener that asks each for its
           * devices.
           *
           * @returns The accounts.
           */
          accounts: async () => this.#options.vendorAccounts?.(vendor.id) ?? [],

          ...(vendor.origin === 'gateway'
            ? {
                /**
                 * Reads the vendor's gateways in the house, for a listener of their children.
                 *
                 * @returns The gateways, secrets opened.
                 */
                gateways: async () =>
                  this.#options.vendorGateways?.(vendor.id, vendor.connectionId) ?? [],
              }
            : {}),

          /**
           * Keeps what the listener says of how it is getting on, for the vendor's page.
           *
           * @param status - What it says.
           */
          status: (status: ListenerStatus) => {
            this.#onListenerStatus(vendor.id, status);
          },

          /**
           * Keeps the devices the listener heard and does not report, the whole list each time.
           *
           * @param devices - Them, and why.
           */
          passedOver: (devices: readonly PassedOverSighting[]) => {
            this.#onPassedOver(vendor.id, devices);
          },
        })) {
          if (isAborted(signal)) {
            break;
          }

          const host = sighting.config['host'];

          if (typeof host === 'string' && IPV4_PATTERN.test(host) && !isPrivateIpv4(host)) {
            // Unauthenticated, like an announcement: an address on the internet is not followed.
            this.#options.logger.debug(
              { vendor: vendor.id, module: source.file, host },
              'A discovery module reported a public address; not followed',
            );
            continue;
          }

          this.#onSighting(vendor, 'module', sighting);
        }
      } catch (error: unknown) {
        if (!isAborted(signal)) {
          this.#options.logger.warn(
            { err: error, vendor: vendor.id, module: source.file },
            'A discovery module failed; it will be listened with again',
          );
        }
      }

      // eslint-disable-next-line no-await-in-loop -- the pause between two listenings, see above
      await delay(restartMs, signal);
    }
  }

  /**
   * Keeps what a vendor's listener says of how it is getting on, announcing a change.
   *
   * @param vendorId - The vendor.
   * @param status - What its listener says.
   */
  #onListenerStatus(vendorId: string, status: ListenerStatus): void {
    const previous = this.#listeners.get(vendorId);
    const message = status.message.slice(0, 1024);

    if (previous?.level === status.level && previous.message === message) {
      return;
    }

    this.#listeners.set(vendorId, { level: status.level, message, at: new Date(this.#now()) });

    if (status.level !== 'ok') {
      this.#options.logger.info({ vendor: vendorId, level: status.level }, message);
    }

    this.#options.publishChanged(this.#listed().length);
  }

  /**
   * Keeps the devices a vendor's listener heard and does not report, announcing a change.
   *
   * @param vendorId - The vendor.
   * @param devices - Every one of them, which replaces the list it said last.
   */
  #onPassedOver(vendorId: string, devices: readonly PassedOverSighting[]): void {
    const nowMs = this.#now();
    const previous = new Map((this.#passedOver.get(vendorId) ?? []).map((each) => [each.id, each]));
    const next = devices.slice(0, MAXIMUM_PASSED_OVER).map((device): PassedOverDevice => ({
      id: device.id.slice(0, 256),
      name: device.name === '' ? device.id.slice(0, 256) : device.name.slice(0, 256),
      model: device.model?.slice(0, 256) ?? null,
      reason: device.reason.slice(0, 512),
      heardAt: previous.get(device.id)?.heardAt ?? new Date(nowMs),
    }));

    if (signatureOf(next) === signatureOf([...previous.values()])) {
      return;
    }

    this.#passedOver.set(vendorId, next);
    this.#options.publishChanged(this.#listed().length);
  }

  /**
   * Takes one sighting through match, the vendor's judge when it has one, and then the rest.
   *
   * A sighting being judged is not proposed until the judge answers: a device it adopts is then
   * never shown to the owner to adopt by hand. One judge question per address at a time, trusted
   * for {@link JUDGE_TRUST_MS}, however often the device announces itself.
   *
   * @param vendor - Whose sighting it is.
   * @param source - How it was heard.
   * @param sighting - How to reach the device, and what it said.
   * @param isRetry - Whether this is the timer asking again an address that did not answer, which
   * the trust given to its last probe does not hold back.
   */
  #onSighting(
    vendor: DiscoveryVendor,
    source: DiscoverySource,
    sighting: HeardSighting,
    isRetry = false,
  ): void {
    const { plan, judge } = vendor.discovery;

    if (!matchesAnnouncement(plan, sighting.payload)) {
      return;
    }

    if (judge === undefined) {
      this.#pursue(vendor, source, sighting, isRetry, undefined);

      return;
    }

    const key = `${vendor.id}\n${JSON.stringify(sighting.config)}`;
    const judged = this.#judged.get(key);

    if (judged !== undefined && this.#now() - judged.atMs < judged.trustMs) {
      this.#pursue(vendor, source, sighting, isRetry, judged.verdict);

      return;
    }

    const host = reachedAt(sighting.config);

    if (host !== undefined && this.#taken.hosts.has(`${vendor.id}\n${host}`)) {
      // Already added: nothing to judge, and the judge's own questions - a container asked over
      // a socket - are not asked every minute for every device in the house.
      this.#touchAt(vendor.id, host);

      return;
    }

    if (this.#judging.has(key)) {
      return;
    }

    this.#judging.add(key);
    this.#enqueue(async () => {
      try {
        const verdict = await this.#judge(vendor.id, judge, sighting);

        if (verdict === null) {
          const misses = (judged?.misses ?? 0) + 1;
          const ladderMs = JUDGE_RETRY_MS[misses - 1];
          const retryMs =
            ladderMs === undefined ? undefined : (this.#options.judgeRetryMs ?? ladderMs);

          this.#judged.set(key, {
            atMs: this.#now(),
            trustMs: retryMs ?? JUDGE_TRUST_MS,
            verdict: { adopt: 'owner' },
            misses,
          });

          if (retryMs !== undefined) {
            // Judged again on a timer rather than at the next announcement, which for an mDNS
            // device is the next query - minutes away.
            this.#later(retryMs, () => {
              this.#onSighting(vendor, source, sighting);
            });
          }
        } else {
          this.#judged.set(key, { atMs: this.#now(), trustMs: JUDGE_TRUST_MS, verdict, misses: 0 });
        }

        this.#pursue(vendor, source, sighting, isRetry, verdict ?? { adopt: 'owner' });
      } finally {
        this.#judging.delete(key);
      }
    });
  }

  /**
   * Asks a vendor's judge who adds one sighting.
   *
   * @param vendorId - The vendor.
   * @param judge - Its judge.
   * @param sighting - The sighting.
   * @returns The verdict, or null when the judge could not decide - it threw, took too long, or
   * said something that is not a verdict - which is said in the log once per reason.
   */
  async #judge(
    vendorId: string,
    judge: AdoptionJudge,
    sighting: Sighting,
  ): Promise<Verdict | null> {
    const timeoutMs = this.#options.judgeTimeoutMs ?? JUDGE_TIMEOUT_MS;
    const signal = AbortSignal.any([this.#abort.signal, AbortSignal.timeout(timeoutMs)]);

    try {
      const answer = await Promise.race([judge.judge(sighting, signal), rejectedWhen(signal)]);

      this.#judgeFailures.delete(vendorId);

      return adoptionVerdictSchema.parse(answer);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);

      if (this.#judgeFailures.get(vendorId) !== reason) {
        this.#judgeFailures.set(vendorId, reason);
        this.#options.logger.warn(
          { err: error, vendor: vendorId, address: addressOf(sighting.config) },
          'A vendor could not judge who adds a device it heard; proposed to the owner meanwhile',
        );
      }

      return null;
    }
  }

  /**
   * Takes one matched sighting through the probe, when the vendor probes, and proposes it.
   *
   * @param vendor - Whose sighting it is.
   * @param source - How it was heard.
   * @param sighting - How to reach the device, and what it said.
   * @param isRetry - Whether this is the timer asking again an address that did not answer.
   * @param verdict - What the vendor's judge said of it; absent for a vendor without one.
   */
  #pursue(
    vendor: DiscoveryVendor,
    source: DiscoverySource,
    sighting: HeardSighting,
    isRetry: boolean,
    verdict: Verdict | undefined,
  ): void {
    const probe = vendor.discovery.plan.discovery.probe;

    if (probe === undefined || sighting.identity !== undefined) {
      this.#propose(
        vendor,
        source,
        sighting.config,
        sighting.payload,
        verdict,
        undefined,
        false,
        sighting.secrets,
        sighting.identity,
      );

      return;
    }

    const host = reachedAt(sighting.config);

    if (host !== undefined && this.#taken.hosts.has(`${vendor.id}\n${host}`)) {
      // Already added at this address: it would not be proposed, and asking it opens one more
      // connection to a device already busy with the hub's own. What it was proposed as is kept
      // heard, though, so that removing the device shows it again at once rather than after the
      // next probe of an address nobody is asking.
      this.#touchAt(vendor.id, host);

      return;
    }

    const key = `${vendor.id}\n${probe.transport}\n${JSON.stringify(sighting.config)}`;
    const last = this.#probed.get(key);
    const trustMs =
      last?.isAnswered === false
        ? Math.min(UNANSWERED_PROBE_RETRY_MS, this.#options.probeIntervalMs)
        : this.#options.probeIntervalMs;

    if (!isRetry && last !== undefined && this.#now() - last.atMs < trustMs) {
      if (last.candidateId !== null) {
        this.#touch(last.candidateId);
      }

      return;
    }

    if (this.#inFlight.has(key)) {
      return;
    }

    this.#inFlight.add(key);
    this.#enqueue(async () => {
      try {
        const found = await this.#probe(vendor.id, probe, sighting.config);
        const candidateId =
          found === undefined
            ? null
            : this.#propose(
                vendor,
                source,
                sighting.config,
                found.payload,
                verdict,
                found,
                // Answered only after a question went unanswered: a battery device that wakes.
                (last?.misses ?? 0) > 0,
                sighting.secrets,
              );
        const misses = found === undefined ? (last?.misses ?? 0) + 1 : 0;

        this.#probed.set(key, {
          atMs: this.#now(),
          candidateId,
          isAnswered: found !== undefined,
          misses,
        });

        const retryMs = PROBE_RETRY_MS[misses - 1];

        if (found === undefined && retryMs !== undefined) {
          // Asked again on a timer rather than at the next announcement, which for a device that
          // does not announce on its own is the next query - minutes away.
          this.#later(this.#options.probeRetryMs ?? retryMs, () => {
            this.#onSighting(vendor, source, sighting, true);
          });
        }
      } finally {
        this.#inFlight.delete(key);
      }
    });
  }

  /**
   * Asks an address what the vendor's discovery says to ask it.
   *
   * @param vendorId - The vendor.
   * @param probe - What to ask, through which transport.
   * @param config - How to reach it.
   * @param ended - Ends it sooner: the owner who typed the address gave up.
   * @returns The first answer, or undefined when there was none, the transport is not there, or
   * the probe failed - all of which are the ordinary outcome of something on the network not
   * being what it announced.
   */
  async #probe(
    vendorId: string,
    probe: DiscoveryProbe,
    config: JsonObject,
    ended?: AbortSignal,
  ): Promise<Discovered | undefined> {
    const { logger, transports } = this.#options;
    const transport = transports.get(probe.transport);

    if (transport === undefined) {
      logger.debug({ vendor: vendorId, transport: probe.transport }, 'No transport to probe with');

      return undefined;
    }

    const timeoutMs = probe.timeoutMs ?? this.#options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
    const signal = AbortSignal.any([
      this.#abort.signal,
      AbortSignal.timeout(timeoutMs),
      ...(ended === undefined ? [] : [ended]),
    ]);

    try {
      const settings = await this.#settingsOf(vendorId);
      const terms: JsonObject = { probe: { op: probe.op, args: probe.args } };
      // A vendor that says how long its devices take says it to the transport as well, whose own
      // timeout would otherwise end the request first.
      const asked = probe.timeoutMs === undefined ? config : { ...config, timeoutMs };

      for await (const found of transport.scan({ ...settings, ...asked }, terms, signal)) {
        return found;
      }
    } catch (error: unknown) {
      logger.debug({ err: error, vendor: vendorId, address: addressOf(config) }, 'Probe failed');
    }

    return undefined;
  }

  /**
   * Reads what the owner saved for a vendor, reusing a recent read.
   *
   * A scan probes a dozen devices of one vendor in the same second, and each would otherwise read
   * the same row; a few seconds' reuse is far shorter than anyone takes to edit the settings.
   *
   * @param vendorId - The vendor.
   * @returns Its saved settings.
   */
  #settingsOf(vendorId: string): Promise<JsonObject> {
    const nowMs = this.#now();
    const cached = this.#settings.get(vendorId);

    if (cached !== undefined && nowMs - cached.atMs < SETTINGS_TTL_MS) {
      return cached.value;
    }

    const value = this.#options.vendorSettings(vendorId);

    this.#settings.set(vendorId, { atMs: nowMs, value });

    // A read that failed is not kept: the next probe reads again.
    value.catch(() => {
      if (this.#settings.get(vendorId)?.value === value) {
        this.#settings.delete(vendorId);
      }
    });

    return value;
  }

  /**
   * Reads who a device is, and which driver takes it.
   *
   * @param vendor - The vendor.
   * @param payload - What the probe returned, or the announcement.
   * @param discovered - The probe's answer, for the drivers' own claims to read; absent when
   * there was no probe.
   * @param heardAs - Who it is, read from its announcement by its source; absent to read it as
   * the connection does.
   * @returns The identity, and the association or null when no driver takes it.
   */
  #associate(
    vendor: DiscoveryVendor,
    payload: unknown,
    discovered: Discovered | undefined,
    heardAs?: DiscoveryIdentity,
  ): {
    readonly identity: ReturnType<typeof identifySighting>;
    readonly association: Association | null;
  } {
    const { plan } = vendor.discovery;
    const identity = identifySighting(
      heardAs === undefined
        ? plan
        : { ...plan, discovery: { ...plan.discovery, identity: heardAs } },
      payload,
    );

    return {
      identity,
      association: associateModel(
        plan,
        identity.modelCode,
        discovered === undefined
          ? undefined
          : (driverId) => this.#claims(`${vendor.id}/${driverId}`, discovered),
        discovered,
      ),
    };
  }

  /**
   * Whether a driver's own claim takes a probe's answer.
   *
   * @param kind - The driver.
   * @param discovered - The answer.
   * @returns True when it claims it; false when it does not, is not loaded, or throws.
   */
  #claims(kind: string, discovered: Discovered): boolean {
    const integration = this.#options.integrations.get(kind);

    if (integration?.bindsThroughConnection === true) {
      // A declarative driver claims nothing itself: the model code chose it.
      return true;
    }

    try {
      return integration?.claim(discovered, {}) !== null && integration !== undefined;
    } catch {
      return false;
    }
  }

  /**
   * Proposes a device, or refreshes it when it was proposed before.
   *
   * @param vendor - The vendor.
   * @param source - How it was heard.
   * @param config - How to reach it.
   * @param payload - What identity reads.
   * @param verdict - What the vendor's judge said of it; absent for a vendor without one, whose
   * `adopt` then says who adds it.
   * @param discovered - The probe's answer, when there was a probe.
   * @param isWaking - Whether it answered only after a question went unanswered.
   * @param secrets - What it is reached with that stays sealed, kept for its adoption.
   * @param heardAs - Who it is, read from its announcement by its source; absent to read it as
   * the connection does.
   * @returns The candidate's id, or null when no driver takes the device.
   */
  #propose(
    vendor: DiscoveryVendor,
    source: DiscoverySource,
    config: JsonObject,
    payload: unknown,
    verdict: Verdict | undefined,
    discovered?: Discovered,
    isWaking = false,
    secrets: JsonObject = {},
    heardAs?: DiscoveryIdentity,
  ): string | null {
    const { identity, association } = this.#associate(vendor, payload, discovered, heardAs);
    const address = addressOf(config);

    if (association === null) {
      const heard = `${vendor.id}\n${identity.modelCode ?? '?'}`;

      // Once per model at info: a device of a supported vendor that nothing takes is the answer
      // to "why is my device not found", and it would otherwise be told only at debug.
      this.#options.logger[this.#unclaimed.has(heard) ? 'debug' : 'info'](
        { vendor: vendor.id, address, model: identity.modelCode },
        'Heard a device no driver of its vendor takes',
      );
      this.#unclaimed.add(heard);
      this.#rememberUnclaimed(vendor.id, identity, address);

      return null;
    }

    this.#noDriver.delete(`${vendor.id}\n${identity.externalId ?? `@${address}`}`);

    const id = createHash('sha256')
      .update(`${vendor.id}\n${identity.externalId ?? `@${address}`}`)
      .digest('hex')
      .slice(0, 16);
    const nowMs = this.#now();
    const previous = this.#candidates.get(id);

    this.#candidates.set(id, {
      device: {
        id,
        vendorId: vendor.id,
        driverId: association.driverId,
        kind: `${vendor.id}/${association.driverId}`,
        source,
        address,
        externalId: identity.externalId,
        name: identity.name,
        model: association.model,
        modelChoices: [...association.modelChoices],
        modelCode: identity.modelCode,
        swVersion: identity.swVersion,
        transportConfig: config,
        adoption: verdict?.adopt ?? vendorAdoption(vendor.discovery.plan.discovery),
        movedFrom: null,
        mac: identity.mac,
        // What lasts of a device's notes: it woke to answer once, it says it has a password.
        notes: [
          ...(isWaking || previous?.device.notes.includes('wakes') === true
            ? (['wakes'] as const)
            : []),
          ...(identity.needsPassword ? (['password'] as const) : []),
        ],
        isDismissed: false,
        dismissedAt: null,
        origin: vendor.origin ?? 'listen',
        connectionId: vendor.connectionId,
        twinOf: null,
        existingDevice: null,
        isListed: true,
        firstSeenAt: previous?.device.firstSeenAt ?? new Date(nowMs),
        lastSeenAt: new Date(nowMs),
      },
      heardAtMs: nowMs,
      adoptConfig: {
        ...(verdict?.adopt === 'automatic' ? verdict.config : {}),
        ...(this.#options.secretsKey === undefined
          ? {}
          : sealSecrets(secrets, Object.keys(secrets), this.#options.secretsKey)),
      },
      serialNumber: identity.serialNumber,
      claim:
        identity.externalId === null
          ? null
          : {
              deviceKey:
                discovered?.deviceKey ??
                deviceKeyOf(vendor.origin ?? 'listen', config, identity.externalId),
              descriptor: payload,
              identity: claimIdentityOf(identity, association.model),
            },
    });

    this.#publishIfChanged();

    return id;
  }

  /**
   * What a found device is added with beyond what it lists: what its vendor's judge gave it.
   *
   * @param id - The candidate.
   * @returns Its driver, its connection and that configuration, or null when it is no longer heard.
   */
  public adoptionConfig(
    id: string,
  ): { readonly kind: string; readonly connectionId: string; readonly config: JsonObject } | null {
    const candidate = this.#candidates.get(id);

    return candidate === undefined
      ? null
      : {
          kind: candidate.device.kind,
          connectionId: candidate.device.connectionId,
          config: candidate.adoptConfig,
        };
  }

  /**
   * Remembers a device no driver of its vendor takes, for the vendor's page to say why.
   *
   * @param vendorId - The vendor.
   * @param identity - Who the device said it is.
   * @param address - Where it was heard.
   */
  #rememberUnclaimed(
    vendorId: string,
    identity: ReturnType<typeof identifySighting>,
    address: string,
  ): void {
    const key = `${vendorId}\n${identity.externalId ?? `@${address}`}`;
    const nowMs = this.#now();

    this.#noDriver.set(key, {
      vendorId,
      device: {
        id: identity.externalId ?? address,
        name: identity.name ?? identity.modelCode ?? address,
        model: identity.modelCode,
        reason:
          identity.modelCode === null
            ? 'It does not say which model it is, so no driver can take it'
            : `No driver of this integration takes the model ${identity.modelCode} yet`,
        heardAt: this.#noDriver.get(key)?.device.heardAt ?? new Date(nowMs),
      },
      heardAtMs: nowMs,
    });
  }

  /**
   * Records that a proposed device was heard again.
   *
   * @param id - The candidate.
   */
  #touch(id: string): void {
    const candidate = this.#candidates.get(id);

    if (candidate !== undefined) {
      const nowMs = this.#now();

      this.#candidates.set(id, {
        ...candidate,
        device: { ...candidate.device, lastSeenAt: new Date(nowMs) },
        heardAtMs: nowMs,
      });
    }
  }

  /**
   * Records that the device a vendor proposed at an address was heard again.
   *
   * @param vendorId - The vendor.
   * @param host - The address.
   */
  #touchAt(vendorId: string, host: string): void {
    for (const [id, candidate] of this.#candidates) {
      if (
        candidate.device.vendorId === vendorId &&
        reachedAt(candidate.device.transportConfig) === host
      ) {
        this.#touch(id);
      }
    }
  }

  /**
   * The vendors whose rules for one of the platform's brokers take a device, the platform's own
   * vendor of the broker left out.
   *
   * @param source - The broker: `matter`, `mqtt`.
   * @param identity - Who the device says it is.
   * @returns Each vendor whose rules all hold and which has a driver on the broker to take it.
   */
  public brokerClaims(
    source: RuledSource,
    identity: unknown,
  ): { readonly vendor: DiscoveryVendor; readonly association: Association }[] {
    const own = BROKER_VENDORS[source];

    return this.#options.vendors.flatMap((vendor) => {
      const { plan } = vendor.discovery;

      if (vendor.id === own || !matchesBroker(plan, source, identity)) {
        return [];
      }

      const association = associateBroker(plan, source, identity);

      return association === null ? [] : [{ vendor, association }];
    });
  }

  /**
   * The devices one of the platform's brokers holds, as discovery proposes them.
   *
   * @param source - The broker.
   * @returns Its devices, or none for a broker the hub does not run.
   */
  #brokerDevices(source: FeedSource): BrokerDevice[] {
    if (source === 'infrared') {
      return (this.#options.infrared?.devices() ?? []).map(({ deviceKey, device }) => ({
        deviceKey,
        identity: device,
        name: device.name,
        modelCode: null,
        swVersion: null,
        macs: [],
        kind: device.kind,
      }));
    }

    if (source === 'bluetooth') {
      return (this.#options.bluetooth?.devices() ?? []).map(({ deviceKey, device }) => ({
        deviceKey,
        identity: device.advert,
        name: device.name,
        modelCode: null,
        swVersion: null,
        macs: [],
        kind: device.kind,
      }));
    }

    if (source === 'matter') {
      return (this.#options.matter?.devices() ?? []).map(({ deviceKey, device }) => {
        const { identity } = device;

        return {
          deviceKey,
          identity,
          name: nameOf(identity),
          modelCode: identity.productId === null ? null : String(identity.productId),
          swVersion: identity.softwareVersionString,
          macs: identity.macAddresses.flatMap((mac) => normalizeMac(mac) ?? []),
        };
      });
    }

    if (source === 'modbus') {
      return (this.#options.modbus?.devices() ?? []).map(({ deviceKey, device }) => ({
        deviceKey,
        identity: device,
        name: device.name,
        modelCode: null,
        swVersion: null,
        macs: [],
        kind: device.kind,
      }));
    }

    return (this.#options.mqtt?.devices() ?? []).map(({ deviceKey, device }) => ({
      deviceKey,
      identity: device.identity,
      name: device.identity.name,
      modelCode: device.identity.model,
      swVersion: device.identity.swVersion,
      macs: device.identity.macAddresses,
    }));
  }

  /**
   * Proposes every device of one of the platform's brokers: to the one vendor whose rules take
   * it, or to the platform's own. Each is added at once - the owner commissioned it, or it
   * announced itself on the house's broker - and one the broker no longer holds, or that was
   * removed from the house, is no longer proposed.
   *
   * @param source - The broker.
   */
  #hearBroker(source: FeedSource): void {
    const feed = this.#options[source];

    if (feed === undefined || !this.#isListening) {
      return;
    }

    const heard = new Set<string>();
    const nowMs = this.#now();
    const macs = new Map<string, Set<string>>();
    const ruled = source === 'infrared' ? undefined : source;

    for (const device of this.#brokerDevices(source)) {
      const [only, other] =
        device.kind === undefined && ruled !== undefined
          ? this.brokerClaims(ruled, device.identity)
          : [];

      // Every vendor that takes a Matter device, so a device of theirs found over its own
      // transport can say the house reaches it through Matter too.
      for (const { vendor } of [only, other].filter((each) => each !== undefined)) {
        for (const mac of device.macs) {
          macs.set(vendor.id, (macs.get(vendor.id) ?? new Set()).add(mac));
        }
      }

      const fallback =
        ruled === undefined
          ? null
          : associateBroker(feed.vendor.discovery.plan, ruled, device.identity);
      const chosen =
        device.kind !== undefined
          ? this.#ofKind(device.kind, feed.vendor, ruled, device.identity)
          : only !== undefined && other === undefined
            ? only
            : fallback === null
              ? undefined
              : { vendor: feed.vendor, association: fallback };

      if (chosen === undefined) {
        continue;
      }

      const id = createHash('sha256')
        .update(`${source}/${device.deviceKey}`)
        .digest('hex')
        .slice(0, 16);
      const previous = this.#candidates.get(id);

      heard.add(id);
      this.#candidates.set(id, {
        device: {
          id,
          vendorId: chosen.vendor.id,
          driverId: chosen.association.driverId,
          kind: `${chosen.vendor.id}/${chosen.association.driverId}`,
          source,
          address: `${BROKER_LABELS[source]} ${device.deviceKey}`.slice(0, 256),
          externalId: device.deviceKey,
          name: device.name.slice(0, 256),
          model: chosen.association.model,
          modelChoices: [...chosen.association.modelChoices],
          modelCode: device.modelCode,
          swVersion: device.swVersion?.slice(0, 64) ?? null,
          transportConfig: {},
          adoption: 'automatic',
          movedFrom: null,
          mac: device.macs[0] ?? null,
          notes: [],
          isDismissed: false,
          dismissedAt: null,
          origin: 'broker',
          connectionId: chosen.vendor.connectionId,
          twinOf: null,
          existingDevice: null,
          isListed: true,
          firstSeenAt: previous?.device.firstSeenAt ?? new Date(nowMs),
          lastSeenAt: new Date(nowMs),
        },
        heardAtMs: nowMs,
        adoptConfig: {},
        serialNumber: null,
        claim: null,
      });
    }

    if (source === 'matter') {
      this.#matterMacs = macs;
    }

    for (const [id, candidate] of this.#candidates) {
      if (candidate.device.source === source && !heard.has(id)) {
        this.#candidates.delete(id);
      }
    }

    this.#publishIfChanged();
  }

  /**
   * Brings back the candidates of devices just removed: a device the owner removes is offered
   * again, even one set aside before it was added.
   *
   * @param before - What was added before the removal, as `vendor\nexternalId`.
   */
  async #forgetDismissalsOfRemoved(before: ReadonlySet<string>): Promise<void> {
    const gone = [...before].filter(
      (key) => !this.#taken.externalIds.has(key) && this.#dismissed.has(key),
    );

    if (gone.length === 0) {
      return;
    }

    try {
      await this.#options.dismissals?.set(
        gone.map((key) => {
          const cut = key.indexOf('\n');

          return { vendorId: key.slice(0, cut), key: key.slice(cut + 1) };
        }),
        false,
      );

      for (const key of gone) {
        this.#dismissed.delete(key);
      }
    } catch (error: unknown) {
      this.#options.logger.warn({ err: error }, 'Could not bring back a removed device');
    }
  }

  /**
   * The vendor and driver a device a broker names the driver of is proposed to.
   *
   * @param kind - The driver, `vendor/driver`.
   * @param own - The broker's own vendor, which is not among the bundles.
   * @param source - The broker, when vendors' rules read its devices.
   * @param identity - Who the device says it is.
   * @returns Them, or undefined when that driver is not loaded.
   */
  #ofKind(
    kind: string,
    own: DiscoveryVendor,
    source: RuledSource | undefined,
    identity: unknown,
  ): { readonly vendor: DiscoveryVendor; readonly association: Association } | undefined {
    const [vendorId = '', driverId = ''] = kind.split('/');
    const vendor =
      own.id === vendorId
        ? own
        : this.#options.vendors.find(
            (each) =>
              each.id === vendorId &&
              each.discovery.plan.drivers.some((candidate) => candidate.id === driverId),
          );
    const driver = vendor?.discovery.plan.drivers.find((each) => each.id === driverId);

    if (vendor === undefined || driver === undefined) {
      return undefined;
    }

    // The model the vendor's rules read off the device, which a driver of many models needs to
    // be added without asking.
    const read =
      source === undefined || vendor === own
        ? null
        : associateBroker(vendor.discovery.plan, source, identity);

    if (read?.driverId === driverId) {
      return { vendor, association: read };
    }

    const choices = driver.models.length === 0 ? [driver.name] : driver.models;

    return {
      vendor,
      association: {
        driverId,
        model: choices.length === 1 ? (choices[0] ?? null) : null,
        modelChoices: choices,
      },
    };
  }

  /** Forgets the devices gone quiet, and the probe answers too old to trust. */
  #sweep(): void {
    for (const source of BROKER_SOURCES) {
      this.#hearBroker(source);
    }

    const nowMs = this.#now();

    for (const [id, candidate] of this.#candidates) {
      if (nowMs - candidate.heardAtMs > this.#options.ttlMs) {
        // Its dismissal stays: heard again, it is still set aside.
        this.#candidates.delete(id);
      }
    }

    for (const [key, probed] of this.#probed) {
      if (nowMs - probed.atMs > this.#options.probeIntervalMs) {
        this.#probed.delete(key);
      }
    }

    for (const [key, unclaimed] of this.#noDriver) {
      if (nowMs - unclaimed.heardAtMs > this.#options.ttlMs) {
        this.#noDriver.delete(key);
      }
    }

    this.#publishIfChanged();
  }

  /**
   * The candidates not already added, oldest first.
   *
   * @returns The candidates an owner is shown.
   */
  #visible(): Candidate[] {
    const { externalIds, hosts, locations } = this.#taken;

    // The addresses an identified instance reaches, by `<vendor>\n<host>`.
    const identifiedHosts = new Set(
      [...locations].map(
        ([key, location]) => `${key.slice(0, key.indexOf('\n'))}\n${location.host}`,
      ),
    );

    return [...this.#candidates.values()]
      .flatMap((candidate): Candidate[] => {
        const { device } = candidate;
        const parent = candidate.claim?.identity?.parent;

        // Heard while the device it is part of was being removed: there is nothing to add it under.
        if (
          device.origin === 'gateway' &&
          parent !== undefined &&
          !externalIds.has(`${device.vendorId}\n${parent}`)
        ) {
          return [];
        }

        if (!device.isListed) {
          // Typed in the wizard, it goes once it is added; until then the owner may adopt it
          // whatever else is at its address.
          return device.externalId !== null &&
            externalIds.has(`${device.vendorId}\n${device.externalId}`)
            ? []
            : [candidate];
        }

        if (
          device.source === 'matter' ||
          device.source === 'mqtt' ||
          device.source === 'modbus' ||
          device.source === 'bluetooth'
        ) {
          return device.externalId !== null && this.#taken[device.source].has(device.externalId)
            ? []
            : [candidate];
        }

        const host = reachedAt(device.transportConfig);
        const hostKey = `${device.vendorId}\n${host ?? ''}`;
        const isHostTaken = host !== undefined && hosts.has(hostKey);

        if (device.externalId === null) {
          // Nothing tells it apart from what was added at its address: taken to be that.
          return isHostTaken ? [] : [candidate];
        }

        const key = `${device.vendorId}\n${device.externalId}`;

        // Not added by its id. One address may hold several devices - an inverter and its EPS
        // output behind one Modbus server - so the address hides it only while the instance there
        // has not said which device it reaches: still starting, or failed to.
        if (!externalIds.has(key)) {
          return isHostTaken && !identifiedHosts.has(hostKey) ? [] : [candidate];
        }

        // Added, and heard at an address its instance does not reach: the lease changed. Shown
        // for the owner to move it, rather than hidden as a device already added.
        const location = locations.get(key);

        return location === undefined || host === undefined || location.host === host
          ? []
          : [
              {
                ...candidate,
                device: {
                  ...device,
                  movedFrom: { deviceId: location.instanceId, address: location.host },
                },
              },
            ];
      })
      .map((candidate) => this.#placed(candidate))
      .sort((a, b) => a.device.firstSeenAt.getTime() - b.device.firstSeenAt.getTime());
  }

  /**
   * The candidates the Found list shows: not added, and not typed in the wizard.
   *
   * @returns Them, oldest first.
   */
  #listed(): Candidate[] {
    return this.#visible().filter(({ device }) => device.isListed);
  }

  /** Announces the Found list when it changed in anything but when each was last heard. */
  #publishIfChanged(): void {
    const listed = this.#listed();
    const signature = JSON.stringify(listed.map(({ device }) => ({ ...device, lastSeenAt: null })));

    if (signature !== this.#signature) {
      this.#signature = signature;
      this.#options.publishChanged(listed.length);
    }
  }

  /**
   * A candidate with what the house already holds of it: the device it is on its own connection,
   * and the device it is a twin of on another - the same MAC or serial, as far as the vendor says
   * those make one device (its `twins`, every fact agreeing). A broker's devices are matched as
   * twins by their broker's own rules (`link.matter`), not here.
   *
   * @param candidate - The candidate.
   * @param taken - What the house holds; what was read last when not said.
   * @returns It, with `existingDevice` and `twinOf` said.
   */
  #placed(candidate: Candidate, taken: TakenDevices = this.#taken): Candidate {
    const { device } = candidate;

    if (device.origin === 'broker') {
      return candidate;
    }

    const devices = taken.devices.filter((each) => each.vendorId === device.vendorId);
    // A device added before connections were kept may be on this one.
    const existing =
      device.externalId === null
        ? undefined
        : devices.find(
            (each) =>
              each.externalId === device.externalId &&
              (each.connectionId === null || each.connectionId === device.connectionId),
          );
    const twins = this.#options.vendors.find((each) => each.id === device.vendorId)?.twins ?? [];
    const twin =
      twins.length === 0
        ? undefined
        : devices.find(
            (each) =>
              each.connectionId !== null &&
              each.connectionId !== device.connectionId &&
              twins.every((fact) =>
                fact === 'mac'
                  ? isSameFact(device.mac, each.mac)
                  : isSameFact(candidate.serialNumber, each.serialNumber),
              ),
          );

    return {
      ...candidate,
      device: {
        ...device,
        existingDevice:
          existing === undefined
            ? null
            : { deviceId: existing.instanceId, name: existing.name.slice(0, 256) },
        twinOf:
          twin === undefined ? null : { deviceId: twin.instanceId, name: twin.name.slice(0, 256) },
      },
    };
  }

  /**
   * Runs a probe when a slot is free.
   *
   * @param task - The probe.
   */
  #enqueue(task: () => Promise<void>): void {
    this.#queue.push(task);
    this.#drain();
  }

  /** Starts queued probes up to the limit. */
  #drain(): void {
    const limit = this.#options.probeConcurrency ?? DEFAULT_PROBE_CONCURRENCY;

    while (this.#active < limit) {
      const task = this.#queue.shift();

      if (task === undefined) {
        return;
      }

      this.#active += 1;
      task()
        .catch((error: unknown) => {
          this.#options.logger.warn({ err: error }, 'A discovery probe failed');
        })
        .finally(() => {
          this.#active -= 1;
          this.#drain();
        });
    }
  }

  /**
   * The time now.
   *
   * @returns Milliseconds since the epoch.
   */
  #now(): number {
    return (this.#options.now ?? Date.now)();
  }
}
