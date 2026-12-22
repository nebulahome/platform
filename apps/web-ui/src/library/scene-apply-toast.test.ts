import { beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@nebulahome/ui';

import { namesText, toastSceneApplied } from '@/library/scene-apply-toast';
import { MOVIE_NIGHT, outcomeOf } from '@/testing/scene-samples';

vi.mock('@nebulahome/ui', async (original) => ({
  ...(await original<object>()),
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const { members } = MOVIE_NIGHT;

describe('toastSceneApplied', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('says how many entities it set, and in how long', () => {
    const run = outcomeOf(members.slice(0, 2));

    toastSceneApplied(run, 'Movie night');

    expect(toast.success).toHaveBeenCalledWith({
      title: 'Movie night applied',
      message: '2 entities in 0.8 sec.',
    });
  });

  it('names what did not answer and offers to try again', () => {
    const onRetry = vi.fn();

    toastSceneApplied(
      outcomeOf(members.slice(0, 3), undefined, new Set(['light.tv_strip'])),
      'Movie night',
      { nameOf: () => 'TV strip', onRetry },
    );

    const [message] = vi.mocked(toast.warning).mock.calls[0] ?? [];

    expect(message).toMatchObject({ title: '2 of 3 applied', message: 'TV strip did not answer.' });

    message?.action?.onSelect();
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('says everything went back when one failure undoes the rest', () => {
    toastSceneApplied(
      outcomeOf(members.slice(0, 3), undefined, new Set(['light.tv_strip']), 'rollback'),
      'Movie night',
    );

    expect(vi.mocked(toast.error).mock.calls[0]?.[0]).toMatchObject({
      title: 'Movie night was put back',
      message: 'light.tv_strip did not answer. Everything went back to how it was.',
    });
  });
});

describe('namesText', () => {
  it('names up to three, then two and how many more', () => {
    expect(namesText(['TV'])).toBe('TV');
    expect(namesText(['A', 'B', 'C'])).toBe('A, B, and C');
    expect(namesText(['A', 'B', 'C', 'D'])).toBe('A, B, and 2 more');
  });
});
