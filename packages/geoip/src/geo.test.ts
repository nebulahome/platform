import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  CURRENT_FILE,
  DbLookup,
  GEO_FILES,
  isVersionName,
  openGeo,
  versionName,
  type OpenDb,
} from './geo.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

// A fake database: the file's text is JSON mapping an address to its record.
const fakeOpen: OpenDb = (buffer: Buffer) => {
  const table = JSON.parse(buffer.toString('utf8')) as Record<string, unknown>;
  return { get: (ip: string) => table[ip] ?? null };
};

async function copy(
  dir: string,
  name: string,
  countries: object,
  networks: object,
  current = true,
) {
  await mkdir(join(dir, name), { recursive: true });
  await writeFile(join(dir, name, GEO_FILES.countryDb), JSON.stringify(countries));
  await writeFile(join(dir, name, GEO_FILES.networkDb), JSON.stringify(networks));
  if (current) await writeFile(join(dir, CURRENT_FILE), `${name}\n`);
}

describe('openGeo', () => {
  it('answers null before the first copy, then follows the copy in use', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'geoip-'));
    dirs.push(dir);
    const geo = await openGeo(dir, fakeOpen);
    expect(geo.version).toBeNull();
    expect(geo.country('203.0.113.7')).toBeNull();

    await copy(
      dir,
      'v-20261130T040000Z',
      { '203.0.113.7': { country: { iso_code: 'IT' } } },
      {
        '203.0.113.7': {
          autonomous_system_number: 3269,
          autonomous_system_organization: 'Telecom Italia',
        },
      },
    );
    expect(await geo.refresh()).toBe(true);
    expect(geo.country('::ffff:203.0.113.7')).toBe('IT');
    expect(geo.network('203.0.113.7')).toEqual({ asn: 3269, org: 'Telecom Italia' });
    expect(await geo.refresh()).toBe(false);

    await copy(dir, 'v-20261201T040000Z', { '203.0.113.7': { country: { iso_code: 'CH' } } }, {});
    expect(await geo.refresh()).toBe(true);
    expect(geo.country('203.0.113.7')).toBe('CH');
    expect(geo.network('203.0.113.7')).toBeNull();
  });

  it('ignores a CURRENT that names something else than a copy', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'geoip-'));
    dirs.push(dir);
    await writeFile(join(dir, CURRENT_FILE), '../../etc\n');
    const geo = await openGeo(dir, fakeOpen);
    expect(geo.version).toBeNull();
  });

  it('refuses odd records and odd addresses', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'geoip-'));
    dirs.push(dir);
    await copy(
      dir,
      'v-20261130T040000Z',
      { '1.1.1.1': { country: { iso_code: 'it' } } },
      {
        '1.1.1.1': { autonomous_system_number: -4 },
      },
    );
    const geo = await openGeo(dir, fakeOpen);
    expect(geo.country('1.1.1.1')).toBeNull();
    expect(geo.network('1.1.1.1')).toBeNull();
    expect(geo.country('not an address')).toBeNull();
  });
});

describe('version names', () => {
  it('round-trips', () => {
    const name = versionName(new Date('2026-11-30T04:00:00.123Z'));
    expect(name).toBe('v-20261130T040000Z');
    expect(isVersionName(name)).toBe(true);
    expect(isVersionName('v-2026')).toBe(false);
  });
});

describe('the range of an address', () => {
  it('comes from the network database with its prefix length', () => {
    const lookup = new DbLookup(null, {
      get: () => ({ autonomous_system_number: 3269 }),
      getWithPrefixLength: () => [{ autonomous_system_number: 3269 }, 16],
    });
    expect(lookup.range('79.33.4.150')).toEqual({ cidr: '79.33.0.0/16', size: 65_536 });
    expect(new DbLookup(null, { get: () => null }).range('79.33.4.150')).toBeNull();
  });
});
