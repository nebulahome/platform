import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FirewallError } from '@nebulahome/contracts';
import { GEO_FILES } from '@nebulahome/geoip';
import { createLogger } from '@nebulahome/logging';

import { FirewallGate } from './firewall-gate.js';
import { AddressJudge } from './firewall-judge.js';
import {
  AsnIndex,
  displayTarget,
  extendedUntil,
  parseRuleTarget,
  rangesOverlap,
} from './firewall-rules.js';
import type { FirewallSettings } from './firewall-settings.js';

const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });

describe('parseRuleTarget', () => {
  it('reads addresses, ranges and networks, written canonically', () => {
    expect(parseRuleTarget('203.0.113.7')).toEqual({
      kind: 'range',
      cidr: '203.0.113.7/32',
      canonical: '203.0.113.7',
      size: 1,
    });
    expect(parseRuleTarget(' 203.0.113.77/24 ')).toMatchObject({
      cidr: '203.0.113.0/24',
      canonical: '203.0.113.0/24',
      size: 256,
    });
    expect(parseRuleTarget('2001:DB8:0::1/64')).toMatchObject({ cidr: '2001:db8::/64' });
    expect(parseRuleTarget('as 9009')).toEqual({
      kind: 'network',
      asn: 9009,
      canonical: 'AS9009',
    });
  });

  it('refuses whatever is not one, however it is dressed', () => {
    for (const text of [
      '',
      'hetzner',
      '1.2.3.4; flush ruleset',
      '1.2.3.4\nadd rule inet nebulahome nebula accept',
      '1.2.3.4 }',
      '@home4',
      '10.0.0.0/33',
      '10.0.0.0/-1',
      'AS0',
      'AS99999999999',
    ]) {
      expect(parseRuleTarget(text), text).toBeNull();
    }
  });

  it('shows a single address without its prefix', () => {
    expect(displayTarget('46.37.14.9/32')).toBe('46.37.14.9');
    expect(displayTarget('2001:db8::1/128')).toBe('2001:db8::1');
    expect(displayTarget('2.228.10.0/24')).toBe('2.228.10.0/24');
  });
});

describe('rangesOverlap', () => {
  it('finds a range inside another, either way round', () => {
    expect(rangesOverlap('192.168.0.0/16', '192.168.1.4/32')).toBe(true);
    expect(rangesOverlap('0.0.0.0/0', '192.168.0.0/16')).toBe(true);
    expect(rangesOverlap('10.0.0.0/8', '11.0.0.0/8')).toBe(false);
    expect(rangesOverlap('fc00::/7', '10.0.0.0/8')).toBe(false);
  });
});

describe('extendedUntil', () => {
  it('adds a day to the end, or to now when the end has passed', () => {
    const now = new Date('2026-11-30T12:00:00Z');
    expect(extendedUntil(new Date('2026-12-01T00:00:00Z'), now)).toEqual(
      new Date('2026-12-02T00:00:00Z'),
    );
    expect(extendedUntil(new Date('2026-11-01T00:00:00Z'), now)).toEqual(
      new Date('2026-12-01T12:00:00Z'),
    );
  });
});

describe('AsnIndex', () => {
  let dir: string;
  const version = 'v-20261130T000000Z';

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'nebula-asn-'));
    await mkdir(join(dir, version));
    await writeFile(
      join(dir, version, GEO_FILES.networkV4),
      [
        '1.0.0.0/24,13335,"Cloudflare, Inc."',
        '104.16.0.0/13,13335,"Cloudflare, Inc."',
        '5.75.128.0/17,24940,Hetzner Online GmbH',
        'not a line',
      ].join('\n'),
    );
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('names a network and counts its ranges, and finds networks by name', async () => {
    const index = new AsnIndex(dir, { version });
    expect(await index.of(13_335)).toEqual({ org: 'Cloudflare, Inc.', ranges: 2 });
    expect(await index.of(1)).toBeNull();
    expect(await index.search('hetz')).toEqual([
      { asn: 24_940, org: 'Hetzner Online GmbH', ranges: 1 },
    ]);
    expect(await index.search('he')).toEqual([]);
  });

  it('knows nothing without location data', async () => {
    expect(await new AsnIndex(dir, { version: null }).of(13_335)).toBeNull();
  });
});

