/**
 * The location data in tests: an empty folder, so every lookup answers null, and an updater that never reaches
 * the internet.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Geo } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import type { ApiContext } from '../context.js';
import { GeoipUpdater } from '../services/geoip-updater.js';

/** A folder with no location data in it. */
const DIRECTORY = join(tmpdir(), 'nebula-api-test-geoip');

/**
 * The location data and its updater for a test server.
 *
 * @param db - The database the updater reads its settings from.
 * @param logger - The logger.
 * @returns The two context members.
 */
export function testGeoip(
  db: ApiContext['db'],
  logger: PlatformLogger,
): Pick<ApiContext, 'geo' | 'geoip'> {
  const geo = new Geo(DIRECTORY);
  return {
    geo,
    geoip: new GeoipUpdater({
      directory: DIRECTORY,
      baseUrl: 'http://geoip.invalid',
      userAgent: 'test',

      /**
       * Refuses: tests never download.
       *
       * @returns Never; it always rejects.
       */
      fetch: () => Promise.reject(new Error('no internet in this test')),
      db,
      geo,
      logger,
    }),
  };
}
