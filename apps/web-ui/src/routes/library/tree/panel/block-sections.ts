/**
 * What a block's sections get from the panel: the block, and the way to write it back.
 *
 * Every kind of block has its own sections (Appendix A); they all edit the block they are given and
 * hand back the new one, which the panel writes into the document as one step for Undo - a field
 * being typed in names itself (`coalesce`), so a word typed is one step, not one per key.
 */

/** How a section hands back the block it changed. */
export type BlockChange<TBlock> = (next: TBlock, options?: { readonly coalesce?: string }) => void;

/** What a block's sections need. */
export type BlockSectionsProps<TBlock> = {
  readonly block: TBlock;
  readonly onChange: BlockChange<TBlock>;
};
