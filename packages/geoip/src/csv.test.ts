import { describe, expect, it } from 'vitest';

import { countrySpace, parseCountryLine, parseNetworkLine, readRanges } from './csv.js';
import { implausibility } from './plausible.js';

describe('the countries file', () => {
  it('reads a line', () => {
    expect(parseCountryLine('1.0.0.0/24,AU')).toEqual({
      cidr: '1.0.0.0/24',
      family: 4,
      prefix: 24,
      country: 'AU',
    });
    expect(parseCountryLine('2001:218:4000::/62,JP')?.cidr).toBe('2001:218:4000::/62');
  });

  it.each([
    '1.0.0.0/24',
    '1.0.0.0/24,ZZ',
    '1.0.0.0/24,au',
    '1.0.0.1/24,AU',
    'x,AU',
    '1.0.0.0/24,AU;rm -rf /',
    '1.0.0.0/24 AU',
  ])('drops %j', (line) => {
    expect(parseCountryLine(line)).toBeNull();
  });

  it('counts the dropped lines and skips blank ones', () => {
    const result = readRanges('1.0.0.0/24,AU\r\n\nbad\n2001:200::/32,JP\n', parseCountryLine);
    expect(result.rows.map((r) => r.country)).toEqual(['AU', 'JP']);
    expect(result.rejected).toBe(1);
  });
});

describe('the networks file', () => {
  it('reads plain and quoted names', () => {
    expect(parseNetworkLine('1.0.4.0/22,38803,Gtelecom Pty Ltd')).toMatchObject({
      asn: 38803,
      org: 'Gtelecom Pty Ltd',
    });
    expect(parseNetworkLine('1.0.0.0/24,13335,"Cloudflare, Inc."')?.org).toBe('Cloudflare, Inc.');
    expect(parseNetworkLine('1.0.0.0/24,1,"Say ""hi"""')?.org).toBe('Say "hi"');
  });

  it.each([
    '1.0.0.0/24',
    '1.0.0.0/24,0,x',
    '1.0.0.0/24,4294967296,x',
    '1.0.0.0/24,12a,x',
    '1.0.0.0/24,1,"open',
  ])('drops %j', (line) => {
    expect(parseNetworkLine(line)).toBeNull();
  });
});

describe('implausibility', () => {
  const many = (extra: Record<string, { v4: number; v6: number }>) => {
    const space: Record<string, { v4: number; v6: number }> = {};
    for (let i = 0; i < 160; i += 1) space[`C${String(i)}`] = { v4: 10_000_000, v6: 10 };
    return { ...space, ...extra };
  };

  it('accepts a first copy with enough countries, refuses a thin one', () => {
    expect(implausibility(null, many({}), [])).toBeNull();
    expect(implausibility(null, { IT: { v4: 1, v6: 1 } }, ['IT'])).toMatch(/Only 1 countries/);
  });

  it('refuses a copy where an admitted country loses half its space', () => {
    const before = many({ IT: { v4: 1_000_000, v6: 100 } });
    expect(implausibility(before, many({ IT: { v4: 900_000, v6: 100 } }), ['IT'])).toBeNull();
    expect(implausibility(before, many({ IT: { v4: 400_000, v6: 100 } }), ['IT'])).toMatch(
      /IT would lose/,
    );
    expect(implausibility(before, many({ IT: { v4: 1_000_000, v6: 10 } }), ['IT'])).toMatch(
      /IT would lose/,
    );
  });

  it('sums the space per country', () => {
    const rows = readRanges(
      '1.0.0.0/24,IT\n1.0.1.0/24,IT\n2001:db8::/48,IT\n',
      parseCountryLine,
    ).rows;
    expect(countrySpace(rows)).toEqual({ IT: { v4: 512, v6: 65536 } });
  });
});
