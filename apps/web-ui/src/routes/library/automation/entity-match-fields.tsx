/**
 * The Entity block's fields, for a trigger and for a condition alike: the entity first, then
 * what fits it.
 *
 * Two kinds each, as the boards draw them: Entity state matches the entity's states, in its own
 * words; Numeric threshold (Numeric, for a condition) compares its number - a temperature, a
 * light's level, a blind's position. Both are the format's `entity` block, the change or match
 * saying which.
 */
import { useTranslation } from 'react-i18next';

import {
  COMPARISON_OPERATORS,
  isGroupTarget,
  targetDomainSchema,
  withChoice,
  type AutomationTrigger,
  type ComparisonOperator,
  type ConditionNode,
  type EntityView,
  type Target,
} from '@nebulahome/contracts';
import { ChoiceChips, SelectField, TextField } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { WEEK_MS } from '@/lib/duration';
import { isBlankTarget } from '@/library/automation-draft';
import {
  CELSIUS,
  formatReading,
  formatThreshold,
  type ReadingEntity,
} from '@/library/reading-format';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { stateChoices } from '@/routes/library/automation/state-choices';
import { DurationField } from '@/routes/library/duration-field';
import { DomainField, pickDefaultDomain } from '@/routes/library/targets/domain-field';
import { resolveTargetView } from '@/routes/library/targets/group-entity';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';
import { WhichOnesField } from '@/routes/library/targets/which-ones-field';

/**
 * The comparisons, as a dropdown reads them.
 *
 * @returns The choices, in the reader's language.
 */
export function operatorOptions() {
  return COMPARISON_OPERATORS.map((value) => ({
    value,
    label: {
      lt: translate('automation.entityMatchFields.below', 'below <'),
      lte: translate('automation.entityMatchFields.atMost', 'at most ≤'),
      gt: translate('automation.entityMatchFields.above', 'above >'),
      gte: translate('automation.entityMatchFields.atLeast', 'at least ≥'),
      eq: translate('automation.entityMatchFields.equal', 'equal ='),
      neq: translate('automation.entityMatchFields.notEqual', 'not equal ≠'),
    }[value],
  }));
}

/** An entity's number: what it is called, and its unit. */
export type EntityReading = {
  readonly label: string;
  readonly unit: string | null;

  /** What the number is written from, where it is a reading and not a share or a setting. */
  readonly readAs?: ReadingEntity;
};

/**
 * The number an entity can be compared by, in the order the engine reads one
 * (`numericReadingOf` in the contracts).
 *
 * @param entity - The entity.
 * @returns What its number is called and its unit, or null when it has none.
 */
export function readingOf(entity: EntityView | undefined): EntityReading | null {
  /**
   * Whether the entity declares a capability.
   *
   * @param capability - The capability.
   * @returns True when it does.
   */
  const has = (capability: string): boolean =>
    entity?.capabilities.some((entry) => entry.capability === capability) ?? false;

  if (entity === undefined) {
    return null;
  }

  if (has('sensor_numeric') || has('number')) {
    return {
      label: translate('automation.entityMatchFields.value', 'Value'),
      unit: entity.unitOfMeasurement ?? null,
      ...(has('sensor_numeric') ? { readAs: entity } : {}),
    };
  }

  if (has('level')) {
    return { label: translate('automation.entityMatchFields.level', 'Level'), unit: '%' };
  }

  if (has('cover')) {
    return { label: translate('automation.entityMatchFields.position', 'Position'), unit: '%' };
  }

  if (has('thermostat')) {
    return {
      label: translate('automation.entityMatchFields.temperature', 'Temperature'),
      // Compared, and typed, in the degrees it is kept in, whatever the house reads in.
      unit: '°C',
      readAs: CELSIUS,
    };
  }

  return has('media_player')
    ? { label: translate('automation.entityMatchFields.volume', 'Volume'), unit: '%' }
    : null;
}

/**
 * Writes a number of an entity as the house reads it.
 *
 * @param value - The number, as the entity stores it.
 * @param entity - The entity.
 * @param unit - The unit to write a reading in, to keep several alike; its own by default.
 * @param write - How a reading is written.
 * @returns "1.3 kW", "21.5 °C", "60 %".
 */
function numberText(
  value: number,
  entity: EntityView | undefined,
  unit: string | null | undefined,
  write: typeof formatReading,
): string {
  const reading = readingOf(entity);

  return reading?.readAs === undefined
    ? `${String(Math.round(value * 1000) / 1000)} ${reading?.unit ?? ''}`.trim()
    : write(value, reading.readAs, unit).text;
}

/**
 * What an entity reads, as the house reads it.
 *
 * @param value - The number, as the entity stores it.
 * @param entity - The entity.
 * @param unit - The unit to write it in, to keep several alike; its own by default.
 * @returns "1.3 kW", "21.5 °C", "60 %".
 */
export function readingText(
  value: number,
  entity: EntityView | undefined,
  unit?: string | null,
): string {
  return numberText(value, entity, unit, formatReading);
}

