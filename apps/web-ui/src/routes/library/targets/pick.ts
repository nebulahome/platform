/**
 * What kinds of target a picker caller allows, the standard presets, and which dialog tabs follow
 * from a given `pick` configuration.
 */

/** One kind of choice a target picker may offer. */
export type PickKind = 'entity' | 'entities' | 'room' | 'floor' | 'house' | 'tag';

/** One tab inside the target picker dialog. */
export type PickerTab = 'entities' | 'room' | 'floor' | 'tag';

/** Standard `pick` presets shared by fields and dialogs. */
export const PICK = {
  entity: ['entity'],
  entities: ['entity', 'entities'],
  groups: ['entities', 'room', 'floor', 'house', 'tag'],
  area: ['room', 'floor', 'house'],
  anything: ['entity', 'entities', 'room', 'floor', 'house', 'tag'],
} as const satisfies Record<string, readonly PickKind[]>;

/**
 * Returns the ordered dialog tabs enabled by `pick`.
 *
 * Entities shows for `entity` or `entities`; Floor shows for `floor` or `house`.
 *
 * @param pick - Allowed target kinds.
 * @returns Ordered tab ids.
 */
export function tabsOf(pick: readonly PickKind[]): PickerTab[] {
  const tabs: PickerTab[] = [];

  if (pick.includes('entity') || pick.includes('entities')) {
    tabs.push('entities');
  }

  if (pick.includes('room')) {
    tabs.push('room');
  }

  if (pick.includes('floor') || pick.includes('house')) {
    tabs.push('floor');
  }

  if (pick.includes('tag')) {
    tabs.push('tag');
  }

  return tabs;
}

/**
 * Reports whether `pick` allows only explicit entities (`entity` and/or `entities`).
 *
 * @param pick - Allowed target kinds.
 * @returns True when no room, floor, house, or tag kind is allowed.
 */
export function isEntityOnlyPick(pick: readonly PickKind[]): boolean {
  return pick.length > 0 && pick.every((kind) => kind === 'entity' || kind === 'entities');
}
