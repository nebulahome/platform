/**
 * What changed in an alias since the last save (`editor/unsaved-changes.ts`): value by value,
 * action by action, and inside an action block by block of its tree. Its code, its cases and what
 * Details holds count one change each.
 */
import { stableJson } from '@/lib/stable-json';
import type { AliasDraft } from '@/library/alias-draft';
import { actionKey, partId, useAlias } from '@/routes/library/aliases/editor/alias-store';
import {
  changeReckoner,
  type ComparedBlock,
  type DocumentChange,
  type DocumentChanges,
} from '@/routes/library/editor/unsaved-changes';
import { treeBlocks, type ChangedBlock } from '@/routes/library/tree/tree-changes';

/** The alias's own fields, in the order the list shows them. */
export const ALIAS_FIELDS = [
  'name',
  'icon',
  'area',
  'display',
  'ifOneStops',
  'debounceMs',
  'code',
  'cases',
  'clearsMemory',
] as const;

/** One of {@link ALIAS_FIELDS}. */
export type AliasField = (typeof ALIAS_FIELDS)[number];

/** What the list of changes needs to name one. */
export type ChangedPiece =
  | { readonly piece: 'part'; readonly part: string }
  | { readonly piece: 'action'; readonly part: string; readonly action: string }
  | {
      readonly piece: 'block';
      readonly part: string;
      readonly action: string;
      readonly block: ChangedBlock;
    };

/** One change. */
export type AliasChange = DocumentChange<ChangedPiece, AliasField>;

/** What changed. */
export type AliasChanges = DocumentChanges<ChangedPiece, AliasField>;

/**
 * An alias in pieces, by id.
 *
 * @param draft - The alias.
 * @returns The pieces, each with its own content.
 */
function piecesOf(draft: AliasDraft): Map<string, ComparedBlock<ChangedPiece>> {
  const pieces = new Map<string, ComparedBlock<ChangedPiece>>();

  for (const [part, config] of Object.entries(draft.parts)) {
    const { actions = [], ...own } = config;

    pieces.set(partId(part), {
      json: stableJson(own),
      path: part,
      block: { piece: 'part', part },
    });

    for (const action of actions) {
      const { if: conditions, then, ...start } = action;
      const path = `${part}.${action.id}`;

      pieces.set(actionKey(part, action.id), {
        json: stableJson(start),
        path,
        block: { piece: 'action', part, action: action.id },
      });

      for (const [id, compared] of treeBlocks({ triggers: [], if: conditions, then }, `${path}.`)) {
        pieces.set(id, {
          json: compared.json,
          path: compared.path,
          block: { piece: 'block', part, action: action.id, block: compared.block },
        });
      }
    }
  }

  return pieces;
}

/**
 * What changed from the saved alias to the draft, worked out once for each pair.
 *
 * @param draft - The draft.
 * @param saved - The alias as last saved, whose blocks share ids with the draft's.
 * @returns The changes.
 */
export const aliasChanges: (draft: AliasDraft, saved: AliasDraft) => AliasChanges = changeReckoner({
  blocksOf: piecesOf,
  fields: ALIAS_FIELDS,
});

/**
 * Whether an action, or anything in it, changed since the last save.
 *
 * @param changes - What changed.
 * @param draft - The alias.
 * @param part - The value it is of.
 * @param id - The action.
 * @returns True when it did.
 */
export function isActionEdited(
  changes: AliasChanges,
  draft: AliasDraft,
  part: string,
  id: string,
): boolean {
  const action = draft.parts[part]?.actions?.find((each) => each.id === id);

  return (
    changes.changedIds.has(actionKey(part, id)) ||
    (action !== undefined &&
      changes.items.some(
        (item) =>
          item.kind !== 'details' &&
          item.piece === 'block' &&
          item.part === part &&
          item.action === id,
      ))
  );
}

/**
 * What changed in the editor since the last save.
 *
 * @returns The changes.
 */
export function useAliasChanges(): AliasChanges {
  const draft = useAlias((state) => state.draft);
  const saved = useAlias((state) => state.savedDraft);

  return aliasChanges(draft, saved);
}
