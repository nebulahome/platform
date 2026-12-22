/**
 * Every list of blocks in an automation, by the path the editor, the trace and a test name it by.
 *
 * A list is `triggers`, `if` or `then`, or a list inside a block: `then.2.then`, `then.2.else`,
 * `then.3.cases.1`, `then.3.default`, `then.4.actions`, `then.5.branches.0`,
 * `then.6.conditions`, `if.1.conditions`. A block is a list and an index: `then.2.else.0`. The same
 * paths the engine records its steps under (`forEachBlock` in the contracts), so a run's trace
 * and a test point at the very card.
 *
 * Moving a block - by dragging it or with the keyboard - is a pure rewrite of the draft: take it
 * out of one list, put it in another of the same family (an action among actions, a condition
 * among conditions), never into itself. The containers rebuilt on the way keep their ids
 * (`block-ids.ts`), so nothing open closes and nothing selected is lost.
 */
import { carryBlockId } from '@/lib/block-ids';
import type { AutomationDraft } from '@/library/automation-draft';

/** What a tree of blocks is: an automation's, or an alias's action, which has no triggers. */
export type TreeDraft = Pick<AutomationDraft, 'triggers' | 'if' | 'then'>;

/** Which part of the document a list belongs to: only blocks of one family move between lists. */
export type BlockFamily = 'trigger' | 'condition' | 'action';

/** A place in a list: where a block is, or where one would land. */
export type BlockSlot = {
  /** The list. */
  readonly list: string;

  /** The place in it: 0 before the first, its length after the last. */
  readonly index: number;
};

/**
 * Whether a path segment is an index.
 *
 * @param segment - The segment.
 * @returns True for digits.
 */
function isIndex(segment: string | undefined): boolean {
  return segment !== undefined && /^\d+$/u.test(segment);
}

/**
 * The segments a path walks through the draft.
 *
 * A switch's case is named `cases.1` - the case is a list of blocks to whoever reads the path -
 * while the draft holds the blocks under the case's `actions`; this puts that step back in.
 *
 * @param path - The path.
 * @returns The segments, as the draft holds them.
 */
function segmentsOf(path: string): string[] {
  const parts = path.split('.');
  const resolved: string[] = [];

  for (const [at, part] of parts.entries()) {
    resolved.push(part);

    if (parts[at - 1] === 'cases' && isIndex(part)) {
      resolved.push('actions');
    }
  }

  return resolved;
}

/**
 * What a path names in a value.
 *
 * @param root - Where the walk starts.
 * @param segments - The steps.
 * @returns The value there, or undefined.
 */
function valueAt(root: unknown, segments: readonly string[]): unknown {
  let node: unknown = root;

  for (const segment of segments) {
    if (Array.isArray(node)) {
      node = node[Number(segment)];
    } else if (node !== null && typeof node === 'object') {
      node = (node as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }

  return node;
}

/**
 * A value with one thing somewhere inside it replaced, every object on the way copied - and
 * keeping its id, so a copied block is the same block.
 *
 * @param node - The value.
 * @param segments - Where the replacement goes.
 * @param replacement - What goes there.
 * @returns The new value.
 */
function withValueAt(node: unknown, segments: readonly string[], replacement: unknown): unknown {
  const [head, ...rest] = segments;

  if (head === undefined) {
    return replacement;
  }

  if (Array.isArray(node)) {
    const index = Number(head);
    const list: readonly unknown[] = node;
    const copy = [...list];
    const child = list[index];
    const updated = withValueAt(child, rest, replacement);

    copy[index] =
      child !== null && typeof child === 'object' && updated !== null && typeof updated === 'object'
        ? carryBlockId(child, updated)
        : updated;

    return copy;
  }

  const record = (node ?? {}) as Record<string, unknown>;

  return carryBlockId(record, { ...record, [head]: withValueAt(record[head], rest, replacement) });
}

/**
 * The list a path names.
 *
 * @param draft - The draft.
 * @param path - The list.
 * @returns Its blocks, or undefined when the path names no list - an else not added yet.
 */
export function getList(draft: TreeDraft, path: string): readonly unknown[] | undefined {
  const value = valueAt(draft, segmentsOf(path));

  return Array.isArray(value) ? value : undefined;
}

/**
 * The draft with one list replaced.
 *
 * @param draft - The draft.
 * @param path - The list.
 * @param items - Its blocks as they now are.
 * @returns The new draft.
 */
export function setList<TTree extends TreeDraft>(
  draft: TTree,
  path: string,
  items: readonly unknown[],
): TTree {
  return withValueAt(draft, segmentsOf(path), items) as TTree;
}

/**
 * The block a path names.
 *
 * @param draft - The draft.
 * @param path - The block: a list and an index.
 * @returns The block, or undefined.
 */
export function getBlock(draft: TreeDraft, path: string): object | undefined {
  const value = valueAt(draft, segmentsOf(path));

  return value !== null && typeof value === 'object' ? value : undefined;
}

/**
 * Which family a list holds.
 *
 * @param path - The list.
 * @returns Trigger for the triggers, condition for any list of conditions, action otherwise.
 */
export function familyOfList(path: string): BlockFamily {
  if (path === 'triggers') {
    return 'trigger';
  }

  return path === 'if' || path.endsWith('.conditions') ? 'condition' : 'action';
}
