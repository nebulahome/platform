import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { Geo, GEO_FILES, type OpenDb } from '@nebulahome/geoip';
import { createLogger } from '@nebulahome/logging';

import type { ApiContext } from '../context.js';

import { checksumOf, GeoipUpdater } from './geoip-updater.js';

const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

// The fake databases are JSON: an address to its record.
const fakeOpen: OpenDb = (buffer) => {
  const table = JSON.parse(buffer.toString('utf8')) as Record<string, unknown>;
  return { get: (ip: string) => table[ip] ?? null };
};

// A copy of the location data: 160 countries, IT with `itBlocks` /16s.
function release(itBlocks: number): Record<string, string> {
  const v4: string[] = [];
  const countries: Record<string, unknown> = {};
  const codes =
    'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO'.split(
      ' ',
    );
  codes.forEach((code, i) => {
    const cidr = `${String(10 + Math.floor(i / 200))}.${String(i % 200)}.0.0/16`;
    v4.push(`${cidr},${code}`);
    countries[cidr.split('/')[0] ?? ''] = { country: { iso_code: code } };
  });
  for (let i = 0; i < itBlocks; i += 1) {
    const cidr = `100.${String(i)}.0.0/16`;
    v4.push(`${cidr},IT`);
    countries[cidr.split('/')[0] ?? ''] = { country: { iso_code: 'IT' } };
  }
  countries['2001:db8::'] = { country: { iso_code: 'IT' } };
  const networks: Record<string, unknown> = { '2001:db8::': { autonomous_system_number: 64_496 } };
  const asnLines: string[] = [];
  for (let i = 0; i < 3000; i += 1) {
    const cidr = `20.${String(Math.floor(i / 250))}.${String(i % 250)}.0/24`;
    asnLines.push(`${cidr},${String(64_512 + i)},"Net, ${String(i)}"`);
    networks[cidr.split('/')[0] ?? ''] = { autonomous_system_number: 64_512 + i };
  }
  return {
    [GEO_FILES.countryDb]: JSON.stringify(countries),
    [GEO_FILES.networkDb]: JSON.stringify(networks),
    [GEO_FILES.countryV4]: `${v4.join('\n')}\n`,
    [GEO_FILES.countryV6]: '2001:db8::/32,IT\n',
    [GEO_FILES.networkV4]: `${asnLines.join('\n')}\n`,
    [GEO_FILES.networkV6]: '2001:db8::/32,64496,Doc\n',
  };
}

// A fetch serving a release, with its checksums; `tamper` breaks one file after its checksum is taken.
function server(files: Record<string, string>, tamper?: string): typeof globalThis.fetch {
  return (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const [, kind = '', name = ''] = /\/(latest|checksum)\/([^/]+)$/.exec(url) ?? [];
    const file = kind === 'checksum' ? name.replace(/\.sha256$/, '') : name;
    const body = files[file];
    if (body === undefined) return Promise.resolve(new Response('missing', { status: 404 }));
    if (kind === 'checksum') {
      const hex = createHash('sha256').update(body).digest('hex');
      return Promise.resolve(new Response(`${hex}  ${file}\n`));
    }
    return Promise.resolve(new Response(file === tamper ? `${body}x` : body));
  };
}

// A database answering the firewall's settings and taking events.
function database(settings: Record<string, unknown> = {}): {
  db: ApiContext['db'];
  events: unknown[];
} {
  const events: unknown[] = [];
  const rows = Object.entries(settings).map(([key, value]) => ({ key, value }));
  const db = {
    select: () => ({ from: () => ({ where: () => Promise.resolve(rows) }) }),
    insert: () => ({
      values: (row: unknown) => {
        events.push(row);
        return Promise.resolve();
      },
    }),
    execute: () => Promise.reject(new Error('no quiet time here')),
  } as unknown as ApiContext['db'];
  return { db, events };
}

