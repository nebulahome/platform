import { describe, expect, it } from 'vitest';

import { classify, TrafficAggregator, wayOf, type Surroundings } from './aggregate.js';
import { parseFlowLine, type Flow } from './conntrack/parse.js';
import { rangeSet } from './proc/home.js';

const around: Surroundings = {
  perimeter: {
    listening: new Map([
      ['tcp:8443', 'proxy'],
      ['tcp:1883', 'hub'],
    ]),
    published: new Map([['tcp:8099', 'container:zigbee2mqtt']]),
    containerAddresses: new Map([['172.20.0.5', 'container:zigbee2mqtt']]),
  },
  local: new Set(['192.168.1.10', '2001:db8:1::10']),
  home: rangeSet(['192.168.0.0/16', '172.16.0.0/12', '2001:db8:1::/64']),
};

function flow(line: string): Flow {
  const parsed = parseFlowLine(line);
  if (!parsed) throw new Error(`not a flow: ${line}`);
  return parsed;
}

const inbound = flow(
  '[1.0] [NEW] ipv4 2 tcp 6 120 SYN_SENT src=151.38.112.7 dst=192.168.1.10 sport=50000 dport=8443 [UNREPLIED] src=192.168.1.10 dst=151.38.112.7 sport=8443 dport=50000 id=11',
);

describe('classify', () => {
  it('names a connection to a port of Nebula from the internet', () => {
    expect(classify(inbound, around, null)).toEqual({
      kind: 'nebula',
      row: {
        remote: '151.38.112.7',
        direction: 'in',
        outcome: 'let_in',
        protocol: 'tcp',
        port: 8443,
        owner: 'proxy',
      },
    });
  });

  it('marks your network', () => {
    const lan = flow(
      'ipv4 2 tcp 6 100 ESTABLISHED src=192.168.1.30 dst=192.168.1.10 sport=40000 dport=1883 src=192.168.1.10 dst=192.168.1.30 sport=1883 dport=40000 id=12',
    );
    expect(classify(lan, around, null)).toMatchObject({ row: { outcome: 'lan', owner: 'hub' } });
  });

  it('counts a port nobody of Nebula listens on as another program', () => {
    const ssh = flow(
      '[NEW] ipv4 2 tcp 6 120 SYN_SENT src=203.0.113.9 dst=192.168.1.10 sport=1 dport=22 [UNREPLIED] src=192.168.1.10 dst=203.0.113.9 sport=22 dport=1 id=13',
    );
    expect(classify(ssh, around, null)).toEqual({
      kind: 'other',
      direction: 'in',
      protocol: 'tcp',
      port: 22,
    });
  });

  it('names who of Nebula opened a connection going out, or counts it as another program', () => {
    const out = flow(
      '[NEW] ipv4 2 tcp 6 120 SYN_SENT src=192.168.1.10 dst=140.82.121.6 sport=51000 dport=443 [UNREPLIED] src=140.82.121.6 dst=192.168.1.10 sport=443 dport=51000 id=14',
    );
    expect(classify(out, around, 'packet-manager')).toMatchObject({
      row: {
        remote: '140.82.121.6',
        direction: 'out',
        outcome: 'out',
        port: 443,
        owner: 'packet-manager',
      },
    });
    expect(classify(out, around, null)).toEqual({
      kind: 'other',
      direction: 'out',
      protocol: 'tcp',
      port: 443,
    });
  });

  it('gives a container its own connections out', () => {
    const fromContainer = flow(
      '[NEW] ipv4 2 tcp 6 120 SYN_SENT src=172.20.0.5 dst=35.186.224.25 sport=40000 dport=443 [UNREPLIED] src=35.186.224.25 dst=192.168.1.10 sport=443 dport=40000 id=15',
    );
    expect(wayOf(fromContainer, around)).toBe('container');
    expect(classify(fromContainer, around, null)).toMatchObject({
      row: { owner: 'container:zigbee2mqtt', direction: 'out' },
    });
  });

  it('leaves loopback and multicast out', () => {
    const loop = flow(
      '[NEW] ipv4 2 tcp 6 120 SYN_SENT src=127.0.0.1 dst=127.0.0.1 sport=1 dport=4100 [UNREPLIED] src=127.0.0.1 dst=127.0.0.1 sport=4100 dport=1 id=16',
    );
    const mdns = flow(
      '[NEW] ipv4 2 udp 17 30 src=192.168.1.30 dst=224.0.0.251 sport=5353 dport=5353 [UNREPLIED] src=224.0.0.251 dst=192.168.1.30 sport=5353 dport=5353 id=17',
    );
    expect(classify(loop, around, null)).toBeNull();
    expect(classify(mdns, around, null)).toBeNull();
  });
});

