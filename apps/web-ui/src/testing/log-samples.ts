/**
 * A log as the boards draw it, for the gallery and the tests.
 */
import { QueryClient } from '@tanstack/react-query';

import type {
  LogLineView,
  LogProblem,
  LogProblemDetail,
  LogSource,
  LogSummary,
} from '@nebulahome/contracts';

import { PACKAGE_QUERY_KEYS } from '@/extensions/api';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { LOG_QUERY_KEYS, type LogSelection } from '@/logs/api';
import { WHOLE_LOG } from '@/logs/log-filters';
import { SETTINGS_QUERY_KEYS } from '@/settings/api';

const HOUR_MS = 3_600_000;

/** Now, as the sample has it: every other time is before it. */
const NOW = Date.now();

const SHELLY: LogSource = { kind: 'integration', id: 'shelly' };
const MATTER: LogSource = { kind: 'integration', id: 'matter' };
const CORE: LogSource = { kind: 'service', id: 'core' };
const ENERGY: LogSource = { kind: 'package', id: 'energy' };

/** The devices of the sample. */
const RELAY = {
  slug: 'garage-relay',
  id: '00000000-0000-4000-8000-0000000000d1',
  name: 'Garage relay',
};
const DOOR = { slug: 'front-door', id: '00000000-0000-4000-8000-0000000000d2', name: 'Front door' };

/**
 * A moment before now.
 *
 * @param hours - How many hours before.
 * @returns The moment.
 */
function ago(hours: number): Date {
  return new Date(NOW - hours * HOUR_MS);
}

/**
 * A line.
 *
 * @param place - Its place among the sample's, which is its id.
 * @param time - When.
 * @param source - Who wrote it.
 * @param message - What it says.
 * @param rest - What else it has.
 * @returns The line.
 */
function lineOf(
  place: number,
  time: Date,
  source: LogSource,
  message: string,
  rest: Partial<LogLineView> = {},
): LogLineView {
  return {
    id: `00000000-0000-8000-a000-${String(place).padStart(12, '0')}`,
    time,
    level: 'info',
    source,
    device: null,
    message,
    traceId: null,
    context: {},
    ...rest,
  };
}

/** What went wrong in the sample. */
export const PROBLEMS: readonly [LogProblem, LogProblem, LogProblem, LogProblem] = [
  {
    fingerprint: 'a'.repeat(32),
    level: 'error',
    source: SHELLY,
    device: RELAY,
    message: 'Socket did not open',
    count: 41,
    firstAt: ago(2.6),
    lastAt: ago(0.03),
  },
  {
    fingerprint: 'b'.repeat(32),
    level: 'warning',
    source: MATTER,
    device: DOOR,
    message: 'An integration could not read what its device answered; the command goes on',
    count: 3,
    firstAt: ago(8.02),
    lastAt: ago(8),
  },
  {
    fingerprint: 'c'.repeat(32),
    level: 'error',
    source: CORE,
    device: null,
    message: 'Could not read the calendar sources',
    count: 2,
    firstAt: ago(11),
    lastAt: ago(10),
  },
  {
    fingerprint: 'd'.repeat(32),
    level: 'error',
    source: ENERGY,
    device: null,
    message: 'An update failed',
    count: 1,
    firstAt: ago(14),
    lastAt: ago(14),
  },
];

/** The line of the second problem, and what led to it. */
const ANSWER = lineOf(3, ago(8), MATTER, PROBLEMS[1].message, {
  level: 'warning',
  device: DOOR,
  traceId: '01JFKJ7Z',
  context: {
    err: { type: 'ZodError', message: 'The answer to “lock” had no state in it' },
    command: 'lock',
  },
});

