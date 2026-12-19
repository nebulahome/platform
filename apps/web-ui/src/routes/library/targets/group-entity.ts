/**
 * Builds a synthetic {@link EntityView} representing the common capabilities and strictest shared
 * parameter limits of a group of entities.
 *
 * Returning a single `EntityView` lets every panel helper (`cardsFor`, `cardNew`, `CardBody`,
 * `stateChoices`, `readingOf`, `paramsOf`) work unchanged for groups while ensuring only options
 * accepted by every member are offered.
 */
import {
  CAPABILITY_DEFINITIONS,
  type CapabilityName,
  type EntityCapability,
  type EntityView,
  type Target,
} from '@nebulahome/contracts';

import { partialEntityId } from '@/library/automation-draft';

/**
 * Deep-equality check for JSON-compatible capability param values.
 *
 * @param left - First value.
 * @param right - Second value.
 * @returns True when both values match recursively.
 */
function isDeepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }

  if (typeof left !== typeof right || left === null || right === null) {
    return false;
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, at) => isDeepEqual(item, right[at]));
  }

  if (Array.isArray(left) || Array.isArray(right) || typeof left !== 'object') {
    return false;
  }

  const leftRecord = left as Readonly<Record<string, unknown>>;
  const rightRecord = right as Readonly<Record<string, unknown>>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);

  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) => Object.hasOwn(rightRecord, key) && isDeepEqual(leftRecord[key], rightRecord[key]),
    )
  );
}

/**
 * Reports whether a value is a plain JSON object (non-null, non-array).
 *
 * @param value - Value to inspect.
 * @returns True for plain objects.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Intersects arrays of strings, preserving the first member's order and uniqueness.
 *
 * @param arrays - String lists from each member.
 * @returns Deduplicated intersection in first-member order.
 */
function intersectStrings(arrays: readonly (readonly string[])[]): string[] {
  const [first = [], ...rest] = arrays;
  const seen = new Set<string>();
  const otherSets = rest.map((items) => new Set(items));
  const result: string[] = [];

  for (const item of first) {
    if (!seen.has(item) && otherSets.every((set) => set.has(item))) {
      seen.add(item);
      result.push(item);
    }
  }

  return result;
}

/**
 * Intersects arrays of objects by a key property (`value` or `id`), preserving first order.
 *
 * @param arrays - Object arrays from each member.
 * @param key - Identity key (`value` or `id`).
 * @returns Deduplicated intersection in first-member order.
 */
function intersectByKey(
  arrays: readonly (readonly Readonly<Record<string, unknown>>[])[],
  key: 'value' | 'id',
): Readonly<Record<string, unknown>>[] {
  const [first = [], ...rest] = arrays;
  const seen = new Set<unknown>();
  const otherKeys = rest.map((items) => new Set(items.map((item) => item[key])));
  const result: Readonly<Record<string, unknown>>[] = [];

  for (const item of first) {
    const token = item[key];

    if (!seen.has(token) && otherKeys.every((set) => set.has(token))) {
      seen.add(token);
      result.push(item);
    }
  }

  return result;
}

/**
 * Merges a single capability parameter across all members; returns undefined to omit it.
 *
 * @param key - Parameter name.
 * @param values - Values reported by each member.
 * @returns The merged value, or undefined when incompatible.
 */
function mergeParam(key: string, values: readonly unknown[]): unknown {
  if (values.every((value): value is number => typeof value === 'number')) {
    if (key.startsWith('min') || key === 'step' || key === 'temperatureStep') {
      return Math.max(...values);
    }

    if (key.startsWith('max') || key === 'speedCount') {
      return Math.min(...values);
    }
  }

  if (values.every((value): value is boolean => typeof value === 'boolean')) {
    return values.every(Boolean);
  }

  if (values.every(Array.isArray)) {
    if (values.every((list) => list.every((item) => typeof item === 'string'))) {
      return intersectStrings(values);
    }

    if (
      values.some((list) => list.length > 0) &&
      values.every((list) => list.every((item) => isRecord(item) && 'value' in item))
    ) {
      return intersectByKey(
        values as readonly (readonly Readonly<Record<string, unknown>>[])[],
        'value',
      );
    }

    if (
      values.some((list) => list.length > 0) &&
      values.every((list) => list.every((item) => isRecord(item) && 'id' in item))
    ) {
      return intersectByKey(
        values as readonly (readonly Readonly<Record<string, unknown>>[])[],
        'id',
      );
    }
  }

  const [first, ...rest] = values;

  return rest.every((value) => isDeepEqual(first, value)) ? first : undefined;
}

