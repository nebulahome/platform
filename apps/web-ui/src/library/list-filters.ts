/**
 * The filters of the lists that had none: scenes, packages, a vendor's devices, people, tokens.
 *
 * Each is a search - the rule every search box follows ({@link matchesQuery}) - and at most one
 * or two facets, kept in the address like every other list's ({@link ListCodec}). Pure, so what a
 * list lets through is tested without the page.
 */
import type { PackageState, SceneView, UserView } from '@nebulahome/contracts';

import { isInAreas } from '@/lib/area-tree';
import { matchesQuery } from '@/lib/search-text';
import { nonDefault, readChoice, type ListCodec } from '@/lib/use-list-state';
import { sceneMissingCount } from '@/library/scene-counts';

// --- scenes ---------------------------------------------------------------------------------

/** What the scenes page is narrowed by. */
export type SceneFilter = {
  readonly search: string;

  /** Only scenes placed in any of these areas, by key; `NO_AREA` for none; empty for any. */
  readonly areaKeys: readonly string[];

  /** Only scenes with members still waiting for an entity. */
  readonly isWaiting: boolean;
};

/** Every scene. */
export const OPEN_SCENE_FILTER: SceneFilter = { search: '', areaKeys: [], isWaiting: false };

/** How the scenes filter lives in the address. */
export const SCENE_FILTER_CODEC: ListCodec<SceneFilter> = {
  keys: ['q', 'area', 'waiting'],

  /**
   * Reads the filter.
   *
   * @param params - The query.
   * @returns The filter.
   */
  read: (params) => ({
    search: params.get('q') ?? '',
    areaKeys: (params.get('area') ?? '').split(',').filter((value) => value !== ''),
    isWaiting: params.get('waiting') === '1',
  }),

  /**
   * Writes what differs from the open filter.
   *
   * @param filter - The filter.
   * @returns The query entries.
   */
  write: (filter) =>
    nonDefault({
      q: [filter.search, ''],
      area: [filter.areaKeys.join(','), ''],
      waiting: [filter.isWaiting ? '1' : '', ''],
    }),
};

/**
 * How many facets of the scenes sheet are set: the number on its button. The search has its own
 * field, so it is not one.
 *
 * @param filter - The filter.
 * @returns The count.
 */
export function sceneNarrowingCount(filter: SceneFilter): number {
  return Number(filter.areaKeys.length > 0) + Number(filter.isWaiting);
}

/**
 * Whether a scene belongs in the list.
 *
 * @param scene - The scene.
 * @param filter - The filter.
 * @param words - Its area's name and its members' names, for the search.
 * @param words.areaName - The name of the area it is placed in.
 * @param words.memberNames - The names of the entities it sets, and of their rooms.
 * @returns True when the filter admits it.
 */
export function matchesSceneFilter(
  scene: SceneView,
  filter: SceneFilter,
  words: { readonly areaName?: string | undefined; readonly memberNames?: readonly string[] } = {},
): boolean {
  if (!isInAreas(scene.areaKey, filter.areaKeys)) {
    return false;
  }

  if (filter.isWaiting && sceneMissingCount(scene) === 0) {
    return false;
  }

  return matchesQuery(
    [scene.name, scene.key, words.areaName, ...(words.memberNames ?? [])],
    filter.search,
  );
}

// --- packages -------------------------------------------------------------------------------

/** What the packages page is narrowed by. */
export type PackageFilter = {
  readonly search: string;

  /** Only packages in these states: any of them. None means any state. */
  readonly states: readonly PackageState[];
};

/** Every installed package. */
export const OPEN_PACKAGE_FILTER: PackageFilter = { search: '', states: [] };

/**
 * The packages filter's codec, for the states the page can name.
 *
 * @param states - Every state a package can be in.
 * @returns The codec.
 */
export function packageFilterCodec(states: readonly PackageState[]): ListCodec<PackageFilter> {
  return {
    keys: ['q', 'state'],

    /**
     * Reads the filter.
     *
     * @param params - The query.
     * @returns The filter.
     */
    read: (params) => ({
      search: params.get('q') ?? '',
      states: (params.get('state') ?? '')
        .split(',')
        .flatMap((value) => states.filter((state) => state === value)),
    }),

    /**
     * Writes what differs from the open filter.
     *
     * @param filter - The filter.
     * @returns The query entries.
     */
    write: (filter) =>
      nonDefault({
        q: [filter.search, ''],
        state: [filter.states.join(','), ''],
      }),
  };
}

// --- people and tokens ----------------------------------------------------------------------

/** A search and one facet, for the settings lists. */
export type SearchAndFacet = {
  readonly search: string;

  /** The facet's value; blank for any. */
  readonly facet: string;
};

/** Everything. */
export const OPEN_SEARCH_AND_FACET: SearchAndFacet = { search: '', facet: '' };

/**
 * A codec for a search and one facet, under the facet's own key.
 *
 * @param facetKey - The query key the facet is kept under: `role`, `status`.
 * @returns The codec.
 */
export function searchAndFacetCodec(facetKey: string): ListCodec<SearchAndFacet> {
  return {
    keys: ['q', facetKey],

    /**
     * Reads the filter.
     *
     * @param params - The query.
     * @returns The filter.
     */
    read: (params) => ({ search: params.get('q') ?? '', facet: params.get(facetKey) ?? '' }),

    /**
     * Writes what differs from the open filter.
     *
     * @param filter - The filter.
     * @returns The query entries.
     */
    write: (filter) => nonDefault({ q: [filter.search, ''], [facetKey]: [filter.facet, ''] }),
  };
}

