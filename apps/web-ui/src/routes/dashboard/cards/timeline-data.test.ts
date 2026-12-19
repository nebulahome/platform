/**
 * Which live readings tell an activity card that what it follows changed.
 */
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { parseEntityId } from '@nebulahome/contracts';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import type { LiveReading } from '@/live/live-store';
import { aDevice, anArea, anEntity, aTag } from '@/testing/fixtures';

import { hasActivityChanged } from './timeline-data';

/** A light's reading. */
const READING: LiveReading = {
  state: { on_off: { isOn: true } },
  attributes: {},
  isAvailable: true,
  changedAt: new Date('2026-11-21T10:00:00Z'),
  receivedAt: 0,
};

/** The readings before: the kitchen light, as it was. */
const BEFORE = { 'light.kitchen': READING };

/** The readings now: the kitchen light as it was, and the porch light new. */
const NOW = { 'light.kitchen': READING, 'light.porch': { ...READING } };

const HOME = anArea('home', 'house', null);
const KITCHEN = anArea('kitchen', 'room', HOME.id);
const GARDEN = anArea('garden', 'room', HOME.id);
const OUTDOOR = aTag('outdoor');

describe('hasActivityChanged', () => {
  const queryClient = new QueryClient();

  queryClient.setQueryData(LIBRARY_QUERY_KEYS.entities, [
    anEntity({ entityId: 'light.kitchen', areaKey: 'kitchen' }),
    anEntity({ entityId: 'light.porch', areaKey: 'garden', tagIds: [OUTDOOR.id] }),
  ]);
  queryClient.setQueryData(LIBRARY_QUERY_KEYS.devices, [aDevice()]);
  queryClient.setQueryData(LIBRARY_QUERY_KEYS.areas, [HOME, KITCHEN, GARDEN]);
  queryClient.setQueryData(LIBRARY_QUERY_KEYS.tags, [OUTDOOR]);

  it('follows the entities a card names, and only those', () => {
    expect(
      hasActivityChanged(
        {
          kind: 'entities',
          entityIds: [parseEntityId('light.porch'), parseEntityId('light.hall')],
        },
        NOW,
        BEFORE,
        queryClient,
      ),
    ).toBe(true);
    expect(
      hasActivityChanged(
        { kind: 'entity', entityId: parseEntityId('light.kitchen') },
        NOW,
        BEFORE,
        queryClient,
      ),
    ).toBe(false);
  });

  it('follows the entities of an area, including exclusions', () => {
    expect(
      hasActivityChanged(
        { kind: 'area', areaKey: 'garden', exclude: [] },
        NOW,
        BEFORE,
        queryClient,
      ),
    ).toBe(true);
    expect(
      hasActivityChanged(
        { kind: 'area', areaKey: 'garden', exclude: [parseEntityId('light.porch')] },
        NOW,
        BEFORE,
        queryClient,
      ),
    ).toBe(false);
    expect(
      hasActivityChanged(
        { kind: 'area', areaKey: 'kitchen', exclude: [] },
        NOW,
        BEFORE,
        queryClient,
      ),
    ).toBe(false);
  });

  it('follows a tag target', () => {
    expect(
      hasActivityChanged({ kind: 'tag', tagKey: 'outdoor', exclude: [] }, NOW, BEFORE, queryClient),
    ).toBe(true);
    expect(
      hasActivityChanged({ kind: 'tag', tagKey: 'indoor', exclude: [] }, NOW, BEFORE, queryClient),
    ).toBe(false);
  });

  it('follows every entity for the house area, but not readings forgotten after a drop', () => {
    expect(
      hasActivityChanged({ kind: 'area', areaKey: 'home', exclude: [] }, NOW, BEFORE, queryClient),
    ).toBe(true);
    expect(
      hasActivityChanged({ kind: 'area', areaKey: 'home', exclude: [] }, {}, NOW, queryClient),
    ).toBe(false);
  });

  it('takes a report that repeats the state and the reach as no change', () => {
    const repeated = { 'light.kitchen': { ...READING, receivedAt: 1 } };

    expect(
      hasActivityChanged(
        { kind: 'area', areaKey: 'home', exclude: [] },
        repeated,
        BEFORE,
        queryClient,
      ),
    ).toBe(false);
  });

  it('takes a change of reach alone as a change', () => {
    const lost = { 'light.kitchen': { ...READING, isAvailable: false } };

    expect(
      hasActivityChanged({ kind: 'area', areaKey: 'home', exclude: [] }, lost, BEFORE, queryClient),
    ).toBe(true);
  });

  it('leaves out an entity the activity never shows: a number measured', () => {
    const client = new QueryClient();

    client.setQueryData(LIBRARY_QUERY_KEYS.entities, [
      anEntity({
        entityId: 'sensor.power',
        areaKey: 'kitchen',
        capabilities: [{ capability: 'sensor_numeric', params: {} }],
      }),
    ]);
    client.setQueryData(LIBRARY_QUERY_KEYS.areas, [HOME, KITCHEN]);

    const before = { 'sensor.power': READING };
    const now = { 'sensor.power': { ...READING, changedAt: new Date('2026-11-21T10:00:01Z') } };

    expect(
      hasActivityChanged({ kind: 'area', areaKey: 'home', exclude: [] }, now, before, client),
    ).toBe(false);
  });
});
