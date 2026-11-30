import { describe, expect, it } from 'vitest';

import { isAddressOrRange } from './firewall.js';
import { SETTINGS } from './settings.js';

describe('isAddressOrRange', () => {
  it.each([
    '203.0.113.7',
    '203.0.113.0/24',
    '0.0.0.0/0',
    '2001:db8::1',
    '2001:db8::/32',
    '2001:db8:a1b2:7e00:9c4:1f2e:51d0:23',
    '::1',
    '::ffff:192.168.1.10',
    'fe80::1/10',
  ])('accepts %s', (text) => {
    expect(isAddressOrRange(text)).toBe(true);
  });

  it.each([
    '',
    '203.0.113',
    '203.0.113.256',
    '203.0.113.0/33',
    '203.0.113.0/24/1',
    '203.0.113.0/',
    '2001:db8::/129',
    '2001:db8:::1',
    '2001:db8::1::2',
    '1:2:3:4:5:6:7',
    '12345::1',
    '203.0.113.7; flush ruleset',
    'example.com',
  ])('refuses %s', (text) => {
    expect(isAddressOrRange(text)).toBe(false);
  });
});

describe('firewall settings', () => {
  it('validates every default against its own schema', () => {
    for (const setting of SETTINGS.filter((s) => s.key.startsWith('firewall.'))) {
      expect(setting.schema.safeParse(setting.defaultValue).success, setting.key).toBe(true);
    }
  });
});
