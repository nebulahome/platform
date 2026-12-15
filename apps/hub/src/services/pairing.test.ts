import { describe, expect, it } from 'vitest';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import { NotFoundError, type JsonObject, type PairingStep } from '@nebulahome/contracts';
import { isSealed, openSecrets, sealSecrets, secretsKeyFrom } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { FLOW_TTL_MS, PairingService, type OwnerStep, type PairingRunner } from './pairing.js';

/** The installation's key, as the tests seal with it. */
const KEY = secretsKeyFrom('0'.repeat(64));

/**
 * A plug that asks its password when it has none, and connects with `hunter2`.
 *
 * @param finished - Where the values each finished flow kept are written down.
 * @returns The runner.
 */
const plug = (finished: JsonObject[]): PairingRunner => {
  /**
   * One recognition.
   *
   * @param values - What is known, opened.
   * @returns Where it stands.
   */
  const identify = (values: JsonObject): Promise<OwnerStep> =>
    Promise.resolve<OwnerStep>(
      values['password'] === 'hunter2'
        ? {
            kind: 'connected',
            finish: (kept: JsonObject): Promise<PairingStep> => {
              finished.push(kept);

              return Promise.resolve({
                kind: 'connected',
                result: { type: 'updated', deviceId: 'plug', values: {} },
              });
            },
          }
        : {
            kind: 'ask',
            message: 'This plug has a password.',
            fields: [
              {
                key: 'password',
                type: 'secret',
                label: 'Password',
                isRequired: true,
                maxLength: 512,
              },
            ],
            pending: values,
          },
    );

  return {
    vendorId: 'acme',
    canAddAnywayOnError: true,
    begin: identify,
    answer: (pending, answers) => identify({ ...pending, ...answers }),
  };
};

/**
 * An engine resolving every target to one runner.
 *
 * @param runner - The runner.
 * @param now - The clock.
 * @returns The engine.
 */
const engineOf = (runner: PairingRunner, now = (): number => 0): PairingService => {
  const logger = createLogger({ service: 'hub', version: '0.0.0', level: 'fatal' });
  const client = new BusClient({ transport: new FakeTransport(), source: 'hub', logger });

  return new PairingService({
    client,
    logger,
    secretsKey: KEY,
    resolve: () => Promise.resolve(runner),
    now,
  });
};

const TARGET = { owner: 'connection', vendorId: 'acme', connectionId: 'local' } as const;

describe('PairingService', () => {
  it('asks, then finishes with every value sealed, an answered secret too', async () => {
    const finished: JsonObject[] = [];
    const engine = engineOf(plug(finished));
    const first = await engine.begin({
      target: TARGET,
      values: { host: '192.168.1.60' },
      fromAccount: {},
    });

    expect(first.kind).toBe('ask');

    const last = await engine.answer(first.kind === 'ask' ? first.flowId : '', {
      password: 'hunter2',
    });

    expect(last).toEqual({
      kind: 'connected',
      result: { type: 'updated', deviceId: 'plug', values: {} },
    });
    expect(finished[0]?.['host']).toBe('192.168.1.60');
    expect(isSealed(finished[0]?.['password'])).toBe(true);
    expect(openSecrets(finished[0] ?? {}, KEY)['password']).toBe('hunter2');
  });

  it('opens what api sealed before the runner sees it', async () => {
    const finished: JsonObject[] = [];
    const engine = engineOf(plug(finished));
    const step = await engine.begin({
      target: TARGET,
      values: sealSecrets({ host: '192.168.1.60', password: 'hunter2' }, ['password'], KEY),
      fromAccount: {},
    });

    expect(step.kind).toBe('connected');
  });

  it('forgets a flow nobody answered in a quarter of an hour', async () => {
    let now = 0;
    const engine = engineOf(plug([]), () => now);
    const first = await engine.begin({ target: TARGET, values: {}, fromAccount: {} });

    now = FLOW_TTL_MS;

    await expect(
      engine.answer(first.kind === 'ask' ? first.flowId : '', { password: 'hunter2' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses answers that are not what the step asked', async () => {
    const engine = engineOf(plug([]));
    const first = await engine.begin({ target: TARGET, values: {}, fromAccount: {} });

    await expect(engine.answer(first.kind === 'ask' ? first.flowId : '', {})).rejects.toThrow(
      'not what the step asked',
    );
  });

  it('carries on with an action the question offered, without its fields, and with no other', async () => {
    const answered: { answers: JsonObject; action: string | undefined }[] = [];
    const engine = engineOf({
      vendorId: 'acme',
      canAddAnywayOnError: false,
      begin: () =>
        Promise.resolve({
          kind: 'ask',
          message: 'A code was emailed',
          fields: [{ key: 'code', type: 'text', label: 'Code', isRequired: true, maxLength: 16 }],
          actions: [{ id: 'resend', label: 'Send a new code' }],
          pending: {},
        }),
      answer: (pending, answers, signal, action) => {
        answered.push({ answers, action });

        return Promise.resolve({ kind: 'failed', message: 'Enough' });
      },
    });
    const first = await engine.begin({ target: TARGET, values: {}, fromAccount: {} });

    expect(first).toMatchObject({ actions: [{ id: 'resend', label: 'Send a new code' }] });

    const flowId = first.kind === 'ask' ? first.flowId : '';

    await expect(engine.answer(flowId, {}, 'format-disk')).rejects.toThrow('no such action');
    await expect(engine.answer(flowId, {}, 'resend')).resolves.toMatchObject({ kind: 'failed' });
    expect(answered).toEqual([{ answers: {}, action: 'resend' }]);
  });

  it('turns a step that threw into a failure that may still add the device', async () => {
    const engine = engineOf({
      vendorId: 'acme',
      canAddAnywayOnError: true,
      begin: () => Promise.reject(new Error('Nothing answered at 192.168.1.60')),
      answer: () => Promise.reject(new Error('unused')),
    });

    await expect(engine.begin({ target: TARGET, values: {}, fromAccount: {} })).resolves.toEqual({
      kind: 'failed',
      message: 'Nothing answered at 192.168.1.60',
      canAddAnyway: true,
    });
  });

  it('forgets the flows of a vendor being replaced, and a flow cancelled', async () => {
    const engine = engineOf(plug([]));
    const one = await engine.begin({ target: TARGET, values: {}, fromAccount: {} });
    const two = await engine.begin({ target: TARGET, values: {}, fromAccount: {} });

    expect(engine.cancel(one.kind === 'ask' ? one.flowId : '')).toBe(true);
    engine.forgetFlowsOf('acme');
    expect(engine.cancel(two.kind === 'ask' ? two.flowId : '')).toBe(false);
  });
});
