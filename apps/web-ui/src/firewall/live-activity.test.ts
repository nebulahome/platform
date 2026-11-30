import { describe, expect, it } from 'vitest';

import type { FirewallLiveRow } from '@nebulahome/contracts';

import { shortAddress } from './firewall-text';
import { barsAt, EMPTY_ACTIVITY, passesFilter, setPaused, takeLive } from './live-activity';

function row(remote: string, at: number, extra: Partial<FirewallLiveRow> = {}): FirewallLiveRow {
  return {
    remote,
    direction: 'in',
    outcome: 'let_in',
    protocol: 'tcp',
    port: 8443,
    service: 'web',
    country: 'IT',
    asn: null,
    org: null,
    device: null,
    person: null,
    connections: 1,
    buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    bytes: 0,
    lastAt: new Date(at),
    ...extra,
  };
}

const live = (rows: FirewallLiveRow[], removed: string[] = [], isFull = false) => ({
  at: new Date(),
  isFull,
  rows,
  removed,
});

describe('the Activity list', () => {
  it('puts new addresses on top and keeps a known one where it is', () => {
    let state = takeLive(EMPTY_ACTIVITY, live([row('a', 1), row('b', 2)], [], true));
    expect(state.order).toEqual(['b', 'a']);
    state = takeLive(state, live([row('a', 5, { connections: 9 }), row('c', 6)]));
    expect(state.order).toEqual(['c', 'b', 'a']);
    expect(state.rows.get('a')?.connections).toBe(9);
    state = takeLive(state, live([], ['b']));
    expect(state.order).toEqual(['c', 'a']);
  });

  it('replaces the list on a whole one, keeping the order of the addresses still there', () => {
    let state = takeLive(EMPTY_ACTIVITY, live([row('a', 1), row('b', 2)], [], true));
    state = takeLive(state, live([row('a', 3), row('z', 4)], [], true));
    expect(state.order).toEqual(['z', 'a']);
    expect(state.rows.has('b')).toBe(false);
  });

  it('holds still while paused, counts the new addresses, and catches up on resume', () => {
    let state = takeLive(EMPTY_ACTIVITY, live([row('a', 1)], [], true));
    state = setPaused(state, true);
    state = takeLive(state, live([row('b', 2), row('a', 3, { connections: 4 })]));
    state = takeLive(state, live([row('c', 4)]));
    expect(state.order).toEqual(['a']);
    expect(state.rows.get('a')?.connections).toBe(1);
    expect(state.newWhilePaused).toBe(2);
    state = setPaused(state, false);
    expect(state.order).toEqual(['c', 'b', 'a']);
    expect(state.rows.get('a')?.connections).toBe(4);
    expect(state.newWhilePaused).toBe(0);
  });

  it('filters by your network, the internet and stopped', () => {
    expect(passesFilter(row('a', 1, { outcome: 'lan' }), 'lan')).toBe(true);
    expect(passesFilter(row('a', 1, { outcome: 'lan' }), 'internet')).toBe(false);
    expect(passesFilter(row('a', 1), 'stopped')).toBe(false);
    expect(passesFilter(row('a', 1), 'all')).toBe(true);
  });

  it('slides the bars left as time passes', () => {
    const at = 1_800_000_000_000;
    const r = row('a', at, { buckets: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    expect(barsAt(r, at)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(barsAt(r, at + 60_000)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 0, 0]);
    expect(barsAt(r, at + 3_600_000)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('shortAddress', () => {
  it('shortens a long IPv6 address and leaves the rest', () => {
    expect(shortAddress('151.38.112.7')).toBe('151.38.112.7');
    expect(shortAddress('2001:db8::1')).toBe('2001:db8::1');
    expect(shortAddress('2001:db8:a1b2:7e00:1234:5678:9abc:23')).toBe('2001:db8:a1b2:7e00:…:23');
  });
});
