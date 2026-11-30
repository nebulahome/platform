import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GEO_FILES } from '@nebulahome/geoip';

import type { Perimeter } from '../aggregate.js';

import { buildScript, watchScript, withoutNested, type RulePlan } from './build.js';
import {
  MAX_RULES,
  planOf,
  readCountryRanges,
  validateRules,
  validateSettings,
  type StoredRule,
} from './read.js';
import { parseStoppedSet, StoppedCounter } from './run.js';

const NOW = new Date('2026-11-30T12:00:00Z');

const perimeter: Perimeter = {
  listening: new Map([
    ['tcp:443', 'proxy'],
    ['tcp:80', 'proxy'],
    ['tcp:1883', 'hub'],
    ['udp:5683', 'hub'],
  ]),
  published: new Map([['tcp:8080', 'container:zigbee2mqtt']]),
  containerAddresses: new Map([['172.30.0.2', 'container:zigbee2mqtt']]),
};

/** A plan with a bit of everything. */
const PLAN: RulePlan = {
  home: ['192.168.1.0/24', 'fe80::/10'],
  ports: { tcp: [443, 80, 1883, 8080], udp: [5683] },
  webPorts: [443, 80],
  nebulaAddresses: ['172.30.0.2/32'],
  allow: ['81.2.69.160/32'],
  block: [
    { cidr: '2.228.10.0/24', timeoutSeconds: null },
    { cidr: '2.228.10.7/32', timeoutSeconds: 600 },
    { cidr: '46.37.14.9/32', timeoutSeconds: 900 },
    { cidr: '2001:db8:1:2::/64', timeoutSeconds: 900 },
  ],
  webBlock: [{ cidr: '79.0.0.0/8', timeoutSeconds: null }],
  policy: 'everyone',
  countries: [],
};

describe('buildScript', () => {
  it('writes the observation chain alone when there is nothing to apply', async () => {
    await expect(watchScript()).toMatchFileSnapshot('../../test/golden/watch.nft');
  });

  it('writes the invariants, the sets and the blocks for everyone', async () => {
    await expect(buildScript(PLAN)).toMatchFileSnapshot('../../test/golden/everyone.nft');
  });

  it('drops what is not a country admitted, counted first', async () => {
    await expect(
      buildScript({ ...PLAN, policy: 'countries', countries: ['5.88.0.0/13', '2a01:e0a::/32'] }),
    ).toMatchFileSnapshot('../../test/golden/countries.nft');
  });

  it('drops everything but your network on the other ports with nobody', async () => {
    await expect(buildScript({ ...PLAN, policy: 'nobody' })).toMatchFileSnapshot(
      '../../test/golden/nobody.nft',
    );
  });

  it('counts and drops in two rules, never one', () => {
    const lines = buildScript(PLAN).split('\n');
    const counting = lines.findIndex((line) => line.includes('ip saddr @block4 meta l4proto'));
    expect(lines[counting]).toContain('update @stopped4');
    expect(lines[counting]).not.toContain('drop');
    expect(lines[counting + 1]).toBe('    ip saddr @block4 drop');
  });

  it('keeps out every value that is not a range or a port', () => {
    const script = buildScript({
      ...PLAN,
      allow: ['1.2.3.4/32; flush ruleset', '1.2.3.4/32 }', 'home4', '1.2.3.4/32\nadd rule x'],
      block: [
        { cidr: '5.6.7.8/32', timeoutSeconds: Number.NaN },
        { cidr: '5.6.7.9/32', timeoutSeconds: -5 },
        { cidr: '@allow4', timeoutSeconds: null },
      ],
      ports: { tcp: [0, 65_536, 1.5, 443], udp: [] },
    });
    expect(script).not.toContain('flush ruleset');
    expect(script).not.toContain('add rule');
    expect(script).not.toContain('5.6.7.');
    expect(script).toContain('set allow4 { type ipv4_addr; flags interval; auto-merge; }');
    expect(script).toContain('set ports_tcp { type inet_service; elements = { 443 }; }');
    expect(script).toContain('set ports_udp { type inet_service; }');
  });
});

