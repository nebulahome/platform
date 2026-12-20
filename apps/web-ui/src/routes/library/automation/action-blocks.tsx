/**
 * The Then lane and every branch inside it: blocks in order, and the control blocks that hold
 * other blocks (boards N-Blocks-Actions and N-Blocks-Control).
 *
 * Each branch of a control block is a list of its own under a label - THEN, ELSE, WHEN "Done",
 * OTHERWISE, EACH TIME, BRANCH 1 - with its own Add, and a block can be dragged into it or out of
 * it from anywhere in the lane. Closed, a block says what it holds; held over while dragging, it
 * opens. Selected, the area holding its branches is tinted in its colour, so what belongs to it
 * reads at a glance.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  missingOf,
  referencesOfBlock,
  type AutomationAction,
  type AutomationTrigger,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Block,
  BlockAdd,
  BlockBranch,
  BlockLaneSection,
  Button,
  IconButton,
  Segmented,
  Stepper,
  TextField,
} from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import type { DragLook } from '@/lib/block-drag';
import { blockIdOf, carryBlockId } from '@/lib/block-ids';
import { actionSummary, triggerSummary, type BlockNames } from '@/lib/block-summary';
import { useBlockUi } from '@/lib/block-ui';
import { WEEK_MS } from '@/lib/duration';
import {
  blankAction,
  isBlankTarget,
  keepMeta,
  partialEntityId,
  replaceAt,
  without,
  withoutKey,
} from '@/library/automation-draft';
import { ActionFields } from '@/routes/library/action-fields';
import { AddBlock, BlockSequence } from '@/routes/library/automation/block-sequence';
import { useBlockTools } from '@/routes/library/automation/block-tools';
import { ConditionsField } from '@/routes/library/automation/condition-blocks';
import { EditorBlock } from '@/routes/library/automation/editor-block';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { actionGlyph, triggerGlyph } from '@/routes/library/automation-tree/block-face';
import { DurationField } from '@/routes/library/duration-field';
import {
  ACTION_CHOICE_GROUPS,
  CONTROL_KINDS,
  labelForKind,
  triggerKindOf,
  unavailableReason,
} from '@/routes/library/editor-choices';
import { EntityField } from '@/routes/library/entity-field';
import { StateField, TriggerFields } from '@/routes/library/trigger-fields';

/**
 * How a block looks under the pointer while it is dragged.
 *
 * @param action - The block.
 * @param names - The house.
 * @returns Its look.
 */
function actionLook(action: AutomationAction, names: BlockNames): DragLook {
  return {
    lane: CONTROL_KINDS.has(action.type) ? 'control' : 'then',
    glyph: actionGlyph(action),
    kind: labelForKind('action', action.type),
    summary: action.name ?? actionSummary(action, names),
  };
}

/** What a list of blocks needs. */
export type ActionListProps = {
  readonly items: readonly AutomationAction[];

  /** Where the list is: `then`, `then.2.else`, `then.3.cases.1`, `then.4.branches.0`. */
  readonly path: string;

  /** Called with the blocks as they now stand. */
  readonly onChange: (items: readonly AutomationAction[]) => void;

  /** What its Add says. */
  readonly addLabel?: string;

  /** Whether it is a branch inside another block. */
  readonly isNested?: boolean;
};

/**
 * Renders a list of blocks, in order.
 *
 * @param props - See {@link ActionListProps}.
 * @returns The list.
 */
