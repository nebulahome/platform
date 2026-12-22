import { describe, expect, it } from 'vitest';

import type { RawLine } from './follow.js';
import { idOf, parseLines } from './parse.js';

/**
 * Lines as they stand in a file.
 *
 * @param texts - The lines.
 * @returns Them, a second apart.
 */
function raw(...texts: string[]): RawLine[] {
  return texts.map((text, index) => ({
    stamp: `2026-12-22 10:00:0${String(index % 10)}.000000000`,
    text,
    file: '2026-12-22 10:00:00.000000000',
    offset: index * 100,
  }));
}

describe('a line of our own', () => {
  it('says who wrote it, about which device, and keeps the rest', () => {
    const [record] = parseLines(
      'hub',
      raw(
        JSON.stringify({
          level: 'error',
          time: '2026-12-22T09:59:59.500Z',
          service: 'hub',
          version: '1',
          vendorId: 'shelly',
          instanceId: 'garage-relay',
          traceId: 'abc',
          host: '192.168.1.60',
          msg: 'Socket did not open',
        }),
      ),
    );

    expect(record).toEqual({
      time: new Date('2026-12-22T09:59:59.500Z'),
      id: idOf('hub', '2026-12-22 10:00:00.000000000', 0),
      level: 50,
      sourceKind: 'integration',
      sourceId: 'shelly',
      instanceId: 'garage-relay',
      message: 'Socket did not open',
      traceId: 'abc',
      context: { host: '192.168.1.60' },
    });
  });

  it('tells a package from what packet-manager says about one', () => {
    const [own, about] = parseLines(
      'packet-manager',
      raw(
        '{"level":"info","service":"pkg-music","packageId":"music","msg":"Playing"}',
        '{"level":"info","service":"packet-manager","packageId":"music","msg":"Started a package"}',
      ),
    );

    expect(own).toMatchObject({ sourceKind: 'package', sourceId: 'music', context: {} });
    expect(about).toMatchObject({
      sourceKind: 'service',
      sourceId: 'packet-manager',
      context: { package: 'music' },
    });
  });

  it('lets no line, whatever it holds, keep the ones behind it from being read', () => {
    const records = parseLines(
      'hub',
      raw(
        String.raw`{"msg":"x","stack":"\\u0000 cannot be converted"}`,
        `{"msg":"deep","a":${'['.repeat(5000)}${']'.repeat(5000)}}`,
        String.raw`ERROR: unsupported escape \u0000 in text`,
        '{"msg":"after"}',
      ),
    );

    expect(records.map((record) => record.message)).toEqual([
      'x',
      'deep',
      String.raw`ERROR: unsupported escape \u0000 in text`,
      'after',
    ]);
    expect(records[0]?.context).toEqual({ stack: String.raw`\u0000 cannot be converted` });
  });

  it('does not print a record without a message as its message', () => {
    const [record] = parseLines('core', raw('{"credentials":{"pin":"S3CRET"},"cookie":"S3CRET2"}'));

    expect(record?.message).toBe('A record without a message');
    expect(JSON.stringify(record)).not.toContain('S3CRET');
  });

  it('believes nobody but the api about a browser', () => {
    const [record] = parseLines(
      'packet-manager',
      raw('{"service":"pkg-music","packageId":"music","source":"browser","msg":"x"}'),
    );

    expect(record).toMatchObject({ sourceKind: 'package', sourceId: 'music' });
  });

  it('tells what a browser said from the service it said it to', () => {
    const [record] = parseLines(
      'api',
      raw(
        '{"level":"error","service":"api","source":"browser","path":"/devices","msg":"TypeError"}',
      ),
    );

    expect(record).toMatchObject({
      sourceKind: 'browser',
      sourceId: 'web-ui',
      context: { path: '/devices' },
    });
  });

  it('does not believe a clock an hour out, and takes the secrets out', () => {
    const [record] = parseLines(
      'core',
      raw('{"level":"warn","time":"2031-01-01T00:00:00Z","msg":"x","a":{"b":{"token":"t-1"}}}'),
    );

    expect(record?.time.toISOString()).toBe('2026-12-22T10:00:00.000Z');
    expect(record?.context).toEqual({ a: { b: { token: '[redacted]' } } });
  });
});

