import { describe, expect, it } from 'vitest';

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

  it('leaves out what comes past 200 lines a second, and says how many', () => {
    const { relay, written, clock } = relayWith();

    for (let index = 0; index < 1000; index += 1) {
      relay('stdout', `line ${String(index)}`);
    }

    expect(written).toHaveLength(200);
    clock.at += 1000;
    relay('stdout', 'calm again');
    expect(written.slice(200)).toMatchObject([
      { level: 'warn', dropped: 800 },
      { level: 'info', msg: 'calm again' },
    ]);
  });
});
