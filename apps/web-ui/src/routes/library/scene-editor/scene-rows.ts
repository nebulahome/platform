/**
 * How a scene is laid out: its blocks in rows, one for each kind of thing, and which entities each
 * block sets.
 */
import {
  isOffStep,
  ownersOf,
  type SceneMember,
  type SceneTarget,
  type TargetHouse,
} from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { DOMAIN_ORDER } from '@/routes/library/targets/target-words';

/** One block. */
export type SceneBlock = { readonly id: string; readonly member: SceneMember };

/** One row. */
export type SceneRowData = { readonly domain: string; readonly blocks: readonly SceneBlock[] };

/**
 * A domain's place among the rows, one the interface does not know last.
 *
 * @param domain - The domain.
 * @returns Its place.
 */
function placeOf(domain: string): number {
  const place = (DOMAIN_ORDER as readonly string[]).indexOf(domain);

  return place === -1 ? DOMAIN_ORDER.length : place;
}

/**
 * A scene's blocks by kind, each row in the scene's own order.
 *
 * @param members - The scene's members.
 * @param domainOf - What kind of thing a target is.
 * @returns The rows.
 */
export function rowsOf(
  members: readonly SceneMember[],
  domainOf: (target: SceneTarget) => string,
): SceneRowData[] {
  const rows = new Map<string, SceneBlock[]>();

  for (const member of members) {
    const domain = domainOf(member.target);

    rows.set(domain, [...(rows.get(domain) ?? []), { id: blockIdOf(member), member }]);
  }

  return [...rows.entries()]
    .map(([domain, blocks]) => ({ domain, blocks }))
    .toSorted((a, b) => placeOf(a.domain) - placeOf(b.domain) || a.domain.localeCompare(b.domain));
}

/**
 * The entities each block sets, those another block is closer to left out.
 *
 * @param members - The scene's members.
 * @param house - The house.
 * @returns The entities, by block.
 */
export function ownedBy(
  members: readonly SceneMember[],
  house: TargetHouse,
): ReadonlyMap<string, readonly string[]> {
  const owned = new Map<string, string[]>();

  for (const [entityId, member] of ownersOf(members, house)) {
    const id = blockIdOf(member);

    owned.set(id, [...(owned.get(id) ?? []), entityId]);
  }

  return owned;
}

/**
 * How many are on and how many off, in words.
 *
 * @param on - How many are on.
 * @param off - How many are off.
 * @returns "2 on, 1 off".
 */
export function onOffWords(on: number, off: number): string {
  return [
    translate('sceneEditor.row.on', {
      count: on,
      defaultValue_one: '{{count}} on',
      defaultValue_other: '{{count}} on',
    }),
    translate('sceneEditor.row.off', {
      count: off,
      defaultValue_one: '{{count}} off',
      defaultValue_other: '{{count}} off',
    }),
  ].join(', ');
}

/**
 * How many blocks of a row will be on and off.
 *
 * @param blocks - The row's blocks.
 * @returns The two counts.
 */
export function onAndOff(blocks: readonly SceneBlock[]): {
  readonly on: number;
  readonly off: number;
} {
  const off = blocks.filter(({ member }) => member.commands.some((step) => isOffStep(step))).length;

  return { on: blocks.length - off, off };
}