export function ActionList(props: ActionListProps) {
  const { t } = useTranslation();

  const {
    items,
    path,
    onChange,
    addLabel = t('automation.actionBlocks.addAnAction', 'Add an action'),
    isNested = false,
  } = props;
  const house = useEditorHouse();

  return (
    <BlockSequence
      items={items}
      path={path}
      family="action"
      lookOf={(action) => actionLook(action, house.names)}
      renderItem={({ item, index, id, path: blockPath, grip }) => (
        <ActionBlock
          action={item}
          id={id}
          path={blockPath}
          grip={grip}
          isNested={isNested}
          onChange={(next) => {
            onChange(replaceAt(items, index, carryBlockId(item, next)));
          }}
          onRemove={() => {
            onChange(without(items, index));
          }}
        />
      )}
      footer={
        <AddBlock
          label={addLabel}
          isWide={isNested}
          pickerTitle={t('automation.actionBlocks.addAnAction', 'Add an action')}
          pickerDescription={t(
            'automation.actionBlocks.somethingToDoOrActions',
            'An action or control block.',
          )}
          groups={ACTION_CHOICE_GROUPS}
          onPick={(type) => {
            onChange([...items, blankAction(type)]);
          }}
        />
      }
    />
  );
}

/** What the Then lane needs. */
export type ActionLaneProps = {
  readonly items: readonly AutomationAction[];
  readonly onChange: (items: readonly AutomationAction[]) => void;
};

/**
 * Renders the Then lane.
 *
 * @param props - See {@link ActionLaneProps}.
 * @returns The lane.
 */
export function ActionLane(props: ActionLaneProps) {
  const { t } = useTranslation();

  const { items, onChange } = props;

  return (
    <BlockLaneSection
      lane="then"
      glyph={<AppIcon id="play" size={20} />}
      title={t('automation.actionBlocks.then', 'Then')}
      note={t(
        'automation.actionBlocks.whatItDoesIn',
        'What it does, in order. Control blocks nest.',
      )}
    >
      <ActionList items={items} path="then" onChange={onChange} />
    </BlockLaneSection>
  );
}

/**
 * Whether a block opens when it is drawn: one that still needs something before it can run, so
 * it gets it, and one that holds others, so what it holds is in view.
 *
 * @param action - The block.
 * @returns True to open it.
 */
function isIncomplete(action: AutomationAction): boolean {
  switch (action.type) {
    case 'command': {
      return isBlankTarget(action.target);
    }
    case 'scene': {
      return action.sceneKey === '';
    }
    case 'automation': {
      return action.automationKey === '';
    }
    case 'package_service': {
      return action.packageId === '';
    }
    case 'http_request': {
      return action.url === '';
    }
    default: {
      return CONTROL_KINDS.has(action.type) && action.type !== 'stop';
    }
  }
}

/**
 * Whether a block holds other blocks, and so opens when one is held over it.
 *
 * @param action - The block.
 * @returns True for the control blocks with branches or conditions.
 */
function holdsBlocks(action: AutomationAction): boolean {
  return CONTROL_KINDS.has(action.type) && action.type !== 'stop';
}

/** What one block needs. */
type ActionBlockProps = {
  readonly action: AutomationAction;
  readonly id: string;

  /** Its own path, under which its branches sit. */
  readonly path: string;
  readonly grip: ReactNode;
  readonly isNested: boolean;
  readonly onChange: (action: AutomationAction) => void;
  readonly onRemove: () => void;
};

/**
 * Renders one block, and the branches of one that holds others.
 *
 * @param props - See {@link ActionBlockProps}.
 * @returns The block.
 */
