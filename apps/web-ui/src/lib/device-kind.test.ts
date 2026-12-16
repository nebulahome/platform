/**
 * A device's kind, from its entities: the first rule that fits wins.
 */
import { describe, expect, it } from 'vitest';

import { DEVICE_GROUPS, deviceGroupOf } from '@/lib/device-kind';

describe('deviceGroupOf', () => {
  it('makes a plug that measures its power a plug, not a sensor', () => {
    expect(
      deviceGroupOf([
        { domain: 'switch', deviceClass: null },
        { domain: 'sensor', deviceClass: 'power' },
      ]),
    ).toBe('power');
  });

  it('makes a thermometer climate', () => {
    expect(
      deviceGroupOf([
        { domain: 'sensor', deviceClass: 'temperature' },
        { domain: 'sensor', deviceClass: 'battery' },
      ]),
    ).toBe('climate');
  });

  it('puts a light first, whatever else it has', () => {
    expect(
      deviceGroupOf([
        { domain: 'sensor', deviceClass: 'temperature' },
        { domain: 'light', deviceClass: null },
      ]),
    ).toBe('light');
  });

  it('tells covers, media, sensors and the rest apart', () => {
    expect(deviceGroupOf([{ domain: 'cover', deviceClass: null }])).toBe('cover');
    expect(deviceGroupOf([{ domain: 'media_player', deviceClass: null }])).toBe('media');
    expect(deviceGroupOf([{ domain: 'binary_sensor', deviceClass: 'door' }])).toBe('sensor');
    expect(deviceGroupOf([{ domain: 'button', deviceClass: null }])).toBe('other');
    expect(deviceGroupOf([])).toBe('other');
  });

  it('lists every group once, in display order', () => {
    expect(DEVICE_GROUPS).toEqual([
      'light',
      'climate',
      'cover',
      'media',
      'power',
      'sensor',
      'other',
    ]);
  });
});