describe('TrafficAggregator', () => {
  it('counts at NEW and measures bytes between listings and at DESTROY', () => {
    const aggregator = new TrafficAggregator();
    const what = classify(inbound, around, null);
    if (!what) throw new Error('classified');
    aggregator.count(inbound, what);

    aggregator.beginListing();
    aggregator.measure(
      flow(
        'ipv4 2 tcp 6 100 ESTABLISHED src=151.38.112.7 dst=192.168.1.10 sport=50000 dport=8443 packets=3 bytes=300 src=192.168.1.10 dst=151.38.112.7 sport=8443 dport=50000 packets=2 bytes=5000 [ASSURED] id=11',
      ),
      what,
    );
    aggregator.endListing();
    const first = aggregator.flush(new Date('2026-11-30T10:00:05Z'), 5);
    expect(first?.rows).toEqual([
      expect.objectContaining({ connections: 1, bytesIn: 300, bytesOut: 5000 }),
    ]);

    aggregator.measure(
      flow(
        '[DESTROY] ipv4 2 tcp 6 src=151.38.112.7 dst=192.168.1.10 sport=50000 dport=8443 packets=5 bytes=500 src=192.168.1.10 dst=151.38.112.7 sport=8443 dport=50000 packets=4 bytes=9000 [ASSURED] id=11',
      ),
      null,
    );
    const second = aggregator.flush(new Date('2026-11-30T10:00:10Z'), 5);
    expect(second?.rows).toEqual([
      expect.objectContaining({ connections: 0, bytesIn: 200, bytesOut: 4000 }),
    ]);
    expect(aggregator.tracked).toBe(0);
    expect(aggregator.flush(new Date(), 5)).toBeNull();
  });

  it('starts measuring a flow first seen in a listing from what it has moved by then', () => {
    const aggregator = new TrafficAggregator();
    const old = flow(
      'ipv4 2 tcp 6 100 ESTABLISHED src=192.168.1.30 dst=192.168.1.10 sport=40000 dport=1883 packets=1 bytes=1000 src=192.168.1.10 dst=192.168.1.30 sport=1883 dport=40000 packets=1 bytes=1000 id=20',
    );
    aggregator.beginListing();
    aggregator.measure(old, classify(old, around, null));
    aggregator.endListing();
    expect(aggregator.flush(new Date(), 5)).toBeNull();
    expect(aggregator.tracked).toBe(1);
  });

  it('forgets a flow two listings after it was last seen', () => {
    const aggregator = new TrafficAggregator();
    const what = classify(inbound, around, null);
    if (!what) throw new Error('classified');
    aggregator.count(inbound, what);
    aggregator.beginListing();
    aggregator.endListing();
    expect(aggregator.tracked).toBe(1);
    aggregator.beginListing();
    aggregator.endListing();
    expect(aggregator.tracked).toBe(0);
  });

  it('counts other programs by port only', () => {
    const aggregator = new TrafficAggregator();
    const ssh = flow(
      '[NEW] ipv4 2 tcp 6 120 SYN_SENT src=203.0.113.9 dst=192.168.1.10 sport=1 dport=22 [UNREPLIED] src=192.168.1.10 dst=203.0.113.9 sport=22 dport=1 id=30',
    );
    const what = classify(ssh, around, null);
    if (!what) throw new Error('classified');
    aggregator.count(ssh, what);
    aggregator.count(ssh, what);
    const summary = aggregator.flush(new Date(), 5);
    expect(summary?.rows).toEqual([]);
    expect(summary?.other).toEqual([
      { direction: 'in', protocol: 'tcp', port: 22, connections: 2 },
    ]);
    expect(JSON.stringify(summary)).not.toContain('203.0.113.9');
  });
});
