import { describe, expect, it } from 'vitest';

import { aDevice } from '@/testing/fixtures';

import { deviceKindsOf } from './device-kinds';

describe('deviceKindsOf', () => {
  it('gives one of each icon, the commonest first', () => {
    const devices = ['plug', 'lamp', 'lamp', 'blinds', 'lamp', 'plug'].map((icon) =>
      aDevice({ icon }),
    );

    expect(deviceKindsOf(devices).map((kind) => kind.key)).toEqual(['lamp', 'plug', 'blinds']);
  });

  it('tells devices without an icon apart by how they are reached, as they are drawn', () => {
    const devices = [
      aDevice({ icon: null, transport: 'matter' }),
      aDevice({ icon: null, transport: 'matter' }),
      aDevice({ icon: null, transport: 'shelly/rpc' }),
    ];

    expect(deviceKindsOf(devices)).toHaveLength(2);
  });
});
