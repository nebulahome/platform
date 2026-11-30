/**
 * The Activity list (HANDOFF_FIREWALL.md §10.1, board FW-Page): the last five minutes, one row per address. A row
 * stays where it is and counts up; a new address comes in at the top; an address quiet for five minutes leaves.
 * While paused, the list holds still and what arrives waits, counted, until Resume.
 */
import type { FirewallLive, FirewallLiveRow } from '@nebulahome/contracts';

/** The list as the page shows it. */
export type ActivityState = {
  /** The addresses, top first. */
  readonly order: readonly string[];
  readonly rows: ReadonlyMap<string, FirewallLiveRow>;
  readonly isPaused: boolean;
  /** What arrived while paused, in order. */
  readonly waiting: readonly FirewallLive[];
  /** Addresses that arrived while paused and are not in the list. */
  readonly newWhilePaused: number;
};

/** An empty list. */
export const EMPTY_ACTIVITY: ActivityState = {
  order: [],
  rows: new Map(),
  isPaused: false,
  waiting: [],
  newWhilePaused: 0,
};

/**
 * Lays a message over the list: changed rows in place, new addresses on top, gone ones out.
 *
 * @param state - The list.
 * @param live - What the server sent.
 * @returns The new list.
 */
function merge(state: ActivityState, live: FirewallLive): ActivityState {
  const rows = new Map(state.rows);
  let order = [...state.order];
  if (live.isFull) {
    const present = new Set(live.rows.map((row) => row.remote));
    order = order.filter((remote) => present.has(remote));
    for (const remote of rows.keys()) if (!present.has(remote)) rows.delete(remote);
  }
  // The newest first: of several new addresses, the one seen last ends on top.
  const fresh = live.rows
    .filter((row) => !rows.has(row.remote))
    .sort((a, b) => a.lastAt.getTime() - b.lastAt.getTime());
  for (const row of live.rows) rows.set(row.remote, row);
  for (const row of fresh) order.unshift(row.remote);
  for (const remote of live.removed) {
    rows.delete(remote);
  }
  if (live.removed.length > 0) {
    const gone = new Set(live.removed);
    order = order.filter((remote) => !gone.has(remote));
  }
  return { ...state, rows, order };
}

/**
 * Takes a message from the server.
 *
 * @param state - The list.
 * @param live - What arrived.
 * @returns The new list; while paused, the same rows and one more message waiting.
 */
export function takeLive(state: ActivityState, live: FirewallLive): ActivityState {
  if (!state.isPaused) return merge(state, live);
  const waiting = live.isFull ? [live] : [...state.waiting, live];
  const known = new Set(state.order);
  const fresh = new Set<string>();
  for (const message of waiting)
    for (const row of message.rows) if (!known.has(row.remote)) fresh.add(row.remote);
  return { ...state, waiting, newWhilePaused: fresh.size };
}

/**
 * Holds the list still, or lets it move again with everything that waited.
 *
 * @param state - The list.
 * @param isPaused - Whether to hold it.
 * @returns The new list.
 */
export function setPaused(state: ActivityState, isPaused: boolean): ActivityState {
  if (isPaused) return { ...state, isPaused: true };
  const resumed = state.waiting.reduce(merge, { ...state, isPaused: false });
  return { ...resumed, waiting: [], newWhilePaused: 0 };
}

/** Which rows a filter chip keeps. */
export type ActivityFilter = 'all' | 'lan' | 'internet' | 'stopped';

/**
 * Whether a row passes a filter.
 *
 * @param row - The row.
 * @param filter - The chip.
 * @returns True when shown.
 */
export function passesFilter(row: FirewallLiveRow, filter: ActivityFilter): boolean {
  switch (filter) {
    case 'lan':
      return row.outcome === 'lan';
    case 'internet':
      return row.outcome !== 'lan';
    case 'stopped':
      return row.outcome === 'stopped';
    default:
      return true;
  }
}

/**
 * A row's bars as of a moment: they end with the 30 seconds of its last connection, and slide left as time
 * passes without one.
 *
 * @param row - The row.
 * @param now - The moment.
 * @returns Ten counts, oldest first.
 */
export function barsAt(row: FirewallLiveRow, now: number): number[] {
  const shift = Math.max(0, Math.floor(now / 30_000) - Math.floor(row.lastAt.getTime() / 30_000));
  return [
    ...row.buckets.slice(Math.min(shift, row.buckets.length)),
    ...new Array<number>(Math.min(shift, 10)).fill(0),
  ];
}
