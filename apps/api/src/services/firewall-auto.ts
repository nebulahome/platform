/**
 * The firewall's automatic blocks (HANDOFF_FIREWALL.md §6.4, PLAN_FIREWALL.md F6.1). It counts, per address - an
 * IPv6 one as its /64 - the wrong passwords, the time an address keeps sending after being slowed down, and the
 * failed MQTT sign-ins; past the line the owner set, the address is blocked for a while. Each time it comes back
 * the block lasts longer: 15 minutes, 1 hour, 1 day, 1 week; 30 days without trouble and it starts again.
 *
 * Never blocked: your network, the addresses always allowed, and the address a trusted session or token was last
 * seen at. Nothing is blocked with the firewall off or paused.
 */
import { and, count, eq, gt } from 'drizzle-orm';

import { schema, type Database } from '@nebulahome/db';
import { addressKey, parseCidr } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import type { FirewallEventKind } from './firewall-events.js';
import type { AddressJudge } from './firewall-judge.js';

/** How long each step of the ladder blocks. */
export const AUTO_LADDER_MS = [900_000, 3_600_000, 86_400_000, 604_800_000] as const;

/** How long without trouble before an address starts again from the first step. */
const FORGIVEN_MS = 30 * 86_400_000;

/** The window wrong passwords and failed MQTT sign-ins are counted in. */
const WINDOW_MS = 600_000;

/** Failed MQTT sign-ins that block. */
const MQTT_LIMIT = 20;

/** How long an address keeps sending after its first 429 before it is blocked. */
const SLOWED_MS = 300_000;

/** A pause in the 429s that ends a burst. */
const BURST_GAP_MS = 60_000;

/** The most automatic blocks in force; past it, no new one is made (each is a rule netwatch applies). */
export const MAX_AUTO_BLOCKS = 1000;

/** The most addresses followed at once; past it, new ones are not counted. */
const MAX_FOLLOWED = 10_000;

/** Where the ladder and the blocks are kept. */
export type AutoStore = {
  /** The step an address reached and when. */
  readonly readStep: (key: string) => Promise<{ level: number; lastAt: Date } | null>;
  /** Writes the step it reaches now. */
  readonly writeStep: (key: string, level: number, at: Date) => Promise<void>;
  /** How many automatic blocks are in force. */
  readonly countActive: () => Promise<number>;
  /** Makes the automatic block; answers its id. */
  readonly addBlock: (block: {
    target: string;
    until: Date;
    note: string;
    level: number;
  }) => Promise<string>;
};

/**
 * The store in the database.
 *
 * @param db - The database.
 * @returns The store.
 */
export function databaseAutoStore(db: Database): AutoStore {
  const state = schema.system.firewallAutoState;
  const rules = schema.system.firewallRules;
  return {
    /**
     * Reads the step an address reached.
     *
     * @param key - The address or its /64.
     * @returns The step and when, or null.
     */
    readStep: async (key) => {
      const [row] = await db
        .select({ level: state.level, lastAt: state.lastAt })
        .from(state)
        .where(eq(state.address, key));
      return row ?? null;
    },
    /**
     * Writes the step an address reaches.
     *
     * @param key - The address or its /64.
     * @param level - The step.
     * @param at - When.
     */
    writeStep: async (key, level, at) => {
      await db
        .insert(state)
        .values({ address: key, level, lastAt: at })
        .onConflictDoUpdate({ target: state.address, set: { level, lastAt: at } });
    },
    /**
     * Counts the automatic blocks in force.
     *
     * @returns How many.
     */
    countActive: async () => {
      const [row] = await db
        .select({ value: count() })
        .from(rules)
        .where(and(eq(rules.kind, 'auto'), gt(rules.until, new Date())));
      return row?.value ?? 0;
    },
    /**
     * Makes the automatic block.
     *
     * @param block - What it names, until when, why and at which step.
     * @returns Its id.
     */
    addBlock: async (block) => {
      const [row] = await db
        .insert(rules)
        .values({
          kind: 'auto',
          target: block.target,
          scope: 'nebula',
          until: block.until,
          note: block.note,
          autoLevel: block.level,
        })
        .returning({ id: rules.id });
      if (row === undefined) throw new Error('The block was not made');
      return row.id;
    },
  };
}

/** What a block made automatically tells. */
export type AutoBlock = {
  readonly remote: string;
  readonly target: string;
  readonly ruleId: string;
  readonly until: Date;
  readonly level: number;
  readonly reason: string;
  readonly cause: 'passwords' | 'requests' | 'mqtt';
  readonly count: number;
};

/** What the automatic blocks need. */
export type FirewallAutoOptions = {
  readonly store: AutoStore;
  /** The firewall's last reading of its rules and settings. */
  readonly judge: () => AddressJudge | null;
  /** Whether `FIREWALL_OFF` pauses every rule. */
  readonly isPaused: () => boolean;
  /** Told of every block made, once it is in the database. */
  readonly onBlocked: (block: AutoBlock) => Promise<void>;
  readonly logger: PlatformLogger;
  readonly now?: () => number;
};

/** What is counted of one address. */
type Followed = {
  passwords: number[];
  mqtt: number[];
  slowedFirst: number | null;
  slowedLast: number;
};

/** Counts what addresses do wrong, and blocks them for a while. */
export class FirewallAuto {
  readonly #options: FirewallAutoOptions;
  readonly #now: () => number;
  readonly #followed = new Map<string, Followed>();
  readonly #blocking = new Set<string>();

