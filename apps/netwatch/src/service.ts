/**
 * `netwatch` at work (HANDOFF_FIREWALL.md §6.3): it follows conntrack's events, lists the open connections every
 * few seconds for their bytes, tells Nebula's apart, and every few seconds hands `core` the summary. It applies
 * the rules the api wrote - read again on every change it is told of - and counts what they drop. Every 30
 * seconds it says what it can do here. It decides nothing.
 */
import { z } from 'zod';

import type { BusClient, BusSubscription } from '@nebulahome/bus';
import { busSubjects, containerEventSchema, type FirewallStatus } from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import { cidrContains, readCurrentVersion } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import { classify, TrafficAggregator, wayOf, type Surroundings } from './aggregate.js';
import { buildScript, watchScript } from './apply/build.js';
import {
  MAX_INTERVALS,
  planOf,
  readCountryRanges,
  readNetworkRanges,
  readStored,
  validateRules,
  validateSettings,
} from './apply/read.js';
import { parseStoppedSet, RuleApplier, StoppedCounter } from './apply/run.js';
import type { NetwatchConfig } from './config.js';
import { parseFlowLine } from './conntrack/parse.js';
import { LineFollower, runCommand } from './conntrack/runner.js';
import { readFakeCapture, withPass, type FakeCapture } from './fake.js';
import { probeKernel, type KernelAbilities } from './kernel.js';
import { PerimeterWatch } from './perimeter.js';
import { rangeSet, readHome } from './proc/home.js';

/** How often the perimeter, your network and the status are read again or said. */
const PERIMETER_MS = 30_000;
const HOME_MS = 60_000;
const STATUS_MS = 30_000;

/** How often the table is checked, and the rules read again whatever happened. */
const WATCHDOG_MS = 30_000;
const REAPPLY_MS = 300_000;

/** How often the addresses the firewall dropped are counted. */
const STOPPED_MS = 5000;

/** How long a burst of changes is waited out before the rules are read. */
const APPLY_DEBOUNCE_MS = 500;

/** The longest a timer may wait (setTimeout's limit, about 24 days). */
const MAX_TIMER_MS = 2_147_000_000;

/** How often the fake source plays one line. */
const FAKE_LINE_MS = 400;

/** What the service is built from. */
export type NetwatchServiceOptions = {
  readonly config: NetwatchConfig;
  readonly client: BusClient;
  readonly logger: PlatformLogger;
  /** The database as `nebula_netwatch`; without it only the observation chain is applied. */
  readonly db?: Database | undefined;
  /** The location data's folder. */
  readonly geoipDir: string;
  /** Root's folder for the last rules that worked. */
  readonly stateDir: string;
};

/**
 * What of the perimeter shapes the rules: its ports, who listens on the web ones, its containers' addresses.
 *
 * @param perimeter - The perimeter.
 * @returns A key that changes when the rules would.
 */
function perimeterKey(perimeter: Surroundings['perimeter']): string {
  return JSON.stringify([
    [...perimeter.listening].sort(),
    [...perimeter.published.keys()].sort(),
    [...perimeter.containerAddresses.keys()].sort(),
  ]);
}

/** Ranges read from the location data, kept while the copy and the question stay the same. */
type Cached<T> = { readonly key: string; readonly value: T };

/** `netwatch`. */
export class NetwatchService {
  readonly #options: NetwatchServiceOptions;
  readonly #aggregator = new TrafficAggregator();
  readonly #perimeter: PerimeterWatch;
  readonly #applier: RuleApplier;
  readonly #stopped = new StoppedCounter();
  #around: Surroundings;
  #homeRanges: readonly string[] = [];
  #abilities: KernelAbilities = { canAdmin: false, canWatch: false, hasBytes: false, reason: null };
  #fake: FakeCapture | null = null;
  #follower: LineFollower | undefined;
  #timers: NodeJS.Timeout[] = [];
  #subscriptions: BusSubscription[] = [];
  #windowStart = Date.now();
  #isListing = false;
  #isApplying = false;
  #isApplyWaiting = false;
  #applyDebounce: NodeJS.Timeout | undefined;
  #endTimer: NodeJS.Timeout | undefined;
  #isApplied = false;
  #applyError: string | null = null;
  #hasReadFailed = false;
  #blocking: readonly { readonly id: string; readonly cidrs: readonly string[] }[] = [];
  #hits = new Map<string, number>();
  #countries: Cached<string[] | null> | null = null;
  #networks: Cached<Map<number, string[]>> | null = null;

