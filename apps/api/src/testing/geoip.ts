/**
 * The firewall in tests: an empty folder of location data, so every lookup answers null, an updater that never
 * reaches the internet, and a live list nothing feeds.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Geo } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import type { ApiContext } from '../context.js';
import { EventFanout } from '../services/events.js';
import { FirewallEvents } from '../services/firewall-events.js';
import { FirewallLiveCache } from '../services/firewall-live.js';
import { FirewallRequestLog } from '../services/firewall-requests.js';
import { GeoipUpdater } from '../services/geoip-updater.js';

/** A folder with no location data in it. */
const DIRECTORY = join(tmpdir(), 'nebula-api-test-geoip');

/**
 * The firewall's members of a test server's context.
 *
 * @param db - The database the updater reads its settings from.
 * @param logger - The logger.
 * @param events - The fan-out the live list goes to; a new one when left out.
 * @returns The context members.
 */
export function testGeoip(
  db: ApiContext['db'],
  logger: PlatformLogger,
  events: EventFanout = new EventFanout(logger),
): Pick<ApiContext, 'geo' | 'geoip' | 'firewall' | 'firewallLog' | 'firewallEvents'> {
  const geo = new Geo(DIRECTORY);
  return {
    geo,
    firewall: new FirewallLiveCache({ db, events, logger }),
    firewallLog: new FirewallRequestLog({ db, logger }),
    firewallEvents: new FirewallEvents({ db, logger }),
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
