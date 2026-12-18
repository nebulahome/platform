/**
 * A block's sections, by its family and kind (Appendix A, Appendix B).
 */
import type { AutomationAction, AutomationTrigger, ConditionNode } from '@nebulahome/contracts';

import type { BlockPlace } from '@/routes/library/automation-tree/document-ops';
import type { BlockChange } from '@/routes/library/automation-tree/panel/block-sections';
import { ActionSections } from '@/routes/library/automation-tree/panel/sections/action-sections';
import { ConditionSections } from '@/routes/library/automation-tree/panel/sections/condition-sections';
import { TriggerSections } from '@/routes/library/automation-tree/panel/sections/trigger-sections';

/**
 * Renders a block's sections.
 *
 * @param props - The block's place and where its changes go.
 * @param props.place - The block.
 * @param props.onChange - Writes it back.
 * @returns The sections.
 */
export function SectionsOf(props: {
  readonly place: BlockPlace;
  readonly onChange: BlockChange<object>;
}) {
  const { place, onChange } = props;

  if (place.family === 'trigger') {
    return <TriggerSections block={place.block as AutomationTrigger} onChange={onChange} />;
  }

  return place.family === 'condition' ? (
    <ConditionSections block={place.block as ConditionNode} onChange={onChange} />
  ) : (
    <ActionSections block={place.block as AutomationAction} onChange={onChange} />
  );
}
