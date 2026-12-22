/**
 * The sections of a Set entity block's panel (Appendix B of the tree editor's plan): the entity,
 * and one card per thing to set on it - its power, its brightness, its colour - with a way to add
 * the cards the entity offers that the block does not set yet.
 *
 * Choosing another entity keeps the cards it can still carry and drops the rest; with none left,
 * the first card it offers is added, the likeliest meaning. What an entity offers is known only
 * once one is chosen and the house has it: until then a plain line says so where the cards go.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  isGroupTarget,
  MAX_COMMANDS_PER_BLOCK,
  targetDomainSchema,
  withChoice,
  type AutomationAction,
  type CommandStep,
  type EntityView,
  type Target,
} from '@nebulahome/contracts';
import {
  AppIcon,
  BlockAdd,
  Card,
  CanvasPanelSection,
  IconButton,
  Menu,
  Segmented,
} from '@nebulahome/ui';

import { colourName } from '@/components/lamp-color-card';
import { isBlankTarget, partialEntityId } from '@/library/automation-draft';
import { hsColor } from '@/library/entity-control';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { ControlBlock } from '@/routes/library/entity/controls/control-block';
import { CardBody } from '@/routes/library/set-entity/card-bodies';
import {
  acceptsCards,
  cardDef,
  cardLabel,
  cardLine,
  cardNew,
  cardOf,
  cardsFor,
  cardValue,
  fitStepToEntity,
  type CardContext,
} from '@/routes/library/set-entity/cards';
import {
  FormulaParams,
  isWorkedOut,
  numbersOf,
  withFormulas,
  type FormulaScope,
} from '@/routes/library/set-entity/formula-params';
import {
  domainCounts,
  DomainField,
  pickDefaultDomain,
} from '@/routes/library/targets/domain-field';
import { ExcludeField } from '@/routes/library/targets/exclude-field';
import { groupEntityOf, resolveTargetView } from '@/routes/library/targets/group-entity';
import { OnFailureField } from '@/routes/library/targets/on-failure-field';
import { TargetField } from '@/routes/library/targets/target-field';
import type { BlockSectionsProps } from '@/routes/library/tree/panel/block-sections';
import { useTreeDocument } from '@/routes/library/tree/tree-document';

/** For a formula met where none is expected: the house, and no answer. */
const NO_FORMULAS: FormulaScope = {
  names: [],
  /**
   * There is nothing to work it out from.
   *
   * @returns None.
   */
  answer: () => null,
};

/** A Set entity block. */
type CommandBlock = Extract<AutomationAction, { type: 'command' }>;

/**
 * Renders the Entity and What to set sections.
 *
 * @param props - See {@link BlockSectionsProps}.
 * @returns The sections.
 */
