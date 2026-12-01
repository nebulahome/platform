/**
 * The Who filter's addresses: nobody asked for is no narrowing; the people's sessions give their addresses,
 * normalized and without repeats.
 */
import { describe, expect, it } from 'vitest';

import { databaseAnswering } from '../testing/hub-harness.js';

import { readWhoAddresses } from './firewall-who.js';

const NOW = new Date('2026-12-01T12:00:00Z');

describe('the Who addresses', () => {
  it('are no narrowing when nobody is asked for', async () => {
    expect(await readWhoAddresses(databaseAnswering(), [], NOW)).toBeNull();
  });

  it('are the people’s session addresses, normalized and without repeats', async () => {
    const db = databaseAnswering([
      { lastIp: '::ffff:151.38.112.7', ipAddress: null },
      { lastIp: null, ipAddress: '151.38.112.7' },
      { lastIp: null, ipAddress: '93.41.200.18' },
      { lastIp: null, ipAddress: null },
    ]);

    expect(await readWhoAddresses(db, ['people'], NOW)).toEqual(['151.38.112.7', '93.41.200.18']);
  });
});