describe('withoutNested', () => {
  it('keeps the larger range when one holds another', () => {
    expect(
      withoutNested([
        { cidr: '10.1.2.3/32', timeoutSeconds: 60 },
        { cidr: '10.1.0.0/16', timeoutSeconds: 30 },
        { cidr: '10.2.0.0/16', timeoutSeconds: null },
        { cidr: '2001:db8::/32', timeoutSeconds: null },
        { cidr: '2001:db8:1::1/128', timeoutSeconds: null },
      ]).map((element) => element.cidr),
    ).toEqual(['10.2.0.0/16', '10.1.0.0/16', '2001:db8::/32']);
  });
});

describe('validateRules', () => {
  /**
   * A stored rule.
   *
   * @param extra - What differs.
   * @returns The rule.
   */
  const row = (extra: Partial<StoredRule>): StoredRule => ({
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'block',
    target: '46.37.14.9/32',
    asn: null,
    scope: 'nebula',
    until: null,
    ...extra,
  });

  it('drops what does not parse, and says why', () => {
    const dropped: string[] = [];
    const kept = validateRules(
      [
        row({}),
        row({ kind: 'drop' }),
        row({ scope: 'everything' }),
        row({ target: '1.2.3.4; flush ruleset' }),
        row({ target: null, asn: null }),
        row({ target: '1.2.3.0/24', asn: 13_335 }),
        row({ target: null, asn: 0 }),
        row({ until: new Date('2026-11-30T11:00:00Z') }),
        row({ target: null, asn: 24_940, kind: 'allow' }),
      ],
      NOW,
      (id, why) => {
        dropped.push(id === '' ? '' : why);
      },
    );
    expect(kept.map((rule) => rule.cidr ?? `AS${String(rule.asn)}`)).toEqual([
      '46.37.14.9/32',
      'AS24940',
    ]);
    expect(dropped).toEqual([
      'unknown kind',
      'unknown scope',
      'not one range or one network',
      'not one range or one network',
      'not one range or one network',
      'not one range or one network',
      'ended',
    ]);
  });

  it('keeps at most the limit of rules', () => {
    let dropped = 0;
    const rows = Array.from({ length: MAX_RULES + 3 }, () => row({}));
    expect(
      validateRules(rows, NOW, () => {
        dropped += 1;
      }),
    ).toHaveLength(MAX_RULES);
    expect(dropped).toBe(3);
  });
});

describe('validateSettings', () => {
  it('reads each setting, and a value that does not parse as its default', () => {
    expect(
      validateSettings(
        new Map<string, unknown>([
          ['firewall.enabled', 'no'],
          ['firewall.internet', 'everyone; drop'],
          ['firewall.countries', ['IT', 'ZZ', 'IT', 7, '} drop']],
        ]),
        NOW,
      ),
    ).toEqual({ isOn: true, internet: 'everyone', countries: ['IT'] });
  });

  it('is off until a while off has passed', () => {
    const off = (until: string | null): boolean =>
      validateSettings(
        new Map<string, unknown>([
          ['firewall.enabled', false],
          ['firewall.off_until', until],
        ]),
        NOW,
      ).isOn;
    expect(off(null)).toBe(false);
    expect(off('2026-11-30T13:00:00Z')).toBe(false);
    expect(off('2026-11-30T11:59:00Z')).toBe(true);
  });
});

