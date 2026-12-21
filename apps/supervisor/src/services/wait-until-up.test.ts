import { describe, expect, it, vi } from 'vitest';

import type { InspectedContainer } from '../docker/engine-schemas.js';

import { waitUntilUp, type WaitUntilUpOptions } from './wait-until-up.js';

/** What one look at the container finds. */
type Look = { status?: string; health?: string; restarts?: number };

/**
 * Waits for a container that looks as said, look after look; the last one goes on.
 *
 * @param looks - What each look finds.
 * @param options - How it is judged.
 * @returns Why it is not up, or null.
 */
async function judge(
  looks: readonly Look[],
  options: Partial<WaitUntilUpOptions> = {},
): Promise<string | null> {
  let at = 0;
  const inspectContainer = vi.fn(async () => {
    const {
      status = 'running',
      health,
      restarts = 0,
    } = looks[Math.min(at, looks.length - 1)] ?? {};

    at += 1;

    return Promise.resolve({
      State: { Status: status, ...(health === undefined ? {} : { Health: { Status: health } }) },
      RestartCount: restarts,
    } as unknown as InspectedContainer);
  });

  return waitUntilUp({ inspectContainer }, 'id', {
    settleMs: 5,
    healthTimeoutMs: 20,
    pollMs: 1,
    ...options,
  });
}

describe('waitUntilUp', () => {
  it('takes a container as up once healthy, or once it ran a while without a health check', async () => {
    await expect(judge([{ health: 'starting' }, { health: 'healthy' }])).resolves.toBeNull();
    await expect(judge([{}])).resolves.toBeNull();
  });

  it('says why one is not: stopped, started again, unhealthy, or too slow', async () => {
    await expect(judge([{}, { status: 'exited' }])).resolves.toMatch(/exited/u);
    // Between two crashes Docker says it is running.
    await expect(judge([{ health: 'starting', restarts: 1 }])).resolves.toMatch(/restarted 1/u);
    await expect(judge([{ health: 'unhealthy' }])).resolves.toMatch(/unhealthy/u);
    await expect(judge([{ health: 'starting' }])).resolves.toMatch(/not healthy after/u);
  });

  it('is lenient when asked: with a slow start, and with restarts from before', async () => {
    await expect(
      judge([{ health: 'starting' }], { isSlowStartAccepted: true }),
    ).resolves.toBeNull();
    await expect(
      judge([{ health: 'healthy', restarts: 7 }], { allowedRestarts: Number.POSITIVE_INFINITY }),
    ).resolves.toBeNull();
  });
});
