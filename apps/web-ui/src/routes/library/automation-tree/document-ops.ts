/**
 * Every edit the tree makes to an automation, by block id.
 *
 * The tree names a block by its id (`block-ids.ts`), which follows it however the draft is
 * rewritten; these find where it is now and rewrite the draft around it through `block-path.ts`,
 * so the containers on the way keep their ids and nothing selected is lost. Pure: each takes a
 * draft and returns the new one, the store keeps the history.
 *
 * Zones hold their own family only: a trigger goes in `triggers`, a condition in `if` or any list
 * of conditions, an action in any list of actions.
 */
import { forEachBlock, type AutomationAction } from '@nebulahome/contracts';

import { blockIdOf, carryBlockId } from '@/lib/block-ids';
import type { AutomationDraft } from '@/library/automation-draft';
import {
  familyOfList,
  getBlock,
  getList,
  setList,
  type BlockFamily,
  type BlockSlot,
} from '@/library/block-path';

/** Where a block is: its path, the list it sits in and its family. */
export type BlockPlace = {
  /** Its path: `then.2.else.0`. */
  readonly path: string;

  /** The list and the index, or null for a block in no list (a wait's trigger). */
  readonly slot: BlockSlot | null;

  /** Its family. */
  readonly family: BlockFamily;

  /** The block itself. */
  readonly block: object;
};

/**
 * The slot a block path names: its list and its index.
 *
 * @param path - The block's path.
 * @returns The slot, or null when the path ends in no index.
 */
export function slotOf(path: string): BlockSlot | null {
  const at = path.lastIndexOf('.');
  const index = path.slice(at + 1);

  return at < 0 || !/^\d+$/u.test(index) ? null : { list: path.slice(0, at), index: Number(index) };
}

/**
 * Where a block is now.
 *
 * @param draft - The draft.
 * @param id - The block's id.
 * @returns Its place, or null when the draft does not hold it.
 */
export function findBlock(draft: AutomationDraft, id: string): BlockPlace | null {
  let found: BlockPlace | null = null;

  forEachBlock(draft, (visited) => {
    if (found === null && blockIdOf(visited.block) === id) {
      found = {
        path: visited.path,
        slot: slotOf(visited.path),
        family: visited.family,
        block: visited.block,
      };
    }
  });

  return found;
}

/**
 * The path of a block.
 *
 * @param draft - The draft.
 * @param id - The block's id.
 * @returns Its path, or null.
 */
export function findPath(draft: AutomationDraft, id: string): string | null {
  return findBlock(draft, id)?.path ?? null;
}

/**
 * The draft with a block put in a list.
 *
 * @param draft - The draft.
 * @param slot - Where: the list and the place in it.
 * @param block - The block.
 * @param family - Its family; a list of another family refuses it.
 * @returns The new draft, or the same one when the list takes no block of that family.
 */
export function insertAt(
  draft: AutomationDraft,
  slot: BlockSlot,
  block: object,
  family: BlockFamily,
): AutomationDraft {
  if (familyOfList(slot.list) !== family) {
    return draft;
  }

  const list = getList(draft, slot.list) ?? [];
  const index = Math.max(0, Math.min(slot.index, list.length));

  return setList(draft, slot.list, [...list.slice(0, index), block, ...list.slice(index)]);
}

/**
 * The draft without a block.
 *
 * @param draft - The draft.
 * @param id - The block's id.
 * @returns The new draft, or the same one when the block is in no list.
 */
export function removeAt(draft: AutomationDraft, id: string): AutomationDraft {
  const slot = findBlock(draft, id)?.slot;
  const list = slot === undefined || slot === null ? undefined : getList(draft, slot.list);

  if (slot === undefined || slot === null || list === undefined) {
    return draft;
  }

  return setList(draft, slot.list, list.toSpliced(slot.index, 1));
}

/**
 * A deep copy of a block: every block inside is a new object, so each gets an id of its own.
 *
 * @param block - The block.
 * @returns The copy.
 */
export function copyOf<TBlock extends object>(block: TBlock): TBlock {
  return structuredClone(block);
}

/**
 * The draft with a block put right after another.
 *
 * @param draft - The draft.
 * @param id - The block it follows.
 * @param block - The block to put there.
 * @param family - Its family; it goes only where its family does.
 * @returns The new draft, or the same one when it cannot go there.
 */
export function pasteAfter(
  draft: AutomationDraft,
  id: string,
  block: object,
  family: BlockFamily,
): AutomationDraft {
  const slot = findBlock(draft, id)?.slot;

  return slot === undefined || slot === null
    ? draft
    : insertAt(draft, { list: slot.list, index: slot.index + 1 }, block, family);
}

