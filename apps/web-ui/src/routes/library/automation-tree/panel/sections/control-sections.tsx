/**
 * The sections of a control block's panel (Appendix A.4, Appendix C §10.4): what it checks, and its
 * branches as rows with how many blocks each holds - the blocks themselves are on the tree. Taking
 * a branch away takes its blocks with it, one step for Undo.
 */
import { useTranslation } from 'react-i18next';

import { walkActions, type AutomationAction } from '@nebulahome/contracts';
import {
  AppIcon,
  BlockAdd,
  Button,
  CanvasPanelSection,
  Chip,
  GroupLabel,
  IconButton,
  ListRow,
  Menu,
  Note,
  RowList,
  Stepper,
  TextField,
} from '@nebulahome/ui';

import { blockIdOf, carryBlockId } from '@/lib/block-ids';
import { partialEntityId, withoutKey } from '@/library/automation-draft';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { stateChoices, stateLabel } from '@/routes/library/automation/state-choices';
import type { BlockSectionsProps } from '@/routes/library/automation-tree/panel/block-sections';
import { NestedConditions } from '@/routes/library/automation-tree/panel/fields/nested-blocks';
import { OneOf } from '@/routes/library/automation-tree/panel/fields/one-of';
import { ConditionSections } from '@/routes/library/automation-tree/panel/sections/condition-sections';
import { EntityField } from '@/routes/library/entity-field';

/** The most cases a Switch has, and branches a Parallel. */
const MAX_CASES = 20;
const MAX_BRANCHES = 10;

/** A control block. */
type ControlAction = Extract<
  AutomationAction,
  { type: 'if' | 'switch' | 'for' | 'while' | 'do_while' | 'sequence' | 'parallel' | 'stop' }
>;

/**
 * How many blocks a branch holds, nested ones counted.
 *
 * @param blocks - The branch.
 * @returns The count.
 */
function countOf(blocks: readonly AutomationAction[]): number {
  let count = 0;

  walkActions(blocks, 'branch', () => {
    count += 1;
  });

  return count;
}

/**
 * A branch's count in words: "3 actions", "Empty".
 *
 * @param blocks - The branch.
 * @param t - The translator.
 * @returns The words.
 */
export function countWords(
  blocks: readonly AutomationAction[],
  t: ReturnType<typeof useTranslation>['t'],
): string {
  const count = countOf(blocks);

  return count === 0
    ? t('automationPanels.branches.empty', 'Empty')
    : t('automationPanels.branches.count', {
        count,
        defaultValue_one: '{{count}} action',
        defaultValue_other: '{{count}} actions',
      });
}

/**
 * One branch row: its name, maybe a value, how many blocks, and what is done to it.
 *
 * @param props - The row's parts.
 * @param props.label - The branch's name.
 * @param props.blocks - Its blocks.
 * @param props.value - A case's value.
 * @param props.trailing - A remove or an Add.
 * @param props.isDim - A row of a branch not there yet.
 * @param props.note - What a dim row says.
 * @returns The row.
 */
function BranchRow(props: {
  readonly label: string;
  readonly blocks?: readonly AutomationAction[];
  readonly value?: string;
  readonly trailing?: React.ReactNode;
  readonly isDim?: boolean;
  readonly note?: string;
}) {
  const { label, blocks, value, trailing, isDim = false, note } = props;
  const { t } = useTranslation();

  return (
    <ListRow
      title={
        <span className="flex min-w-0 items-center gap-2.5">
          <GroupLabel tone={isDim ? 'subtle' : 'lane'} className="shrink-0">
            {label}
          </GroupLabel>
          {value === undefined ? null : <Chip>{value}</Chip>}
          {/* A line, not a count: it sits by the label, where it can shorten. */}
          {note === undefined ? null : (
            <span className="truncate text-caption font-normal text-foreground-subtle">{note}</span>
          )}
        </span>
      }
      meta={blocks === undefined ? undefined : countWords(blocks, t)}
      trailing={trailing}
    />
  );
}

/**
 * Renders a control block's sections.
 *
 * @param props - The block and where it goes.
 * @returns The sections.
 */
