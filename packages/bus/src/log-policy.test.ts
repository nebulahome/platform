import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { busSubjects, type LogPolicy } from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';

import { BusClient } from './client.js';
import { FakeTransport } from './fake-transport.js';
import { followLogPolicy, setEveryStep } from './log-policy.js';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * A service that follows the policy, and what it writes.
 *
 * @returns What says a policy, and the loggers.
 */
function follow() {
  const logger = createLogger(
    { service: 'hub', version: '1', level: 'info' },
    { write: () => undefined },
  );
  const client = new BusClient({ transport: new FakeTransport(), source: 'hub', logger });
  const shelly = logger.child({ vendorId: 'shelly' });

  followLogPolicy(client, logger, { kind: 'service', id: 'hub' }, (isEveryStepOf, usual) => {
    setEveryStep(shelly, usual, isEveryStepOf({ kind: 'integration', id: 'shelly' }));
  });

  return {
    levels: () => [logger.level, shelly.level],
    say: async (policy: LogPolicy) => {
      client.publish(busSubjects.logPolicy(), policy);
      await vi.advanceTimersByTimeAsync(1);
    },
  };
}

describe('followLogPolicy', () => {
  it('writes every step when the owner chose everything, and stops when they change their mind', async () => {
    const { say, levels } = follow();

    await say({ level: 'debug', recording: null });
    expect(levels()).toEqual(['debug', 'debug']);
    // Said again every minute: the second time must not undo the first.
    await say({ level: 'debug', recording: null });
    expect(levels()).toEqual(['debug', 'debug']);
    await say({ level: 'info', recording: null });
    expect(levels()).toEqual(['info', 'info']);
  });

  it('records one source alone, and stops by itself when the time is up', async () => {
    const { say, levels } = follow();
    const until = new Date(Date.now() + 30 * 60_000);

    await say({ level: 'info', recording: { kind: 'integration', id: 'shelly', until } });
    expect(levels()).toEqual(['info', 'debug']);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(levels()).toEqual(['info', 'info']);
  });

  it('leaves a source with the same name and another kind alone', async () => {
    const { say, levels } = follow();
    const until = new Date(Date.now() + 1000);

    await say({ level: 'info', recording: { kind: 'package', id: 'shelly', until } });
    expect(levels()).toEqual(['info', 'info']);
  });
});