  /**
   * Prepares the service; nothing runs until {@link NetwatchService.start}.
   *
   * @param options - What it is built from.
   */
  constructor(options: NetwatchServiceOptions) {
    this.#options = options;
    const isFake = options.config.NETWATCH_SOURCE.startsWith('fake:');
    this.#perimeter = new PerimeterWatch({
      procDir: options.config.NETWATCH_PROC_DIR,
      users: isFake ? [] : options.config.NETWATCH_SCAN_USERS,
      client: isFake ? undefined : options.client,
      logger: options.logger,
    });
    this.#applier = new RuleApplier({
      nft: options.config.NETWATCH_NFT,
      stateDir: options.stateDir,
      logger: options.logger,
    });
    this.#around = { perimeter: this.#perimeter.value, local: new Set(), home: rangeSet([]) };
  }

  /**
   * Starts watching.
   *
   * @returns Once every part is running.
   */
  async start(): Promise<void> {
    const { config, logger } = this.#options;
    if (config.NETWATCH_SOURCE.startsWith('fake:')) {
      await this.#startFake(config.NETWATCH_SOURCE.slice('fake:'.length));
    } else {
      await this.#startKernel();
    }
    this.#every(config.NETWATCH_WINDOW_MS, () => {
      this.#flush();
    });
    this.#every(STATUS_MS, () => {
      this.#publishStatus();
    });
    this.#publishStatus();
    logger.info(
      { source: config.NETWATCH_SOURCE, ...this.#abilities, network: this.#perimeter.network },
      'Netwatch is watching',
    );
  }

  /** Stops watching; the kernel's table stays as it is (U19). */
  stop(): void {
    for (const timer of this.#timers) clearInterval(timer);
    this.#timers = [];
    clearTimeout(this.#applyDebounce);
    clearTimeout(this.#endTimer);
    this.#follower?.stop();
    for (const subscription of this.#subscriptions) subscription.unsubscribe();
    this.#subscriptions = [];
  }

  /**
   * Runs work on a timer, logging what it throws.
   *
   * @param ms - How often.
   * @param work - The work.
   */
  #every(ms: number, work: () => void | Promise<void>): void {
    const timer = setInterval(() => {
      void Promise.resolve()
        .then(work)
        .catch((error: unknown) => {
          this.#options.logger.warn({ err: error }, 'A periodic task of netwatch failed');
        });
    }, ms);
    timer.unref();
    this.#timers.push(timer);
  }

  /**
   * Starts on the computer's kernel.
   *
   * @returns Once running.
   */
  async #startKernel(): Promise<void> {
    const { config, client, logger } = this.#options;
    this.#abilities = await probeKernel({
      nft: config.NETWATCH_NFT,
      conntrack: config.NETWATCH_CONNTRACK,
      procDir: config.NETWATCH_PROC_DIR,
    });
    if (this.#abilities.canAdmin) {
      // The last rules that worked, before anything else: a restart must not open the server (U19).
      const restored = config.FIREWALL_OFF
        ? await this.#applier.apply(watchScript(), false)
        : await this.#applier.restore();
      if (!restored.ok) logger.error({ reason: restored.error }, 'Could not put the firewall back');
      // A `flush ruleset` from the computer, or a firewall service reloading, removes the table (F0).
      this.#every(WATCHDOG_MS, () => this.#watchTable());
      this.#every(REAPPLY_MS, () => this.#applyRules());
      this.#every(STOPPED_MS, () => this.#readStopped());
      this.#subscriptions.push(
        client.subscribe(busSubjects.firewallChanged(), z.unknown(), () => {
          this.#queueApply();
          return Promise.resolve();
        }),
      );
    }
    await Promise.all([this.#readHome(), this.#perimeter.refresh()]);
    this.#around = { ...this.#around, perimeter: this.#perimeter.value };
    if (this.#abilities.canAdmin) await this.#applyRules();
    this.#every(HOME_MS, () => this.#readHome());
    this.#every(PERIMETER_MS, () => this.#refreshPerimeter());
    let pending: NodeJS.Timeout | undefined;
    this.#subscriptions.push(
      client.subscribe(busSubjects.containerEvent(), containerEventSchema, () => {
        clearTimeout(pending);
        pending = setTimeout(() => void this.#refreshPerimeter(), 2000);
        return Promise.resolve();
      }),
    );
    if (!this.#abilities.canWatch) {
      logger.warn({ reason: this.#abilities.reason }, 'Netwatch cannot read the connections here');
      return;
    }
    this.#follower = new LineFollower({
      command: config.NETWATCH_CONNTRACK,
      args: ['-E', '-e', 'NEW,DESTROY', '-o', 'extended,id'],
      /**
       * Takes a line of the events.
       *
       * @param line - The line.
       */
      onLine: (line) => {
        void this.#onLine(line);
      },
      logger,
    });
    this.#follower.start();
    this.#every(config.NETWATCH_LIST_INTERVAL_MS, () => this.#list());
  }

  /**
   * Starts on a fake file.
   *
   * @param path - The file.
   * @returns Once running.
   */
  async #startFake(path: string): Promise<void> {
    const capture = await readFakeCapture(path);
    this.#fake = capture;
    this.#abilities = { canAdmin: true, canWatch: true, hasBytes: true, reason: null };
    this.#perimeter.set(capture.perimeter, 'host');
    this.#homeRanges = capture.home;
    this.#around = {
      perimeter: capture.perimeter,
      local: new Set(capture.local),
      home: rangeSet(capture.home),
    };
    let index = 0;
    this.#every(FAKE_LINE_MS, () => {
      const line = capture.lines[index % capture.lines.length];
      const pass = Math.floor(index / capture.lines.length);
      index += 1;
      if (line !== undefined) void this.#onLine(withPass(line, pass));
    });
  }

  /** Reads the rules again shortly: a burst of changes is one reading. */
  #queueApply(): void {
    clearTimeout(this.#applyDebounce);
    this.#applyDebounce = setTimeout(() => void this.#applyRules(), APPLY_DEBOUNCE_MS);
    this.#applyDebounce.unref();
  }

  /**
   * Ranges of the location data, read again only when the copy or the question changed.
   *
   * @param cache - What was read last.
   * @param key - The copy and the question.
   * @param read - Reads them.
   * @returns The ranges and the cache to keep.
   */
  async #cached<T>(
    cache: Cached<T> | null,
    key: string,
    read: () => Promise<T>,
  ): Promise<Cached<T>> {
    return cache?.key === key ? cache : { key, value: await read() };
  }

  /**
   * Reads the rules and the settings, builds the script and applies it. With `FIREWALL_OFF`, the firewall off, or
   * no database, the observation chain alone is applied. A reading that fails keeps the rules in place.
   *
   * @returns Once applied.
   */
  async #applyRules(): Promise<void> {
    if (!this.#abilities.canAdmin || this.#fake !== null) return;
    if (this.#isApplying) {
      this.#isApplyWaiting = true;
      return;
    }
    this.#isApplying = true;
    try {
      const script = await this.#scriptNow();
      if (script === null) return;
      const result = await this.#applier.apply(script.text);
      this.#isApplied = result.ok && script.hasRules;
      this.#applyError = result.error;
      if (!result.ok) {
        this.#options.logger.error({ reason: result.error }, 'Could not apply the firewall rules');
      }
    } finally {
      this.#isApplying = false;
      if (this.#isApplyWaiting) {
        this.#isApplyWaiting = false;
        this.#queueApply();
      }
    }
  }

  /**
   * The script the rules make now.
   *
   * @returns The script and whether it holds rules; null when the database could not be read.
   */
  async #scriptNow(): Promise<{ text: string; hasRules: boolean } | null> {
    const { config, db, geoipDir, logger } = this.#options;
    if (config.FIREWALL_OFF || db === undefined) return { text: watchScript(), hasRules: false };
    const now = new Date();
    let stored;
    try {
      stored = await readStored(db, now);
      this.#hasReadFailed = false;
    } catch (error) {
      this.#hasReadFailed = true;
      this.#applyError = 'Could not read the rules from the database';
      logger.warn({ err: error }, 'Could not read the firewall rules; the ones in place stay');
      return null;
    }
    const settings = validateSettings(stored.settings, now);
    if (!settings.isOn) {
      this.#blocking = [];
      return { text: watchScript(), hasRules: false };
    }
    const rules = validateRules(stored.rules, now, (id, why) => {
      logger.warn({ id, why }, 'A firewall rule was left out');
    });

    const version = await readCurrentVersion(geoipDir);
    const asns = [...new Set(rules.flatMap((rule) => (rule.asn === null ? [] : [rule.asn])))].sort(
      (a, b) => a - b,
    );
    this.#networks = await this.#cached(
      this.#networks,
      `${String(version)}|${asns.join(',')}`,
      async () => readNetworkRanges(geoipDir, version, new Set(asns), MAX_INTERVALS),
    );
    const used = [...this.#networks.value.values()].reduce((sum, list) => sum + list.length, 0);
    let countryRanges: string[] | null = null;
    if (settings.internet === 'countries') {
      this.#countries = await this.#cached(
        this.#countries,
        `${String(version)}|${[...settings.countries].sort().join(',')}`,
        async () => readCountryRanges(geoipDir, version, settings.countries, MAX_INTERVALS - used),
      );
      countryRanges = this.#countries.value;
      if (countryRanges === null && version !== null) {
        logger.warn(
          'Too many country ranges: the country rule waits on the ports other than the web',
        );
      }
    }

    const { plan, nextEnd, blocking } = planOf({
      rules,
      settings,
      home: this.#homeRanges,
      perimeter: this.#perimeter.value,
      countryRanges,
      networkRanges: this.#networks.value,
      now,
    });
    this.#blocking = blocking;
    clearTimeout(this.#endTimer);
    if (nextEnd !== null) {
      // A rule's end: the kernel drops its elements by itself; a smaller rule it held comes back here.
      this.#endTimer = setTimeout(
        () => void this.#applyRules(),
        Math.min(MAX_TIMER_MS, Math.max(1000, nextEnd.getTime() - now.getTime() + 1000)),
      );
      this.#endTimer.unref();
    }
    return { text: buildScript(plan), hasRules: true };
  }

  /**
   * Applies the rules again when the table was removed or changed, or when the last reading failed.
   *
   * @returns Once checked.
   */
  async #watchTable(): Promise<void> {
    if (this.#hasReadFailed) {
      await this.#applyRules();
      return;
    }
    if (!this.#isApplying) await this.#applier.watch();
  }

  /**
   * Counts what the firewall dropped since the last reading, by address and port, and which rule did.
   *
   * @returns Once counted.
   */
  async #readStopped(): Promise<void> {
    const sets = await Promise.all(
      ['stopped4', 'stopped6'].map(async (name) =>
        runCommand(
          this.#options.config.NETWATCH_NFT,
          ['-j', 'list', 'set', 'inet', 'nebulahome', name],
          {
            timeoutMs: 10_000,
          },
        ),
      ),
    );
    const entries = sets.flatMap((result) =>
      result.code === 0 ? parseStoppedSet(result.stdout) : [],
    );
    const { listening, published } = this.#perimeter.value;
    for (const entry of this.#stopped.take(entries)) {
      const key = `${entry.protocol}:${String(entry.port)}`;
      const owner = listening.get(key) ?? published.get(key) ?? null;
      this.#aggregator.stop(entry.remote, entry.protocol, entry.port, entry.packets, owner);
      const rule = this.#blocking.find((each) =>
        each.cidrs.some((cidr) => cidrContains(cidr, entry.remote)),
      );
      if (rule !== undefined)
        this.#hits.set(rule.id, (this.#hits.get(rule.id) ?? 0) + entry.packets);
    }
  }

  /**
   * Reads your network and the server's addresses again.
   *
   * @returns Once read.
   */
  async #readHome(): Promise<void> {
    const home = await readHome(this.#options.config.NETWATCH_PROC_DIR);
    const isChanged = home.ranges.join(',') !== this.#homeRanges.join(',');
    this.#homeRanges = home.ranges;
    this.#around = { ...this.#around, local: new Set(home.local), home: rangeSet(home.ranges) };
    if (isChanged) this.#queueApply();
  }

  /**
   * Reads the perimeter again.
   *
   * @returns Once read.
   */
  async #refreshPerimeter(): Promise<void> {
    const before = perimeterKey(this.#around.perimeter);
    await this.#perimeter.refresh();
    const isChanged = perimeterKey(this.#perimeter.value) !== before;
    this.#around = { ...this.#around, perimeter: this.#perimeter.value };
    if (isChanged) this.#queueApply();
  }

  /**
   * Takes one event line.
   *
   * @param line - The line.
   * @returns Once counted.
   */
  async #onLine(line: string): Promise<void> {
    const flow = parseFlowLine(line);
    if (flow === null) return;
    if (flow.event === 'destroy') {
      this.#aggregator.measure(flow, null);
      return;
    }
    if (flow.event !== 'new') return;
    const way = wayOf(flow, this.#around);
    if (way === null) return;
    const opener =
      way === 'out'
        ? this.#fake
          ? (this.#fake.openers.get(flow.orig.sport) ?? null)
          : await this.#perimeter.openerOf(flow)
        : null;
    const what = classify(flow, this.#around, opener);
    if (what) this.#aggregator.count(flow, what);
  }

  /**
   * Lists the open connections, for their bytes and for the flows whose NEW was lost.
   *
   * @returns Once measured.
   */
  async #list(): Promise<void> {
    if (this.#isListing) return;
    this.#isListing = true;
    try {
      const result = await runCommand(
        this.#options.config.NETWATCH_CONNTRACK,
        ['-L', '-o', 'extended,id'],
        {
          timeoutMs: 20_000,
        },
      );
      if (result.code !== 0) return;
      this.#aggregator.beginListing();
      for (const line of result.stdout.split('\n')) {
        const flow = parseFlowLine(line);
        // A flow first seen here going out is not looked up: who opened it is only known at its NEW.
        if (flow)
          this.#aggregator.measure(
            flow,
            wayOf(flow, this.#around) === 'in' ? classify(flow, this.#around, null) : null,
          );
      }
      this.#aggregator.endListing();
    } finally {
      this.#isListing = false;
    }
  }

  /** Hands `core` the summary of the window. */
  #flush(): void {
    const now = Date.now();
    const seconds = Math.max(1, Math.round((now - this.#windowStart) / 1000));
    this.#windowStart = now;
    const summary = this.#aggregator.flush(new Date(now), seconds);
    if (summary) this.#options.client.publish(busSubjects.firewallTraffic(), summary);
  }

  /** Says what `netwatch` can do here, whether the rules are in place, and what each rule stopped. */
  #publishStatus(): void {
    const hits = [...this.#hits].slice(0, 10_000).map(([id, count]) => ({ id, count }));
    this.#hits = new Map();
    const status: FirewallStatus = {
      at: new Date(),
      canAdmin: this.#abilities.canAdmin,
      canWatch: this.#abilities.canWatch,
      hasBytes: this.#abilities.hasBytes,
      network: this.#perimeter.network,
      isPaused: this.#options.config.FIREWALL_OFF,
      home: this.#homeRanges.slice(0, 64),
      reason: this.#abilities.reason,
      isApplied: this.#isApplied,
      applyError: this.#applyError,
      hits,
    };
    this.#options.client.publish(busSubjects.firewallStatus(), status);
  }
}