export function ControlSections(props: BlockSectionsProps<ControlAction>) {
  const { block, onChange } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();

  /**
   * The conditions of an If or a loop.
   *
   * @param addLabel - What the Add says.
   * @param conditions - The conditions.
   * @param write - Writes them back.
   * @returns The list.
   */
  const conditionsOf = (
    addLabel: string,
    conditions: Parameters<typeof NestedConditions>[0]['conditions'],
    write: Parameters<typeof NestedConditions>[0]['onChange'],
  ) => (
    <NestedConditions
      conditions={conditions}
      addLabel={addLabel}
      sectionsOf={(member, change) => <ConditionSections block={member} onChange={change} />}
      onChange={write}
    />
  );

  switch (block.type) {
    case 'if': {
      return (
        <>
          <CanvasPanelSection
            title={t('automationPanels.if.title', 'If')}
            note={
              block.conditions.length === 0
                ? t('automationPanels.if.none', 'None: Then always runs.')
                : t('automationPanels.if.all', 'All of them must hold.')
            }
          >
            {conditionsOf(
              t('automationPanels.nested.addCondition', 'Add a condition'),
              block.conditions,
              (conditions) => {
                onChange({ ...block, conditions: [...conditions] });
              },
            )}
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.branches.title', 'Branches')}>
            <RowList>
              <BranchRow label={t('automationTree.branches.then', 'Then')} blocks={block.then} />
              {block.else === undefined ? (
                <BranchRow
                  label={t('automationTree.branches.else', 'Else')}
                  isDim
                  note={t('automationPanels.branches.otherwise', 'Otherwise')}
                  trailing={
                    <Button
                      variant="ghost"
                      size="compact"
                      onClick={() => {
                        onChange({ ...block, else: [] });
                      }}
                    >
                      <AppIcon id="plus" size={14} />
                      {t('automationTree.add', 'Add')}
                    </Button>
                  }
                />
              ) : (
                <BranchRow
                  label={t('automationTree.branches.else', 'Else')}
                  blocks={block.else}
                  trailing={
                    <IconButton
                      size="small"
                      label={t('automationPanels.branches.removeElse', 'Remove Else')}
                      title={t('automationPanels.branches.removeElse', 'Remove Else')}
                      onClick={() => {
                        onChange(withoutKey(block, 'else'));
                      }}
                    >
                      <AppIcon id="x" size={14} />
                    </IconButton>
                  }
                />
              )}
            </RowList>
          </CanvasPanelSection>
        </>
      );
    }
    case 'switch': {
      const entity = house.entityOf(block.entityId);
      const used = new Set(block.cases.map((each) => each.value));
      const left = (stateChoices(entity) ?? []).filter((choice) => !used.has(choice.value));

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.entity.title', 'Entity')}>
            <EntityField
              label={t('automationPanels.entity.title', 'Entity')}
              isLabelHidden
              accept={(candidate) => stateChoices(candidate) !== null}
              value={block.entityId}
              onChange={(entityId) => {
                const nextEntityId = partialEntityId(entityId);

                if (nextEntityId === block.entityId) {
                  return;
                }

                onChange({
                  ...block,
                  entityId: nextEntityId,
                  cases: [{ value: '', actions: [] }],
                });
              }}
            />
          </CanvasPanelSection>
          <CanvasPanelSection
            title={t('automationPanels.cases.title', 'Cases')}
            aside={t('automationPanels.formula.readingsCount', '{{n}} of {{max}}', {
              n: block.cases.length,
              max: MAX_CASES,
            })}
          >
            <RowList>
              {block.cases.map((branch, index) => (
                <BranchRow
                  key={blockIdOf(branch)}
                  label={t('automationPanels.cases.whenItIs', 'When it is')}
                  value={branch.value === '' ? '…' : stateLabel(branch.value, entity)}
                  blocks={branch.actions}
                  trailing={
                    block.cases.length > 1 ? (
                      <IconButton
                        size="small"
                        label={t('automationPanels.cases.remove', 'Remove case')}
                        onClick={() => {
                          onChange({ ...block, cases: block.cases.toSpliced(index, 1) });
                        }}
                      >
                        <AppIcon id="x" size={14} />
                      </IconButton>
                    ) : undefined
                  }
                />
              ))}
              <BranchRow
                label={t('automationTree.branches.otherwise', 'Otherwise')}
                isDim
                blocks={block.default ?? []}
              />
            </RowList>
            {left.length === 0 || block.cases.length >= MAX_CASES ? null : (
              <Menu
                width="wide"
                items={left.map((choice) => ({
                  label: choice.label,
                  /** Adds a case for this state. */
                  onSelect: () => {
                    // A case still blank takes the state; otherwise a new case is added.
                    const blank = block.cases.findIndex((each) => each.value === '');
                    const existing = block.cases[blank];

                    onChange({
                      ...block,
                      cases:
                        existing === undefined
                          ? [...block.cases, { value: choice.value, actions: [] }]
                          : block.cases.with(
                              blank,
                              carryBlockId(existing, {
                                ...existing,
                                value: choice.value,
                                actions: existing.actions,
                              }),
                            ),
                    });
                  },
                }))}
                trigger={({ isOpen, toggle, buttonRef }) => (
                  <BlockAdd ref={buttonRef} isWide isExpanded={isOpen} onClick={toggle}>
                    {t('automationPanels.cases.add', 'Add case')}
                  </BlockAdd>
                )}
              />
            )}
          </CanvasPanelSection>
        </>
      );
    }
    case 'for': {
      const { over } = block;

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.for.repeat', 'Repeat')}>
            <OneOf
              label={t('automationPanels.for.repeat', 'Repeat')}
              isLabelHidden
              options={[
                { value: 'count', label: t('automationPanels.for.count', 'A number of times') },
                { value: 'each', label: t('automationPanels.for.each', 'For each item') },
              ]}
              value={over.kind}
              onChange={(kind) => {
                onChange({
                  ...block,
                  over:
                    kind === 'count' ? { kind: 'count', count: 1 } : { kind: 'each', items: '' },
                });
              }}
            />
            {over.kind === 'count' ? (
              <Stepper
                label={t('automationPanels.for.times', 'Times')}
                size="large"
                value={over.count}
                min={1}
                max={10_000}
                step={1}
                format={(count) =>
                  t('automationPanels.for.timesValue', {
                    count,
                    defaultValue_one: '{{count}} time',
                    defaultValue_other: '{{count}} times',
                  })
                }
                onChange={(count) => {
                  onChange({ ...block, over: { kind: 'count', count } });
                }}
              />
            ) : (
              <>
                <Note tone="warning">
                  {t(
                    'automationPanels.for.notYet',
                    'For each is not available yet. Reaching it fails the run.',
                  )}
                </Note>
                <TextField
                  label={t('automationPanels.for.items', 'Items')}
                  className="font-mono"
                  placeholder={t('automationPanels.for.itemsExample', 'kitchen, hall, office')}
                  value={over.items}
                  onChange={(event) => {
                    props.onChange(
                      { ...block, over: { kind: 'each', items: event.target.value } },
                      { coalesce: 'items' },
                    );
                  }}
                />
              </>
            )}
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationTree.branches.each', 'Each time')}>
            <RowList>
              <BranchRow
                label={t('automationTree.branches.each', 'Each time')}
                blocks={block.actions}
              />
            </RowList>
          </CanvasPanelSection>
        </>
      );
    }
    case 'while':
    case 'do_while': {
      const isWhile = block.type === 'while';
      const branch = isWhile
        ? t('automationTree.branches.repeat', 'Repeat')
        : t('automationTree.branches.do', 'Do');

      return (
        <>
          <CanvasPanelSection
            title={t('automationPanels.loop.checks', 'Checks')}
            note={
              isWhile
                ? t('automationPanels.loop.whileHint', 'If false initially, nothing runs.')
                : t('automationPanels.loop.doHint', 'Runs once before the first check.')
            }
          >
            <OneOf
              label={t('automationPanels.loop.checks', 'Checks')}
              isLabelHidden
              options={[
                {
                  value: 'while',
                  label: t('automationPanels.loop.before', 'Before each iteration'),
                },
                {
                  value: 'do_while',
                  label: t('automationPanels.loop.after', 'After each iteration'),
                },
              ]}
              value={block.type}
              onChange={(type) => {
                onChange({ ...block, type: type as 'while' | 'do_while' });
              }}
            />
          </CanvasPanelSection>
          <CanvasPanelSection
            title={t('automationPanels.loop.while', 'While')}
            note={t(
              'automationPanels.loop.allHold',
              'All conditions must match for another iteration.',
            )}
          >
            {conditionsOf(
              t('automationPanels.nested.addCondition', 'Add a condition'),
              block.conditions,
              (conditions) => {
                onChange({ ...block, conditions: [...conditions] });
              },
            )}
          </CanvasPanelSection>
          <CanvasPanelSection title={branch}>
            <RowList>
              <BranchRow label={branch} blocks={block.actions} />
            </RowList>
          </CanvasPanelSection>
        </>
      );
    }
    case 'sequence': {
      return (
        <CanvasPanelSection title={t('automationPanels.sequence.blocks', 'Blocks')}>
          <RowList>
            <BranchRow
              label={t('automationTree.branches.inOrder', 'In order')}
              blocks={block.actions}
            />
          </RowList>
        </CanvasPanelSection>
      );
    }
    case 'parallel': {
      return (
        <CanvasPanelSection
          title={t('automationPanels.branches.title', 'Branches')}
          aside={t('automationPanels.formula.readingsCount', '{{n}} of {{max}}', {
            n: block.branches.length,
            max: MAX_BRANCHES,
          })}
        >
          <RowList>
            {block.branches.map((branch, index) => (
              <BranchRow
                // Branches have no id of their own; their place is what they are.
                // eslint-disable-next-line react/no-array-index-key
                key={index}
                label={t('automationTree.branches.branch', 'Branch {{number}}', {
                  number: index + 1,
                })}
                blocks={branch}
                trailing={
                  block.branches.length > 1 ? (
                    <IconButton
                      size="small"
                      label={t('automationPanels.branches.remove', 'Remove branch {{number}}', {
                        number: index + 1,
                      })}
                      onClick={() => {
                        onChange({ ...block, branches: block.branches.toSpliced(index, 1) });
                      }}
                    >
                      <AppIcon id="x" size={14} />
                    </IconButton>
                  ) : undefined
                }
              />
            ))}
          </RowList>
          <BlockAdd
            isWide
            disabled={block.branches.length >= MAX_BRANCHES}
            onClick={() => {
              onChange({ ...block, branches: [...block.branches, []] });
            }}
          >
            {t('automationPanels.branches.add', 'Add branch')}
          </BlockAdd>
        </CanvasPanelSection>
      );
    }
    case 'stop': {
      return null;
    }
  }
}
