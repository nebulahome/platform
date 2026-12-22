import { describe, expect, it } from 'vitest';

import { movePin } from '@/routes/settings/use-pin-drag';

describe('movePin', () => {
  it('puts a page at its new place among the others', () => {
    const pinned = ['/devices', '/tags', '/scenes'];

    expect(movePin(pinned, pinned, '/scenes', 0)).toEqual(['/scenes', '/devices', '/tags']);
    expect(movePin(pinned, pinned, '/devices', 2)).toEqual(['/tags', '/scenes', '/devices']);
  });

  it('leaves a pin that is not shown where it is', () => {
    const pinned = ['/devices', '/packages/stopped/app', '/tags', '/scenes'];
    const shown = ['/devices', '/tags', '/scenes'];

    expect(movePin(pinned, shown, '/scenes', 0)).toEqual([
      '/scenes',
      '/packages/stopped/app',
      '/devices',
      '/tags',
    ]);
  });
});
