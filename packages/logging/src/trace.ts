/**
 * One trace id for every line a piece of work writes, however deep in the code it is written.
 *
 * The id is kept beside the work rather than handed from function to function: whatever runs inside
 * {@link runWithTrace} - the awaits after it, the timers it sets, a logger made for a device long
 * before - finds it, and `createLogger` puts it on the line. Handed along by hand it reached a line
 * in twenty; the rest could not be put back together with what caused them.
 *
 * What a piece of work starts can outlive it by weeks: a device's socket, opened in the request that
 * added the device. So the id is good while the work runs and a little after, for what it set going;
 * from then on what is left of it is nobody's work, and has no id.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

/** How long after a piece of work ended its id still holds, in milliseconds. */
const AFTER_MS = 30_000;

/** A piece of work. */
type Work = {
  readonly traceId: string;

  /** When it ended, in milliseconds; null while it runs. */
  endedAt: number | null;
};

/** The work running now. */
const current = new AsyncLocalStorage<Work>();

/**
 * Runs a piece of work under a trace id.
 *
 * @param traceId - The id of the request, command or job.
 * @param work - The work.
 * @param end - Settles when the work ends, for one that goes on after `work` returned; the promise
 * `work` returns otherwise.
 * @returns What the work returns.
 */
export function runWithTrace<TResult>(
  traceId: string,
  work: () => TResult,
  end?: Promise<unknown>,
): TResult {
  const running: Work = { traceId, endedAt: null };

  /** Notes that it ended. */
  const close = (): void => {
    running.endedAt = Date.now();
  };

  return current.run(running, () => {
    try {
      const result = work();

      Promise.resolve(end ?? result).then(close, close);

      return result;
    } catch (error: unknown) {
      close();

      throw error;
    }
  });
}

/**
 * The trace id of the work running now.
 *
 * @returns The id; undefined outside {@link runWithTrace}, and in what a piece of work left behind.
 */
export function currentTraceId(): string | undefined {
  const work = current.getStore();

  return work === undefined || (work.endedAt !== null && Date.now() - work.endedAt > AFTER_MS)
    ? undefined
    : work.traceId;
}
