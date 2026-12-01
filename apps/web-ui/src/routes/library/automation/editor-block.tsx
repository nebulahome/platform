/**
 * One block of the automation editor: the kit's `Block`, opened, closed and selected through
 * `useBlockUi`, with the menu, status, notice and name field of `useBlockTools`. A trigger, a
 * condition and an action each say only what is theirs - the lane, the glyph, the summary, a NOT,
 * the branches.
 */
import type { ReactNode } from 'react';

import { Block, type BlockProps, type MenuItem } from '@nebulahome/ui';

import type { BlockUi } from '@/lib/block-ui';
import type { BlockTools } from '@/routes/library/automation/block-tools';

/** What the block needs. */
export type EditorBlockProps = Omit<
  BlockProps,
  'isOpen' | 'onToggle' | 'isSelected' | 'onSelect' | 'menu' | 'notice' | 'status' | 'rename'
> & {
  /** Whether it is open and selected. */
  readonly ui: BlockUi;

  /** Its menu, status, notice and name field. */
  readonly tools: BlockTools;

  /** In place of the tools' menu: a condition inside a group adds "Turn it around". */
  readonly menu?: readonly MenuItem[];

  /** In place of the tools' notice: a check that is gone says so. */
  readonly notice?: ReactNode;
};

/**
 * Renders the block.
 *
 * @param props - See {@link EditorBlockProps}.
 * @returns The block.
 */
export function EditorBlock(props: EditorBlockProps) {
  const { ui, tools, menu = tools.menu, notice = tools.notice, ...rest } = props;

  return (
    <Block
      {...rest}
      isOpen={ui.isOpen}
      onToggle={ui.toggle}
      isSelected={ui.isSelected}
      onSelect={ui.select}
      menu={menu}
      status={tools.status}
      notice={notice}
      rename={tools.rename}
      isDisabled={tools.isDisabled}
    />
  );
}
