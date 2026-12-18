/**
 * Conditions held inside another block - an If, a loop, a wait, a group (AT28): each the kit's
 * nested `Block`, closed to a line with whether it holds now, opened in place to its own sections;
 * a dashed Add under them opens the picker of conditions.
 *
 * A block added here starts open; the ones already there start closed (Appendix C §9.16).
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { ConditionNode } from '@nebulahome/contracts';
import { AppIcon, Block, BlockAdd, BlockStatus } from '@nebulahome/ui';

import { blockIdOf, carryBlockId } from '@/lib/block-ids';
import { blankCondition, keepMeta } from '@/library/automation-draft';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { conditionHolds } from '@/routes/library/automation-tree/panel/now/condition-now';
import { useHouseNow } from '@/routes/library/automation-tree/panel/now/use-house-now';
import { BlockPickerDialog } from '@/routes/library/block-picker-dialog';
import { CONDITION_CHOICE_GROUPS } from '@/routes/library/editor-choices';

/** What a list of nested conditions needs. */
export type NestedConditionsProps = {
  readonly conditions: readonly ConditionNode[];
  readonly onChange: (conditions: readonly ConditionNode[]) => void;

  /** What the Add says: "Add a condition", "Add to the group". */
  readonly addLabel: string;

  /** Whether All of and Any of may be added: not deep inside groups. */
  readonly canGroup?: boolean;

  /** The sections of one condition, drawn inside its card. */
  readonly sectionsOf: (
    condition: ConditionNode,
    onChange: (next: ConditionNode) => void,
  ) => ReactNode;
};

/**
 * Renders the conditions and their Add.
 *
 * @param props - See {@link NestedConditionsProps}.
 * @returns The list.
 */
export function NestedConditions(props: NestedConditionsProps) {
  const { conditions, onChange, addLabel, canGroup = true, sectionsOf } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const now = useHouseNow();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [isPicking, setPicking] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      {conditions.map((condition, index) => {
        const id = blockIdOf(condition);
        const face = faceOf(condition, 'condition', house.names);
        const holds = conditionHolds(condition, now);

        return (
          <Block
            key={id}
            lane="if"
            isNested
            glyph={<AppIcon id={face.glyph} size={14} />}
            kind={face.kind}
            summary={face.summary}
            isDisabled={condition.isEnabled === false}
            status={
              holds === null ? undefined : (
                <BlockStatus tone={holds ? 'success' : 'neutral'}>
                  {holds
                    ? t('automationPanels.nested.holds', 'Holds')
                    : t('automationPanels.nested.notNow', 'Not now')}
                </BlockStatus>
              )
            }
            isOpen={open.has(id)}
            onToggle={() => {
              const next = new Set(open);

              if (!next.delete(id)) {
                next.add(id);
              }

              setOpen(next);
            }}
            onRemove={() => {
              onChange(conditions.toSpliced(index, 1));
            }}
          >
            {/* The sections of a nested block sit flat in its card, without their own frame. */}
            <div className="flex flex-col gap-4 [&_section]:gap-2.5 [&_section]:border-t-0 [&_section]:p-0">
              {sectionsOf(condition, (next) => {
                onChange(
                  conditions.with(index, carryBlockId(condition, keepMeta(condition, next))),
                );
              })}
            </div>
          </Block>
        );
      })}
      <BlockAdd
        isWide
        onClick={() => {
          setPicking(true);
        }}
      >
        {addLabel}
      </BlockAdd>
      <BlockPickerDialog
        isOpen={isPicking}
        onClose={() => {
          setPicking(false);
        }}
        title={addLabel}
        description={t(
          'automationTree.picker.condition',
          'Something that must hold before it acts.',
        )}
        groups={canGroup ? CONDITION_CHOICE_GROUPS : CONDITION_CHOICE_GROUPS.slice(0, 1)}
        onPick={(type) => {
          const added = blankCondition(type);

          setPicking(false);
          setOpen(new Set([...open, blockIdOf(added)]));
          onChange([...conditions, added]);
        }}
      />
    </div>
  );
}