/**
 * Reports whether any merged `min*` bound exceeds its paired `max*` bound.
 *
 * @param params - Merged parameter object.
 * @returns True when at least one range is inverted.
 */
function hasInvertedRange(params: Readonly<Record<string, unknown>>): boolean {
  for (const [key, value] of Object.entries(params)) {
    if (!key.startsWith('min') || typeof value !== 'number') {
      continue;
    }

    const suffix = key.slice(3);
    const maxKey = `max${suffix}`;
    const maxValue = params[maxKey];

    if (typeof maxValue === 'number' && value > maxValue) {
      return true;
    }
  }

  return false;
}

/**
 * Merges one capability's params across all members, returning null when the merged bounds are
 * inverted or fail the capability's Zod params schema.
 *
 * @param capability - Shared capability name.
 * @param entries - Capability entries from every member.
 * @returns The merged capability entry, or null when invalid.
 */
function mergeCapability(
  capability: CapabilityName,
  entries: readonly EntityCapability[],
): EntityCapability | null {
  const emptyMap: Readonly<Record<string, unknown>> = {};
  const paramMaps = entries.map((entry) => (isRecord(entry.params) ? entry.params : emptyMap));
  const [firstMap = {}, ...restMaps] = paramMaps;
  const merged: Record<string, unknown> = {};

  for (const key of Object.keys(firstMap)) {
    if (!restMaps.every((map) => Object.hasOwn(map, key))) {
      continue;
    }

    const values = paramMaps.map((map) => map[key]);
    const next = mergeParam(key, values);

    if (next !== undefined) {
      merged[key] = next;
    }
  }

  if (hasInvertedRange(merged)) {
    return null;
  }

  if (Object.hasOwn(CAPABILITY_DEFINITIONS, capability)) {
    const schema = CAPABILITY_DEFINITIONS[capability].params;
    const parsed = schema.safeParse(merged);

    if (!parsed.success) {
      return null;
    }
  }

  return { capability, params: merged as EntityCapability['params'] };
}

/**
 * Returns whether a single member cannot accept commands based on its source and entity id.
 *
 * @param entity - Member entity view.
 * @returns True for non-alias derived or system entities.
 */
function isNonCommandableSource(entity: EntityView): boolean {
  const isAlias = String(entity.entityId).startsWith('alias.');

  return (entity.source === 'derived' && !isAlias) || entity.source === 'system';
}

/**
 * Returns the common string value across all members, or null when they differ.
 *
 * @param values - Member values.
 * @returns Shared value or null.
 */
function sharedString(values: readonly (string | null)[]): string | null {
  const [first = null, ...rest] = values;

  return first !== null && rest.every((value) => value === first) ? first : null;
}

/**
 * Computes the common view of a group of entities for a given domain.
 *
 * - Zero members -> `undefined`.
 * - One member -> that member as-is.
 * - Two or more -> synthetic `EntityView` whose `entityId` is `group:<domain>` carrying only the
 *   capabilities shared by every member, with merged params validated against
 *   `CAPABILITY_DEFINITIONS`.
 *
 * @param members - Resolved (and post-exclude) member entities.
 * @param domain - Effective domain of the group.
 * @returns The representative entity view, or undefined when empty.
 */