/** The detail of the second problem. */
export const DETAIL: LogProblemDetail = {
  line: ANSWER,
  reason: 'The answer to “lock” had no state in it',
  steps: [
    lineOf(
      1,
      new Date(ANSWER.time.getTime() - 3022),
      { kind: 'service', id: 'api' },
      'Request handled',
    ),
    lineOf(2, new Date(ANSWER.time.getTime() - 3019), CORE, 'Command handed over', {
      device: DOOR,
    }),
    ANSWER,
    lineOf(4, new Date(ANSWER.time.getTime() + 262), CORE, 'State changed', { device: DOOR }),
  ],
  stepsKind: 'trace',
  startedBy: {
    actor: { type: 'user', userId: null, name: 'Anna', avatarUrl: null },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
};

/** The lines of the sample, newest first. */
export const LINES: readonly LogLineView[] = [
  lineOf(20, ago(0.01), CORE, 'An automation run ended', {
    context: { name: 'Evening lights', durationMs: 212 },
  }),
  lineOf(19, ago(0.03), SHELLY, 'Socket did not open', {
    level: 'error',
    device: RELAY,
    context: { host: '192.0.2.60', attempt: 3 },
  }),
  lineOf(18, ago(0.031), SHELLY, 'Opening a socket to 192.0.2.60', {
    level: 'debug',
    device: RELAY,
  }),
  lineOf(17, ago(0.1), SHELLY, 'Socket did not open', { level: 'error', device: RELAY }),
  lineOf(16, ago(0.2), CORE, 'Read 4 calendars'),
  ANSWER,
  lineOf(1, ago(10), CORE, 'Could not read the calendar sources', { level: 'error' }),
];

/** The summary of the sample. */
export const SUMMARY: LogSummary = {
  problems: [...PROBLEMS],
  bars: Array.from({ length: 24 }, (unused, index) => {
    const from = new Date(Math.floor(NOW / HOUR_MS) * HOUR_MS - (23 - index) * HOUR_MS);
    const errors: Readonly<Record<number, number>> = { 9: 1, 13: 2, 21: 14, 22: 18, 23: 9 };

    return {
      from,
      to: new Date(from.getTime() + HOUR_MS),
      errors: errors[index] ?? 0,
      warnings: index === 15 ? 3 : 0,
    };
  }),
  counts: { error: 44, warning: 3, info: 1045, debug: 96 },
  sources: [
    { ...MATTER, problems: 3 },
    { ...SHELLY, problems: 41 },
    { kind: 'integration', id: 'solax', problems: 0 },
    { ...ENERGY, problems: 1 },
    { kind: 'package', id: 'music', problems: 0 },
    { ...CORE, problems: 2 },
    { kind: 'service', id: 'api', problems: 0 },
  ],
  recording: null,
};

/** What the page asks for as it opens. */
export const WHOLE_SELECTION: LogSelection = {
  period: WHOLE_LOG.period,
  from: '',
  to: '',
  levels: [],
  sources: [],
  instance: '',
  trace: '',
  q: '',
};

/**
 * A cache that already holds the sample.
 *
 * @param summary - What the summary has in place of the sample's.
 * @returns The cache.
 */
export function logSampleCache(summary: Partial<LogSummary> = {}): QueryClient {
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });

  cache.setQueryData([...LOG_QUERY_KEYS.summary, WHOLE_SELECTION], { ...SUMMARY, ...summary });
  cache.setQueryData([...LOG_QUERY_KEYS.lines, WHOLE_SELECTION], {
    pages: [{ items: LINES, nextCursor: 'older' }],
    pageParams: [undefined],
  });
  cache.setQueryData(
    [...LOG_QUERY_KEYS.problem, PROBLEMS[1].fingerprint, PROBLEMS[1].lastAt.getTime()],
    DETAIL,
  );
  cache.setQueryData(LIBRARY_QUERY_KEYS.vendors, [
    { id: 'shelly', name: 'Shelly' },
    { id: 'solax', name: 'SolaX' },
  ]);
  cache.setQueryData(PACKAGE_QUERY_KEYS.list, [
    { id: 'energy', name: 'Energy' },
    { id: 'music', name: 'Music' },
  ]);
  cache.setQueryData(SETTINGS_QUERY_KEYS.server, {
    items: Object.entries({
      'history.logs.min_level': 30,
      'history.telemetry.raw_retention_days': 7,
      'history.telemetry.tier_1m_retention_days': 30,
      'history.telemetry.tier_1h_retention_days': 365,
      'history.telemetry.tier_1d_retention_days': null,
      'history.logs.retention_days': 14,
      'logs.docker.level': 'problems',
      'logs.docker.hidden': ['lock', 'camera', 'position', 'calendar'],
    }).map(([key, value]) => ({
      key,
      value,
      defaultValue: value,
      description: '',
      updatedAt: ago(1),
      updatedBy: null,
    })),
  });

  return cache;
}
