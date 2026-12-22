import { describe, expect, it } from 'vitest';

import { createLogger } from '@nebulahome/logging';

import { followVendors, vendorLoggerOf } from './vendor-loggers.js';

describe('vendorLoggerOf', () => {
  it('is one for each vendor, and a recording reaches the devices already running', () => {
    const lines: Record<string, unknown>[] = [];
    const hub = createLogger(
      { service: 'hub', version: '1', level: 'info' },
      { write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>) },
    );
    const relay = vendorLoggerOf(hub, 'shelly').child({ instanceId: 'relay' });
    const lamp = vendorLoggerOf(hub, 'tuya').child({ instanceId: 'lamp' });

    followVendors(hub, 'info', ({ kind, id }) => kind === 'integration' && id === 'shelly');
    relay.debug('step');
    lamp.debug('step');
    followVendors(hub, 'info', () => false);
    relay.debug('step');

    expect(vendorLoggerOf(hub, 'shelly')).toBe(vendorLoggerOf(hub, 'shelly'));
    expect(vendorLoggerOf(hub, null)).toBe(hub);
    expect(lines).toMatchObject([{ vendorId: 'shelly', instanceId: 'relay', msg: 'step' }]);
  });
});
