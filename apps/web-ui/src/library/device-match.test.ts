/**
 * Which devices a `device` option lets be chosen, and the vendor an integration's card fills in.
 */
import { describe, expect, it } from 'vitest';

import type { SetupField } from '@nebulahome/contracts';

import { aDevice } from '@/testing/fixtures';

import { deviceFieldOf, deviceMatches, withCardVendor } from './device-match';

const DUO = aDevice({ id: 'studio-plug', vendorId: 'acme', driverId: 'duo', model: 'DUO-2' });

describe('deviceMatches', () => {
  it('holds a device to every filter the field sets, and to none it leaves out', () => {
    expect(deviceMatches(DUO, {})).toBe(true);
    expect(deviceMatches(DUO, { vendor: 'acme', drivers: ['duo'], models: ['DUO-2'] })).toBe(true);
    expect(deviceMatches(DUO, { vendor: 'shelly' })).toBe(false);
    expect(deviceMatches(DUO, { drivers: ['bulb'] })).toBe(false);
    expect(deviceMatches(DUO, { models: ['DUO-1'] })).toBe(false);
    expect(deviceMatches({ ...DUO, model: null }, { models: ['DUO-2'] })).toBe(false);
  });
});

describe('withCardVendor', () => {
  it("gives a device field without a vendor the card's own integration", () => {
    const fields: SetupField[] = [
      { key: 'device', type: 'device', label: 'Plug', isRequired: true, drivers: ['duo'] },
      { key: 'other', type: 'device', label: 'Other', isRequired: false, vendor: 'beta' },
    ];
    const filled = withCardVendor(fields, 'acme');

    expect(filled[0]).toMatchObject({ vendor: 'acme', drivers: ['duo'] });
    expect(filled[1]).toMatchObject({ vendor: 'beta' });
    expect(deviceFieldOf(filled)?.key).toBe('device');
  });
});
