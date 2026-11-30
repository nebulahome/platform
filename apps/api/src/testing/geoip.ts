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
import { FirewallGate } from '../services/firewall-gate.js';
import { AddressJudge } from '../services/firewall-judge.js';
import { FirewallLiveCache } from '../services/firewall-live.js';
import { FirewallRequestLog } from '../services/firewall-requests.js';
import { AsnIndex } from '../services/firewall-rules.js';
import { GeoipUpdater } from '../services/geoip-updater.js';
import { TrustedProxies } from '../services/trusted-proxies.js';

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
): Pick<
  ApiContext,
  | 'geo'
  | 'geoip'
  | 'firewall'
  | 'firewallLog'
  | 'firewallEvents'
  | 'firewallGate'
  | 'asns'
  | 'proxies'
> {
  const geo = new Geo(DIRECTORY);
  return {
    geo,
    asns: new AsnIndex(DIRECTORY, geo),
    proxies: new TrustedProxies(),

    // Never started, so it lets every call through until a test hands it a reading.
    firewallGate: new FirewallGate({
      /**
       * Reads the rules from the test database.
       *
       * @returns The reading.
       */
      read: async () =>
        AddressJudge.read({ db, geo, home: [], hasGeoip: geo.version !== null, now: new Date() }),
      geo,

      /**
       * Never paused.
       *
       * @returns False.
       */
      isPaused: () => false,
      logger,
    }),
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