export function SetEntitySections(props: BlockSectionsProps<CommandBlock>) {
  const { t } = useTranslation();
  const { block, onChange } = props;
  const house = useEditorHouse();
  const { targets, formulas } = useTreeDocument().kind;
  const isGroup = isGroupTarget(block.target);
  const resolved = resolveTargetView(block.target, house.membersOf, acceptsCards);
  const entity = resolved.entity;
  const [fresh, setFresh] = useState<string | null>(null);
  // The time a new date card starts from: when the panel opened is near enough.
  const [now] = useState(() => Date.now());
  const context: CardContext = {
    entity,
    state: block.target.kind === 'entity' ? house.stateOf(block.target.entityId) : undefined,
    timeZone: house.timeZone,
    now,
  };
  const available = cardsFor(entity, isGroup ? resolved.activeMembers : undefined);
  const used = block.commands.map(cardOf);
  const left = available.filter((key) => !used.includes(key));
  const showOnFailure = isGroup || block.commands.length >= 2;
  const isEmptyTarget = isBlankTarget(block.target);

  /**
   * Applies a target update, dropping unavailable cards and fitting kept params to the new view.
   *
   * @param nextTarget - Updated target.
   * @param nextMembers - Active members after domain and exclude.
   */
  const applyTarget = (nextTarget: Target, nextMembers: readonly EntityView[]): void => {
    const nextIsGroup = isGroupTarget(nextTarget);
    const nextDomain =
      nextTarget.kind === 'entity' ? (nextMembers[0]?.domain ?? '') : (nextTarget.domain ?? '');
    const nextEntity = groupEntityOf(nextMembers, nextDomain);
    const offered = cardsFor(nextEntity, nextIsGroup ? nextMembers : undefined);
    const kept = block.commands
      .filter((step) => {
        const key = cardOf(step);

        return key !== undefined && offered.includes(key);
      })
      .map((step) => fitStepToEntity(step, nextEntity));
    const [first] = offered;

    onChange({
      ...block,
      target: nextTarget,
      commands:
        kept.length > 0 || first === undefined
          ? kept
          : [
              cardNew(first, {
                ...context,
                entity: nextEntity,
                state:
                  nextTarget.kind === 'entity' ? house.stateOf(nextTarget.entityId) : undefined,
              }),
            ],
    });
  };

  /**
   * Writes one command back, the others as they are.
   *
   * @param index - Which.
   * @param step - The command as it now stands.
   * @param field - The field being dragged or typed in, if any.
   */
  const setStep = (index: number, step: CommandStep, field?: string): void => {
    onChange(
      { ...block, commands: block.commands.map((each, at) => (at === index ? step : each)) },
      field === undefined ? undefined : { coalesce: `commands.${String(index)}.params.${field}` },
    );
  };

  return (
    <>
      <CanvasPanelSection title={t('automationPanels.target.title', 'Target')}>
        <TargetField
          label={t('automationPanels.target.title', 'Target')}
          isLabelHidden
          pick={targets}
          accept={acceptsCards}
          value={isEmptyTarget ? null : block.target}
          onChange={(choice, picked) => {
            if (choice === null) {
              return;
            }

            const domain = choice.kind === 'entity' ? undefined : pickDefaultDomain(picked);
            const nextTarget = withChoice(block.target, choice, domain);
            const nextMembers =
              domain === undefined ? picked : picked.filter((member) => member.domain === domain);

            applyTarget(nextTarget, nextMembers);
          }}
        />
      </CanvasPanelSection>
      {isGroup && domainCounts(resolved.allMembers).length > 1 ? (
        <CanvasPanelSection title={t('automationPanels.domain.title', 'Domain')}>
          <DomainField
            isLabelHidden
            members={resolved.allMembers}
            value={resolved.domain}
            onChange={(domain) => {
              if (block.target.kind === 'entity') {
                return;
              }

              const parsed = targetDomainSchema.parse(domain);
              const nextTarget: Target =
                block.target.kind === 'area' || block.target.kind === 'tag'
                  ? { ...block.target, domain: parsed, exclude: [] }
                  : { ...block.target, domain: parsed };
              const nextMembers = resolved.allMembers.filter((member) => member.domain === parsed);

              applyTarget(nextTarget, nextMembers);
            }}
          />
        </CanvasPanelSection>
      ) : null}
      {(block.target.kind === 'area' || block.target.kind === 'tag') &&
      resolved.domainMembers.length > 0 ? (
        <CanvasPanelSection title={t('automationPanels.exclude.title', 'Exclude')}>
          <ExcludeField
            isLabelHidden
            members={resolved.domainMembers}
            value={block.target.exclude}
            domain={resolved.domain}
            onChange={(exclude) => {
              if (block.target.kind !== 'area' && block.target.kind !== 'tag') {
                return;
              }

              const nextTarget: Target = {
                ...block.target,
                exclude: exclude.map(partialEntityId),
              };
              const excludedSet = new Set(exclude);
              const nextMembers = resolved.domainMembers.filter(
                (member) => !excludedSet.has(String(member.entityId)),
              );

              applyTarget(nextTarget, nextMembers);
            }}
          />
        </CanvasPanelSection>
      ) : null}
      <CanvasPanelSection
        title={t('automationCards.whatToSet', 'What to set')}
        {...(entity === undefined
          ? {
              note: isEmptyTarget
                ? t(
                    'automationCards.chooseEntityFirst',
                    'Choose the entity first: what it can be set to shows here.',
                  )
                : t(
                    'automationCards.entityGone',
                    'The house no longer has this entity: choose another to set more.',
                  ),
            }
          : {
              aside: t('automationCards.used', '{{used}} of {{available}}', {
                used: block.commands.length,
                available: available.length,
              }),
            })}
      >
        {block.commands.length === 0 ? null : (
          <div className="flex flex-col gap-2">
            {block.commands.map((step, index) => {
              const key = cardOf(step);
              const id = `${step.capability}:${key ?? String(index)}`;
              const label = key === undefined ? step.capability : cardLabel(key, entity);
              const hue = typeof step.params['hue'] === 'number' ? step.params['hue'] : 0;
              const saturation =
                typeof step.params['saturation'] === 'number' ? step.params['saturation'] : 100;

              return (
                <Card key={id} radius="inner" className={fresh === id ? 'animate-rise' : undefined}>
                  <ControlBlock
                    title={label}
                    {...(key === undefined ? {} : { icon: cardDef(key).icon })}
                    className="gap-3 px-3 pt-1.5 pb-3"
                    value={
                      key === 'color' ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full ring-1 ring-white/18"
                            /* eslint-disable-next-line react/forbid-dom-props -- the colour
                               chosen, which is no token. */
                            style={{ backgroundColor: hsColor(hue, saturation) }}
                          />
                          {colourName({ hue, saturation })}
                        </span>
                      ) : key === undefined ? undefined : (
                        cardValue(key, step.params, context)
                      )
                    }
                    action={
                      <IconButton
                        label={t('automationCards.remove', 'Remove {{label}}', { label })}
                        size="small"
                        onClick={() => {
                          onChange({
                            ...block,
                            commands: block.commands.filter((unused, at) => at !== index),
                          });
                        }}
                      >
                        <AppIcon id="x" size={13} />
                      </IconButton>
                    }
                  >
                    {key !== undefined && isWorkedOut(step.params) ? (
                      <FormulaParams
                        label={label}
                        params={step.params}
                        scope={formulas ?? NO_FORMULAS}
                        onChange={(params, field) => {
                          setStep(index, { ...step, params }, field);
                        }}
                      />
                    ) : key === undefined ? null : (
                      <CardBody
                        cardKey={key}
                        capability={step.capability}
                        params={step.params}
                        context={context}
                        onChange={(params, field) => {
                          setStep(index, { ...step, params }, field);
                        }}
                      />
                    )}
                    {key === undefined ||
                    numbersOf(step.params).length === 0 ||
                    (formulas === null && !isWorkedOut(step.params)) ? null : (
                      <Segmented
                        label={t('library.actionFields.valueOrFormula', 'Value or formula')}
                        size="compact"
                        className="self-start"
                        options={[
                          { value: 'value', label: t('library.actionFields.value', 'Value') },
                          { value: 'formula', label: t('library.actionFields.formula', 'Formula') },
                        ]}
                        value={isWorkedOut(step.params) ? 'formula' : 'value'}
                        onChange={(mode) => {
                          setStep(
                            index,
                            mode === 'value'
                              ? cardNew(key, context)
                              : {
                                  ...step,
                                  params: withFormulas(step.params, formulas?.names ?? []),
                                },
                          );
                        }}
                      />
                    )}
                  </ControlBlock>
                </Card>
              );
            })}
          </div>
        )}
        {left.length === 0 || block.commands.length >= MAX_COMMANDS_PER_BLOCK ? null : (
          <Menu
            width="wide"
            align="start"
            items={left.map((key) => ({
              label: cardLabel(key, entity),
              description: cardLine(key),
              icon: cardDef(key).icon,
              /** Adds the card at the end, at its defaults. */
              onSelect: () => {
                const step = cardNew(key, context);

                setFresh(`${step.capability}:${key}`);
                onChange({ ...block, commands: [...block.commands, step] });
              },
            }))}
            trigger={(menu) => (
              <BlockAdd isWide size="small" onClick={menu.toggle}>
                {t('automationCards.add', 'Add something to set')}
              </BlockAdd>
            )}
          />
        )}
      </CanvasPanelSection>
      {showOnFailure ? (
        <CanvasPanelSection title={t('onFailure.title', 'On partial failure')}>
          <OnFailureField
            isLabelHidden
            value={block.onFailure}
            onChange={(onFailure) => {
              onChange({ ...block, onFailure });
            }}
          />
        </CanvasPanelSection>
      ) : null}
    </>
  );
}
