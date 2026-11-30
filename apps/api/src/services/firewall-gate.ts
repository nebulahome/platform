/**
 * The firewall at the API's door (HANDOFF_FIREWALL.md §6.4 "Web", PLAN_FIREWALL.md F5.4). The kernel lets every
 * address reach the web interface's ports; who gets an answer is decided here, on the real address, before the
 * credential is checked: a blocked address is refused, and so is a country the house does not admit unless the
 * session or token is trusted. Behind a proxy or a tunnel this is the only place a block holds.
 *
 * It answers from memory - the rules, settings and trusted sessions read once and again on every change and every
 * 30 seconds - so a call costs no query. Until the first reading it lets everything through: the kernel's rules
 * are what keeps addresses out, this only adds to them.
 */
import type { FastifyRequest } from 'fastify';

import { FirewallError, type Identity } from '@nebulahome/contracts';
import { normalizeIp, type GeoLookup } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import type { AddressJudge } from './firewall-judge.js';

/** What the door says to an address before it knows who is calling. */
export type GateVerdict = 'pass' | 'blocked' | 'country';

/** How often the rules are read again, for the ones that end and a firewall that turns back on. */
const RELOAD_MS = 30_000;

/** What the gate needs. */
export type FirewallGateOptions = {
  /** Reads the rules, settings and trusted sessions. */
  readonly read: () => Promise<AddressJudge>;
  readonly geo: GeoLookup;
  /** Whether `FIREWALL_OFF` pauses every rule. */
  readonly isPaused: () => boolean;
  /** Turns the firewall back on once a while off has passed. */
  readonly onOffEnded?: () => Promise<void>;
  /** Told of every new reading: the trusted proxies come with the settings. */
  readonly onRead?: (judge: AddressJudge) => void;
  readonly logger: PlatformLogger;
};

/** Decides, for each call to the API, whether its address gets an answer. */
export class FirewallGate {
  readonly #options: FirewallGateOptions;
  #judge: AddressJudge | null = null;
  #timer: NodeJS.Timeout | undefined;

  /**
   * Remembers where to read.
   *
   * @param options - The reader, the lookups and the pause.
   */
  constructor(options: FirewallGateOptions) {
    this.#options = options;
  }

  /**
   * Reads the rules again; a failed read keeps the last one.
   *
   * @returns Once read.
   */
  async reload(): Promise<void> {
    try {
      this.#judge = await this.#options.read();
      this.#options.onRead?.(this.#judge);
    } catch (error) {
      this.#options.logger.warn({ err: error }, 'Could not read the firewall rules');
    }
  }

  /**
   * The last reading of the rules, or null before the first.
   *
   * @returns The reading.
   */
  get judge(): AddressJudge | null {
    return this.#judge;
  }

  /**
   * Uses a reading made elsewhere (tests).
   *
   * @param judge - The reading.
   */
  use(judge: AddressJudge): void {
    this.#judge = judge;
  }

  /** Reads now and every 30 seconds, turning the firewall back on when a while off has passed. */
  start(): void {
    /** One round. */
    const tick = async (): Promise<void> => {
      await this.reload();
      const judge = this.#judge;
      if (judge !== null && !judge.settings.enabled && judge.isOn) {
        await this.#options.onOffEnded?.().catch((error: unknown) => {
          this.#options.logger.warn({ err: error }, 'Could not turn the firewall back on');
        });
      }
    };
    void tick();
    this.#timer = setInterval(() => void tick(), RELOAD_MS);
    this.#timer.unref();
  }

  /** Stops reading. */
  stop(): void {
    clearInterval(this.#timer);
  }

  /**
   * What the door says to an address, before the credential is read.
   *
   * @param ip - The caller's address.
   * @returns Pass; blocked by a rule; or stopped by the country rule unless the session turns out trusted.
   */
  screen(ip: string | undefined): GateVerdict {
    const judge = this.#judge;
    const remote = normalizeIp(ip);
    if (judge === null || this.#options.isPaused() || !judge.isOn) return 'pass';
    // An address that does not parse - a tunnel passing on something odd - is of no known country.
    if (remote === null) return judge.isCountryStopped(null) ? 'country' : 'pass';
    if (judge.isHome(remote)) return 'pass';
    const [rule] = judge.rulesFor(remote, 'web');
    if (rule !== undefined) return rule.kind === 'allow' ? 'pass' : 'blocked';
    return judge.isCountryStopped(this.#options.geo.country(remote)) ? 'country' : 'pass';
  }

  /**
   * Whether a session or a token passes the country rule.
   *
   * @param identity - Who is calling.
   * @returns True when it is trusted.
   */
  isTrusted(identity: Pick<Identity, 'sessionId' | 'accessTokenId'>): boolean {
    const judge = this.#judge;
    return (
      judge !== null &&
      (judge.isTrusted('session', identity.sessionId) ||
        judge.isTrusted('token', identity.accessTokenId))
    );
  }

  /**
   * Lets a call whose identity was learnt after the door through, or not: a refresh, a socket's first message, a
   * container's page. Only a call the country rule stopped at the door is checked again.
   *
   * @param request - The call.
   * @param identity - Who it turned out to be.
   * @throws {FirewallError} When its country is not admitted and it is not trusted.
   */
  admit(request: FastifyRequest, identity: Pick<Identity, 'sessionId' | 'accessTokenId'>): void {
    if (request.firewallCountry === true && !this.isTrusted(identity)) refuse(request, 'country');
  }
}

/**
 * Refuses a call, and marks it for the firewall's events.
 *
 * @param request - The call.
 * @param reason - A rule, or the country rule.
 * @throws {FirewallError} Always.
 */
export function refuse(request: FastifyRequest, reason: 'rule' | 'country'): never {
  request.firewallStopped = reason;
  throw new FirewallError(
    reason === 'rule'
      ? 'The firewall blocks this address'
      : 'The firewall does not let this country in',
    { details: { reason } },
  );
}
