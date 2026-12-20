/**
 * One block on the tree: a node of the Then, or a row of the start card's When and If.
 *
 * Its face is the block's kind over its name or sentence (`block-face.ts`), with its tags: Missing
 * when it names an entity the house does not have, Disabled when it is. A click selects it,
 * which opens its panel. From far away a node shows one big word.
 */
import { useStore } from '@xyflow/react';
import { useTranslation } from 'react-i18next';

import {
  missingOf,
  referencesOfBlock,
  type TriggerOrConditionOrAction,
} from '@nebulahome/contracts';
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
import { useIsEdited } from '@/routes/library/automation-tree/unsaved-changes';

/** What a block on the tree needs. */
export type TreeBlockProps = {
  readonly block: object;
  readonly family: BlockFamily;

  /** A node of the Then (the default), or a row of the start card. */
  readonly size?: 'node' | 'row';
};

/**
 * Reports whether a block references any entity, area, or tag missing from the house (ignoring
 * blank placeholder entity ids on freshly added blocks).
 *
 * @param block - The block on the tree.
 * @param house - Current editor house snapshot.
 * @returns True when at least one reference is missing.
 */
function hasMissingReference(block: object, house: ReturnType<typeof useEditorHouse>): boolean {
  const missing = missingOf(referencesOfBlock(block as TriggerOrConditionOrAction), {
    /**
     * Reports whether an entity id exists (blank placeholders are ignored).
     *
     * @param id - Entity id.
     * @returns True when present or blank.
     */
    entity: (id) => id === '' || house.entityOf(id) !== undefined,
    /**
     * Reports whether an area key exists in the house.
     *
     * @param key - Area key.
     * @returns True when present.
     */
    area: (key) => house.house.areas.has(key),
    /**
     * Reports whether a tag key exists in the house.
     *
     * @param key - Tag key.
     * @returns True when present.
     */
    tag: (key) => house.house.tagKeys.has(key),
  });

  return missing.entities.length > 0 || missing.areas.length > 0 || missing.tags.length > 0;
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
  const isMissing = !house.isPending && hasMissingReference(block, house);
  const isDisabled = isBlockDisabled(block);
  const trace = useRunTrace();
  const isTracing = trace !== null;
  const traceTag = trace?.tags.get(id);
  const testTag = useTests((state) => (isTracing ? undefined : state.tags.get(id)));
  const isLit = useTests((state) => !isTracing && state.lights.has(id));
  const flash = useTests((state) => (isTracing ? undefined : state.flashes.get(id)));
  const glowKey = useEditor((state) => (state.glow?.id === id ? state.glow.key : undefined));
  const isEdited = useIsEdited(id);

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
      flash={flash ?? (glowKey === undefined ? null : { tone: 'warning', key: glowKey })}
      isEdited={isEdited}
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
