/**
 * The filters of the lists that had none, and the way each lives in the address.
 */
import { describe, expect, it } from 'vitest';

import type { SceneView, UserView } from '@nebulahome/contracts';

import { NO_AREA } from '@/lib/area-tree';

import {
  matchesPeopleFilter,
  matchesSceneFilter,
  OPEN_PACKAGE_FILTER,
  OPEN_PEOPLE_FILTER,
  OPEN_SCENE_FILTER,
  packageFilterCodec,
  PEOPLE_FILTER_CODEC,
  peopleNarrowingCount,
  SCENE_FILTER_CODEC,
  sceneNarrowingCount,
  searchAndFacetCodec,
} from './list-filters';

/** A scene placed in the lounge. */
const EVENING = {
  id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f',
  key: 'evening',
  name: 'Evening',
  icon: null,
  areaKey: 'lounge',
  onFailure: 'partial',
  members: [],
  missing: { entities: [], areas: [], tags: [] },
} as unknown as SceneView;

describe('matchesSceneFilter', () => {
  it('finds a scene by its area and by what it sets', () => {
    expect(
      matchesSceneFilter(
        EVENING,
        { ...OPEN_SCENE_FILTER, search: 'lounge' },
        { areaName: 'Lounge' },
      ),
    ).toBe(true);
    expect(
      matchesSceneFilter(
        EVENING,
        { ...OPEN_SCENE_FILTER, search: 'floor lamp' },
        { memberNames: ['Floor lamp'] },
      ),
    ).toBe(true);
    expect(matchesSceneFilter(EVENING, { ...OPEN_SCENE_FILTER, search: 'morning' })).toBe(false);
  });

  it('narrows by area: either of two, or No room for the scenes on none', () => {
    const nowhere = { ...EVENING, areaKey: null };

    expect(matchesSceneFilter(EVENING, { ...OPEN_SCENE_FILTER, areaKeys: ['lounge'] })).toBe(true);
    expect(matchesSceneFilter(EVENING, { ...OPEN_SCENE_FILTER, areaKeys: ['kitchen'] })).toBe(
      false,
    );
    expect(
      matchesSceneFilter(EVENING, { ...OPEN_SCENE_FILTER, areaKeys: ['kitchen', 'lounge'] }),
    ).toBe(true);
    expect(matchesSceneFilter(nowhere, { ...OPEN_SCENE_FILTER, areaKeys: [NO_AREA] })).toBe(true);
    expect(matchesSceneFilter(EVENING, { ...OPEN_SCENE_FILTER, areaKeys: [NO_AREA] })).toBe(false);
  });

  it('keeps only the scenes with members waiting for an entity when asked', () => {
    const waiting = {
      ...EVENING,
      missing: { entities: ['light.gone'], areas: [], tags: [] },
    } as unknown as SceneView;

    expect(matchesSceneFilter(EVENING, { ...OPEN_SCENE_FILTER, isWaiting: true })).toBe(false);
    expect(matchesSceneFilter(waiting, { ...OPEN_SCENE_FILTER, isWaiting: true })).toBe(true);
    expect(matchesSceneFilter(EVENING, OPEN_SCENE_FILTER)).toBe(true);
  });
});

describe('sceneNarrowingCount', () => {
  it('counts the facets set, not the search', () => {
    expect(sceneNarrowingCount({ ...OPEN_SCENE_FILTER, search: 'evening' })).toBe(0);
    expect(sceneNarrowingCount({ search: '', areaKeys: ['lounge', 'den'], isWaiting: true })).toBe(
      2,
    );
  });
});

describe('the codecs', () => {
  it('round-trip what they hold and leave the defaults out of the address', () => {
    const scene = { search: 'evening', areaKeys: ['lounge', NO_AREA], isWaiting: true };

    expect(SCENE_FILTER_CODEC.read(new URLSearchParams(SCENE_FILTER_CODEC.write(scene)))).toEqual(
      scene,
    );
    expect(PEOPLE_FILTER_CODEC.write(OPEN_PEOPLE_FILTER)).toEqual({});
    expect(searchAndFacetCodec('used').write({ search: '', facet: 'no' })).toEqual({ used: 'no' });
  });

  it('read an unknown value as its default rather than as a filter nothing matches', () => {
    expect(
      packageFilterCodec(['running', 'failed']).read(new URLSearchParams({ state: 'exploded' }))
        .states,
    ).toEqual([]);
  });

  it('keep the package states as a list, dropping what does not read', () => {
    const codec = packageFilterCodec(['running', 'failed', 'stopped']);
    const filter = { search: 'mqtt', states: ['running', 'failed'] as const };

    expect(codec.read(new URLSearchParams(codec.write(filter)))).toEqual(filter);
    expect(codec.read(new URLSearchParams({ state: 'failed,bogus' })).states).toEqual(['failed']);
    expect(codec.write(OPEN_PACKAGE_FILTER)).toEqual({});
  });

  it('round-trips the extended People filter facets and counts active facets', () => {
    const people = {
      search: 'anna',
      statuses: ['active', 'reverify'] as const,
      role: 'member',
      source: 'sso' as const,
      twoFactor: 'on' as const,
      hasPausedAutomations: true,
      neverSignedIn: true,
    };

    expect(
      PEOPLE_FILTER_CODEC.read(new URLSearchParams(PEOPLE_FILTER_CODEC.write(people))),
    ).toEqual(people);
    expect(peopleNarrowingCount(OPEN_PEOPLE_FILTER)).toBe(0);
    expect(peopleNarrowingCount({ ...OPEN_PEOPLE_FILTER, search: 'anna' })).toBe(0);
    expect(peopleNarrowingCount(people)).toBe(6);

    const sampleUser = {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'anna',
      email: 'anna@casa.lan',
      displayName: 'Anna Rossi',
      role: 'member',
      isActive: true,
      isTwoFactorEnabled: true,
      lastLoginAt: null,
      pausedAutomationCount: 2,
      signIn: {
        source: 'sso',
        sso: {
          identityId: '00000000-0000-4000-8000-000000000002',
          externalUsername: 'anna',
          email: 'anna@casa.lan',
          groups: ['family'],
          status: 'reverify',
          profileFromDirectory: true,
          lastVerifiedAt: null,
        },
      },
    } as unknown as UserView;

    expect(matchesPeopleFilter(sampleUser, people)).toBe(true);
    expect(matchesPeopleFilter(sampleUser, { ...people, twoFactor: 'off' })).toBe(false);
    expect(matchesPeopleFilter(sampleUser, { ...people, source: 'local' })).toBe(false);
    expect(matchesPeopleFilter(sampleUser, { ...people, role: 'owner' })).toBe(false);
  });
});
