/**
 * What the log is narrowed to, as its address keeps it.
 */
import { LOG_PERIODS, LOG_VIEW_LEVELS, type LogViewLevel } from '@nebulahome/contracts';

import { readChoice, type ListCodec } from '@/lib/use-list-state';
import type { LogSelection } from '@/logs/api';

/** The three ways the page shows the log. */
export const LOG_VIEWS = ['problems', 'lines', 'live'] as const;

/** A way the page shows the log. */
export type LogView = (typeof LOG_VIEWS)[number];

/** What the page shows. */
export type LogFilter = LogSelection & {
  readonly view: LogView;

  /** The problem that is open. */
  readonly open: string;
};

/** The log as it opens. */
export const WHOLE_LOG: LogFilter = {
  view: 'problems',
  period: '24h',
  from: '',
  to: '',
  levels: [],
  sources: [],
  instance: '',
  trace: '',
  q: '',
  open: '',
};

/** The levels that are problems. */
export const PROBLEM_LEVELS = ['error', 'warning'] as const satisfies readonly LogViewLevel[];

/** The words an address may hold as they are. */
const WORDS = ['instance', 'trace', 'q', 'open'] as const;

/**
 * Reads a moment.
 *
 * @param params - The query as it stands.
 * @param key - Which entry.
 * @returns It in ISO form; nothing when it is no moment.
 */
function readMoment(params: URLSearchParams, key: string): string {
  const time = Date.parse(params.get(key) ?? '');

  return Number.isNaN(time) ? '' : new Date(time).toISOString();
}

/** How the filter lives in the address. */
export const LOG_CODEC: ListCodec<LogFilter> = {
  keys: ['view', 'period', 'from', 'to', 'level', 'source', ...WORDS],
  momentary: ['from', 'to', 'instance', 'trace', 'open'],

  /**
   * Reads the filter.
   *
   * @param params - The query as it stands.
   * @returns The filter; anything unknown is left out.
   */
  read: (params) => {
    const levels = new Set((params.get('level') ?? '').split(','));

    return {
      view: readChoice(params, 'view', LOG_VIEWS, WHOLE_LOG.view),
      period: readChoice(params, 'period', LOG_PERIODS, WHOLE_LOG.period),
      from: readMoment(params, 'from'),
      to: readMoment(params, 'to'),
      levels: LOG_VIEW_LEVELS.filter((level) => levels.has(level)),
      sources: [...new Set((params.get('source') ?? '').split(','))].filter((key) =>
        /^(?:service|integration|package|browser):./u.test(key),
      ),
      instance: (params.get('instance') ?? '').slice(0, 200),
      trace: (params.get('trace') ?? '').slice(0, 200),
      q: (params.get('q') ?? '').slice(0, 200),
      open: (params.get('open') ?? '').slice(0, 64),
    };
  },

  /**
   * Writes the filter, leaving out what is as the page opens.
   *
   * @param filter - The filter.
   * @returns The entries.
   */
  write: (filter) => ({
    ...(filter.view === WHOLE_LOG.view ? {} : { view: filter.view }),
    ...(filter.period === WHOLE_LOG.period ? {} : { period: filter.period }),
    ...(filter.from === '' ? {} : { from: filter.from }),
    ...(filter.to === '' ? {} : { to: filter.to }),
    ...(filter.levels.length === 0 ? {} : { level: filter.levels.join(',') }),
    ...(filter.sources.length === 0 ? {} : { source: filter.sources.join(',') }),
    ...Object.fromEntries(
      WORDS.flatMap((key) => (filter[key].trim() === '' ? [] : [[key, filter[key]]])),
    ),
  }),
};

/**
 * Whether something is left out, so "Show everything" has something to do. The view and the period
 * are how the log is looked at, and leave nothing out of it.
 *
 * @param filter - The filter.
 * @returns True when it does.
 */
export function isNarrowed(filter: LogFilter): boolean {
  const { view, period, open } = WHOLE_LOG;

  return Object.keys(LOG_CODEC.write({ ...filter, view, period, open })).length > 0;
}

/**
 * Switches a level of the legend. With none chosen every level is shown, so the first one pressed
 * is left alone; the others join it, and choosing them all is choosing none.
 *
 * @param chosen - The levels chosen.
 * @param level - The one pressed.
 * @param all - The levels of the legend.
 * @returns The levels chosen now.
 */
export function toggleLevel(
  chosen: readonly LogViewLevel[],
  level: LogViewLevel,
  all: readonly LogViewLevel[],
): readonly LogViewLevel[] {
  const next = all.filter((each) => (each === level) !== chosen.includes(each));

  return next.length === all.length ? [] : next;
}
