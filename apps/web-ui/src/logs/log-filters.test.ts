import { describe, expect, it } from 'vitest';

import { LOG_VIEW_LEVELS } from '@nebulahome/contracts';

import { isNarrowed, LOG_CODEC, toggleLevel, WHOLE_LOG } from './log-filters';

describe('LOG_CODEC', () => {
  it('comes back from the address as it went, and leaves a plain log plain', () => {
    const filter = {
      ...WHOLE_LOG,
      view: 'lines' as const,
      period: '7d' as const,
      from: '2026-12-22T08:00:00.000Z',
      to: '2026-12-22T09:00:00.000Z',
      levels: ['error' as const],
      sources: ['integration:shelly', 'service:core'],
      instance: 'garage-relay',
      q: 'socket',
    };

    expect(LOG_CODEC.read(new URLSearchParams(LOG_CODEC.write(filter)))).toEqual(filter);
    expect(LOG_CODEC.write(WHOLE_LOG)).toEqual({});
  });

  it('leaves out what an address made up', () => {
    const read = LOG_CODEC.read(
      new URLSearchParams('view=all&period=1y&from=never&level=loud,error&source=shelly,service:'),
    );

    expect(read).toEqual({ ...WHOLE_LOG, levels: ['error'] });
  });
});

describe('isNarrowed', () => {
  it('is about what is left out, not about how the log is looked at', () => {
    expect(isNarrowed({ ...WHOLE_LOG, view: 'live', period: '14d', open: 'a' })).toBe(false);
    expect(isNarrowed({ ...WHOLE_LOG, trace: 'a' })).toBe(true);
  });
});

describe('toggleLevel', () => {
  it('leaves the first level pressed alone, adds the others, and comes back to all of them', () => {
    const errors = toggleLevel([], 'error', LOG_VIEW_LEVELS);

    expect(errors).toEqual(['error']);
    expect(toggleLevel(errors, 'info', LOG_VIEW_LEVELS)).toEqual(['error', 'info']);
    expect(toggleLevel(errors, 'error', LOG_VIEW_LEVELS)).toEqual([]);
    expect(toggleLevel(['error'], 'warning', ['error', 'warning'])).toEqual([]);
  });
});
