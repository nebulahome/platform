/**
 * The firewall summary's comparison with the period before: what the previous-period query sums
 * reaches the totals, for the connections, the let in, the stopped and the data received.
 */
import { describe, expect, it } from 'vitest';

import { databaseAnswering } from '../testing/hub-harness.js';

import { readFirewallSummary } from './firewall-summary.js';

describe('the firewall summary', () => {
  it('carries the period before for every tile', async () => {
    // In the order the summary asks: totals, the period before, the series, countries, services.
    const db = databaseAnswering(
      [{ lan: '40', let_in: '6', stopped: '2', out: '9', bytes_in: '5000', bytes_out: '700' }],
      [{ connections: '50', let_in: '4', stopped: '3', bytes_in: '2048' }],
    );

    const summary = await readFirewallSummary(db, '24h', new Date('2026-12-01T12:00:00Z'));

    expect(summary.totals).toMatchObject({
      letIn: 6,
      stopped: 2,
      bytesIn: 5000,
      previousConnections: 50,
      previousLetIn: 4,
      previousStopped: 3,
      previousBytesIn: 2048,
    });
  });

  it('reads a period before with nothing in it as zero', async () => {
    const db = databaseAnswering(
      [],
      [{ connections: null, let_in: null, stopped: null, bytes_in: null }],
    );

    const summary = await readFirewallSummary(db, '1h', new Date('2026-12-01T12:00:00Z'));

    expect(summary.totals.previousLetIn).toBe(0);
    expect(summary.totals.previousStopped).toBe(0);
    expect(summary.totals.previousBytesIn).toBe(0);
  });
});