/** Account standing shown in the People filter sheet. */
export const PERSON_STANDINGS = ['active', 'reverify', 'disabled'] as const;

/** Account standing shown in the People filter sheet. */
export type PersonStanding = (typeof PERSON_STANDINGS)[number];

/** Sign-in method filter values for the People list. */
export const PERSON_SOURCES = ['', 'sso', 'both', 'local'] as const;

/** Sign-in method filter values for the People list. */
export type PersonSourceFilter = (typeof PERSON_SOURCES)[number];

/** Two-factor authentication filter values for the People list. */
export const PERSON_TWO_FACTORS = ['', 'on', 'off'] as const;

/** Two-factor authentication filter values for the People list. */
export type PersonTwoFactorFilter = (typeof PERSON_TWO_FACTORS)[number];

/** What the people list is narrowed by. */
export type PeopleFilter = {
  readonly search: string;

  /** Only people in any of these standings; empty means any standing. */
  readonly statuses: readonly PersonStanding[];

  /** Only people with this role, by key; blank for any. */
  readonly role: string;

  /** Only people signing in with this method; blank for any. */
  readonly source: PersonSourceFilter;

  /** Only people with 2FA enabled or off; blank for any. */
  readonly twoFactor: PersonTwoFactorFilter;

  /** Only people who currently have paused automations. */
  readonly hasPausedAutomations: boolean;

  /** Only people who have never signed in. */
  readonly neverSignedIn: boolean;
};

/** Everyone. */
export const OPEN_PEOPLE_FILTER: PeopleFilter = {
  search: '',
  statuses: [],
  role: '',
  source: '',
  twoFactor: '',
  hasPausedAutomations: false,
  neverSignedIn: false,
};

/** How the people filter lives in the address. */
export const PEOPLE_FILTER_CODEC: ListCodec<PeopleFilter> = {
  keys: ['q', 'status', 'role', 'source', '2fa', 'paused', 'never'],

  /**
   * Reads the filter.
   *
   * @param params - The query.
   * @returns The filter.
   */
  read: (params) => ({
    search: params.get('q') ?? '',
    statuses: (params.get('status') ?? '')
      .split(',')
      .flatMap((value) => PERSON_STANDINGS.filter((standing) => standing === value)),
    role: params.get('role') ?? '',
    source: readChoice(params, 'source', PERSON_SOURCES, ''),
    twoFactor: readChoice(params, '2fa', PERSON_TWO_FACTORS, ''),
    hasPausedAutomations: params.get('paused') === '1',
    neverSignedIn: params.get('never') === '1',
  }),

  /**
   * Writes what differs from the open filter.
   *
   * @param filter - The filter.
   * @returns The query entries.
   */
  write: (filter) =>
    nonDefault({
      q: [filter.search, ''],
      status: [filter.statuses.join(','), ''],
      role: [filter.role, ''],
      source: [filter.source, ''],
      '2fa': [filter.twoFactor, ''],
      paused: [filter.hasPausedAutomations ? '1' : '', ''],
      never: [filter.neverSignedIn ? '1' : '', ''],
    }),
};

/**
 * Classifies one account into the standing bucket shown by the People status facet.
 *
 * @param person - Account view from the API.
 * @returns Standing key.
 */
export function personStanding(person: UserView): PersonStanding {
  if (!person.isActive) {
    return 'disabled';
  }

  if (person.signIn?.sso?.status === 'reverify') {
    return 'reverify';
  }

  return 'active';
}

/**
 * Counts how many facets in the People filter sheet are active (excluding search).
 *
 * @param filter - Current People filter state.
 * @returns Number shown on the Filter button badge.
 */
export function peopleNarrowingCount(filter: PeopleFilter): number {
  return (
    Number(filter.statuses.length > 0) +
    Number(filter.role !== '') +
    Number(filter.source !== '') +
    Number(filter.twoFactor !== '') +
    Number(filter.hasPausedAutomations) +
    Number(filter.neverSignedIn)
  );
}

/**
 * Checks whether an account matches every active facet and search term in {@link PeopleFilter}.
 *
 * @param person - Account view from the API.
 * @param filter - Active filter state.
 * @returns True when the account should be shown.
 */
export function matchesPeopleFilter(person: UserView, filter: PeopleFilter): boolean {
  if (filter.statuses.length > 0 && !filter.statuses.includes(personStanding(person))) {
    return false;
  }

  if (filter.role !== '' && person.role !== filter.role) {
    return false;
  }

  if (filter.source !== '') {
    const source = person.signIn?.source ?? 'local';

    if (source !== filter.source) {
      return false;
    }
  }

  if (filter.twoFactor !== '' && (filter.twoFactor === 'on') !== person.isTwoFactorEnabled) {
    return false;
  }

  if (filter.hasPausedAutomations && (person.pausedAutomationCount ?? 0) === 0) {
    return false;
  }

  if (filter.neverSignedIn && person.lastLoginAt !== null) {
    return false;
  }

  return matchesQuery(
    [person.displayName, person.username, person.email, person.role],
    filter.search,
  );
}
