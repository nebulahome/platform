import { describe, expect, it, vi } from 'vitest';

import { createLineRelay } from './line-relay.js';

/**
 * A relay whose lines are kept, on a clock a test moves.
 *
 * @returns The relay, what it wrote, and the clock.
 */
function relayWith(): {
  relay: ReturnType<typeof createLineRelay>;
  written: Record<string, unknown>[];
  clock: { at: number };
} {
  const written: Record<string, unknown>[] = [];
  const clock = { at: Date.parse('2026-12-22T10:00:00Z') };
  const relay = createLineRelay({
    packageId: 'music',
    write: (line) => written.push(JSON.parse(line) as Record<string, unknown>),
    now: () => clock.at,
  });

  return { relay, written, clock };
}

describe('createLineRelay', () => {
  it('passes a record on, in the name of the package that wrote it and no other', () => {
    const { relay, written } = relayWith();

    relay('stdout', '{"level":"info","msg":"Playing","service":"core","packageId":"nvr"}');
    expect(written).toEqual([
      { level: 'info', msg: 'Playing', service: 'pkg-music', packageId: 'music' },
    ]);
  });

  it('wraps a line that is not a record, as grave as it says or as where it was written', () => {
    const { relay, written } = relayWith();

    relay('stdout', 'listening on 8080');
    relay('stderr', 'something odd');
    relay('stderr', '[INFO] ready');
    relay('stdout', '{"not": "a record"}');
    relay('stdout', '   ');

    expect(written.map((line) => [line['level'], line['msg']])).toEqual([
      ['info', 'listening on 8080'],
      ['warn', 'something odd'],
      ['info', '[INFO] ready'],
      ['info', '{"not": "a record"}'],
    ]);
    expect(written[0]).toMatchObject({ packageId: 'music', time: '2026-12-22T10:00:00.000Z' });
  });

  it('lets a burst through, cuts a flood to a trickle, and says how much it left out', () => {
    vi.useFakeTimers();

    const { relay, written, clock } = relayWith();

    for (let index = 0; index < 1000; index += 1) {
      relay('stdout', `line ${String(index)}`);
    }

    expect(written).toHaveLength(200);
    // Said by itself: a package that falls silent writes nothing to say it behind.
    vi.advanceTimersByTime(10_000);
    expect(written.slice(200)).toMatchObject([{ level: 'warn', dropped: 800 }]);

    clock.at += 1000;

    for (let index = 0; index < 1000; index += 1) {
      relay('stdout', 'again');
    }

    expect(written).toHaveLength(221);
    vi.useRealTimers();
  });

  it('counts what the lines weigh, too', () => {
    const { relay, written } = relayWith();

    for (let index = 0; index < 100; index += 1) {
      relay('stdout', 'x'.repeat(16_000));
    }

    expect(written).toHaveLength(16);
  });

  it('survives a record nobody can write again', () => {
    const { relay, written } = relayWith();

    relay('stdout', `{"msg":"x","a":${'['.repeat(7000)}${']'.repeat(7000)}}`);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ packageId: 'music' });
  });
});
