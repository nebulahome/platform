/**
 * `netwatch` at work (HANDOFF_FIREWALL.md §6.3): it follows conntrack's events, lists the open connections every
 * few seconds for their bytes, tells Nebula's apart, and every few seconds hands `core` the summary. Every 30
 * seconds it says what it can do here. It decides nothing; the rules come with PLAN_FIREWALL.md F5.
 */
import type { BusClient, BusSubscription } from '@nebulahome/bus';
import { busSubjects, containerEventSchema, type FirewallStatus } from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import { classify, TrafficAggregator, wayOf, type Surroundings } from './aggregate.js';
import type { NetwatchConfig } from './config.js';
import { parseFlowLine } from './conntrack/parse.js';
import { LineFollower, runCommand } from './conntrack/runner.js';
import { readFakeCapture, withPass, type FakeCapture } from './fake.js';
import { ensureWatchChain, probeKernel, type KernelAbilities } from './kernel.js';
import { PerimeterWatch } from './perimeter.js';
import { rangeSet, readHome } from './proc/home.js';

/** How often the perimeter, your network and the status are read again or said. */
const PERIMETER_MS = 30_000;
const HOME_MS = 60_000;
const STATUS_MS = 30_000;

/** How often the fake source plays one line. */
const FAKE_LINE_MS = 400;

/** What the service is built from. */
export type NetwatchServiceOptions = {
  readonly config: NetwatchConfig;
  readonly client: BusClient;
  readonly logger: PlatformLogger;
};

/** `netwatch`. */
export class NetwatchService {
  readonly #options: NetwatchServiceOptions;
  readonly #aggregator = new TrafficAggregator();
  readonly #perimeter: PerimeterWatch;
  #around: Surroundings;
  #homeRanges: readonly string[] = [];
  #abilities: KernelAbilities = { canAdmin: false, canWatch: false, hasBytes: false, reason: null };
  #fake: FakeCapture | null = null;
  #follower: LineFollower | undefined;
  #timers: NodeJS.Timeout[] = [];
  #subscriptions: BusSubscription[] = [];
  #windowStart = Date.now();
  #isListing = false;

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
      await this.#ensureChain();
      // A `flush ruleset` from the computer, or a firewall service reloading, removes the table (F0).
      this.#every(PERIMETER_MS, () => this.#ensureChain());
    }
    await Promise.all([this.#readHome(), this.#perimeter.refresh()]);
    this.#around = { ...this.#around, perimeter: this.#perimeter.value };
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

  /**
   * Puts the observation chain in place, unless it is there.
   *
   * @returns Once checked.
   */
  async #ensureChain(): Promise<void> {
    if (!(await ensureWatchChain(this.#options.config.NETWATCH_NFT))) {
      this.#options.logger.warn('Could not put the observation chain in place');
    }
  }

  /**
   * Reads your network and the server's addresses again.
   *
   * @returns Once read.
   */
  async #readHome(): Promise<void> {
    const home = await readHome(this.#options.config.NETWATCH_PROC_DIR);
    this.#homeRanges = home.ranges;
    this.#around = { ...this.#around, local: new Set(home.local), home: rangeSet(home.ranges) };
  }

  /**
   * Reads the perimeter again.
   *
   * @returns Once read.
   */
  async #refreshPerimeter(): Promise<void> {
    await this.#perimeter.refresh();
    this.#around = { ...this.#around, perimeter: this.#perimeter.value };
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

  /** Says what `netwatch` can do here. */
  #publishStatus(): void {
    const status: FirewallStatus = {
      at: new Date(),
      canAdmin: this.#abilities.canAdmin,
      canWatch: this.#abilities.canWatch,
      hasBytes: this.#abilities.hasBytes,
      network: this.#perimeter.network,
      isPaused: this.#options.config.FIREWALL_OFF,
      home: this.#homeRanges.slice(0, 64),
      reason: this.#abilities.reason,
    };
    this.#options.client.publish(busSubjects.firewallStatus(), status);
  }
}
