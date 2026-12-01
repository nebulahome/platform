import { describe, expect, it } from 'vitest';

import {
  boxOf,
  fitView,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAP_WORLD,
  MIN_VIEW_WIDTH,
  viewAround,
  zoomAt,
} from './world-map';

describe('the map view', () => {
  it('never leaves the world nor comes closer than the least width', () => {
    expect(viewAround(-50, -50, MAP_WIDTH * 3)).toEqual(MAP_WORLD);
    const near = viewAround(MAP_WIDTH, MAP_HEIGHT, 1);
    expect(near[2]).toBe(MIN_VIEW_WIDTH);
    expect(near[0] + near[2]).toBeCloseTo(MAP_WIDTH);
    expect(near[1] + near[3]).toBeCloseTo(MAP_HEIGHT);
  });

  it('keeps the point under the pointer where it is', () => {
    const view = zoomAt(MAP_WORLD, 2, 500, 200);
    expect(view[2]).toBe(MAP_WIDTH / 2);
    // The point is as far across the new view as it was across the old one.
    expect((500 - view[0]) / view[2]).toBeCloseTo(500 / MAP_WIDTH);
    expect((200 - view[1]) / view[3]).toBeCloseTo(200 / MAP_HEIGHT);
  });

  it('frames a country inside the view', () => {
    const box = boxOf('IT');
    expect(box).not.toBeNull();
    if (box === null) return;
    const view = fitView(box);
    expect(view[0]).toBeLessThanOrEqual(box[0]);
    expect(view[1]).toBeLessThanOrEqual(box[1]);
    expect(view[0] + view[2]).toBeGreaterThanOrEqual(box[0] + box[2]);
    expect(view[1] + view[3]).toBeGreaterThanOrEqual(box[1] + box[3]);
    expect(view[2]).toBeLessThan(MAP_WIDTH / 4);
  });
});
