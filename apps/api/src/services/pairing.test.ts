/**
 * The flows `api` remembers: under the permission they were begun with, until they end or expire.
 */
import { describe, expect, it } from 'vitest';

import { NotFoundError, type Identity, type PairingStep } from '@nebulahome/contracts';

import { PAIRING_FLOW_TTL_MS, PairingFlows } from './pairing.js';

const FLOW = '8f0e2c1a-3b4d-4e5f-8a9b-0c1d2e3f4a5b';
const ASK: PairingStep = { kind: 'ask', flowId: FLOW, message: 'Code?', fields: [] };
const flow = { permission: 'device:write', target: { owner: 'edit', deviceId: 'tv' } } as const;

/**
 * Somebody holding some permissions.
 *
 * @param permissions - What they hold.
 * @returns Their identity.
 */
function holding(...permissions: string[]): Identity {
  return {
    userId: '0b6f2f4e-8a1d-4c55-9a3e-2f1c7d9e0a11',
    username: 'owner',
    role: 'custom',
    permissions: permissions.map((key) => ({ key, scope: '*', effect: 'allow' as const })),
    credential: 'session',
  };
}

describe('PairingFlows', () => {
  it('asks the permission a flow was begun with, and forgets it when it ends or expires', () => {
    let now = 0;
    const flows = new PairingFlows(() => new Date(now));

    flows.note(ASK, flow);

    expect(flows.require(FLOW, holding('device:write'))).toEqual(flow);
    expect(() => flows.require(FLOW, holding('integration:configure'))).toThrow(
      'requires device:write',
    );

    flows.note({ kind: 'failed', message: 'No', canAddAnyway: false }, flow, FLOW);
    expect(() => flows.require(FLOW, holding('device:write'))).toThrow(NotFoundError);

    flows.note(ASK, flow);
    now = PAIRING_FLOW_TTL_MS;
    expect(() => flows.require(FLOW, holding('device:write'))).toThrow(NotFoundError);
  });
});
