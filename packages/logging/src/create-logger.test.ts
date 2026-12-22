import { Writable } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import { createLogger, withTraceId, type PlatformLogger } from './create-logger.js';
import { REDACTION_PLACEHOLDER } from './redaction.js';
import { currentTraceId, runWithTrace } from './trace.js';

/**
 * Collects the newline-delimited JSON a logger writes.
 *
 * @returns The destination stream and a reader that parses whatever has been written so far.
 */
function createCapture(): { stream: Writable; records: () => Record<string, unknown>[] } {
  const lines: string[] = [];

  const stream = new Writable({
    write(chunk: Buffer, encoding, callback): void {
      lines.push(chunk.toString());
      callback();
    },
  });

  return {
    stream,
    records: (): Record<string, unknown>[] =>
      lines
        .join('')
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

/**
 * Builds a logger writing into a capture stream at the most permissive level.
 *
 * @returns The logger under test and a reader for the records it emitted.
 */
function createTestLogger(): { logger: PlatformLogger; records: () => Record<string, unknown>[] } {
  const capture = createCapture();
  const logger = createLogger(
    { service: 'core', version: '1.2.3', level: 'trace' },
    capture.stream,
  );

  return { logger, records: capture.records };
}

describe('createLogger', () => {
  it('stamps the mandatory service and version fields on every record', () => {
    const { logger, records } = createTestLogger();

    logger.info({ entityId: 'light.kitchen_ceiling' }, 'Entity registered');

    expect(records()[0]).toMatchObject({
      service: 'core',
      version: '1.2.3',
      level: 'info',
      msg: 'Entity registered',
      entityId: 'light.kitchen_ceiling',
    });
  });

  it('writes the level as its name rather than a number', () => {
    const { logger, records } = createTestLogger();

    logger.warn('Adapter went offline');

    expect(records()[0]?.['level']).toBe('warn');
  });

  it('honours the configured severity threshold', () => {
    const capture = createCapture();
    const logger = createLogger(
      { service: 'core', version: '1.2.3', level: 'warn' },
      capture.stream,
    );

    logger.info('Should not be emitted');
    logger.warn('Should be emitted');

    expect(capture.records()).toHaveLength(1);
    expect(capture.records()[0]?.['msg']).toBe('Should be emitted');
  });
});

describe('package identity', () => {
  it('stamps the package id when the records come from one', () => {
    const capture = createCapture();
    const logger = createLogger(
      { service: 'packet-manager', packageId: 'nvr', version: '1.4.0', level: 'trace' },
      capture.stream,
    );

    logger.info('Recording started');

    expect(capture.records()[0]).toMatchObject({ service: 'packet-manager', packageId: 'nvr' });
  });

  it('omits the field entirely for an essential service', () => {
    const { logger, records } = createTestLogger();

    logger.info('Service started');

    expect(records()[0]).not.toHaveProperty('packageId');
  });
});

describe('redaction', () => {
  it('redacts secret fields at the root of a record', () => {
    const { logger, records } = createTestLogger();

    logger.info({ password: 'hunter2', accessToken: 'eyJhbGciOi', apiKey: 'sk-live' }, 'Sign-in');

    const record = records()[0];

    expect(record?.['password']).toBe(REDACTION_PLACEHOLDER);
    expect(record?.['accessToken']).toBe(REDACTION_PLACEHOLDER);
    expect(record?.['apiKey']).toBe(REDACTION_PLACEHOLDER);
  });

  it('redacts secret fields nested one level inside a context object', () => {
    const { logger, records } = createTestLogger();

    logger.info({ session: { sessionId: 'abc', refreshToken: 'rt_live' } }, 'Session created');

    const session = records()[0]?.['session'] as Record<string, unknown>;

    expect(session['sessionId']).toBe(REDACTION_PLACEHOLDER);
    expect(session['refreshToken']).toBe(REDACTION_PLACEHOLDER);
  });

  it('redacts the request headers that carry credentials', () => {
    const { logger, records } = createTestLogger();

    logger.info(
      { req: { headers: { authorization: 'Bearer eyJ', cookie: 'sid=1', accept: 'json' } } },
      'Request received',
    );

    const headers = (records()[0]?.['req'] as { headers: Record<string, unknown> }).headers;

    expect(headers['authorization']).toBe(REDACTION_PLACEHOLDER);
    expect(headers['cookie']).toBe(REDACTION_PLACEHOLDER);
    expect(headers['accept']).toBe('json');
  });

  it('leaves non-secret fields untouched', () => {
    const { logger, records } = createTestLogger();

    logger.info({ userId: 'u-1', entityId: 'light.kitchen_ceiling' }, 'Command accepted');

    expect(records()[0]?.['userId']).toBe('u-1');
  });
});

describe('withTraceId', () => {
  it('binds the trace identifier to every record the child emits', () => {
    const { logger, records } = createTestLogger();

    const scoped = withTraceId(logger, '01JD8Z4K2P9QF3M7X1V6R8T2NB');
    scoped.debug('Handling command');
    scoped.debug('Command acknowledged');

    expect(records()).toHaveLength(2);
    expect(records()[0]?.['traceId']).toBe('01JD8Z4K2P9QF3M7X1V6R8T2NB');
    expect(records()[1]?.['traceId']).toBe('01JD8Z4K2P9QF3M7X1V6R8T2NB');
  });
});

describe('the trace id of the work', () => {
  it('is on every line written inside it, by whichever logger, and on none outside', async () => {
    const lines: Record<string, unknown>[] = [];
    const logger = createLogger(
      { service: 'hub', version: '1', level: 'info' },
      { write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>) },
    );
    const device = logger.child({ instanceId: 'garage' });

    /** Writes a line well after the work began, from a logger made before it. */
    const work = async (): Promise<void> => {
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });
      device.info('late');
    };

    await Promise.all([runWithTrace('one', work), runWithTrace('two', work)]);
    logger.info('outside');
    runWithTrace('three', () => {
      logger.info({ traceId: 'its own' }, 'named');
    });

    expect(lines.map((line) => line['traceId'])).toEqual(['one', 'two', undefined, 'its own']);
    expect(lines[0]).toMatchObject({ instanceId: 'garage' });
  });

  it('ends with the work, and not with what the work left running', async () => {
    vi.useFakeTimers();

    const seen: (string | undefined)[] = [];

    /** Asks a device how it is, again and again. */
    const poll = async (): Promise<void> => {
      for (let turn = 0; turn < 3; turn += 1) {
        await new Promise((resolve) => {
          setTimeout(resolve, 20_000);
        });
        seen.push(currentTraceId());
      }
    };

    // A device added in a request: the request is over in a moment, its polling goes on for weeks.
    await runWithTrace('adding', async () => {
      void poll();
      await Promise.resolve();
    });
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();

    expect(seen).toEqual(['adding', undefined, undefined]);
  });

  it('holds until the end it is given, for work that goes on after it returned', async () => {
    vi.useFakeTimers();

    let finish = (): void => undefined;
    const end = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const late = runWithTrace(
      'request',
      async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 120_000);
        });

        return currentTraceId();
      },
      end,
    );

    await vi.advanceTimersByTimeAsync(120_000);
    finish();
    vi.useRealTimers();

    expect(await late).toBe('request');
  });

  it('leaves a logger bound to another trace its own, once on the line', () => {
    const lines: string[] = [];
    const logger = createLogger(
      { service: 'hub', version: '1', level: 'info' },
      { write: (line: string) => lines.push(line) },
    );

    runWithTrace('adding', () => {
      withTraceId(logger, 'command').child({ instanceId: 'lamp' }).warn('failed');
    });

    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ traceId: 'command' });
    expect(lines[0]?.match(/traceId/gu)).toHaveLength(1);
  });
});