describe('text', () => {
  it('puts a crash back together', () => {
    const records = parseLines(
      'core',
      raw(
        'Error: Cannot find module',
        '    at resolve (node:internal:1:1)',
        '    at load (node:internal:2:2)',
        '',
        'Node.js v22.23.5',
      ),
    );

    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ level: 50, message: 'Error: Cannot find module' });
    expect(records[0]?.context['detail']).toContain('at load');
  });

  it('reads Postgres: its level, without its prefix, with what it says more', () => {
    const at = '2026-12-22 10:00:00.124 UTC [520]';
    const records = parseLines(
      'postgres',
      raw(
        `${at} ERROR:  null value in column "x" violates not-null constraint`,
        `${at} DETAIL:  Failing row contains (1, marta, $argon2id$abc).`,
        `${at} STATEMENT:  INSERT INTO t VALUES ($1)`,
        `${at} LOG:  checkpoint complete`,
      ),
    );

    expect(records.map((record) => [record.level, record.message])).toEqual([
      [50, 'null value in column "x" violates not-null constraint'],
      [30, 'checkpoint complete'],
    ]);
    expect(records[0]?.context['detail']).toContain('STATEMENT: INSERT INTO t');
    expect(JSON.stringify(records)).not.toContain('argon2id');
  });

  it('reads NATS, and does not take a healthy start or stop for a problem', () => {
    const nats = '[269] 2026/12/22 10:00:00.582587';
    const [warned, slow] = parseLines(
      'nats',
      raw(`${nats} [WRN] Plaintext passwords detected, use nkeys or bcrypt`, `${nats} [WRN] Slow`),
    );
    const [stopping] = parseLines(
      'postgres',
      raw(
        '2026-12-22 10:00:00.124 UTC [520] FATAL:  terminating connection due to administrator command',
      ),
    );

    expect([warned?.level, slow?.level, stopping?.level]).toEqual([30, 40, 30]);
  });

  it('takes colours out, and what the platform knows to be harmless down', () => {
    const [coloured, matter] = parseLines(
      'hub',
      raw(
        '\u001B[33mWARN\u001B[0m something',
        '{"level":"warn","msg":"Using test vendor ID 0xfff1 for controller fabric"}',
      ),
    );

    expect(coloured).toMatchObject({ level: 40, message: 'WARN something' });
    expect(matter?.level).toBe(30);
  });

  it('keeps no more than it can store', () => {
    const [long, nul] = parseLines(
      'core',
      raw('x'.repeat(50_000), `{"msg":"a","b":"c${String.raw`\u0000`}d"}`),
    );
    const [wide] = parseLines('core', raw(JSON.stringify({ msg: 'm', big: 'y'.repeat(60_000) })));

    expect(long?.message).toHaveLength(8_192);
    expect(nul?.context).toEqual({ b: 'cd' });
    expect(JSON.stringify(wide?.context).length).toBeLessThan(33_000);
  });
});

describe('idOf', () => {
  it('is a UUID, the same for the same place and another for another', () => {
    expect(idOf('hub', 'f', 1)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/u,
    );
    expect(idOf('hub', 'f', 1)).toBe(idOf('hub', 'f', 1));
    expect(idOf('hub', 'f', 1)).not.toBe(idOf('core', 'f', 1));
  });

  it('sorts as the lines stand in their file', () => {
    const ids = [0, 9, 10, 255, 70_000, 999_999].map((offset) => idOf('hub', 'f', offset));

    expect([...ids].sort((a, b) => (a < b ? -1 : 1))).toEqual(ids);
  });
});
