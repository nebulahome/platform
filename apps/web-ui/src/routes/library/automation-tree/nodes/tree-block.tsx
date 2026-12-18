/**
 * One block on the tree: a node of the Then, or a row of the start card's When and If.
 *
 * Its face is the block's kind over its name or sentence (`block-face.ts`), with its tags: Missing
 * when it names an entity the house does not have, Disabled when it is. A click selects it,
 * which opens its panel. From far away a node shows one big word.
 */
import { useStore } from '@xyflow/react';
import { useTranslation } from 'react-i18next';

import { AppIcon, BlockNode, BlockStatus } from '@nebulahome/ui';

import { blockIdOf } from '@/lib/block-ids';
import type { BlockFamily } from '@/library/block-path';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { isBlockDisabled } from '@/routes/library/automation-tree/document-ops';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { useTests } from '@/routes/library/automation-tree/test/test-store';
import { useRunTrace } from '@/routes/library/automation-tree/trace/use-run-trace';
import { useTreeActions } from '@/routes/library/automation-tree/tree-context';
import { FAR_ZOOM } from '@/routes/library/automation-tree/tree-view';

/** What a block on the tree needs. */
export type TreeBlockProps = {
  readonly block: object;
  readonly family: BlockFamily;

  /** A node of the Then (the default), or a row of the start card. */
  readonly size?: 'node' | 'row';
};

/**
 * The entity a block names, when it names one.
 *
 * @param block - The block.
 * @returns The entity's address, or undefined.
 */
function entityOfBlock(block: object): string | undefined {
  const entityId = (block as { readonly entityId?: unknown }).entityId;

  return typeof entityId === 'string' && entityId !== '' ? entityId : undefined;
}

/**
 * Renders a block on the tree.
 *
 * @param props - See {@link TreeBlockProps}.
 * @returns The block.
 */
export function TreeBlock(props: TreeBlockProps) {
  const { block, family, size = 'node' } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const actions = useTreeActions();
  const id = blockIdOf(block);
  const isSelected = useEditor((state) => state.selectedId === id);
  const isBorn = useEditor((state) => state.born.has(id));
  const isFar = useStore((state) => state.transform[2] < FAR_ZOOM) && size === 'node';
  const face = faceOf(block, family, house.names);
  const entityId = entityOfBlock(block);
  const isMissing =
    entityId !== undefined && !house.isPending && house.entityOf(entityId) === undefined;
  const isDisabled = isBlockDisabled(block);
  const trace = useRunTrace();
  const isTracing = trace !== null;
  const traceTag = trace?.tags.get(id);
  const testTag = useTests((state) => (isTracing ? undefined : state.tags.get(id)));
  const isLit = useTests((state) => !isTracing && state.lights.has(id));
  const flash = useTests((state) => (isTracing ? undefined : state.flashes.get(id)));

  return (
    <BlockNode
      lane={face.lane}
      glyph={<AppIcon id={face.glyph} size={15} />}
      kind={face.kind}
      summary={face.summary}
      farLabel={face.farLabel}
      size={size}
      isSelected={isSelected}
      isDisabled={isDisabled}
      isFar={isFar}
      isBorn={isBorn}
      testLight={isLit}
      trace={trace === null ? null : traceTag === undefined ? 'dimmed' : 'ran'}
      flash={flash ?? null}
      label={`${face.kind}: ${face.summary}`}
      statuses={
        isMissing || isDisabled || testTag !== undefined || traceTag !== undefined ? (
          <>
            {isMissing ? (
              <BlockStatus tone="danger">{t('automationTree.tags.missing', 'Missing')}</BlockStatus>
            ) : null}
            {isDisabled ? (
              <BlockStatus tone="neutral">
                {t('automationTree.tags.disabled', 'Disabled')}
              </BlockStatus>
            ) : null}
            {traceTag === undefined ? null : (
              <BlockStatus tone={traceTag.tone}>{traceTag.label}</BlockStatus>
            )}
            {testTag === undefined ? null : (
              <BlockStatus
                tone={testTag.tone}
                {...(testTag.title === undefined ? {} : { title: testTag.title })}
              >
                {testTag.label}
              </BlockStatus>
            )}
          </>
        ) : undefined
      }
      onSelect={() => {
        actions.open(id);
      }}
      onMenu={(at) => {
        actions.menu(id, at);
      }}
    />
  );
}