async function updater(fetch: typeof globalThis.fetch, settings?: Record<string, unknown>) {
  const directory = await mkdtemp(join(tmpdir(), 'geoip-updater-'));
  dirs.push(directory);
  const { db, events } = database(settings);
  const geo = new Geo(directory, fakeOpen);
  const onUpdated = vi.fn();
  let clock = Date.parse('2026-11-30T04:00:00Z');
  const instance = new GeoipUpdater({
    directory,
    baseUrl: 'https://example.test/releases/download/',
    userAgent: 'test',
    fetch,
    db,
    geo,
    logger,
    onUpdated,
    openDb: fakeOpen,
    now: () => new Date((clock += 60_000)),
  });
  return { instance, directory, geo, onUpdated, events };
}

describe('GeoipUpdater', () => {
  it('switches to a copy that checks out', async () => {
    const { instance, directory, geo, onUpdated, events } = await updater(server(release(20)));
    expect((await instance.status()).state).toBe('never');

    await instance.update();

    const current = (await readFile(join(directory, 'CURRENT'), 'utf8')).trim();
    expect(current).toMatch(/^v-20261130T04\d{4}Z$/);
    expect(geo.version).toBe(current);
    expect(geo.country('100.3.0.0')).toBe('IT');
    expect(onUpdated).toHaveBeenCalledOnce();
    expect(events).toEqual([expect.objectContaining({ kind: 'geoip_updated' })]);
    const status = await instance.status();
    expect(status.state).toBe('ready');
    expect(status.sizeBytes).toBeGreaterThan(0);
    expect(status.error).toBeNull();
  });

  it('keeps the copy in use when a file does not match its checksum', async () => {
    const good = await updater(server(release(20)));
    await good.instance.update();
    const before = await readFile(join(good.directory, 'CURRENT'), 'utf8');

    const bad = new GeoipUpdater({
      directory: good.directory,
      baseUrl: 'https://example.test/releases/download',
      userAgent: 'test',
      fetch: server(release(20), GEO_FILES.countryV4),
      db: database().db,
      geo: good.geo,
      logger,
      openDb: fakeOpen,
      now: () => new Date('2026-12-01T04:00:00Z'),
    });
    await bad.update();

    expect(await readFile(join(good.directory, 'CURRENT'), 'utf8')).toBe(before);
    const status = await bad.status();
    expect(status.state).toBe('failed');
    expect(status.error).toMatch(/does not match its checksum/);
  });

  it('refuses a copy that would shrink an admitted country', async () => {
    const settings = { 'firewall.internet': 'countries', 'firewall.countries': ['IT'] };
    const first = await updater(server(release(20)), settings);
    await first.instance.update();
    const before = await readFile(join(first.directory, 'CURRENT'), 'utf8');

    const shrunk = new GeoipUpdater({
      directory: first.directory,
      baseUrl: 'https://example.test/releases/download',
      userAgent: 'test',
      fetch: server(release(5)),
      db: database(settings).db,
      geo: first.geo,
      logger,
      openDb: fakeOpen,
      now: () => new Date('2026-12-01T04:00:00Z'),
    });
    await shrunk.update();

    expect(await readFile(join(first.directory, 'CURRENT'), 'utf8')).toBe(before);
    expect((await shrunk.status()).error).toMatch(/IT would lose/);
  });

  it('runs one download at a time', async () => {
    const { instance } = await updater(server(release(20)));
    const a = instance.update();
    const b = instance.update();
    expect(a).toBe(b);
    await a;
  });
});

describe('checksumOf', () => {
  it('reads sha256sum lines and refuses others', () => {
    const hex = 'a'.repeat(64);
    expect(checksumOf(`${hex}  user-country.mmdb\n`, 'user-country.mmdb')).toBe(hex);
    expect(() => checksumOf(`${hex}  other.mmdb`, 'user-country.mmdb')).toThrow(/unreadable/);
    expect(() => checksumOf('nope', 'user-country.mmdb')).toThrow(/unreadable/);
  });
});