  /**
   * Remembers where to keep the blocks.
   *
   * @param options - The store, the rules and what to tell.
   */
  constructor(options: FirewallAutoOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  /**
   * Notes an event of an address, and blocks it when it went past the line.
   *
   * @param kind - What happened.
   * @param remote - The address, canonical.
   * @param details - What was kept with it.
   * @returns Once any block is made.
   */
  async note(
    kind: FirewallEventKind,
    remote: string | null,
    details: Readonly<Record<string, unknown>> = {},
  ): Promise<void> {
    if (remote === null) return;
    // A socket's first message fails with a token gone stale after a sleep: nothing to guess, nothing to count.
    if (details['via'] === 'websocket') return;
    if (kind !== 'sign_in_failed' && kind !== 'mqtt_sign_in_failed' && kind !== 'slowed_down')
      return;
    const judge = this.#options.judge();
    if (judge === null || !judge.isOn || this.#options.isPaused()) return;
    if (judge.isHome(remote) || judge.trustedAt(remote) !== null) return;
    if (judge.rulesFor(remote).length > 0) return;
    const key = addressKey(remote);
    if (key === null || this.#blocking.has(key)) return;
    // An IPv6 address is blocked as its /64: never one a trusted session was last seen in.
    if (judge.isTrustedWithin(parseCidr(key)?.text ?? key)) return;

    const now = this.#now();
    let followed = this.#followed.get(key);
    if (followed === undefined) {
      if (this.#followed.size >= MAX_FOLLOWED) this.#prune(now);
      if (this.#followed.size >= MAX_FOLLOWED) return;
      followed = { passwords: [], mqtt: [], slowedFirst: null, slowedLast: 0 };
      this.#followed.set(key, followed);
    }

    const { autoPasswords, autoRequests, autoMqtt } = judge.settings;
    let reason: string | null = null;
    let cause: AutoBlock['cause'] = 'passwords';
    let count = 0;
    if (kind === 'sign_in_failed' && autoPasswords.enabled) {
      followed.passwords = [...followed.passwords.filter((at) => now - at < WINDOW_MS), now];
      if (followed.passwords.length >= autoPasswords.threshold) {
        reason = `${String(followed.passwords.length)} wrong passwords in 10 minutes`;
        count = followed.passwords.length;
      }
    } else if (kind === 'mqtt_sign_in_failed' && autoMqtt.enabled) {
      followed.mqtt = [...followed.mqtt.filter((at) => now - at < WINDOW_MS), now];
      if (followed.mqtt.length >= MQTT_LIMIT) {
        reason = `${String(followed.mqtt.length)} failed MQTT sign-ins in 10 minutes`;
        cause = 'mqtt';
        count = followed.mqtt.length;
      }
    } else if (kind === 'slowed_down' && autoRequests.enabled) {
      if (followed.slowedFirst === null || now - followed.slowedLast > BURST_GAP_MS) {
        followed.slowedFirst = now;
      }
      followed.slowedLast = now;
      if (now - followed.slowedFirst >= SLOWED_MS) {
        reason = 'It kept sending after being slowed down for 5 minutes';
        cause = 'requests';
      }
    }
    if (reason === null) return;

    this.#followed.delete(key);
    this.#blocking.add(key);
    try {
      await this.#block(remote, key, { reason, cause, count }, now);
    } catch (error) {
      this.#options.logger.warn(
        { err: error, address: key },
        'Could not block an address automatically',
      );
    } finally {
      this.#blocking.delete(key);
    }
  }

  /**
   * Blocks an address for the step of the ladder it reached.
   *
   * @param remote - The address.
   * @param key - Its address or /64.
   * @param why - Why: the rule's note, the cause and its count.
   * @param now - The moment.
   * @returns Once blocked and told.
   */
  async #block(
    remote: string,
    key: string,
    why: Pick<AutoBlock, 'reason' | 'cause' | 'count'>,
    now: number,
  ): Promise<void> {
    const { store } = this.#options;
    if ((await store.countActive()) >= MAX_AUTO_BLOCKS) {
      this.#options.logger.warn(
        { address: key },
        'Too many automatic blocks in force: this one is not made',
      );
      return;
    }
    const step = await store.readStep(key);
    const level =
      step === null || now - step.lastAt.getTime() >= FORGIVEN_MS
        ? 0
        : Math.min(step.level + 1, AUTO_LADDER_MS.length - 1);
    const until = new Date(now + (AUTO_LADDER_MS[level] ?? AUTO_LADDER_MS[0]));
    await store.writeStep(key, level, new Date(now));
    const target = parseCidr(key)?.text ?? key;
    const ruleId = await store.addBlock({ target, until, note: why.reason, level });
    this.#options.logger.info({ address: key, level, until }, 'Blocked an address automatically');
    await this.#options.onBlocked({ remote, target: key, ruleId, until, level, ...why });
  }

  /**
   * Forgets the addresses with nothing left to count.
   *
   * @param now - The moment.
   */
  #prune(now: number): void {
    for (const [key, followed] of this.#followed) {
      const isQuiet =
        followed.passwords.every((at) => now - at >= WINDOW_MS) &&
        followed.mqtt.every((at) => now - at >= WINDOW_MS) &&
        now - followed.slowedLast > BURST_GAP_MS;
      if (isQuiet) this.#followed.delete(key);
    }
  }
}
