import { describe, expect, it } from 'vitest';

import type { BusClient } from '@nebulahome/bus';
import type { FirewallLive, FirewallTraffic } from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { FirewallTrafficService, parseArp, serviceOf } from './firewall-traffic.js';

const logger = createLogger({ service: 'core', version: '0.0.0', level: 'fatal' });

function harness(start = Date.parse('2026-11-30T10:00:00Z')) {
  let now = start;
  const published: FirewallLive[] = [];
  const written: unknown[] = [];
  const client = {
    publish: (subject: string, payload: FirewallLive) => published.push(payload),
    subscribe: () => ({ unsubscribe: () => undefined }),
  } as unknown as BusClient;
  const db = {
    insert: () => ({
      values: (rows: unknown[]) => {
        written.push(...rows);
        return Promise.resolve();
      },
    }),
    select: () => ({ from: () => ({ where: () => Promise.resolve([]) }) }),
  } as unknown as Database;
  const geo = {
    country: (ip: string) => (ip.startsWith('151.') ? 'IT' : null),
    network: (ip: string) => (ip.startsWith('151.') ? { asn: 1267, org: 'WIND TRE S.P.A.' } : null),
  };
  const service = new FirewallTrafficService({
    client,
    db,
    geo,
    logger,
    arpPath: 'nowhere',
    now: () => now,
  });
  return {
    service,
    published,
    written,
    advance: (ms: number) => {
      now += ms;
    },
    at: () => new Date(now),
  };
}

function traffic(at: Date, rows: Partial<FirewallTraffic['rows'][number]>[]): FirewallTraffic {
  return {
    at,
    seconds: 5,
    rows: rows.map((row) => ({
      remote: '151.38.112.7',
      direction: 'in',
      outcome: 'let_in',
      protocol: 'tcp',
      port: 8443,
      owner: 'proxy',
      connections: 1,
      bytesIn: 100,
      bytesOut: 1000,
      ...row,
    })),
    others: [],
    other: [{ direction: 'in', protocol: 'tcp', port: 22, connections: 3 }],
  };
}

describe('serviceOf', () => {
  it('names the part of Nebula from the owner', () => {
    expect(serviceOf({ direction: 'in', owner: 'proxy', port: 8443 })).toBe('web');
    expect(serviceOf({ direction: 'in', owner: 'hub', port: 1883 })).toBe('mqtt');
    expect(serviceOf({ direction: 'out', owner: 'hub', port: 80 })).toBe('integrations');
    expect(serviceOf({ direction: 'out', owner: 'packet-manager', port: 443 })).toBe('updates');
    expect(serviceOf({ direction: 'out', owner: 'package:music', port: 443 })).toBe(
      'package:music',
    );
    expect(serviceOf({ direction: 'in', owner: 'container:zigbee2mqtt', port: 8099 })).toBe(
      'container:zigbee2mqtt',
    );
    expect(serviceOf({ direction: 'out', owner: null, port: 443 })).toBe('nebula');
  });
});

describe('parseArp', () => {
  it('keeps complete entries', () => {
    const text =
      'IP address       HW type     Flags       HW address            Mask     Device\n' +
      '192.168.1.41     0x1         0x2         AA:BB:CC:DD:EE:01     *        eth0\n' +
      '192.168.1.99     0x1         0x0         00:00:00:00:00:00     *        eth0\n';
    expect(parseArp(text)).toEqual(new Map([['192.168.1.41', 'aa:bb:cc:dd:ee:01']]));
  });
});

describe('FirewallTrafficService', () => {
  it('names a row, keeps it live and writes its minute once it is over', async () => {
    const { service, published, written, advance, at } = harness();
    service.take(traffic(at(), [{}, { connections: 2 }]));
    service.publishChanges();

    expect(published).toHaveLength(1);
    expect(published[0]?.isFull).toBe(false);
    expect(published[0]?.rows).toEqual([
      expect.objectContaining({
        remote: '151.38.112.7',
        service: 'web',
        country: 'IT',
        asn: 1267,
        org: 'WIND TRE S.P.A.',
        connections: 3,
        bytes: 2200,
      }),
    ]);
    expect(published[0]?.rows[0]?.buckets.at(-1)).toBe(3);

    // Nothing new: nothing sent.
    service.publishChanges();
    expect(published).toHaveLength(1);

    advance(6 * 60_000);
    service.publishChanges();
    expect(published.at(-1)?.removed).toEqual(['151.38.112.7']);

    await service.stop();
    expect(written).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          remote: '151.38.112.7',
          service: 'web',
          connections: 3,
          bytesIn: 200,
          bytesOut: 2000,
          country: 'IT',
        }),
        expect.objectContaining({
          remote: null,
          service: 'other',
          outcome: 'other',
          port: 22,
          connections: 3,
        }),
      ]),
    );
  });

  it('keeps addresses of your network without a country', () => {
    const { service, published, at } = harness();
    service.take(
      traffic(at(), [{ remote: '192.168.1.30', outcome: 'lan', owner: 'hub', port: 1883 }]),
    );
    service.publishFull();
    expect(published[0]).toMatchObject({
      isFull: true,
      rows: [{ remote: '192.168.1.30', service: 'mqtt', country: null, asn: null }],
    });
  });
});
