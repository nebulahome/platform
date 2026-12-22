/**
 * Following how much there is to write.
 *
 * `api` says it on every change and every minute, so a service that starts later is told without
 * asking. Each side stops a recording by itself when its time is up: `api` may be gone by then.
 */
import {
  busSubjects,
  logPolicySchema,
  PINO_LEVEL_BY_NAME,
  type LogLevel,
  type LogPolicy,
  type LogSource,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { BusClient, BusSubscription } from './client.js';

/** The longest a timer can wait; a longer one would fire at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** Whether every step of a source is to be written. */
export type IsEveryStepOf = (source: Pick<LogSource, 'kind' | 'id'>) => boolean;

/**
 * Whether a policy asks for every step of a source.
 *
 * @param policy - The policy.
 * @param source - The source.
 * @param now - The moment, in milliseconds.
 * @returns True when it does.
 */
export function asksEveryStep(
  policy: LogPolicy,
  source: Pick<LogSource, 'kind' | 'id'>,
  now: number,
): boolean {
  const { recording } = policy;

  return (
    policy.level === 'debug' ||
    (recording !== null &&
      recording.kind === source.kind &&
      recording.id === source.id &&
      recording.until.getTime() > now)
  );
}

/**
 * Applies a policy to loggers, now and when its recording ends.
 */
export class LogPolicyFollower {
  readonly #apply: (isEveryStepOf: IsEveryStepOf) => void;
  #timer: NodeJS.Timeout | undefined;

  /**
   * Prepares it.
   *
   * @param apply - Sets the levels, from which sources are to write every step.
   */
  public constructor(apply: (isEveryStepOf: IsEveryStepOf) => void) {
    this.#apply = apply;
  }

  /**
   * Takes a policy.
   *
   * @param policy - The policy.
   */
  public take(policy: LogPolicy): void {
    clearTimeout(this.#timer);
    this.#apply((source) => asksEveryStep(policy, source, Date.now()));

    const left = (policy.recording?.until.getTime() ?? 0) - Date.now();

    if (left > 0) {
      this.#timer = setTimeout(
        () => {
          this.take({ ...policy, recording: null });
        },
        Math.min(left, LONGEST_TIMER_MS),
      );
      this.#timer.unref();
    }
  }
}

/**
 * Sets a logger to write every step, or what it was made to write.
 *
 * @param logger - The logger.
 * @param usual - The level it was made with.
 * @param isEveryStep - Whether to write every step.
 */
export function setEveryStep(logger: PlatformLogger, usual: string, isEveryStep: boolean): void {
  // One made to write as much or more already - by a developer - is left as it is.
  const isMore = PINO_LEVEL_BY_NAME[usual as LogLevel] > PINO_LEVEL_BY_NAME.debug;

  logger.level = isEveryStep && isMore ? 'debug' : usual;
}

/**
 * Follows the policy for one service's logger.
 *
 * @param client - The bus.
 * @param logger - The service's logger; its children follow.
 * @param source - Who the service is, as its lines say it.
 * @param more - Applies it to the loggers of what the service runs for others.
 * @returns The subscription.
 */
export function followLogPolicy(
  client: BusClient,
  logger: PlatformLogger,
  source: Pick<LogSource, 'kind' | 'id'>,
  more?: (isEveryStepOf: IsEveryStepOf, usual: string) => void,
): BusSubscription {
  const usual = logger.level;
  const follower = new LogPolicyFollower((isEveryStepOf) => {
    setEveryStep(logger, usual, isEveryStepOf(source));
    more?.(isEveryStepOf, usual);
  });

  return client.subscribe(busSubjects.logPolicy(), logPolicySchema, (policy) => {
    follower.take(policy);
  });
}
