import { describe, expect, it } from 'vitest';

import { activityQuerySchema, targetFromQuery } from './api-activity.js';

describe('the activity of many entities', () => {
  it('parses a single entity target and rebuilds it', () => {
    const query = activityQuerySchema.parse({ kind: 'entity', entityId: 'light.island' });

    expect(targetFromQuery(query)).toEqual({ kind: 'entity', entityId: 'light.island' });
  });

  it('reads entities from a comma-separated list of 2 to 32 items', () => {
    const query = activityQuerySchema.parse({
      kind: 'entities',
      entityIds: 'light.island,binary_sensor.front_door',
      domain: 'light',
    });

    expect(query.entityIds).toEqual(['light.island', 'binary_sensor.front_door']);
    expect(targetFromQuery(query)).toEqual({
      kind: 'entities',
      entityIds: ['light.island', 'binary_sensor.front_door'],
      domain: 'light',
    });
    expect(
      activityQuerySchema.safeParse({ kind: 'entities', entityIds: 'light.only_one' }).success,
    ).toBe(false);
    expect(
      activityQuerySchema.safeParse({
        kind: 'entities',
        entityIds: Array.from({ length: 33 }, (unused, index) => `light.l${String(index)}`).join(
          ',',
        ),
      }).success,
    ).toBe(false);
  });

  it('parses area and tag targets with optional domain and excludes', () => {
    const areaQuery = activityQuerySchema.parse({
      kind: 'area',
      areaKey: 'kitchen',
      domain: 'light',
      exclude: 'light.skip_one,light.skip_two',
    });

    expect(targetFromQuery(areaQuery)).toEqual({
      kind: 'area',
      areaKey: 'kitchen',
      domain: 'light',
      exclude: ['light.skip_one', 'light.skip_two'],
    });

    const tagQuery = activityQuerySchema.parse({ kind: 'tag', tagKey: 'exterior' });

    expect(targetFromQuery(tagQuery)).toEqual({
      kind: 'tag',
      tagKey: 'exterior',
      exclude: [],
    });
  });

  it('refuses missing required fields for kind, duplicates, and invalid addresses', () => {
    expect(activityQuerySchema.safeParse({}).success).toBe(false);
    expect(activityQuerySchema.safeParse({ kind: 'entity' }).success).toBe(false);
    expect(activityQuerySchema.safeParse({ kind: 'entities' }).success).toBe(false);
    expect(activityQuerySchema.safeParse({ kind: 'area' }).success).toBe(false);
    expect(activityQuerySchema.safeParse({ kind: 'tag' }).success).toBe(false);
    expect(
      activityQuerySchema.safeParse({ kind: 'entities', entityIds: 'light.a,light.a' }).success,
    ).toBe(false);
    expect(
      activityQuerySchema.safeParse({
        kind: 'area',
        areaKey: 'kitchen',
        exclude: 'light.a,light.a',
      }).success,
    ).toBe(false);
    expect(
      activityQuerySchema.safeParse({ kind: 'entities', entityIds: 'not an entity' }).success,
    ).toBe(false);
  });
});
