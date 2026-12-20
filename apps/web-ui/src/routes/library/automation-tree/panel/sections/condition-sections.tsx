/**
 * The sections of a condition's panel (Appendix A.2, Appendix C §10.2), each ending with Logic: the
 * switch that turns the condition round (NOT).
 */
import { useTranslation } from 'react-i18next';

import {
  isGroupTarget,
  STATE_TOKEN_UNAVAILABLE,
  targetDomainSchema,
  withChoice,
  type ComparisonOperator,
  type ConditionNode,
  type EntityView,
  type SunPhase,
  type TagColor,
  type Target,
} from '@nebulahome/contracts';
import {
  CanvasPanelSection,
  FieldShell,
  PanelRow,
  Segmented,
  Switch,
  TextField,
  TimeField,
  WeekdayPicker,
} from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { isBlankTarget, partialEntityId, withoutKey } from '@/library/automation-draft';
import { AliasFormulaField } from '@/routes/library/alias-formula-field';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { readingOf } from '@/routes/library/automation/entity-match-fields';
import { stateChoices, stateLabel } from '@/routes/library/automation/state-choices';
import type { BlockSectionsProps } from '@/routes/library/automation-tree/panel/block-sections';
import { NestedConditions } from '@/routes/library/automation-tree/panel/fields/nested-blocks';
import { ManyOf, OneOf } from '@/routes/library/automation-tree/panel/fields/one-of';
import {
  NameRows,
  NumberText,
  TwoColumns,
} from '@/routes/library/automation-tree/panel/fields/panel-fields';
import {
  PERIOD_PHASES,
  SUN_PHASE_WORDS,
} from '@/routes/library/automation-tree/panel/fields/sun-words';
import {
  ElevationStepper,
  operatorChoices,
} from '@/routes/library/automation-tree/panel/sections/trigger-sections';
import { EntityField } from '@/routes/library/entity-field';
import {
  domainCounts,
  DomainField,
  pickDefaultDomain,
} from '@/routes/library/targets/domain-field';
import { ExcludeField } from '@/routes/library/targets/exclude-field';
import { groupEntityOf, resolveTargetView } from '@/routes/library/targets/group-entity';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';
import { WhichOnesField } from '@/routes/library/targets/which-ones-field';

/** The most readings an expression names. */
const MAX_READINGS = 16;

/** The most conditions a group holds. */
const MAX_CONDITIONS = 20;

/** The colours an expression's readings are painted in, in order. */
const READING_COLOURS: readonly TagColor[] = [
  'cyan',
  'violet',
  'teal',
  'blue',
  'pink',
  'lime',
  'indigo',
  'green',
];

/** The value a choice uses for "any". */
const ANY = '';

/**
 * Minutes past midnight of an `HH:MM` time.
 *
 * @param time - The time.
 * @returns The minutes.
 */
function minutesOf(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return hours * 60 + minutes;
}

/**
 * The Logic section: the condition turned round.
 *
 * @param props - The condition and where it goes.
 * @param props.condition - The condition.
 * @param props.onChange - Called with it turned round or back.
 * @returns The section.
 */
function LogicSection(props: {
  readonly condition: ConditionNode;
  readonly onChange: (condition: ConditionNode) => void;
}) {
  const { condition, onChange } = props;
  const { t } = useTranslation();
  const isNot = condition.isNot === true;

  return (
    <CanvasPanelSection title={t('automationPanels.logic.title', 'Logic')}>
      <PanelRow
        title={t('automationPanels.logic.turn', 'Invert (NOT)')}
        note={
          isNot
            ? t('automationPanels.logic.not', 'Matches when false (NOT)')
            : t('automationPanels.logic.plain', 'Matches when true')
        }
        control={
          <Switch
            label={t('automationPanels.logic.turn', 'Invert (NOT)')}
            isOn={isNot}
            onChange={(next) => {
              onChange(next ? { ...condition, isNot: true } : { ...condition, isNot: false });
            }}
          />
        }
      />
    </CanvasPanelSection>
  );
}

