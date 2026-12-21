import { describe, expect, it, vi } from 'vitest';

import type { PullProgress } from '../docker/engine-schemas.js';

import { pullImage, type PullStanding } from './pull-image.js';

/**
 * One line of a layer's download.
 *
 * @param current - The bytes so far, of a hundred.
 * @returns The line.
 */
function downloading(current: number): PullProgress {
  return { id: 'layer', status: 'Downloading', progressDetail: { current, total: 100 } };
}

describe('pullImage', () => {
  it('tells how far it got by the step asked, at most once a second, and the size at the end', async () => {
    vi.useFakeTimers();

    const told: PullStanding[] = [];
    const engine = {
      pull: vi.fn(async (image: string, tag: string, onProgress: (line: PullProgress) => void) => {
        for (const [current, afterMs] of [
          [1, 0],
          [3, 2000], // Too small a step.
          [20, 2000],
          [40, 100], // Too soon.
          [60, 2000],
        ] as const) {
          vi.advanceTimersByTime(afterMs);
          onProgress(downloading(current));
        }

        return Promise.resolve();
      }),
    };

    await expect(
      pullImage({
        engine,
        image: 'example/bridge',
        tag: '1.0.0',
        stepPercent: 5,
        onProgress: (standing) => told.push(standing),
      }),
    ).resolves.toBe(100);
    expect(told.map((each) => each.percent)).toEqual([1, 20, 60]);

    vi.useRealTimers();
  });
});
