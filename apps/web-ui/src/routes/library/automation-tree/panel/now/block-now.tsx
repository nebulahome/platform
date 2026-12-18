/**
 * A block's Now card: the one place in its panel with live information (AT8), by its family.
 */
import type { AutomationAction, AutomationTrigger, ConditionNode } from '@nebulahome/contracts';

import type { BlockFamily } from '@/library/block-path';
import { ActionNow } from '@/routes/library/automation-tree/panel/now/action-now';
import { ConditionNow } from '@/routes/library/automation-tree/panel/now/condition-now-card';
import { TriggerNow } from '@/routes/library/automation-tree/panel/now/trigger-now';

/**
 * Renders a block's Now card.
 *
 * @param props - The block and its family.
 * @param props.block - The block.
 * @param props.family - Its family.
 * @returns The card, or nothing for a block that has none.
 */
export function BlockNow(props: { readonly block: object; readonly family: BlockFamily }) {
  const { block, family } = props;

  if (family === 'trigger') {
    return <TriggerNow trigger={block as AutomationTrigger} />;
  }

  return family === 'condition' ? (
    <ConditionNow condition={block as ConditionNode} />
  ) : (
    <ActionNow action={block as AutomationAction} />
  );
}