/**
 * Renders a condition's sections.
 *
 * @param props - The condition and where it goes.
 * @returns The sections.
 */
export function ConditionSections(props: BlockSectionsProps<ConditionNode>) {
  const { block: condition, onChange } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const logic = <LogicSection condition={condition} onChange={onChange} />;

  switch (condition.type) {
    case 'entity': {
      const { match } = condition;
      const accept =
        match.kind === 'numeric'
          ? (candidate: EntityView) => readingOf(candidate) !== null
          : (candidate: EntityView) => stateChoices(candidate) !== null;
      const isGroup = isGroupTarget(condition.target);
      const isEmptyTarget = isBlankTarget(condition.target);
      const resolved = resolveTargetView(condition.target, house.membersOf, accept);
      const entity = resolved.entity;

      /**
       * Reconciles matched states after target, domain, or exclude changes.
       *
       * @param nextTarget - Updated target.
       * @param nextMembers - Active members after domain and exclude.
       */
      const applyTarget = (nextTarget: Target, nextMembers: readonly EntityView[]): void => {
        if (match.kind === 'numeric') {
          onChange({ ...condition, target: nextTarget });

          return;
        }

        const nextDomain =
          nextTarget.kind === 'entity' ? (nextMembers[0]?.domain ?? '') : (nextTarget.domain ?? '');
        const nextEntity = groupEntityOf(nextMembers, nextDomain);
        const tokens = new Set([
          STATE_TOKEN_UNAVAILABLE,
          ...(stateChoices(nextEntity) ?? []).map((each) => each.value),
        ]);

        onChange({
          ...condition,
          target: nextTarget,
          match: {
            kind: 'state',
            states: match.states.filter((state) => tokens.has(state)),
          },
        });
      };

      const targetSections = (
        <>
          <CanvasPanelSection title={t('automationPanels.target.title', 'Target')}>
            <TargetField
              label={t('automationPanels.target.title', 'Target')}
              isLabelHidden
              pick={PICK.anything}
              accept={accept}
              value={isEmptyTarget ? null : condition.target}
              onChange={(choice, picked) => {
                if (choice === null) {
                  return;
                }

                const domain = choice.kind === 'entity' ? undefined : pickDefaultDomain(picked);
                const nextTarget = withChoice(condition.target, choice, domain);
                const nextMembers =
                  domain === undefined
                    ? picked
                    : picked.filter((member) => member.domain === domain);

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
                  if (condition.target.kind === 'entity') {
                    return;
                  }

                  const parsed = targetDomainSchema.parse(domain);
                  const nextTarget: Target =
                    condition.target.kind === 'area' || condition.target.kind === 'tag'
                      ? { ...condition.target, domain: parsed, exclude: [] }
                      : { ...condition.target, domain: parsed };
                  const nextMembers = resolved.allMembers.filter(
                    (member) => member.domain === parsed,
                  );

                  applyTarget(nextTarget, nextMembers);
                }}
              />
            </CanvasPanelSection>
          ) : null}
          {(condition.target.kind === 'area' || condition.target.kind === 'tag') &&
          resolved.domainMembers.length > 0 ? (
            <CanvasPanelSection title={t('automationPanels.exclude.title', 'Exclude')}>
              <ExcludeField
                isLabelHidden
                members={resolved.domainMembers}
                value={condition.target.exclude}
                domain={resolved.domain}
                onChange={(exclude) => {
                  if (condition.target.kind !== 'area' && condition.target.kind !== 'tag') {
                    return;
                  }

                  const nextTarget: Target = {
                    ...condition.target,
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
          {isGroup ? (
            <CanvasPanelSection title={t('automationPanels.whichOnes.title', 'Which ones')}>
              <WhichOnesField
                isLabelHidden
                value={condition.members}
                onChange={(members) => {
                  onChange({ ...condition, members });
                }}
              />
            </CanvasPanelSection>
          ) : null}
        </>
      );

      if (match.kind === 'numeric') {
        return (
          <>
            {targetSections}
            <CanvasPanelSection title={t('automationPanels.line.title', 'Threshold')}>
              <TwoColumns>
                <OneOf
                  label={t('automationPanels.line.is', 'Is')}
                  isMenu
                  options={operatorChoices()}
                  value={match.operator}
                  onChange={(operator) => {
                    onChange({
                      ...condition,
                      match: { ...match, operator: operator as ComparisonOperator },
                    });
                  }}
                />
                <NumberText
                  label={t('automationPanels.line.value', 'Value')}
                  value={match.value}
                  unit={readingOf(entity)?.unit}
                  onChange={(value) => {
                    onChange({ ...condition, match: { ...match, value } });
                  }}
                />
              </TwoColumns>
            </CanvasPanelSection>
            {logic}
          </>
        );
      }

      const options = [
        ...(stateChoices(entity) ?? []).filter((each) => each.value !== STATE_TOKEN_UNAVAILABLE),
        { value: STATE_TOKEN_UNAVAILABLE, label: stateLabel(STATE_TOKEN_UNAVAILABLE, entity) },
      ];

      return (
        <>
          {targetSections}
          <CanvasPanelSection
            title={t('automationPanels.state.isOneOf', 'Is one of')}
            {...(match.states.length === 0
              ? { note: t('automationPanels.state.pickOne', 'Pick at least one.') }
              : {})}
          >
            <ManyOf
              label={t('automationPanels.state.isOneOf', 'Is one of')}
              options={options}
              value={match.states}
              summary={(chosen) =>
                chosen.length === 0
                  ? t('automationPanels.state.pickState', 'Pick a state')
                  : chosen.length <= 2
                    ? chosen.map((each) => each.label).join(', ')
                    : t('automationPanels.state.chosen', '{{n}} chosen', { n: chosen.length })
              }
              onChange={(states) => {
                onChange({ ...condition, match: { kind: 'state', states } });
              }}
            />
          </CanvasPanelSection>
          {logic}
        </>
      );
    }
    case 'time': {
      const isWindow = condition.from !== undefined || condition.to !== undefined;
      const from = condition.from ?? '00:00';
      const to = condition.to ?? '24:00';

      return (
        <>
          <CanvasPanelSection
            title={t('automationPanels.time.ofDay', 'Time of day')}
            {...(isWindow && minutesOf(from) > minutesOf(to)
              ? {
                  note: t(
                    'automationPanels.time.crossesMidnight',
                    'Crosses midnight: {{from}} to {{to}} spans one night, matched by the start day.',
                    { from, to },
                  ),
                }
              : {})}
          >
            <PanelRow
              title={t('automationPanels.time.between', 'Between two times')}
              note={
                isWindow
                  ? t('automationPanels.time.fromTo', '{{from}} to {{to}}', {
                      from: condition.from ?? t('automationPanels.time.midnightStart', 'Midnight'),
                      to: condition.to ?? t('automationPanels.time.midnightEnd', 'midnight'),
                    })
                  : t('automationPanels.time.anyTime', 'Any time of day')
              }
              control={
                <Switch
                  label={t('automationPanels.time.between', 'Between two times')}
                  isOn={isWindow}
                  onChange={(isOn) => {
                    if (isOn) {
                      onChange({ ...condition, from: '08:00', to: '20:00' });
                    } else {
                      const rest = withoutKey(withoutKey(condition, 'from'), 'to');

                      onChange(
                        (rest.days ?? []).length === 0
                          ? {
                              ...rest,
                              days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
                            }
                          : rest,
                      );
                    }
                  }}
                />
              }
            />
            {isWindow ? (
              <TwoColumns>
                <TimeField
                  label={t('automationPanels.time.from', 'From')}
                  value={condition.from ?? '00:00'}
                  onChange={(time) => {
                    onChange({ ...condition, from: time });
                  }}
                />
                <TimeField
                  label={t('automationPanels.time.to', 'To')}
                  value={condition.to ?? '00:00'}
                  onChange={(time) => {
                    onChange({ ...condition, to: time });
                  }}
                />
              </TwoColumns>
            ) : null}
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.time.days', 'Days')}>
            <WeekdayPicker
              label={t('automationPanels.time.days', 'Days')}
              hasPresets
              value={condition.days ?? []}
              onChange={(days) => {
                if (!isWindow && days.length === 0) {
                  return;
                }

                const rest = withoutKey(condition, 'days');

                onChange(days.length === 0 ? rest : { ...rest, days });
              }}
            />
          </CanvasPanelSection>
          {logic}
        </>
      );
    }
    case 'sun': {
      const isElevation = condition.phase === 'above' || condition.phase === 'below';

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.sun.title', 'Sun')}>
            <OneOf
              label={t('automationPanels.line.is', 'Is')}
              options={(
                Object.entries(SUN_PHASE_WORDS) as [SunPhase, (typeof SUN_PHASE_WORDS)[SunPhase]][]
              ).map(([value, phase]) => ({
                value,
                label: text(phase.label),
                icon: phase.icon,
                note: text(phase.note),
              }))}
              value={condition.phase}
              onChange={(value) => {
                const phase = value as SunPhase;
                const base = withoutKey(withoutKey(condition, 'elevation'), 'period');

                onChange({
                  ...base,
                  phase,
                  ...(phase === 'above' || phase === 'below'
                    ? { elevation: condition.elevation ?? 10 }
                    : {}),
                  ...(PERIOD_PHASES.has(phase) && condition.period !== undefined
                    ? { period: condition.period }
                    : {}),
                });
              }}
            />
            {isElevation ? (
              <ElevationStepper
                value={condition.elevation ?? 10}
                onChange={(elevation) => {
                  onChange({ ...condition, elevation });
                }}
              />
            ) : null}
            {PERIOD_PHASES.has(condition.phase) ? (
              <OneOf
                label={t('automationPanels.sun.whenPeriod', 'When')}
                options={[
                  { value: ANY, label: t('automationPanels.sun.anyTime', 'Any time') },
                  { value: 'morning', label: t('automationPanels.sun.morning', 'Morning') },
                  { value: 'evening', label: t('automationPanels.sun.evening', 'Evening') },
                ]}
                value={condition.period ?? ANY}
                onChange={(period) => {
                  const rest = withoutKey(condition, 'period');

                  onChange(
                    period === ANY ? rest : { ...rest, period: period as 'morning' | 'evening' },
                  );
                }}
              />
            ) : null}
          </CanvasPanelSection>
          {logic}
        </>
      );
    }
    case 'expression': {
      const variables = condition.variables ?? {};
      const names = Object.keys(variables);

      return (
        <>
          <CanvasPanelSection
            title={t('automationPanels.formula.title', 'Formula')}
            note={t(
              'automationPanels.formula.hint',
              'Supports avg, min, max, sum, abs, round, and clamp.',
            )}
          >
            <AliasFormulaField
              label={t('automationPanels.formula.title', 'Formula')}
              isLabelHidden
              value={condition.expression}
              sources={names.map((variableName, index) => ({
                variableName,
                color: READING_COLOURS[index % READING_COLOURS.length] ?? 'cyan',
              }))}
              onChange={(expression) => {
                props.onChange({ ...condition, expression }, { coalesce: 'expression' });
              }}
            />
          </CanvasPanelSection>
          <CanvasPanelSection
            title={t('automationPanels.formula.readings', 'Inputs')}
            aside={t('automationPanels.formula.readingsCount', '{{n}} of {{max}}', {
              n: names.length,
              max: MAX_READINGS,
            })}
          >
            <NameRows
              headings={[
                t('automationPanels.formula.name', 'Name'),
                t('automationPanels.formula.entity', 'Entity'),
              ]}
              names={names}
              nameOf={(name) => (
                <TextField
                  label={t('automationPanels.formula.name', 'Name')}
                  isLabelHidden
                  size="compact"
                  className="font-mono"
                  defaultValue={name}
                  onBlur={(event) => {
                    const renamed = event.target.value
                      .trim()
                      .toLowerCase()
                      .replaceAll(/[^a-z0-9_]/gu, '_');

                    if (
                      /^[a-z][a-z0-9_]*$/u.test(renamed) &&
                      renamed !== name &&
                      !(renamed in variables)
                    ) {
                      onChange({
                        ...condition,
                        // The formula is renamed with it, so it still reads the same reading.
                        expression: condition.expression.replaceAll(
                          new RegExp(`\\b${name}\\b`, 'gu'),
                          renamed,
                        ),
                        variables: Object.fromEntries(
                          Object.entries(variables).map(([key, value]) => [
                            key === name ? renamed : key,
                            value,
                          ]),
                        ),
                      });
                    }
                  }}
                />
              )}
              valueOf={(name) => (
                <EntityField
                  label={t('automationPanels.formula.entity', 'Entity')}
                  isLabelHidden
                  size="compact"
                  accept={(candidate) => readingOf(candidate) !== null}
                  value={variables[name] ?? ''}
                  onChange={(entityId) => {
                    onChange({
                      ...condition,
                      variables: { ...variables, [name]: partialEntityId(entityId) },
                    });
                  }}
                />
              )}
              onRemove={(name) => {
                const rest = Object.fromEntries(
                  Object.entries(variables).filter(([key]) => key !== name),
                );

                onChange(
                  Object.keys(rest).length === 0
                    ? withoutKey(condition, 'variables')
                    : { ...condition, variables: rest },
                );
              }}
              addLabel={t('automationPanels.formula.add', 'Add input')}
              isFull={names.length >= MAX_READINGS}
              onAdd={() => {
                let name = 'reading';

                for (let suffix = 2; name in variables; suffix += 1) {
                  name = `reading${String(suffix)}`;
                }

                onChange({
                  ...condition,
                  variables: { ...variables, [name]: partialEntityId('') },
                });
              }}
            />
          </CanvasPanelSection>
          {logic}
        </>
      );
    }
    case 'and':
    case 'or': {
      return (
        <>
          <CanvasPanelSection title={t('automationPanels.group.holdsWhen', 'Matches when')}>
            <FieldShell label={t('automationPanels.group.holdsWhen', 'Matches when')} isLabelHidden>
              {() => (
                <Segmented
                  label={t('automationPanels.group.holdsWhen', 'Matches when')}
                  isFilled
                  size="compact"
                  tone="lane"
                  options={[
                    {
                      value: 'and',
                      label: t('automationPanels.group.all', 'All conditions match'),
                    },
                    {
                      value: 'or',
                      label: t('automationPanels.group.any', 'Any condition matches'),
                    },
                  ]}
                  value={condition.type}
                  onChange={(type) => {
                    onChange({ ...condition, type });
                  }}
                />
              )}
            </FieldShell>
          </CanvasPanelSection>
          <CanvasPanelSection
            title={t('automationPanels.group.conditions', 'Conditions')}
            aside={t('automationPanels.formula.readingsCount', '{{n}} of {{max}}', {
              n: condition.conditions.length,
              max: MAX_CONDITIONS,
            })}
          >
            <NestedConditions
              conditions={condition.conditions}
              addLabel={t('automationPanels.group.add', 'Add to group')}
              canGroup={false}
              sectionsOf={(member, change) => (
                <ConditionSections block={member} onChange={change} />
              )}
              onChange={(conditions) => {
                onChange({ ...condition, conditions: [...conditions] });
              }}
            />
          </CanvasPanelSection>
          {logic}
        </>
      );
    }
  }
}