/**
 * What an entity is compared with, as the house reads it and to the digit it was typed with.
 *
 * @param value - The number, as the entity stores it.
 * @param entity - The entity.
 * @param unit - The unit to write it in, to keep several alike; its own by default.
 * @returns "1.25 kW", "22 °C", "60 %".
 */
export function thresholdText(
  value: number,
  entity: EntityView | undefined,
  unit?: string | null,
): string {
  return numberText(value, entity, unit, formatThreshold);
}

/**
 * The comparison of a number: the operator and the value, with the unit under it.
 *
 * @param props - The comparison, the reading and the change handler.
 * @param props.operator - How it compares.
 * @param props.value - With what.
 * @param props.reading - The entity's number, for its unit.
 * @param props.onChange - Called with the comparison as it now stands.
 * @returns The two fields.
 */
export function Comparison(props: {
  readonly operator: ComparisonOperator;
  readonly value: number;
  readonly reading: EntityReading | null;
  readonly onChange: (operator: ComparisonOperator, value: number) => void;
}) {
  const { t } = useTranslation();

  const { operator, value, reading, onChange } = props;

  return (
    <>
      <SelectField
        label={t('automation.entityMatchFields.is', 'Is')}
        size="compact"
        options={operatorOptions()}
        value={operator}
        onChange={(next) => {
          onChange(next as ComparisonOperator, value);
        }}
      />
      <TextField
        label={
          reading?.unit === null || reading === null
            ? t('automation.entityMatchFields.value', 'Value')
            : t('automation.entityMatchFields.valueUnit', 'Value ({{unit}})', {
                unit: reading.unit,
              })
        }
        size="compact"
        type="number"
        className="font-mono"
        value={String(value)}
        onChange={(event) => {
          const number = Number(event.target.value);

          onChange(operator, Number.isFinite(number) ? number : 0);
        }}
      />
    </>
  );
}

/**
 * A state field: the entity's states as a dropdown, with Any; typed when its state is open-ended.
 *
 * @param props - The field's label, value and entity.
 * @param props.label - What it is.
 * @param props.entityId - The entity whose states are offered.
 * @param props.entity - Resolved entity or group entity, when already known.
 * @param props.value - The state chosen; empty for any.
 * @param props.onChange - Called with the state; empty for any.
 * @param props.anyLabel - What "any" is called; absent when the field must name a state.
 * @returns The field.
 */
