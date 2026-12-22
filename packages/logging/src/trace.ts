/**
 * One trace id for every line a piece of work writes, however deep in the code it is written.
 *
 * The id is kept beside the work rather than handed from function to function: whatever runs inside
 * {@link runWithTrace} - the awaits after it, the timers it sets, a logger made for a device long
 * before - finds it, and `createLogger` puts it on the line. Handed along by hand it reached a line
 * in twenty; the rest could not be put back together with what caused them.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

/** The trace id of the work running now. */
const current = new AsyncLocalStorage<string>();

/**
 * Runs a piece of work under a trace id.
 *
 * @param traceId - The id of the request, command or job.
 * @param work - The work.
 * @returns What the work returns.
 */
export function runWithTrace<TResult>(traceId: string, work: () => TResult): TResult {
  return current.run(traceId, work);
}

/**
 * The trace id of the work running now.
 *
 * @returns The id; undefined outside {@link runWithTrace}.
 */
export function currentTraceId(): string | undefined {
  return current.getStore();
}