function ActionBlock(props: ActionBlockProps) {
  const { t } = useTranslation();

  const { action, id, path, grip, isNested, onChange, onRemove } = props;
  const house = useEditorHouse();
  const ui = useBlockUi(id, isIncomplete(action));
  const kind = labelForKind('action', action.type);
  const isForEach = action.type === 'for' && action.over.kind === 'each';
  const tools = useBlockTools({
    id,
    family: 'action',
    block: action,
    onChange,
    untestable:
      unavailableReason('action', action.type) ??
      (isForEach
        ? t('automation.actionBlocks.forEachIsNot', 'For each is not available yet')
        : action.type === 'stop'
          ? t('automation.actionBlocks.stopHasNothingTo', 'Stop cannot be tested on its own')
          : undefined),
  });
  const missing =
    (action.type === 'command' || action.type === 'switch') &&
    !house.isPending &&
    house.entities.length > 0
      ? missingOf(referencesOfBlock(action), {
          /**
           * Reports whether an entity id exists (blank placeholders are ignored).
           *
           * @param entityId - Entity id.
           * @returns True when present or blank.
           */
          entity: (entityId) => entityId === '' || house.entityOf(entityId) !== undefined,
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
        })
      : { entities: [], areas: [], tags: [] };
  const missingNames = [...missing.entities, ...missing.areas, ...missing.tags];
  const isGone = missingNames.length > 0;
  const said = isGone ? `${missingNames.join(', ')} is gone` : actionSummary(action, house.names);
  const content = actionContent(action, path, (next) => {
    onChange(keepMeta(action, next));
  });

  return (
    <div data-block-closed={!ui.isOpen && holdsBlocks(action) ? id : undefined}>
      <EditorBlock
        lane={CONTROL_KINDS.has(action.type) ? 'control' : 'then'}
        glyph={<AppIcon id={actionGlyph(action)} size={15} />}
        kind={kind}
        summary={action.name === undefined ? said : <span title={said}>{action.name}</span>}
        isWarning={isGone || isForEach || unavailableReason('action', action.type) !== undefined}
        ui={ui}
        tools={tools}
        isNested={isNested}
        grip={grip}
        onRemove={onRemove}
        branches={content.branches}
      >
        {content.fields}
      </EditorBlock>
    </div>
  );
}

/** A block's fields, and the branches it holds. */
type ActionContent = {
  readonly fields?: ReactNode;
  readonly branches?: ReactNode;
};

/**
 * What one block shows open: its fields, and for a control block its branches.
 *
 * @param action - The block.
 * @param path - Its path.
 * @param onChange - Called with it as it now stands.
 * @returns Its fields and branches.
 */
