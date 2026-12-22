import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createLogger } from '@nebulahome/logging';

import { Delivery, type DeliveryOptions } from './delivery.js';

let root: string;
let nanos = 0;
let delivered: string[] = [];
let said: string[] = [];

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'delivery-'));
  mkdirSync(path.join(root, 'state'));
  nanos = 0;
  delivered = [];
  said = [];
});

afterEach(() => {
  rmSync(root, { recursive: true });
});

/**
 * Writes lines of a service, each with a time of its own.
 *
 * @param service - The service.
 * @param texts - The lines.
 */
function write(service: string, ...texts: string[]): void {
  mkdirSync(path.join(root, 'logs', service), { recursive: true });

  for (const text of texts) {
    nanos += 1;
    appendFileSync(
      path.join(root, 'logs', service, 'current'),
      `2026-12-22 10:00:00.${String(nanos).padStart(9, '0')}  ${text}\n`,
    );
  }
}

/**
 * A delivery that keeps what it is handed.
 *
 * @param over - What a test changes.
 * @returns It.
 */
function deliveryWith(over: Partial<DeliveryOptions> = {}): Delivery {
  return new Delivery({
    name: 'test',
    logsDir: path.join(root, 'logs'),
    stateDir: path.join(root, 'state'),
    logger: createLogger(
      { service: 'logger', version: '1', level: 'info' },
      { write: (line: string) => said.push((JSON.parse(line) as { msg: string }).msg) },
    ),
    deliver: async (records) => {
      delivered.push(...records.map((record) => `${record.sourceId}: ${record.message}`));
      await Promise.resolve();
    },
    ...over,
  });
}

describe('Delivery', () => {
  it('delivers each line once, across a restart too', async () => {
    write('hub', 'one');
    write('core', 'two');

    expect(await deliveryWith().pass()).toBe('more');
    write('hub', 'three');

    const restarted = deliveryWith();

    expect(await restarted.pass()).toBe('more');
    expect(await restarted.pass()).toBe('done');
    expect(delivered).toEqual(['core: two', 'hub: one', 'hub: three']);
  });

  it('keeps its place while the destination is away, and says so once, after a while', async () => {
    let isAway = true;
    let now = 0;
    const delivery = deliveryWith({
      now: () => now,
      deliver: async (records) => {
        await Promise.resolve();

        if (isAway) {
          throw new Error('connect ECONNREFUSED');
        }

        delivered.push(...records.map((record) => record.message));
      },
    });

    write('hub', 'one');
    expect(await delivery.pass()).toBe('away');
    expect(said).toEqual([]);

    now = 181_000;
    await delivery.pass();
    await delivery.pass();
    expect(said).toEqual(['Lines are waiting in their files: they cannot be delivered']);

    isAway = false;
    await delivery.pass();
    expect(delivered).toEqual(['one']);
    expect(said.at(-1)).toBe('Lines are delivered again');
  });

  it('keeps a crash together when a read falls in the middle of it', async () => {
    let now = Date.parse('2026-12-22T10:00:00.100Z');
    const delivery = deliveryWith({ now: () => now });

    write('hub', '{"level":"info","msg":"fine"}', 'Error: broken');
    await delivery.pass();
    expect(await delivery.pass()).toBe('done');
    expect(delivered).toEqual(['hub: fine']);

    write('hub', '    at work (index.js:1:1)');
    now += 2000;
    await delivery.pass();
    expect(delivered).toEqual(['hub: fine', 'hub: Error: broken']);

    now = Date.parse('2026-12-22T10:00:00.100Z');
    write('hub', 'last words');
    await delivery.pass(true);
    expect(delivered.at(-1)).toBe('hub: last words');
  });

  it('starts from the files when what it kept does not read', async () => {
    write('hub', 'one');

    for (const kept of ['null', '{"hub":{"file":3}}', '{"hub":']) {
      writeFileSync(path.join(root, 'state', 'test.json'), kept);
      delivered = [];

      await deliveryWith().pass();
      expect(delivered, kept).toEqual(['hub: one']);
    }
  });

  it('says when lines were deleted before it read them', async () => {
    const delivery = deliveryWith();

    write('hub', 'one');
    await delivery.pass();
    rmSync(path.join(root, 'logs', 'hub', 'current'));
    write('hub', 'nine');
    await delivery.pass();

    expect(delivered).toEqual(['hub: one', 'hub: nine']);
    expect(said).toEqual(['Lines were lost: they were deleted before they could be read']);
  });
});
