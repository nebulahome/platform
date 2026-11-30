import { describe, expect, it } from 'vitest';

import type { BusClient } from '@nebulahome/bus';
import { busSubjects, type FirewallLiveRow, type WsServerMessage } from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';

import type { ApiContext } from '../context.js';

import type { EventFanout } from './events.js';
import { FirewallLiveCache, NETWATCH_STALE_MS } from './firewall-live.js';

const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });

function row(remote: string, extra: Partial<FirewallLiveRow> = {}): FirewallLiveRow {
  return {
    remote,
    direction: 'in',
    outcome: 'let_in',
    protocol: 'tcp',
    port: 8443,
    service: 'web',
    country: 'IT',
    asn: 1267,
    org: 'WIND TRE S.P.A.',
    device: null,
    person: null,
    connections: 1,
    buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    bytes: 10,
    lastAt: new Date('2026-11-30T10:00:00Z'),
    ...extra,
  };
}

function harness(
  people: {
    lastIp: string | null;
    ipAddress: string | null;
    displayName: string;
    username: string;
  }[] = [],
) {
  let now = Date.parse('2026-11-30T10:00:00Z');
  const sent: { topic: string; message: WsServerMessage }[] = [];
  const events = {
    broadcast: (topic: string, message: WsServerMessage) => sent.push({ topic, message }),
  } as unknown as EventFanout;
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => Promise.resolve(people),
  };
  const db = { select: () => chain } as unknown as ApiContext['db'];
  const cache = new FirewallLiveCache({ db, events, logger, now: () => now });
  return { cache, sent, advance: (ms: number) => (now += ms) };
}

describe('FirewallLiveCache', () => {
  it('keeps the whole list for a page that opens, and forwards changes once a second', () => {
    const { cache, sent } = harness();
    cache.take({
      at: new Date(),
      isFull: true,
      rows: [row('151.38.112.7'), row('93.41.200.18')],
      removed: [],
    });
    cache.take({
      at: new Date(),
      isFull: false,
      rows: [row('151.38.112.7', { connections: 5 })],
      removed: ['93.41.200.18'],
    });

    expect(cache.snapshot().rows.map((each) => each.remote)).toEqual(['151.38.112.7']);
    expect(sent).toHaveLength(0);

    cache.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.topic).toBe('firewall');
    // A whole list came in since the last flush: the pages get the whole list.
    expect(sent[0]?.message).toMatchObject({
      type: 'firewall_live',
      live: { isFull: true, rows: [{ connections: 5 }] },
    });

    cache.take({ at: new Date(), isFull: false, rows: [], removed: ['151.38.112.7'] });
    cache.flush();
    expect(sent[1]?.message).toMatchObject({
      live: { isFull: false, rows: [], removed: ['151.38.112.7'] },
    });

    cache.flush();
    expect(sent).toHaveLength(2);
  });

  it('names the address a session of the house was last seen at', async () => {
    const { cache } = harness([
      { lastIp: '::ffff:151.38.112.7', ipAddress: null, displayName: 'Bobby', username: 'bobby' },
      { lastIp: null, ipAddress: '93.41.200.18', displayName: '', username: 'giulia' },
    ]);
    await cache.readPeople();
    cache.take({
      at: new Date(),
      isFull: true,
      rows: [row('151.38.112.7'), row('93.41.200.18'), row('5.75.140.22')],
      removed: [],
    });
    expect(cache.snapshot().rows.map((each) => each.person)).toEqual(['Bobby', 'giulia', null]);
  });

  it('says when netwatch has gone quiet', async () => {
    const { cache, advance } = harness();
    const handlers = new Map<string, (payload: unknown) => Promise<void>>();
    const client = {
      subscribe: (
        subject: string,
        schema: unknown,
        handler: (payload: unknown) => Promise<void>,
      ) => {
        handlers.set(subject, handler);
        return { unsubscribe: () => undefined };
      },
    } as unknown as BusClient;
    cache.start(client);
    expect(cache.status()).toBeNull();
    await handlers.get(busSubjects.firewallStatus())?.({
      at: new Date(),
      canAdmin: true,
      canWatch: true,
      hasBytes: false,
      network: 'host',
      isPaused: false,
      home: [],
      reason: null,
      isApplied: true,
      applyError: null,
      hits: [],
    });
    expect(cache.status()).toMatchObject({ isStale: false, status: { hasBytes: false } });
    advance(NETWATCH_STALE_MS + 1);
    expect(cache.status()?.isStale).toBe(true);
    cache.stop();
  });
});
