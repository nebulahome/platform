import { afterEach, describe, expect, it, vi } from 'vitest';

import { targetHouseOf, type TargetHouse } from '@nebulahome/contracts';

import { HOUSE_RELOAD_DEBOUNCE_MS, HouseIndex } from './house-index.js';

function houseWith(entityIds: readonly string[], areas: readonly string[] = []): TargetHouse {
  return targetHouseOf(
    entityIds.map((entityId) => ({
      entityId,
      domain: entityId.slice(0, entityId.indexOf('.')),
      areaKey: areas[0] ?? null,
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    })),
    areas.map((key) => ({ key, parentKey: null })),
    [],
  );
}

describe('HouseIndex', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts empty, reloads, swaps the snapshot, and notifies listeners', async () => {
    const load = vi
      .fn<() => Promise<TargetHouse>>()
      .mockResolvedValue(houseWith(['light.lamp'], ['living']));
    const index = new HouseIndex(load);
    const changes: number[] = [];
    const unsubscribe = index.onChange(() => {
      changes.push(index.house.entities.size);
    });

    expect(index.house.entities.size).toBe(0);
    expect(index.membersOf({ kind: 'area', areaKey: 'living', exclude: [] })).toEqual([]);

    await index.reload();

    expect(index.membersOf({ kind: 'area', areaKey: 'living', exclude: [] })).toEqual([
      'light.lamp',
    ]);
    expect(changes).toEqual([1]);

    unsubscribe();
    await index.reload();

    expect(changes).toEqual([1]);
  });

  it('debounces rapid scheduleReload calls into a single reload', async () => {
    vi.useFakeTimers();
    const load = vi
      .fn<() => Promise<TargetHouse>>()
      .mockResolvedValue(houseWith(['light.a'], ['hall']));
    const index = new HouseIndex(load);

    index.scheduleReload();
    await vi.advanceTimersByTimeAsync(HOUSE_RELOAD_DEBOUNCE_MS - 50);
    index.scheduleReload();
    await vi.advanceTimersByTimeAsync(HOUSE_RELOAD_DEBOUNCE_MS - 50);

    expect(load).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(50);

    expect(load).toHaveBeenCalledTimes(1);
    expect(index.membersOf({ kind: 'area', areaKey: 'hall', exclude: [] })).toEqual(['light.a']);
  });

  it('serializes overlapping reload calls and runs one trailing reload', async () => {
    let resolveFirst!: (house: TargetHouse) => void;
    let resolveSecond!: (house: TargetHouse) => void;
    const load = vi
      .fn<() => Promise<TargetHouse>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );
    const index = new HouseIndex(load);
    const seen: number[] = [];

    index.onChange(() => {
      seen.push(index.house.entities.size);
    });

    const first = index.reload();
    const second = index.reload();
    const third = index.reload();

    expect(load).toHaveBeenCalledTimes(1);

    resolveFirst(houseWith(['light.one']));
    await Promise.resolve();
    await Promise.resolve();

    expect(load).toHaveBeenCalledTimes(2);

    resolveSecond(houseWith(['light.one', 'light.two']));
    await Promise.all([first, second, third]);

    expect(load).toHaveBeenCalledTimes(2);
    expect(seen).toEqual([1, 2]);
    expect(index.house.entities.size).toBe(2);
  });

  it('clears a pending debounce timer when stopped', async () => {
    vi.useFakeTimers();
    const load = vi.fn<() => Promise<TargetHouse>>().mockResolvedValue(houseWith(['light.a']));
    const index = new HouseIndex(load);

    index.scheduleReload();
    index.stop();
    await vi.advanceTimersByTimeAsync(HOUSE_RELOAD_DEBOUNCE_MS * 2);

    expect(load).not.toHaveBeenCalled();
  });
});