export function groupEntityOf(
  members: readonly EntityView[],
  domain: string,
): EntityView | undefined {
  if (members.length === 0) {
    return undefined;
  }

  if (members.length === 1) {
    return members[0];
  }

  const [first, ...rest] = members;

  if (first === undefined) {
    return undefined;
  }

  const capabilities: EntityCapability[] = [];

  for (const entry of first.capabilities) {
    const matches: EntityCapability[] = [entry];
    let isShared = true;

    for (const member of rest) {
      const found = member.capabilities.find((other) => other.capability === entry.capability);

      if (found === undefined) {
        isShared = false;
        break;
      }

      matches.push(found);
    }

    if (!isShared) {
      continue;
    }

    const merged = mergeCapability(entry.capability, matches);

    if (merged !== null) {
      capabilities.push(merged);
    }
  }

  const source = members.every(isNonCommandableSource) ? first.source : 'integration';

  return {
    entityId: partialEntityId(`group:${domain}`),
    domain,
    name: '',
    icon: null,
    areaKey: null,
    areaName: null,
    deviceId: null,
    key: null,
    index: null,
    source,
    unitOfMeasurement: sharedString(members.map((member) => member.unitOfMeasurement)),
    deviceClass: sharedString(members.map((member) => member.deviceClass)),
    isEnabled: true,
    isHidden: false,
    capabilities,
    searchAliases: [],
    state: null,
    attributes: {},
    isAvailable: true,
    lastChanged: null,
    lastUpdated: null,
    tagIds: [],
    addresses: [],
    linked: null,
    createdAt: null,
    original: null,
  };
}

/** Resolved slices of a block's target for DomainField, ExcludeField, and downstream controls. */
export type ResolvedTargetView = {
  /** Accepted member entities before narrowing by domain or exclude. */
  readonly allMembers: readonly EntityView[];

  /** Accepted member entities of the target's effective domain, before exclude. */
  readonly domainMembers: readonly EntityView[];

  /** Accepted member entities after both domain and exclude. */
  readonly activeMembers: readonly EntityView[];

  /** Single entity or synthetic common view produced by {@link groupEntityOf}. */
  readonly entity: EntityView | undefined;

  /** Effective domain for group targets, or undefined for a single entity target. */
  readonly domain: string | undefined;
};

/**
 * Resolves a block's target into the slices consumed by DomainField, ExcludeField, panels, and
 * Now cards.
 *
 * @param target - Current target, or undefined for an optional empty target.
 * @param membersOf - House resolver turning a target into ordered entity views.
 * @param accept - Optional predicate restricting accepted members.
 * @returns Member slices and the representative {@link EntityView}.
 */
export function resolveTargetView(
  target: Target | undefined,
  membersOf: (target: Target) => readonly EntityView[],
  accept?: (entity: EntityView) => boolean,
): ResolvedTargetView {
  if (target === undefined) {
    return {
      allMembers: [],
      domainMembers: [],
      activeMembers: [],
      entity: undefined,
      domain: undefined,
    };
  }

  /**
   * Applies an optional acceptance filter to a slice of member views.
   *
   * @param list - Unfiltered member views.
   * @returns Accepted member views.
   */
  const filter = (list: readonly EntityView[]): readonly EntityView[] =>
    accept === undefined ? list : list.filter(accept);

  if (target.kind === 'entity') {
    const single = membersOf(target);

    return {
      allMembers: single,
      domainMembers: single,
      activeMembers: single,
      entity: single[0],
      domain: single[0]?.domain,
    };
  }

  const rawTarget: Target =
    target.kind === 'entities'
      ? { kind: 'entities', entityIds: target.entityIds }
      : target.kind === 'area'
        ? { kind: 'area', areaKey: target.areaKey, exclude: [] }
        : { kind: 'tag', tagKey: target.tagKey, exclude: [] };
  const allMembers = filter(membersOf(rawTarget));
  const domain = target.domain;
  const domainMembers =
    domain === undefined ? allMembers : allMembers.filter((member) => member.domain === domain);
  const excluded =
    target.kind === 'area' || target.kind === 'tag' ? new Set<string>(target.exclude) : null;
  const activeMembers =
    excluded === null
      ? domainMembers
      : domainMembers.filter((member) => !excluded.has(String(member.entityId)));

  return {
    allMembers,
    domainMembers,
    activeMembers,
    entity: groupEntityOf(activeMembers, domain ?? activeMembers[0]?.domain ?? ''),
    domain,
  };
}
