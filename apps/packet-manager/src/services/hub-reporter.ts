/**
 * Reporting installs to the Community Hub: how the Hub counts how many houses installed a package
 * or an integration (the Hub's ARCHITECTURE.md 10).
 *
 * The house registers once per Hub, the first time it has something to report: a proof of work,
 * then a token the Hub shows that once, kept sealed in `system.community_hub_installations` and
 * sent with every report after - one token for the whole house, whatever it installs - and, on
 * every start, with the release the house runs, so the Hub follows its updates. Only
 * releases of the index are reported, an install or an update each; a file of the local folder,
 * a reinstall of the same version and anything installed while reports are off are not.
 *
 * Reports are best-effort and never hold an install up: events wait in memory and go in batches a
 * moment later, again a minute later when the Hub cannot be reached - twice as long after each
 * attempt that fails in a row, up to an hour, so a Hub that keeps refusing a registration is not
 * sent a proof of work every minute - and a token the Hub refuses - revoked, or a Hub whose
 * database was emptied - is forgotten and the house registers again. A
 * batch the Hub refuses for good - a house it blocked, events it cannot read - is dropped rather
 * than sent every minute ahead of the rest. What waits is sent on shutdown, briefly; a report lost
 * to a restart only makes the Hub's count one smaller.
 *
 * When the Hub has install reports or registration switched off for now (`503 FEATURE_DISABLED`),
 * the whole queue is dropped and nothing is tried again: the Hub counts only what happens once
 * the feature is back, so an event that waited would be a count it does not want. A later install
 * is sent as usual, and dropped again while the feature is still off.
 */
import { openSecret, sealSecret } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import type { HubInstallationStore } from '../persistence/hub-installations.js';

import { SwitchedOffError, type CommunityHubClient, type HubInstallEvent } from './hub-client.js';
import { solveChallenge } from './proof-of-work.js';

/** How long after an install its report goes: the next install of a plan joins the batch. */
const BATCH_DELAY_MS = 2000;

/** How long before a report the Hub could not take is tried again, the first time. */
const RETRY_MS = 60_000;

/** The longest wait between attempts, however many failed. */
const MAXIMUM_RETRY_MS = 3_600_000;

/** The most events one report carries, as the Hub takes them. */
const BATCH_LIMIT = 100;

/** The most events kept waiting: past it, the oldest are dropped. */
const QUEUE_LIMIT = 1000;

/** What reports an install: the reporter, or nothing in a test. */
export type InstallReporter = {
  readonly report: (event: HubInstallEvent) => void;
};

/** What the reporter needs. */
export type HubReporterOptions = {
  readonly hub: CommunityHubClient;
  readonly store: HubInstallationStore;
  readonly secretsKey: Buffer;

  /**
   * The release the house runs, `NEBULA_VERSION` (`2026.11.0`): the Hub records it at registration
   * and is told again on every start, so it follows the house's updates.
   */
  readonly platformVersion: string;
  readonly logger: PlatformLogger;

  /** Whether reports are sent at all: `COMMUNITY_HUB_REPORT_INSTALLS`. */
  readonly isEnabled: boolean;

  /** How long a batch waits, and a failed one before it is tried again; for a test. */
  readonly batchDelayMs?: number;
  readonly retryMs?: number;
};

/** The house's install reports, sent in batches. */
export class HubReporter implements InstallReporter {
  readonly #options: HubReporterOptions;
  readonly #queue: HubInstallEvent[] = [];
  readonly #abort = new AbortController();
  #timer: NodeJS.Timeout | undefined;
  #flushing: Promise<void> | undefined;

  /** How many attempts in a row failed: each doubles the wait before the next. */
  #failures = 0;

  /**
   * Makes a reporter that holds nothing yet.
   *
   * @param options - The Hub, where the token is kept, the key that seals it.
   */
  public constructor(options: HubReporterOptions) {
    this.#options = options;
  }

  /**
   * Tells the Hub the release the house runs now, when the house is registered there already: a
   * restart is what an update brings. Best-effort; a token the Hub no longer takes is forgotten,
   * so the next report registers the house again.
   *
   * @returns Once the Hub answered, or could not be asked.
   */
  public async start(): Promise<void> {
    const { hub, store, secretsKey, logger } = this.#options;

    if (!this.#options.isEnabled || hub.url === undefined) {
      return;
    }

    try {
      const known = await store.get(hub.url);

      if (known === undefined) {
        return;
      }

      const outcome = await hub.updateInstallation(
        openSecret(known.token, secretsKey),
        this.#options.platformVersion,
      );

      // 'switched-off' changes nothing here: the release is told again on the next start.
      if (outcome === 'token-refused') {
        await store.remove(hub.url, known.installationId);
      }
    } catch (error: unknown) {
      logger.debug({ err: error }, 'Could not tell the Community Hub the release the house runs');
    }
  }

  /**
   * Reports an install, a moment later with whatever joins it.
   *
   * @param event - What was installed or updated.
   */
  public report(event: HubInstallEvent): void {
    if (!this.#options.isEnabled || this.#options.hub.url === undefined) {
      return;
    }

    this.#queue.push(event);

    if (this.#queue.length > QUEUE_LIMIT) {
      this.#queue.splice(0, this.#queue.length - QUEUE_LIMIT);
    }

    this.#schedule(this.#options.batchDelayMs ?? BATCH_DELAY_MS);
  }

