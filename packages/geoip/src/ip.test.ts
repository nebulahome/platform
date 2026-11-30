import { describe, expect, it } from 'vitest';

import { addressKey, normalizeIp, parseCidr, parseIp } from './ip.js';
import { cidrContains } from './ranges.js';

describe('normalizeIp', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:192.168.1.10', '192.168.1.10'],
    ['::FFFF:c0a8:010a', '192.168.1.10'],
    ['2001:0DB8:0000:0000:0000:0000:0000:0001', '2001:db8::1'],
    ['2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'],
    ['2001:db8:0:1:1:1:1:1', '2001:db8:0:1:1:1:1:1'],
    ['::', '::'],
    ['::1', '::1'],
    ['fe80::1:2', 'fe80::1:2'],
    ['::1.2.3.4', '::102:304'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeIp(input)).toBe(expected);
  });

  it.each(['', 'nope', '1.2.3', '256.1.1.1', '1::2::3', 'fe80::1%eth0', '203.0.113.7/24'])(
    'refuses %j',
    (input) => {
      expect(normalizeIp(input)).toBeNull();
    },
  );

  it('answers null for a socket with no address', () => {
    expect(normalizeIp(undefined)).toBeNull();
    expect(normalizeIp(null)).toBeNull();
  });
});

describe('parseCidr', () => {
  it('writes a range canonically', () => {
    expect(parseCidr('2001:DB8:0::/32')?.text).toBe('2001:db8::/32');
    expect(parseCidr('203.0.113.0/24')?.text).toBe('203.0.113.0/24');
    expect(parseCidr('203.0.113.7')?.text).toBe('203.0.113.7/32');
  });

  it('clears host bits, or refuses them when strict', () => {
    expect(parseCidr('10.1.2.3/8')?.text).toBe('10.0.0.0/8');
    expect(parseCidr('10.1.2.3/8', true)).toBeNull();
    expect(parseCidr('2001:db8::1/64', true)).toBeNull();
  });

  it.each(['10.0.0.0/33', '::/129', '10.0.0.0/', '10.0.0.0/x', '10.0.0.0/08x'])(
    'refuses %j',
    (input) => {
      expect(parseCidr(input)).toBeNull();
    },
  );
});

describe('addressKey', () => {
  it('keeps IPv4 and takes the /64 of IPv6', () => {
    expect(addressKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(addressKey('bad')).toBeNull();
  });
});

describe('parseIp', () => {
  it('reads both families', () => {
    expect(parseIp('1.2.3.4')?.family).toBe(4);
    expect(Array.from(parseIp('::ffff:1.2.3.4')!.bytes.slice(10))).toEqual([255, 255, 1, 2, 3, 4]);
  });
});

describe('cidrContains', () => {
  it('holds the addresses of the range and no others', () => {
    expect(cidrContains('203.0.113.0/24', '203.0.113.200')).toBe(true);
    expect(cidrContains('203.0.113.0/24', '203.0.114.1')).toBe(false);
    expect(cidrContains('2001:db8:1:2::/64', '2001:db8:1:2:abcd::1')).toBe(true);
    expect(cidrContains('2001:db8:1:2::/64', '203.0.113.1')).toBe(false);
    expect(cidrContains('203.0.113.7/32', '::ffff:203.0.113.7')).toBe(true);
    expect(cidrContains('nope', '203.0.113.7')).toBe(false);
  });
});
