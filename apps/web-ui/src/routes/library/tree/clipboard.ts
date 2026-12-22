/**
 * The editors' clipboard: the one block that was copied, with its family, ready to be pasted where
 * its family goes - in this document or another one opened in the same tab (AT16). A whole action
 * of an alias is a family of its own: it goes on a value, never in a tree.
 *
 * Kept in `sessionStorage`, as the dashboard editor keeps its card, and also written to the
 * system clipboard as JSON, so a block can be read or kept elsewhere. One block at a time: a new
 * Copy replaces it.
 */
import { create } from 'zustand';

import type { BlockFamily } from '@/library/block-path';

/** Where the copied block is kept. */
const STORAGE_KEY = 'nebula.automation-clipboard';

/** The families a block can be of. */
const FAMILIES: ReadonlySet<string> = new Set(['trigger', 'condition', 'action', 'alias_action']);

/** What was copied. */
export type CopiedBlock = {
  readonly family: BlockFamily | 'alias_action';
  readonly block: object;
};

/** The clipboard. */
type ClipboardState = {
  /** The block copied, or null. */
  readonly copied: CopiedBlock | null;

  /** Keeps a block, replacing the one before. */
  readonly copy: (copied: CopiedBlock) => void;
};

/**
 * Reads the block kept in this tab, if it still reads as one.
 *
 * @returns The block, or null.
 */
function readKept(): CopiedBlock | null {
  try {
    const raw = globalThis.sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);

    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'family' in parsed &&
      'block' in parsed &&
      typeof parsed.family === 'string' &&
      FAMILIES.has(parsed.family) &&
      typeof parsed.block === 'object' &&
      parsed.block !== null
    ) {
      return { family: parsed.family as CopiedBlock['family'], block: parsed.block };
    }

    return null;
  } catch {
    // Storage refused or unreadable: the clipboard starts empty.
    return null;
  }
}

/** The editor's clipboard. */
export const useBlockClipboard = create<ClipboardState>()((set) => ({
  copied: readKept(),

  /**
   * Keeps a block, here and on the system clipboard.
   *
   * @param copied - The block and its family.
   */
  copy: (copied) => {
    const json = JSON.stringify(copied.block, null, 2);

    try {
      globalThis.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(copied));
    } catch {
      // Storage refused: the block is still kept for this page.
    }

    // The system clipboard may be missing or refused (no focus, no permission): the tab's copy
    // is enough.
    try {
      navigator.clipboard.writeText(json).catch(() => undefined);
    } catch {
      // No system clipboard here.
    }
    set({ copied: { family: copied.family, block: structuredClone(copied.block) } });
  },
}));