function actionContent(
  action: AutomationAction,
  path: string,
  onChange: (action: AutomationAction) => void,
): ActionContent {
  switch (action.type) {
    case 'if': {
      return {
        fields: (
          <ConditionsField
            label={translate('automation.actionBlocks.if', 'If')}
            items={action.conditions}
            path={`${path}.conditions`}
            note={
              action.conditions.length === 0
                ? translate('automation.actionBlocks.noneThenAlwaysRuns', 'None: Then always runs.')
                : undefined
            }
            onChange={(conditions) => {
              onChange({ ...action, conditions: [...conditions] });
            }}
          />
        ),
        branches: (
          <>
            <BlockBranch label={translate('automation.actionBlocks.then', 'Then')}>
              <ActionList
                isNested
                items={action.then}
                path={`${path}.then`}
                onChange={(then) => {
                  onChange({ ...action, then: [...then] });
                }}
              />
            </BlockBranch>
            {action.else === undefined ? (
              <BlockAdd
                onClick={() => {
                  onChange({ ...action, else: [] });
                }}
              >
                {translate('automation.actionBlocks.addElse', 'Add else')}
              </BlockAdd>
            ) : (
              <BlockBranch
                label={translate('automation.actionBlocks.else', 'Else')}
                aside={
                  <Button
                    variant="bare"
                    size="compact"
                    onClick={() => {
                      onChange(withoutKey(action, 'else'));
                    }}
                  >
                    {translate('automation.actionBlocks.removeElse', 'Remove else')}
                  </Button>
                }
              >
                <ActionList
                  isNested
                  items={action.else}
                  path={`${path}.else`}
                  onChange={(elseActions) => {
                    onChange({ ...action, else: [...elseActions] });
                  }}
                />
              </BlockBranch>
            )}
          </>
        ),
      };
    }
    case 'switch': {
      return {
        fields: (
          <div className="grid gap-3 sm:grid-cols-2">
            <EntityField
              label={translate('automation.actionBlocks.entity', 'Entity')}
              size="compact"
              value={action.entityId}
              onChange={(entityId) => {
                const nextEntityId = partialEntityId(entityId);

                if (nextEntityId === action.entityId) {
                  return;
                }

                onChange({
                  ...action,
                  entityId: nextEntityId,
                  cases: [{ value: '', actions: [] }],
                });
              }}
            />
          </div>
        ),
        branches: (
          <>
            {action.cases.map((branch, index) => (
              <BlockBranch
                key={blockIdOf(branch)}
                label={translate('automation.actionBlocks.whenValue', 'When "{{value}}"', {
                  value: branch.value === '' ? '…' : branch.value,
                })}
                aside={
                  action.cases.length <= 1 ? undefined : (
                    <IconButton
                      label={translate(
                        'automation.actionBlocks.removeThisCase',
                        'Remove this case',
                      )}
                      size="small"
                      variant="danger"
                      onClick={() => {
                        onChange({ ...action, cases: without(action.cases, index) });
                      }}
                    >
                      <AppIcon id="x" size={13} />
                    </IconButton>
                  )
                }
              >
                <div className="max-w-xs">
                  <StateField
                    label={translate('automation.actionBlocks.whenItIs', 'When it is')}
                    entityId={action.entityId}
                    value={branch.value}
                    onChange={(value) => {
                      onChange({
                        ...action,
                        cases: replaceAt(
                          action.cases,
                          index,
                          carryBlockId(branch, { ...branch, value }),
                        ),
                      });
                    }}
                  />
                </div>
                <ActionList
                  isNested
                  items={branch.actions}
                  path={`${path}.cases.${String(index)}`}
                  onChange={(actions) => {
                    onChange({
                      ...action,
                      cases: replaceAt(
                        action.cases,
                        index,
                        carryBlockId(branch, { ...branch, actions: [...actions] }),
                      ),
                    });
                  }}
                />
              </BlockBranch>
            ))}
            <BlockAdd
              onClick={() => {
                onChange({ ...action, cases: [...action.cases, { value: '', actions: [] }] });
              }}
            >
              {translate('automation.actionBlocks.addACase', 'Add a case')}
            </BlockAdd>
            <BlockBranch label={translate('automation.actionBlocks.otherwise', 'Otherwise')}>
              <ActionList
                isNested
                addLabel={translate('automation.actionBlocks.addToOtherwise', 'Add to otherwise')}
                items={action.default ?? []}
                path={`${path}.default`}
                onChange={(actions) => {
                  onChange(
                    actions.length === 0
                      ? withoutKey(action, 'default')
                      : { ...action, default: [...actions] },
                  );
                }}
              />
            </BlockBranch>
          </>
        ),
      };
    }
    case 'for': {
      return {
        fields: (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-caption font-medium text-foreground-muted">
                  {translate('automation.actionBlocks.repeatLabel', 'Repeat')}
                </span>
                <Segmented
                  label={translate('automation.actionBlocks.repeatLabel', 'Repeat')}
                  size="compact"
                  isFilled
                  options={[
                    {
                      value: 'count',
                      label: translate(
                        'automation.actionBlocks.aNumberOfTimes',
                        'A number of times',
                      ),
                    },
                    {
                      value: 'each',
                      label: translate('automation.actionBlocks.forEachItem', 'For each item'),
                    },
                  ]}
                  value={action.over.kind}
                  onChange={(kind) => {
                    onChange({
                      ...action,
                      over:
                        kind === 'count'
                          ? { kind: 'count', count: 1 }
                          : { kind: 'each', items: '' },
                    });
                  }}
                />
              </div>
              {action.over.kind === 'count' ? (
                <Stepper
                  size="field"
                  label={translate('automation.actionBlocks.times', 'Times')}
                  min={1}
                  max={10_000}
                  step={1}
                  value={action.over.count}
                  format={(count) => String(count)}
                  onChange={(count) => {
                    onChange({ ...action, over: { kind: 'count', count } });
                  }}
                />
              ) : null}
            </div>
            {action.over.kind === 'each' ? (
              <>
                <TextField
                  label={translate('automation.actionBlocks.items', 'Items')}
                  size="compact"
                  className="font-mono"
                  placeholder={translate(
                    'automation.actionBlocks.itemsExample',
                    'entities("light.*")',
                  )}
                  value={action.over.items}
                  onChange={(event) => {
                    onChange({ ...action, over: { kind: 'each', items: event.target.value } });
                  }}
                />
                <p className="text-ui-sm text-warning">
                  {translate(
                    'automation.actionBlocks.forEachIsNot2',
                    'For each is not available yet: reaching this block fails the run. Repeat a fixed number of times instead.',
                  )}
                </p>
              </>
            ) : null}
          </>
        ),
        branches: (
          <BlockBranch
            label={
              action.over.kind === 'count'
                ? translate('automation.actionBlocks.eachTime', 'Each time')
                : translate('automation.actionBlocks.forEach', 'For each')
            }
          >
            <ActionList
              isNested
              items={action.actions}
              path={`${path}.actions`}
              onChange={(actions) => {
                onChange({ ...action, actions: [...actions] });
              }}
            />
          </BlockBranch>
        ),
      };
    }
    case 'while':
    case 'do_while': {
      const check = (
        <ConditionsField
          label={translate('automation.actionBlocks.while', 'While')}
          items={action.conditions}
          path={`${path}.conditions`}
          note={
            action.type === 'while'
              ? translate(
                  'automation.actionBlocks.checksFirstRunsWhile',
                  'Checks first, repeats while all match, and re-checks each iteration.',
                )
              : translate(
                  'automation.actionBlocks.runsOnceBeforeIt2',
                  'Runs once before it checks.',
                )
          }
          onChange={(conditions) => {
            onChange({ ...action, conditions: [...conditions] });
          }}
        />
      );
      const body = (
        <BlockBranch
          label={
            action.type === 'while'
              ? translate('automation.actionBlocks.repeat', 'Repeat')
              : translate('automation.actionBlocks.do', 'Do')
          }
        >
          <ActionList
            isNested
            items={action.actions}
            path={`${path}.actions`}
            onChange={(actions) => {
              onChange({ ...action, actions: [...actions] });
            }}
          />
        </BlockBranch>
      );

      // A while checks before its body, a do while after it: drawn in the order they run.
      return action.type === 'while'
        ? { fields: check, branches: body }
        : {
            branches: (
              <>
                {body}
                <div className="px-1">{check}</div>
              </>
            ),
          };
    }
    case 'sequence': {
      return {
        branches: (
          <BlockBranch label={translate('automation.actionBlocks.inOrder', 'In order')}>
            <ActionList
              isNested
              items={action.actions}
              path={`${path}.actions`}
              onChange={(actions) => {
                onChange({ ...action, actions: [...actions] });
              }}
            />
          </BlockBranch>
        ),
      };
    }
    case 'parallel': {
      return {
        branches: (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {action.branches.map((branch, index) => (
                <BlockBranch
                  key={blockIdOf(branch)}
                  label={translate('automation.actionBlocks.branchValue', 'Branch {{value}}', {
                    value: String(index + 1),
                  })}
                  aside={
                    action.branches.length > 1 ? (
                      <IconButton
                        label={translate(
                          'automation.actionBlocks.removeBranchValue',
                          'Remove branch {{value}}',
                          { value: String(index + 1) },
                        )}
                        size="small"
                        variant="danger"
                        onClick={() => {
                          onChange({ ...action, branches: without(action.branches, index) });
                        }}
                      >
                        <AppIcon id="x" size={13} />
                      </IconButton>
                    ) : undefined
                  }
                >
                  <ActionList
                    isNested
                    addLabel={translate('automation.actionBlocks.add', 'Add')}
                    items={branch}
                    path={`${path}.branches.${String(index)}`}
                    onChange={(actions) => {
                      onChange({
                        ...action,
                        branches: replaceAt(
                          action.branches,
                          index,
                          carryBlockId(branch, [...actions]),
                        ),
                      });
                    }}
                  />
                </BlockBranch>
              ))}
            </div>
            <BlockAdd
              onClick={() => {
                onChange({ ...action, branches: [...action.branches, []] });
              }}
            >
              {translate('automation.actionBlocks.addABranch', 'Add a branch')}
            </BlockAdd>
            <p className="px-1 text-caption text-foreground-subtle">
              {translate(
                'automation.actionBlocks.runContinuesWhenEvery',
                'The run continues when every branch has finished.',
              )}
            </p>
          </>
        ),
      };
    }
    case 'stop': {
      return {
        fields: (
          <p className="text-ui-sm text-foreground-subtle">
            {translate(
              'automation.actionBlocks.nothingAfterThisBlock',
              'Stops the run here. The automation stays enabled.',
            )}
          </p>
        ),
      };
    }
    case 'wait_for': {
      return {
        fields: (
          <>
            <ConditionsField
              label={translate('automation.actionBlocks.until', 'Until')}
              items={action.conditions}
              path={`${path}.conditions`}
              note={translate(
                'automation.actionBlocks.runWaitsHereUntil',
                'Waits until all conditions are met.',
              )}
              onChange={(conditions) => {
                onChange({ ...action, conditions: [...conditions] });
              }}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <DurationField
                label={translate('automation.actionBlocks.giveUpAfter', 'Timeout')}
                maxMs={WEEK_MS}
                hint={translate(
                  'automation.actionBlocks.thenTheRunCarries',
                  'Then continues with the next block.',
                )}
                value={action.timeoutMs}
                onChange={(timeoutMs) => {
                  onChange({ ...action, timeoutMs: timeoutMs ?? 0 });
                }}
              />
            </div>
          </>
        ),
      };
    }
    case 'wait_for_trigger': {
      return {
        fields: (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-foreground-muted">
                {translate('automation.actionBlocks.until', 'Until')}
              </span>
              <NestedTriggerBlock
                trigger={action.trigger}
                onChange={(trigger) => {
                  onChange({ ...action, trigger: keepMeta(action.trigger, trigger) });
                }}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <DurationField
                label={translate('automation.actionBlocks.giveUpAfter', 'Timeout')}
                maxMs={WEEK_MS}
                hint={translate(
                  'automation.actionBlocks.thenTheRunCarries',
                  'Then continues with the next block.',
                )}
                value={action.timeoutMs}
                onChange={(timeoutMs) => {
                  onChange({ ...action, timeoutMs: timeoutMs ?? 0 });
                }}
              />
            </div>
          </>
        ),
      };
    }
    default: {
      return { fields: <ActionFields action={action} onChange={onChange} /> };
    }
  }
}

/**
 * The trigger a wait listens for, drawn as a trigger card inside the wait (N-Blocks-Actions):
 * its kind and what it says, opening to its fields.
 *
 * @param props - The trigger and its change handler.
 * @param props.trigger - The trigger.
 * @param props.onChange - Called with it as it now stands.
 * @returns The card.
 */
function NestedTriggerBlock(props: {
  readonly trigger: AutomationTrigger;
  readonly onChange: (trigger: AutomationTrigger) => void;
}) {
  const { trigger, onChange } = props;
  const house = useEditorHouse();
  const [isOpen, setOpen] = useState(trigger.type === 'entity' && isBlankTarget(trigger.target));

  return (
    <Block
      lane="when"
      isNested
      glyph={<AppIcon id={triggerGlyph(trigger)} size={15} />}
      kind={labelForKind('trigger', triggerKindOf(trigger))}
      summary={triggerSummary(trigger, house.names)}
      isOpen={isOpen}
      onToggle={() => {
        setOpen(!isOpen);
      }}
    >
      <TriggerFields trigger={trigger} onChange={onChange} />
    </Block>
  );
}