  /**
   * Sends what waits now, rather than when its timer fires; for a test and for shutdown.
   *
   * @returns Once the attempt is over, whatever came of it.
   */
  public async flush(): Promise<void> {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#flushing ??= this.#send().finally(() => {
      this.#flushing = undefined;
    });

    await this.#flushing;
  }

  /** Stops sending: what waits is dropped, and a proof of work under way is given up. */
  public stop(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#abort.abort();
    this.#queue.length = 0;
  }

  /**
   * Sends what waits after a delay, unless a send is already due sooner.
   *
   * @param delayMs - How long to wait.
   */
  #schedule(delayMs: number): void {
    if (this.#timer !== undefined || this.#abort.signal.aborted) {
      return;
    }

    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.flush();
    }, delayMs);
    this.#timer.unref();
  }

  /**
   * Sends every waiting event, a batch at a time, registering the house first if it must.
   *
   * @returns Once they are sent, or the attempt failed and another is scheduled.
   */
  async #send(): Promise<void> {
    const { hub, logger } = this.#options;
    let isRenewed = false;

    while (this.#queue.length > 0 && !this.#isStopped()) {
      const batch = this.#queue.slice(0, BATCH_LIMIT);

      try {
        // One batch after another: a refused token is renewed before the next goes.
        // eslint-disable-next-line no-await-in-loop -- see above
        const { token, installationId } = await this.#token();
        // eslint-disable-next-line no-await-in-loop -- see above
        const outcome = await hub.reportInstalls(token, batch);

        if (outcome !== 'token-refused') {
          // The Hub took the house's token: the next failure waits a minute again.
          this.#failures = 0;
        }

        if (outcome === 'switched-off') {
          this.#dropSwitchedOff();

          return;
        }

        if (outcome === 'refused') {
          // A house the Hub blocked, or events it cannot read: sent again, they would only hold
          // up every report after them.
          this.#queue.splice(0, batch.length);
          logger.warn({ events: batch.length }, 'The Community Hub refused installs; dropped');
          continue;
        }

        if (outcome === 'token-refused') {
          // eslint-disable-next-line no-await-in-loop -- see above
          await this.#options.store.remove(hub.url ?? '', installationId);

          // Once per attempt: a house the Hub blocks is refused again, and waits for the retry.
          if (isRenewed) {
            throw new Error('The Community Hub refused the house again after it registered');
          }

          logger.warn({ hub: hub.url }, 'The Community Hub refused the house: registering again');
          isRenewed = true;
          continue;
        }

        this.#queue.splice(0, batch.length);
        logger.debug({ events: batch.length }, 'Reported installs to the Community Hub');
      } catch (error: unknown) {
        if (this.#isStopped()) {
          return;
        }

        // Registration switched off: the same as reports switched off.
        if (error instanceof SwitchedOffError) {
          this.#dropSwitchedOff();

          return;
        }

        const retryMs = Math.min(
          (this.#options.retryMs ?? RETRY_MS) * 2 ** this.#failures,
          MAXIMUM_RETRY_MS,
        );

        this.#failures += 1;
        logger.warn(
          { err: error, events: this.#queue.length, retryMs },
          'Could not report installs to the Community Hub; trying again later',
        );
        this.#reschedule(retryMs);

        return;
      }
    }
  }

  /**
   * Drops every waiting event, with no retry: the Hub has the feature switched off and counts only
   * what happens once it is back.
   */
  #dropSwitchedOff(): void {
    this.#options.logger.info(
      { events: this.#queue.length },
      'The Community Hub has install reports switched off for now; dropped',
    );
    this.#queue.length = 0;
    this.#failures = 0;
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  /**
   * Sends what waits after a delay, in place of any send already due: the wait after a failure
   * outranks the short one a new event asked for.
   *
   * @param delayMs - How long to wait.
   */
  #reschedule(delayMs: number): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#schedule(delayMs);
  }

  /**
   * Says whether the reporter was stopped, as it stands now rather than when a loop began.
   *
   * @returns True once {@link stop} ran.
   */
  #isStopped(): boolean {
    return this.#abort.signal.aborted;
  }

  /**
   * The house's token at the Hub, registering the house when it has none.
   *
   * @returns The token, in the clear, and the installation it is of.
   */
  async #token(): Promise<{ token: string; installationId: string }> {
    const { hub, store, secretsKey, logger } = this.#options;
    const url = hub.url ?? '';
    const known = await store.get(url);

    if (known !== undefined) {
      return { token: openSecret(known.token, secretsKey), installationId: known.installationId };
    }

    const { challenge, difficultyBits } = await hub.challenge();
    const solution = await solveChallenge(challenge, difficultyBits, this.#abort.signal);
    const registered = await hub.register({
      challenge,
      solution,
      platformVersion: this.#options.platformVersion,
    });

    await store.save({
      hubUrl: url,
      installationId: registered.id,
      token: sealSecret(registered.token, secretsKey),
    });
    logger.info(
      { hub: url, installation: registered.id },
      'Registered the house at the Community Hub',
    );

    return { token: registered.token, installationId: registered.id };
  }
}
