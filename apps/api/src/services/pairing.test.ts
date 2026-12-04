/**
 * The flows `api` remembers: under the permission they were begun with, until they end or expire.
 */
import { describe, expect, it } from 'vitest';

import {
  NotFoundError,
  setupFieldSchema,
  type Identity,
  type PairingStep,
} from '@nebulahome/contracts';
import { isSealed, openSecrets, secretsKeyFrom } from '@nebulahome/db';

import { PAIRING_FLOW_TTL_MS, PairingFlows, withAnswers } from './pairing.js';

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

    // With what its question asked, which its answers are checked and sealed by.
    expect(flows.require(FLOW, holding('device:write'))).toEqual({ ...flow, asked: [] });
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

describe('withAnswers', () => {
  const key = secretsKeyFrom('22'.repeat(32));
  const asked = setupFieldSchema.array().parse([
    { key: 'password', type: 'secret', label: 'Code', isRequired: true },
    { key: 'channel', type: 'number', label: 'Channel' },
  ]);

  it('keeps the answers of a changed connection beside what was sent, the secret sealed', () => {
    const edit = { ...flow, values: { host: '192.168.1.9' }, asked };
    const answered = withAnswers(edit, { password: 'hunter22', channel: 2 }, key);

    expect(isSealed(answered.values?.['password'])).toBe(true);
    expect(openSecrets(answered.values ?? {}, key)).toEqual({
      host: '192.168.1.9',
      password: 'hunter22',
      channel: 2,
    });
  });

  it('keeps nothing for a flow that saves nothing', () => {
    const signIn = {
      permission: 'integration:configure',
      target: { owner: 'account', vendorId: 'cloudy' },
    } as const;

    expect(withAnswers(signIn, { code: '123456' }, key)).toBe(signIn);
  });
});