export function StateField(props: {
  readonly label: string;
  readonly entityId?: string;
  readonly entity?: EntityView | undefined;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly anyLabel?: string;
}) {
  const { t } = useTranslation();

  const { label, entityId = '', entity, value, onChange, anyLabel } = props;
  const house = useEditorHouse();
  const choices = stateChoices(entity ?? house.entityOf(entityId));

  if (choices === null) {
    return (
      <TextField
        label={label}
        size="compact"
        placeholder={anyLabel ?? t('automation.entityMatchFields.on', 'on')}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    );
  }

  const known = choices.some((choice) => choice.value === value);

  return (
    <SelectField
      label={label}
      size="compact"
      options={[
        ...(anyLabel === undefined ? [] : [{ value: '', label: anyLabel }]),
        ...(anyLabel === undefined && value === ''
          ? [{ value: '', label: t('automation.entityMatchFields.choose', 'Choose…') }]
          : []),
        ...choices,
        // A state the entity no longer offers is still shown, so it is not lost by looking.
        ...(known || value === '' ? [] : [{ value, label: value }]),
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

/** What the trigger's fields need. */
export type EntityTriggerFieldsProps = {
  readonly trigger: Extract<AutomationTrigger, { type: 'entity' }>;
  readonly onChange: (trigger: AutomationTrigger) => void;
};

/**
 * The fields of an Entity state or a Numeric threshold trigger (N-Blocks-Triggers): the entity
 * beside From and To, or beside the comparison it crosses; then how long it must hold. Which of
 * the two it is was picked when it was added, and changing the entity keeps it.
 *
 * @param props - See {@link EntityTriggerFieldsProps}.
 * @returns The fields.
 */
export function EntityTriggerFields(props: EntityTriggerFieldsProps) {
  const { t } = useTranslation();

  const { trigger, onChange } = props;
  const house = useEditorHouse();
  const { change } = trigger;
  const isGroup = isGroupTarget(trigger.target);
  const isEmptyTarget = isBlankTarget(trigger.target);
  const resolved = resolveTargetView(trigger.target, house.membersOf);
  const entity = resolved.entity;
  const reading = readingOf(entity);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <TargetField
          label={t('automation.entityMatchFields.entity', 'Entity')}
          pick={PICK.entities}
          size="compact"
          value={isEmptyTarget ? null : trigger.target}
          onChange={(choice, picked) => {
            if (choice === null) {
              return;
            }

            const domain = choice.kind === 'entity' ? undefined : pickDefaultDomain(picked);
            const nextTarget = withChoice(trigger.target, choice, domain);

            onChange({
              ...trigger,
              target: nextTarget,
              change: change.kind === 'state' ? { kind: 'state' } : change,
            });
          }}
        />
        <div className="grid grid-cols-2 gap-3">
          {change.kind === 'state' ? (
            <>
              <StateField
                label={t('automation.entityMatchFields.from', 'From')}
                anyLabel={t('common.any', 'Any')}
                entity={entity}
                value={change.from ?? ''}
                onChange={(from) => {
                  onChange({ ...trigger, change: { ...change, from: from === '' ? null : from } });
                }}
              />
              <StateField
                label={t('automation.entityMatchFields.to', 'To')}
                anyLabel={t('common.any', 'Any')}
                entity={entity}
                value={change.to ?? ''}
                onChange={(to) => {
                  onChange({ ...trigger, change: { ...change, to: to === '' ? null : to } });
                }}
              />
            </>
          ) : (
            <Comparison
              operator={change.operator}
              value={change.value}
              reading={reading}
              onChange={(operator, value) => {
                onChange({ ...trigger, change: { kind: 'numeric', operator, value } });
              }}
            />
          )}
        </div>
      </div>
      {isGroup ? (
        <DomainField
          members={resolved.allMembers}
          value={resolved.domain}
          onChange={(domain) => {
            if (trigger.target.kind === 'entity') {
              return;
            }

            const parsed = targetDomainSchema.parse(domain);
            const nextTarget: Target =
              trigger.target.kind === 'area' || trigger.target.kind === 'tag'
                ? { ...trigger.target, domain: parsed, exclude: [] }
                : { ...trigger.target, domain: parsed };

            onChange({
              ...trigger,
              target: nextTarget,
              change: change.kind === 'state' ? { kind: 'state' } : change,
            });
          }}
        />
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <DurationField
          label={t('automation.entityMatchFields.forAtLeast', 'For at least')}
          isOptional
          maxMs={WEEK_MS}
          value={trigger.forMs ?? null}
          onChange={(forMs) => {
            onChange({ ...trigger, forMs: forMs === 0 ? null : forMs });
          }}
        />
      </div>
    </>
  );
}

/** What the condition's fields need. */
export type EntityConditionFieldsProps = {
  readonly condition: Extract<ConditionNode, { type: 'entity' }>;
  readonly onChange: (condition: ConditionNode) => void;
};

/**
 * The fields of an Entity state or a Numeric condition (N-Blocks-Conditions): the entity beside
 * the state it must be in, or beside the comparison its number must pass. A condition brought in
 * with several states shows them all, any of which will do.
 *
 * @param props - See {@link EntityConditionFieldsProps}.
 * @returns The fields.
 */
export function EntityConditionFields(props: EntityConditionFieldsProps) {
  const { t } = useTranslation();

  const { condition, onChange } = props;
  const house = useEditorHouse();
  const isGroup = isGroupTarget(condition.target);
  const isEmptyTarget = isBlankTarget(condition.target);
  const resolved = resolveTargetView(condition.target, house.membersOf);
  const entity = resolved.entity;
  const reading = readingOf(entity);
  const choices = stateChoices(entity);
  const { match } = condition;

  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TargetField
          label={t('automation.entityMatchFields.entity', 'Entity')}
          pick={PICK.entities}
          size="compact"
          value={isEmptyTarget ? null : condition.target}
          onChange={(choice, picked) => {
            if (choice === null) {
              return;
            }

            const domain = choice.kind === 'entity' ? undefined : pickDefaultDomain(picked);
            const nextTarget = withChoice(condition.target, choice, domain);

            onChange({
              ...condition,
              target: nextTarget,
              match: match.kind === 'state' ? { kind: 'state', states: [] } : match,
            });
          }}
        />
        {match.kind === 'numeric' ? (
          <div className="grid grid-cols-2 gap-3">
            <Comparison
              operator={match.operator}
              value={match.value}
              reading={reading}
              onChange={(operator, value) => {
                onChange({ ...condition, match: { kind: 'numeric', operator, value } });
              }}
            />
          </div>
        ) : match.states.length > 1 && choices !== null ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-foreground-muted">
              {t('automation.entityMatchFields.state', 'State')}
            </span>
            <ChoiceChips
              label={t('automation.entityMatchFields.state', 'State')}
              options={[
                ...choices,
                // A state the entity no longer offers is still shown, so it is not lost by looking.
                ...match.states
                  .filter((state) => !choices.some((choice) => choice.value === state))
                  .map((state) => ({ value: state, label: state })),
              ]}
              value={match.states}
              onChange={(states) => {
                onChange({ ...condition, match: { kind: 'state', states } });
              }}
            />
          </div>
        ) : (
          <StateField
            label={t('automation.entityMatchFields.state', 'State')}
            entity={entity}
            value={match.states.join(', ')}
            onChange={(state) => {
              onChange({
                ...condition,
                match: {
                  kind: 'state',
                  states: state
                    .split(',')
                    .map((entry) => entry.trim())
                    .filter((entry) => entry !== ''),
                },
              });
            }}
          />
        )}
      </div>
      {isGroup ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <DomainField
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

              onChange({
                ...condition,
                target: nextTarget,
                match: match.kind === 'state' ? { kind: 'state', states: [] } : match,
              });
            }}
          />
          <WhichOnesField
            value={condition.members}
            onChange={(members) => {
              onChange({ ...condition, members });
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
