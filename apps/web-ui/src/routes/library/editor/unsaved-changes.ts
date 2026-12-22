/**
 * What changed in a document since the last save: one reckoning the subtitle's count, the list of
 * changes and the marks on the blocks all read, so the three always agree.
 *
 * Each block is compared with the saved one by id, on its own content: what it holds inside is
 * another block's business. A block saved and no longer in the draft is removed (once, with the
 * blocks it held); the document's own fields count one change each. How a document falls into
 * blocks and fields is its editor's to say ({@link DocumentShape}).
 */
import { stableJson } from '@/lib/stable-json';
import { isSameDocument } from '@/routes/library/editor/document-store';

/** One block as compared. */
export type ComparedBlock<TBlock extends object> = {
  /** Its own content, as {@link stableJson}. */
  readonly json: string;

  /** Where it stands: a block inside it starts with the same path and a dot. */
  readonly path: string;

  /** What the list of changes needs to name it. */
  readonly block: TBlock;
};

/** How a document falls into blocks and fields. */
export type DocumentShape<TDraft, TBlock extends object, TField extends keyof TDraft> = {
  /** Its blocks by id, in the order they read. */
  readonly blocksOf: (draft: TDraft) => ReadonlyMap<string, ComparedBlock<TBlock>>;

  /** Its own fields, in the order the list shows them. */
  readonly fields: readonly TField[];
};

/** One change. */
export type DocumentChange<TBlock extends object, TField> =
  | (TBlock & {
      /** Edited, new since the save, or gone; the block is as it is now, or as saved when gone. */
      readonly kind: 'changed' | 'added' | 'removed';
      readonly id: string;
    })
  | { readonly kind: 'details'; readonly field: TField };

/** What changed. */
export type DocumentChanges<TBlock extends object, TField> = {
  /** How many changes; 1 when only the order of the blocks changed. */
  readonly count: number;

  /** The blocks changed or added, which wear the mark. */
  readonly changedIds: ReadonlySet<string>;

  /** The list, blocks in document order then the document's own fields. */
  readonly items: readonly DocumentChange<TBlock, TField>[];
};

/**
 * What changed from the saved document to the draft.
 *
 * @param draft - The draft.
 * @param saved - The document as last saved, whose blocks share ids with the draft's.
 * @param shape - How the document falls into blocks and fields.
 * @returns The changes.
 */
export function changesBetween<TDraft, TBlock extends object, TField extends keyof TDraft>(
  draft: TDraft,
  saved: TDraft,
  shape: DocumentShape<TDraft, TBlock, TField>,
): DocumentChanges<TBlock, TField> {
  const before = shape.blocksOf(saved);
  const after = shape.blocksOf(draft);
  const changedIds = new Set<string>();
  const items: DocumentChange<TBlock, TField>[] = [];

  for (const [id, now] of after) {
    const was = before.get(id);

    if (was?.json !== now.json) {
      changedIds.add(id);
      items.push({ ...now.block, kind: was === undefined ? 'added' : 'changed', id });
    }
  }

  // A block removed with the one holding it is listed once, as that one.
  const removedPaths: string[] = [];

  for (const [id, was] of before) {
    if (!after.has(id) && !removedPaths.some((path) => was.path.startsWith(`${path}.`))) {
      removedPaths.push(was.path);
      items.push({ ...was.block, kind: 'removed', id });
    }
  }

  for (const field of shape.fields) {
    if (stableJson(draft[field]) !== stableJson(saved[field])) {
      items.push({ kind: 'details', field });
    }
  }

  const isReordered = items.length === 0 && !isSameDocument(draft, saved);

  return { count: isReordered ? 1 : items.length, changedIds, items };
}

/**
 * {@link changesBetween} for one kind of document, worked out again only when the draft or the
 * saved version changes, so every block on the canvas can ask.
 *
 * @param shape - How the document falls into blocks and fields.
 * @returns The changes between two versions.
 */
export function changeReckoner<TDraft, TBlock extends object, TField extends keyof TDraft>(
  shape: DocumentShape<TDraft, TBlock, TField>,
): (draft: TDraft, saved: TDraft) => DocumentChanges<TBlock, TField> {
  let last: {
    readonly draft: TDraft;
    readonly saved: TDraft;
    readonly changes: DocumentChanges<TBlock, TField>;
  } | null = null;

  return (draft, saved) => {
    if (last?.draft !== draft || last.saved !== saved) {
      last = { draft, saved, changes: changesBetween(draft, saved, shape) };
    }

    return last.changes;
  };
}