describe('planOf', () => {
  it('turns the rules into sets, networks into their ranges, ends into timeouts', () => {
    const { plan, nextEnd, blocking } = planOf({
      rules: [
        {
          id: 'a',
          kind: 'block',
          scope: 'nebula',
          cidr: '46.37.14.9/32',
          asn: null,
          until: new Date('2026-11-30T12:15:00Z'),
        },
        { id: 'b', kind: 'block', scope: 'nebula', cidr: null, asn: 24_940, until: null },
        { id: 'c', kind: 'auto', scope: 'web', cidr: '79.0.0.0/8', asn: null, until: null },
        { id: 'd', kind: 'allow', scope: 'nebula', cidr: '81.2.69.160/32', asn: null, until: null },
      ],
      settings: { isOn: true, internet: 'countries', countries: ['IT'] },
      home: ['192.168.1.0/24'],
      perimeter,
      countryRanges: null,
      networkRanges: new Map([[24_940, ['5.75.128.0/17', '2a01:4f8::/32']]]),
      now: NOW,
    });
    expect(plan.block).toEqual([
      { cidr: '46.37.14.9/32', timeoutSeconds: 900 },
      { cidr: '5.75.128.0/17', timeoutSeconds: null },
      { cidr: '2a01:4f8::/32', timeoutSeconds: null },
    ]);
    expect(plan.webBlock).toEqual([{ cidr: '79.0.0.0/8', timeoutSeconds: null }]);
    expect(plan.allow).toEqual(['81.2.69.160/32']);
    expect(plan.ports).toEqual({ tcp: [443, 80, 1883, 8080], udp: [5683] });
    expect(plan.webPorts).toEqual([443, 80]);
    expect(plan.nebulaAddresses).toEqual(['172.30.0.2/32']);
    // Without location data the country rule waits (U22).
    expect(plan.policy).toBe('everyone');
    expect(nextEnd).toEqual(new Date('2026-11-30T12:15:00Z'));
    expect(blocking.map((rule) => rule.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('readCountryRanges', () => {
  let dir: string;
  const version = 'v-20261130T000000Z';

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'nebula-countries-'));
    await mkdir(join(dir, version));
    await writeFile(
      join(dir, version, GEO_FILES.countryV4),
      '5.88.0.0/13,IT\n1.0.0.0/24,AU\n10.0.0.1/8,IT\nnot,a line\n',
    );
    await writeFile(join(dir, version, GEO_FILES.countryV6), '2a01:e0a::/32,IT\n');
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reads the ranges of the countries admitted, strictly', async () => {
    expect(await readCountryRanges(dir, version, ['IT'], 100)).toEqual([
      '5.88.0.0/13',
      '2a01:e0a::/32',
    ]);
  });

  it('answers nothing without a copy, or past the limit', async () => {
    expect(await readCountryRanges(dir, null, ['IT'], 100)).toBeNull();
    expect(await readCountryRanges(dir, version, ['IT'], 1)).toBeNull();
  });
});

describe('the stopped sets', () => {
  const listing = (packets: number): string =>
    JSON.stringify({
      nftables: [
        { metainfo: { version: '1.0.9' } },
        {
          set: {
            family: 'inet',
            name: 'stopped4',
            table: 'nebulahome',
            elem: [
              {
                elem: {
                  val: { concat: ['203.0.113.7', 'tcp', 1883] },
                  timeout: 60,
                  expires: 55,
                  counter: { packets, bytes: packets * 60 },
                },
              },
              { elem: { val: { concat: ['bad', 'tcp', 1883] }, counter: { packets: 1 } } },
              { elem: { val: { concat: ['203.0.113.8', 'icmp', 0] }, counter: { packets: 1 } } },
            ],
          },
        },
      ],
    });

  it('reads each element and its counter, leaving out what does not parse', () => {
    expect(parseStoppedSet(listing(3))).toEqual([
      { remote: '203.0.113.7', protocol: 'tcp', port: 1883, packets: 3 },
    ]);
    expect(parseStoppedSet('not json')).toEqual([]);
    expect(parseStoppedSet('{"nftables": 7}')).toEqual([]);
  });

  it('counts what was dropped since the last reading', () => {
    const counter = new StoppedCounter();
    expect(counter.take(parseStoppedSet(listing(3)))).toEqual([
      { remote: '203.0.113.7', protocol: 'tcp', port: 1883, packets: 3 },
    ]);
    expect(counter.take(parseStoppedSet(listing(3)))).toEqual([]);
    expect(counter.take(parseStoppedSet(listing(5)))[0]?.packets).toBe(2);
    // The table applied again: the counter starts over.
    expect(counter.take(parseStoppedSet(listing(1)))[0]?.packets).toBe(1);
  });
});

describe('withoutNested at scale', () => {
  it('keeps thousands of /64 blocks of one /48 quickly', () => {
    const elements = Array.from({ length: 5000 }, (empty, index) => ({
      cidr: `2001:db8:1:${index.toString(16)}::/64`,
      timeoutSeconds: 900,
    }));
    const started = performance.now();
    expect(withoutNested(elements)).toHaveLength(5000);
    expect(
      withoutNested([{ cidr: '2001:db8:1::/48', timeoutSeconds: null }, ...elements]),
    ).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