describe('FirewallGate', () => {
  const settings: FirewallSettings = {
    enabled: true,
    offUntil: null,
    internet: 'countries',
    countries: ['IT'],
    geoipAuto: true,
    geoipSchedule: { mode: 'quietest', time: '04:00', timezone: 'UTC' },
    autoPasswords: { enabled: true, threshold: 10 },
    autoRequests: { enabled: true },
    autoMqtt: { enabled: true },
    proxies: [],
  };
  const geo = {
    country: (ip: string): string | null => (ip.startsWith('61.') ? 'CN' : 'IT'),
    network: () => null,
  };
  const session = '00000000-0000-4000-8000-0000000000aa';

  /**
   * A gate that read these settings.
   *
   * @param changes - What differs from the settings above.
   * @param isPaused - Whether `FIREWALL_OFF` is set.
   * @returns The gate.
   */
  const gateWith = (changes: Partial<FirewallSettings> = {}, isPaused = false): FirewallGate => {
    const gate = new FirewallGate({
      read: () => Promise.reject(new Error('not read here')),
      geo,
      isPaused: () => isPaused,
      logger,
    });
    gate.use(
      new AddressJudge({
        rules: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            kind: 'block',
            target: '46.37.14.9/32',
            asn: null,
            scope: 'web',
            until: null,
            note: '',
          },
        ],
        settings: { ...settings, ...changes },
        trusted: [{ kind: 'session', id: session, ip: null, name: 'bobby' }],
        home: ['192.168.1.0/24'],
        hasGeoip: true,
        geo,
      }),
    );
    return gate;
  };

  it('lets your network in, refuses a blocked address and a country not admitted', () => {
    const gate = gateWith();
    expect(gate.screen('192.168.1.30')).toBe('pass');
    expect(gate.screen('::ffff:46.37.14.9')).toBe('blocked');
    expect(gate.screen('61.177.172.13')).toBe('country');
    expect(gate.screen('151.19.44.203')).toBe('pass');
  });

  it('lets everything in when paused, off, or before it read the rules', () => {
    expect(gateWith({}, true).screen('46.37.14.9')).toBe('pass');
    expect(gateWith({ enabled: false }).screen('46.37.14.9')).toBe('pass');
    expect(
      gateWith({ enabled: false, offUntil: '2000-01-01T00:00:00Z' }).screen('61.177.172.13'),
    ).toBe('country');
    const unread = new FirewallGate({
      read: () => Promise.reject(new Error('down')),
      geo,
      isPaused: () => false,
      logger,
    });
    expect(unread.screen('46.37.14.9')).toBe('pass');
  });

  it('treats an address that does not parse as of no known country', () => {
    expect(gateWith().screen('not an address')).toBe('country');
    expect(gateWith({ internet: 'everyone' }).screen('not an address')).toBe('pass');
  });

  it('lets a trusted session past the country rule, and nobody else', () => {
    const gate = gateWith();
    expect(gate.isTrusted({ sessionId: session })).toBe(true);
    expect(gate.isTrusted({ accessTokenId: session })).toBe(false);

    const call: Partial<FastifyRequest> = { firewallCountry: true };
    const request = call as FastifyRequest;
    expect(() => {
      gate.admit(request, { sessionId: session });
    }).not.toThrow();
    expect(() => {
      gate.admit(request, { sessionId: '00000000-0000-4000-8000-0000000000bb' });
    }).toThrow(FirewallError);
    expect(request.firewallStopped).toBe('country');
  });
});