/**
 * The draft with a copy of a block right after it.
 *
 * @param draft - The draft.
 * @param id - The block.
 * @returns The new draft and the copy's id, or null when the block is in no list.
 */
export function duplicateAt(
  draft: AutomationDraft,
  id: string,
): { readonly draft: AutomationDraft; readonly id: string } | null {
  const place = findBlock(draft, id);

  // A block in no list - a wait's trigger - has no place for a copy beside it.
  if (place === null) {
    return null;
  }

  if (place.slot === null) {
    return null;
  }

  const copy = copyOf(place.block);

  return { draft: pasteAfter(draft, id, copy, place.family), id: blockIdOf(copy) };
}

/**
 * The draft with a block rewritten: the new block keeps the old one's id.
 *
 * @param draft - The draft.
 * @param id - The block.
 * @param block - What it now is.
 * @returns The new draft, or the same one when the block is not there.
 */
export function replaceBlock(draft: AutomationDraft, id: string, block: object): AutomationDraft {
  const place = findBlock(draft, id);

  if (place === null) {
    return draft;
  }

  carryBlockId(place.block, block);

  if (place.slot === null) {
    // A block in no list (a wait's trigger) is a field of the block that holds it.
    const at = place.path.lastIndexOf('.');
    const holderPath = place.path.slice(0, at);
    const holder = getBlock(draft, holderPath);
    const holderSlot = slotOf(holderPath);

    if (holder === undefined || holderSlot === null) {
      return draft;
    }

    const field = place.path.slice(at + 1);

    return replaceBlock(
      draft,
      blockIdOf(holder),
      carryBlockId(holder, { ...holder, [field]: block }),
    );
  }

  const list = getList(draft, place.slot.list) ?? [];

  return setList(draft, place.slot.list, list.with(place.slot.index, block));
}

/**
 * The draft with a block disabled, or enabled again: disabled is `isEnabled: false`, enabled is
 * no field.
 *
 * @param draft - The draft.
 * @param id - The block.
 * @returns The new draft.
 */
export function toggleEnabled(draft: AutomationDraft, id: string): AutomationDraft {
  const block = findBlock(draft, id)?.block as { readonly isEnabled?: boolean } | undefined;

  if (block === undefined) {
    return draft;
  }

  if (block.isEnabled === false) {
    const enabled: Record<string, unknown> = { ...block };

    delete enabled['isEnabled'];

    return replaceBlock(draft, id, enabled);
  }

  return replaceBlock(draft, id, { ...block, isEnabled: false });
}

/**
 * Whether a block is disabled: kept on the tree, skipped when the automation runs.
 *
 * @param block - The block.
 * @returns True when it is.
 */
export function isBlockDisabled(block: object): boolean {
  return (block as { readonly isEnabled?: boolean }).isEnabled === false;
}

/**
 * Copies editor block ids (plus switch cases, parallel branches, and HTTP headers) from one draft
 * onto a fresh one built from the same document - the server's answer to a save, or the code view's
 * text - matched by path, so blocks that stayed where they were stay the same blocks.
 *
 * @param previous - The draft as it was.
 * @param next - The fresh draft.
 * @returns `next`, with matching object ids preserved.
 */
export function carryDraftBlockIds(
  previous: AutomationDraft,
  next: AutomationDraft,
): AutomationDraft {
  const byPath = new Map<string, object>();

  forEachBlock(previous, (visited) => {
    byPath.set(visited.path, visited.block);
  });

  forEachBlock(next, (visited) => {
    const old = byPath.get(visited.path);

    if (old === undefined || (old as { readonly type?: string }).type !== visited.block.type) {
      return;
    }

    carryBlockId(old, visited.block);

    if (visited.family === 'action' && visited.block.type === 'switch') {
      const oldSwitch = old as Extract<AutomationAction, { type: 'switch' }>;

      for (const [index, branch] of visited.block.cases.entries()) {
        const oldBranch = oldSwitch.cases[index];

        if (oldBranch !== undefined) {
          carryBlockId(oldBranch, branch);
        }
      }
    } else if (visited.family === 'action' && visited.block.type === 'parallel') {
      const oldParallel = old as Extract<AutomationAction, { type: 'parallel' }>;

      for (const [index, branch] of visited.block.branches.entries()) {
        const oldBranch = oldParallel.branches[index];

        if (oldBranch !== undefined) {
          carryBlockId(oldBranch, branch);
        }
      }
    } else if (visited.family === 'action' && visited.block.type === 'http_request') {
      const oldHttp = old as Extract<AutomationAction, { type: 'http_request' }>;

      for (const [index, header] of (visited.block.headers ?? []).entries()) {
        const oldHeader = oldHttp.headers?.[index];

        if (oldHeader !== undefined) {
          carryBlockId(oldHeader, header);
        }
      }
    }
  });

  return next;
}
