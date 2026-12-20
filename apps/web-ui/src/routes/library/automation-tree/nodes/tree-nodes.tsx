/**
 * The nodes of an automation's tree: the start card with the When and If lanes, the Then head, the
 * blocks of the Then, and the Add buttons at the end of each list.
 */
import type { NodeProps } from '@xyflow/react';
import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  BlockAdd,
  BlockLaneHead,
  BlockLaneSection,
  Card,
  cn,
  laneClass,
} from '@nebulahome/ui';

import { blockIdOf } from '@/lib/block-ids';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import type { TreeNode } from '@/routes/library/automation-tree/layout';
import { TreeBlock } from '@/routes/library/automation-tree/nodes/tree-block';
import { useTreeActions } from '@/routes/library/automation-tree/tree-context';

/** A node's data: the layout's own entry for it. */
type TreeNodeProps<TKind extends TreeNode['kind']> = NodeProps & {
  readonly data: Extract<TreeNode, { kind: TKind }>;
};

/**
 * The start card: what wakes the automation, a link, and what it checks first. Its height is
 * measured, for what the tree lays out under it.
 *
 * @returns The card.
 */
export function StartCardNode() {
  const { t } = useTranslation();
  const triggers = useEditor((state) => state.draft.triggers);
  const conditions = useEditor((state) => state.draft.if);
  const actions = useTreeActions();
  const box = useRef<HTMLDivElement>(null);
  const { setStartHeight } = actions;

  useLayoutEffect(() => {
    const element = box.current;

    if (element === null) {
      return undefined;
    }

    setStartHeight(element.offsetHeight);

    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const observer = new ResizeObserver(() => {
      setStartHeight(element.offsetHeight);
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [setStartHeight]);

  return (
    <div ref={box} className="w-117.5 cursor-default">
      <Card radius="panel" edge="lit" padding="medium" className="flex flex-col">
        <BlockLaneSection
          lane="when"
          glyph={<AppIcon id="zap" size={20} />}
          title={t('automationTree.start.when', 'When')}
          note={t('automationTree.start.whenNote', 'Triggers this automation. Any one suffices.')}
        >
          {triggers.map((trigger) => (
            <TreeBlock key={blockIdOf(trigger)} block={trigger} family="trigger" size="row" />
          ))}
          <BlockAdd
            onClick={() => {
              actions.pick({ list: 'triggers', index: triggers.length });
            }}
          >
            {t('automationTree.start.addTrigger', 'Add a trigger')}
          </BlockAdd>
        </BlockLaneSection>
        {/* A plain rule across the card between the lanes (mockup .lsep). */}
        <div aria-hidden="true" className="-mx-4.5 mt-4.5 mb-4 h-px bg-border" />
        <BlockLaneSection
          lane="if"
          glyph={<AppIcon id="list-filter" size={20} />}
          title={t('automationTree.start.if', 'If')}
          note={
            conditions.length === 0
              ? t('automationTree.start.ifNoteEmpty', 'Optional. Checked before actions run.')
              : t('automationTree.start.ifNote', 'Checked before actions run. All must match.')
          }
        >
          {conditions.map((condition) => (
            <TreeBlock key={blockIdOf(condition)} block={condition} family="condition" size="row" />
          ))}
          <BlockAdd
            onClick={() => {
              actions.pick({ list: 'if', index: conditions.length });
            }}
          >
            {t('automationTree.start.addCondition', 'Add a condition')}
          </BlockAdd>
        </BlockLaneSection>
      </Card>
    </div>
  );
}

/**
 * The Then over the tree's trunk.
 *
 * @returns The head.
 */
export function ThenHeadNode() {
  const { t } = useTranslation();

  return (
    <div className="pointer-events-none w-95">
      <BlockLaneHead
        lane="then"
        glyph={<AppIcon id="play" size={20} />}
        title={t('automationTree.start.then', 'Then')}
        note={t('automationTree.start.thenNote', 'Actions run in order. Control blocks branch.')}
      />
    </div>
  );
}

/**
 * A block of the Then.
 *
 * @param props - The node, its layout entry as data.
 * @returns The block.
 */
export function BlockTreeNode(props: TreeNodeProps<'block'>) {
  return <TreeBlock block={props.data.block} family="action" />;
}

/**
 * The Add at the end of a list: the trunk's large one, a branch's small one.
 *
 * @param props - The node, its layout entry as data.
 * @returns The button.
 */
export function AddNode(props: TreeNodeProps<'add'>) {
  const { t } = useTranslation();
  const { pick } = useTreeActions();
  const { slot, isMain, width, height } = props.data;

  return (
    // A translation longer than the box widens the button evenly on both sides of its centre.
    // eslint-disable-next-line react/forbid-dom-props -- the box the layout gave the button
    <div className={cn(laneClass('then'), 'flex justify-center')} style={{ width, height }}>
      <BlockAdd
        placement="tree"
        size={isMain ? 'medium' : 'small'}
        onClick={() => {
          pick(slot);
        }}
      >
        {isMain ? t('automationTree.addAction', 'Add an action') : t('automationTree.add', 'Add')}
      </BlockAdd>
    </div>
  );
}
