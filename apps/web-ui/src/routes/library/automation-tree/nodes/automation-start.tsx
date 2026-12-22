/**
 * The lanes of an automation's start card: what wakes it, and what it checks first.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, BlockAdd, BlockLaneSection } from '@nebulahome/ui';

import { blockIdOf } from '@/lib/block-ids';
import { TreeBlock } from '@/routes/library/tree/nodes/tree-block';
import { IfLane, StartRule } from '@/routes/library/tree/nodes/tree-nodes';
import { useTreeActions } from '@/routes/library/tree/tree-context';
import { useTree } from '@/routes/library/tree/tree-document';

/**
 * Renders the lanes.
 *
 * @returns The When and the If.
 */
export function AutomationStart() {
  const { t } = useTranslation();
  const { triggers } = useTree();
  const actions = useTreeActions();

  return (
    <>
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
      <StartRule />
      <IfLane />
    </>
  );
}
