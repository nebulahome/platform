/**
 * The sections of a trigger's panel (Appendix A.1, Appendix C §10.1): what each kind of trigger
 * asks for, under titled sections, with the choice rule of `one-of.tsx`.
 *
 * Time, Sun and Quietest time are one family: the first section's At switches between them -
 * and Cron and From an entity - rebuilding the block and keeping its name and switch.
 */
import { useTranslation } from 'react-i18next';

import {
  COMPARISON_OPERATORS,
  MONTHS,
  QUIET_TIME_ENTITY_ID,
  TWICE_DAILY_SUN_EVENTS,
  WEBHOOK_METHODS,
  type AutomationTrigger,
  type ComparisonOperator,
  type Month,
  type SunEvent,
  type WebhookMethod,
} from '@nebulahome/contracts';
import {
  AppIcon,
  CanvasPanelSection,
  cn,
  IconButton,
  Note,
  Stepper,
  TAG_FILL_CLASSES,
  TextField,
  TimeField,
  toast,
  WeekdayPicker,
} from '@nebulahome/ui';

import { defineMessage, text, translate } from '@/i18n/messages';
import { humanise } from '@/lib/command-choices';
import { WEEK_MS } from '@/lib/duration';
import { newHookId, partialEntityId, withoutKey } from '@/library/automation-draft';
import { hasCapability, paramsOf } from '@/library/entity-control';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { readingOf } from '@/routes/library/automation/entity-match-fields';
import { stateChoices } from '@/routes/library/automation/state-choices';
import { webhookAddress } from '@/routes/library/automation/webhook-fields';
import type { BlockSectionsProps } from '@/routes/library/automation-tree/panel/block-sections';
import {
  ManyOf,
  OneOf,
  type ChoiceOption,
} from '@/routes/library/automation-tree/panel/fields/one-of';
import {
  NameRows,
  NumberText,
  OffsetStepper,
  TwoColumns,
} from '@/routes/library/automation-tree/panel/fields/panel-fields';
import {
  POLAR_MOMENTS,
  sunMomentOptions,
} from '@/routes/library/automation-tree/panel/fields/sun-words';
import { DurationField } from '@/routes/library/duration-field';
import { EntityField } from '@/routes/library/entity-field';

/** The value a choice of states uses for Any. */
const ANY = '';

/** The durations Hold offers. */
const HOLD_PRESETS = [null, 5_000, 30_000, 60_000, 300_000, 900_000] as const;

/** The comparisons in the words of a menu: Below, At most… */
const OPERATOR_WORDS = {
  lt: defineMessage('automationPanels.operators.lt', 'Below'),
  lte: defineMessage('automationPanels.operators.lte', 'At most'),
  gt: defineMessage('automationPanels.operators.gt', 'Above'),
  gte: defineMessage('automationPanels.operators.gte', 'At least'),
  eq: defineMessage('automationPanels.operators.eq', 'Equal to'),
  neq: defineMessage('automationPanels.operators.neq', 'Not equal to'),
} as const;

/**
 * The comparisons as a menu offers them.
 *
 * @returns The options.
 */
export function operatorChoices(): ChoiceOption[] {
  return COMPARISON_OPERATORS.map((operator) => ({
    value: operator,
    label: text(OPERATOR_WORDS[operator]),
  }));
}

/** The methods a webhook answers, each with its colour. */
const METHOD_DOTS: Readonly<Record<WebhookMethod, string>> = {
  POST: 'bg-primary',
  GET: 'bg-success',
  PUT: 'bg-warning',
  PATCH: 'bg-violet',
  DELETE: 'bg-danger',
};

/**
 * A method's coloured dot.
 *
 * @param method - The method.
 * @returns The dot.
 */
export function methodDot(method: WebhookMethod) {
  return <span aria-hidden="true" className={cn('size-2.5 rounded-full', METHOD_DOTS[method])} />;
}

/** Where a Time-family block is. */
type AtKind = 'clock' | 'sun' | 'quiet' | 'cron' | 'entity';

/**
 * Where a Time-family block is.
 *
 * @param trigger - The block.
 * @returns Its kind of At.
 */
function atOf(trigger: AutomationTrigger): AtKind {
  return trigger.type === 'time' ? trigger.at.kind : trigger.type === 'sun' ? 'sun' : 'quiet';
}

/**
 * The block's name and switch, which survive a change of kind.
 *
 * @param trigger - The block.
 * @returns Its meta fields.
 */
function metaOf(trigger: AutomationTrigger) {
  return {
    ...(trigger.name === undefined ? {} : { name: trigger.name }),
    ...(trigger.isEnabled === undefined ? {} : { isEnabled: trigger.isEnabled }),
  };
}

/**
 * The block a switch of At makes, with the mockup's defaults.
 *
 * @param trigger - The block as it was.
 * @param kind - The new At.
 * @returns The new block.
 */
function switchAt(trigger: AutomationTrigger, kind: AtKind): AutomationTrigger {
  const meta = metaOf(trigger);

  switch (kind) {
    case 'sun': {
      return { ...meta, type: 'sun', event: 'sunset' };
    }
    case 'quiet': {
      return { ...meta, type: 'quiet' };
    }
    case 'cron': {
      return { ...meta, type: 'time', at: { kind: 'cron', expression: '0 30 7 * * 1-5' } };
    }
    case 'entity': {
      return {
        ...meta,
        type: 'time',
        at: { kind: 'entity', entityId: partialEntityId(QUIET_TIME_ENTITY_ID) },
      };
    }
    case 'clock': {
      return { ...meta, type: 'time', at: { kind: 'clock', time: '08:00' } };
    }
  }
}

/**
 * The At field of the Time family.
 *
 * @param props - The block and where it goes.
 * @param props.trigger - The block.
 * @param props.onChange - Called with the block rebuilt.
 * @returns The field.
 */
function AtField(props: {
  readonly trigger: AutomationTrigger;
  readonly onChange: (trigger: AutomationTrigger) => void;
}) {
  const { trigger, onChange } = props;
  const { t } = useTranslation();
  const at = atOf(trigger);

  return (
    <OneOf
      label={t('automationPanels.time.at', 'At')}
      options={[
        {
          value: 'clock',
          label: t('automationPanels.time.clock', 'Time of day'),
          icon: 'clock',
          note: t('automationPanels.time.clockNote', 'A time, on some days'),
        },
        {
          value: 'sun',
          label: t('automationPanels.time.sun', 'Sun'),
          icon: 'sunset',
          note: t('automationPanels.time.sunNote', 'Sunrise, sunset and 14 more'),
        },
        {
          value: 'quiet',
          label: t('automationPanels.time.quiet', 'Quietest time'),
          icon: 'moon',
          note: t('automationPanels.time.quietNote', 'Learned from the house'),
        },
        {
          value: 'cron',
          label: t('automationPanels.time.cron', 'Cron'),
          icon: 'calendar-clock',
          note: t('automationPanels.time.cronNote', 'A schedule as an expression'),
        },
        {
          value: 'entity',
          label: t('automationPanels.time.entity', 'From an entity'),
          icon: 'clock-arrow-up',
          note: t('automationPanels.time.entityNote', 'The time an entity holds'),
        },
      ]}
      value={at}
      onChange={(kind) => {
        if (kind !== at) {
          onChange(switchAt(trigger, kind as AtKind));
        }
      }}
    />
  );
}

/**
 * The Hold section: how long the entity must stay like this first.
 *
 * @param props - The block and where it goes.
 * @param props.trigger - An entity trigger.
 * @param props.onChange - Called with the block changed.
 * @returns The section.
 */
function HoldSection(props: {
  readonly trigger: Extract<AutomationTrigger, { type: 'entity' }>;
  readonly onChange: (trigger: AutomationTrigger) => void;
}) {
  const { trigger, onChange } = props;
  const { t } = useTranslation();

  return (
    <CanvasPanelSection title={t('automationPanels.hold.title', 'Hold')}>
      <DurationField
        label={t('automationPanels.hold.forAtLeast', 'For at least')}
        value={trigger.forMs ?? null}
        isOptional
        maxMs={WEEK_MS}
        presets={HOLD_PRESETS}
        hint={t(
          'automationPanels.hold.hint',
          'It must stay like this before the automation wakes.',
        )}
        onChange={(forMs) => {
          onChange(forMs === null ? withoutKey(trigger, 'forMs') : { ...trigger, forMs });
        }}
      />
    </CanvasPanelSection>
  );
}

/**
 * Renders a trigger's sections.
 *
 * @param props - The trigger and where it goes.
 * @returns The sections.
 */
export function TriggerSections(props: BlockSectionsProps<AutomationTrigger>) {
  const { block: trigger, onChange } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();

  switch (trigger.type) {
    case 'entity': {
      const entity = house.entityOf(trigger.entityId);

      if (trigger.change.kind === 'numeric') {
        const { change } = trigger;
        const reading = readingOf(entity);

        return (
          <>
            <CanvasPanelSection title={t('automationPanels.entity.title', 'Entity')}>
              <EntityField
                label={t('automationPanels.entity.title', 'Entity')}
                isLabelHidden
                showsState
                accept={(candidate) => readingOf(candidate) !== null}
                value={trigger.entityId}
                onChange={(entityId) => {
                  onChange({ ...trigger, entityId: partialEntityId(entityId) });
                }}
              />
            </CanvasPanelSection>
            <CanvasPanelSection
              title={t('automationPanels.line.title', 'The line')}
              note={t(
                'automationPanels.line.triggerHint',
                'It wakes when the reading crosses into this, not while it stays there.',
              )}
            >
              <TwoColumns>
                <OneOf
                  label={t('automationPanels.line.crosses', 'Crosses')}
                  isMenu
                  options={operatorChoices()}
                  value={change.operator}
                  onChange={(operator) => {
                    onChange({
                      ...trigger,
                      change: { ...change, operator: operator as ComparisonOperator },
                    });
                  }}
                />
                <NumberText
                  label={t('automationPanels.line.value', 'Value')}
                  value={change.value}
                  unit={reading?.unit}
                  onChange={(value) => {
                    onChange({ ...trigger, change: { ...change, value } });
                  }}
                />
              </TwoColumns>
            </CanvasPanelSection>
            <HoldSection trigger={trigger} onChange={onChange} />
          </>
        );
      }

      const { change } = trigger;
      const states: ChoiceOption[] = [
        { value: ANY, label: t('automationPanels.change.any', 'Any') },
        ...(stateChoices(entity) ?? []),
      ];

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.entity.title', 'Entity')}>
            <EntityField
              label={t('automationPanels.entity.title', 'Entity')}
              isLabelHidden
              showsState
              accept={(candidate) => stateChoices(candidate) !== null}
              value={trigger.entityId}
              onChange={(entityId, chosen) => {
                const tokens = new Set((stateChoices(chosen) ?? []).map((each) => each.value));

                // A state the new entity does not have is let go: Any again.
                onChange({
                  ...trigger,
                  entityId: partialEntityId(entityId),
                  change: {
                    kind: 'state',
                    ...(change.from === null ||
                    change.from === undefined ||
                    !tokens.has(change.from)
                      ? {}
                      : { from: change.from }),
                    ...(change.to === null || change.to === undefined || !tokens.has(change.to)
                      ? {}
                      : { to: change.to }),
                  },
                });
              }}
            />
          </CanvasPanelSection>
          <CanvasPanelSection
            title={t('automationPanels.change.title', 'The change')}
            {...((change.from ?? null) === null && (change.to ?? null) === null
              ? {
                  note: t(
                    'automationPanels.change.anyHint',
                    'With Any and Any, every change wakes it, except to or from Unavailable.',
                  ),
                }
              : {})}
          >
            {(['from', 'to'] as const).map((edge) => (
              <OneOf
                key={edge}
                label={
                  edge === 'from'
                    ? t('automationPanels.change.from', 'From')
                    : t('automationPanels.change.to', 'To')
                }
                options={states}
                value={change[edge] ?? ANY}
                onChange={(token) => {
                  const rest = withoutKey(change, edge);

                  onChange({
                    ...trigger,
                    change: token === ANY ? rest : { ...rest, [edge]: token },
                  });
                }}
              />
            ))}
          </CanvasPanelSection>
          <HoldSection trigger={trigger} onChange={onChange} />
        </>
      );
    }
    case 'time': {
      const { at } = trigger;

      if (at.kind === 'cron') {
        return (
          <CanvasPanelSection title={t('automationPanels.time.when', 'When')}>
            <AtField trigger={trigger} onChange={onChange} />
            <TextField
              label={t('automationPanels.time.expression', 'Expression')}
              className="font-mono tracking-[0.04em]"
              spellCheck={false}
              value={at.expression}
              hint={t(
                'automationPanels.time.expressionHint',
                'Seconds (if six fields), minutes, hours, day, month, weekday. In the house’s time zone.',
              )}
              onChange={(event) => {
                props.onChange(
                  { ...trigger, at: { kind: 'cron', expression: event.target.value } },
                  { coalesce: 'expression' },
                );
              }}
            />
          </CanvasPanelSection>
        );
      }

      if (at.kind === 'entity') {
        return (
          <CanvasPanelSection title={t('automationPanels.time.when', 'When')}>
            <AtField trigger={trigger} onChange={onChange} />
            <EntityField
              label={t('automationPanels.time.timeFrom', 'Time from')}
              showsState
              accept={(candidate) =>
                candidate.entityId === QUIET_TIME_ENTITY_ID ||
                hasCapability(candidate, 'time_of_day')
              }
              value={at.entityId}
              onChange={(entityId) => {
                onChange({
                  ...trigger,
                  at: {
                    kind: 'entity',
                    entityId: partialEntityId(entityId === '' ? QUIET_TIME_ENTITY_ID : entityId),
                  },
                });
              }}
            />
          </CanvasPanelSection>
        );
      }

      /**
       * Writes the time back with a change, dropping empty lists.
       *
       * @param next - What changes.
       */
      const write = (next: Partial<typeof at>): void => {
        const merged = { ...at, ...next };

        onChange({
          ...trigger,
          at: {
            kind: 'clock',
            time: merged.time,
            ...((merged.weekdays ?? []).length === 0 ? {} : { weekdays: merged.weekdays }),
            ...((merged.months ?? []).length === 0 ? {} : { months: merged.months }),
          },
        });
      };

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.time.when', 'When')}>
            <AtField trigger={trigger} onChange={onChange} />
            <TimeField
              label={t('automationPanels.time.time', 'Time')}
              value={at.time.slice(0, 5)}
              onChange={(time) => {
                write({ time });
              }}
            />
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.time.days', 'Days')}>
            <WeekdayPicker
              label={t('automationPanels.time.days', 'Days')}
              hasPresets
              value={at.weekdays ?? []}
              onChange={(weekdays) => {
                write({ weekdays });
              }}
            />
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.time.months', 'Months')}>
            <ManyOf
              label={t('automationPanels.time.months', 'Months')}
              options={MONTHS.map((month) => ({ value: month, label: humanise(month) }))}
              value={at.months ?? []}
              summary={(chosen) =>
                chosen.length === 0 || chosen.length === MONTHS.length
                  ? t('automationPanels.time.everyMonth', 'Every month')
                  : chosen.length <= 4
                    ? chosen.map((month) => month.label.slice(0, 3)).join(', ')
                    : t('automationPanels.time.monthCount', {
                        count: chosen.length,
                        defaultValue_one: '{{count}} month',
                        defaultValue_other: '{{count}} months',
                      })
              }
              onChange={(months) => {
                write({ months: months as Month[] });
              }}
            />
          </CanvasPanelSection>
        </>
      );
    }
    case 'sun': {
      const isPolar = POLAR_MOMENTS.has(trigger.event) || trigger.event === 'elevation_changed';

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.time.when', 'When')}>
            <AtField trigger={trigger} onChange={onChange} />
            <OneOf
              label={t('automationPanels.sun.moment', 'Moment')}
              options={sunMomentOptions()}
              value={trigger.event}
              onChange={(value) => {
                const event = value as SunEvent;

                // A new moment keeps only what still applies to it.
                onChange({
                  ...metaOf(trigger),
                  type: 'sun',
                  event,
                  ...(POLAR_MOMENTS.has(event) ||
                  event === 'elevation_changed' ||
                  trigger.offsetMinutes === undefined
                    ? {}
                    : { offsetMinutes: trigger.offsetMinutes }),
                  ...(TWICE_DAILY_SUN_EVENTS.has(event) && trigger.period !== undefined
                    ? { period: trigger.period }
                    : {}),
                  ...(event === 'elevation_crossed' ? { elevation: trigger.elevation ?? 10 } : {}),
                });
              }}
            />
            {TWICE_DAILY_SUN_EVENTS.has(trigger.event) ? (
              <OneOf
                label={t('automationPanels.sun.which', 'Which')}
                options={[
                  { value: ANY, label: t('automationPanels.sun.both', 'Both') },
                  { value: 'morning', label: t('automationPanels.sun.morning', 'Morning') },
                  { value: 'evening', label: t('automationPanels.sun.evening', 'Evening') },
                ]}
                value={trigger.period ?? ANY}
                onChange={(period) => {
                  const rest = withoutKey(trigger, 'period');

                  onChange(
                    period === ANY ? rest : { ...rest, period: period as 'morning' | 'evening' },
                  );
                }}
              />
            ) : null}
            {trigger.event === 'elevation_crossed' ? (
              <TwoColumns>
                <ElevationStepper
                  value={trigger.elevation ?? 10}
                  onChange={(elevation) => {
                    onChange({ ...trigger, elevation });
                  }}
                />
                <OneOf
                  label={t('automationPanels.sun.going', 'Going')}
                  options={[
                    { value: ANY, label: t('automationPanels.sun.either', 'Either') },
                    { value: 'rising', label: t('automationPanels.sun.up', 'Up') },
                    { value: 'setting', label: t('automationPanels.sun.down', 'Down') },
                  ]}
                  value={trigger.direction ?? ANY}
                  onChange={(direction) => {
                    const rest = withoutKey(trigger, 'direction');

                    onChange(
                      direction === ANY
                        ? rest
                        : { ...rest, direction: direction as 'rising' | 'setting' },
                    );
                  }}
                />
              </TwoColumns>
            ) : null}
          </CanvasPanelSection>
          {isPolar ? null : (
            <CanvasPanelSection title={t('automationPanels.offset.title', 'Offset')}>
              <OffsetStepper
                label={t('automationPanels.offset.title', 'Offset')}
                value={trigger.offsetMinutes}
                onChange={(offsetMinutes) => {
                  const rest = withoutKey(trigger, 'offsetMinutes');

                  onChange(offsetMinutes === undefined ? rest : { ...rest, offsetMinutes });
                }}
              />
            </CanvasPanelSection>
          )}
        </>
      );
    }
    case 'quiet': {
      return (
        <>
          <CanvasPanelSection title={t('automationPanels.time.when', 'When')}>
            <AtField trigger={trigger} onChange={onChange} />
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.offset.title', 'Offset')}>
            <OffsetStepper
              label={t('automationPanels.offset.title', 'Offset')}
              value={trigger.offsetMinutes}
              onChange={(offsetMinutes) => {
                const rest = withoutKey(trigger, 'offsetMinutes');

                onChange(offsetMinutes === undefined ? rest : { ...rest, offsetMinutes });
              }}
            />
          </CanvasPanelSection>
        </>
      );
    }
    case 'calendar': {
      const calendar = house.calendars.find((one) => one.id === trigger.calendarId);
      const models = calendar?.models ?? [];

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.calendar.title', 'Calendar')}>
            <OneOf
              label={t('automationPanels.calendar.title', 'Calendar')}
              isLabelHidden
              isMenu
              options={[
                ...(calendar === undefined
                  ? [
                      {
                        value: trigger.calendarId,
                        label: t('automationPanels.calendar.pick', 'Pick a calendar'),
                      },
                    ]
                  : []),
                ...house.calendars.map((one) => ({
                  value: one.id,
                  label: one.name,
                  leading: (
                    <span
                      aria-hidden="true"
                      className={cn('size-2.5 rounded-full', TAG_FILL_CLASSES[one.color])}
                    />
                  ),
                })),
              ]}
              value={trigger.calendarId}
              onChange={(calendarId) => {
                // Models belong to their calendar: another calendar starts with none picked.
                onChange({ ...withoutKey(trigger, 'modelIds'), calendarId });
              }}
            />
            {models.length === 0 ? null : (
              <ManyOf
                label={t('automationPanels.calendar.models', 'Only these models')}
                options={models.map((model) => ({ value: model.id, label: model.name }))}
                value={trigger.modelIds ?? []}
                {...((trigger.modelIds ?? []).length === 0
                  ? { hint: t('automationPanels.calendar.anyModel', 'None picked: any event.') }
                  : {})}
                summary={(chosen) => chosen.map((model) => model.label).join(', ')}
                onChange={(modelIds) => {
                  const rest = withoutKey(trigger, 'modelIds');

                  onChange(modelIds.length === 0 ? rest : { ...rest, modelIds });
                }}
              />
            )}
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.calendar.whenEvent', 'When an event')}>
            <OneOf
              label={t('automationPanels.calendar.edge', 'Edge')}
              isLabelHidden
              options={[
                { value: 'start', label: t('automationPanels.calendar.starts', 'Starts') },
                { value: 'end', label: t('automationPanels.calendar.ends', 'Ends') },
              ]}
              value={trigger.edge}
              onChange={(edge) => {
                onChange({ ...trigger, edge: edge as 'start' | 'end' });
              }}
            />
            <OffsetStepper
              label={t('automationPanels.offset.title', 'Offset')}
              isLabelHidden={false}
              max={1440}
              value={trigger.offsetMinutes}
              hint={t(
                'automationPanels.calendar.allDayHint',
                'All-day events start and end at midnight.',
              )}
              onChange={(offsetMinutes) => {
                onChange({ ...trigger, offsetMinutes: offsetMinutes ?? 0 });
              }}
            />
          </CanvasPanelSection>
        </>
      );
    }
    case 'event': {
      const entity =
        typeof trigger.entityId === 'string' ? house.entityOf(trigger.entityId) : undefined;
      const types = entity === undefined ? [] : (paramsOf(entity, 'event')?.eventTypes ?? []);
      const offered =
        trigger.event === '' || types.includes(trigger.event) ? types : [trigger.event, ...types];
      const match = trigger.match ?? {};

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.event.from', 'From')}>
            <EntityField
              label={t('automationPanels.event.from', 'From')}
              isLabelHidden
              isOptional
              showsState
              emptyLabel={t('automationPanels.event.anyEntity', 'Any event entity')}
              accept={(candidate) => hasCapability(candidate, 'event')}
              value={trigger.entityId ?? ''}
              onChange={(entityId, chosen) => {
                const chosenTypes =
                  chosen === undefined ? [] : (paramsOf(chosen, 'event')?.eventTypes ?? []);

                onChange({
                  ...trigger,
                  entityId: entityId === '' ? null : partialEntityId(entityId),
                  event:
                    chosenTypes.length === 0 || chosenTypes.includes(trigger.event)
                      ? trigger.event
                      : (chosenTypes[0] ?? ''),
                });
              }}
            />
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.event.event', 'Event')}>
            {types.length === 0 ? (
              <TextField
                label={t('automationPanels.event.event', 'Event')}
                isLabelHidden
                className="font-mono"
                placeholder={t('automationPanels.event.example', 'double_press')}
                value={trigger.event}
                onChange={(event) => {
                  props.onChange({ ...trigger, event: event.target.value }, { coalesce: 'event' });
                }}
              />
            ) : (
              <OneOf
                label={t('automationPanels.event.event', 'Event')}
                isLabelHidden
                options={offered.map((value) => ({ value, label: humanise(value) }))}
                value={trigger.event}
                onChange={(value) => {
                  onChange({ ...trigger, event: value });
                }}
              />
            )}
          </CanvasPanelSection>
          <CanvasPanelSection
            title={t('automationPanels.event.alsoMatch', 'Also match')}
            note={t(
              'automationPanels.event.alsoMatchHint',
              'Fields the event must carry, exactly as written.',
            )}
          >
            <NameRows
              headings={[
                t('automationPanels.event.field', 'Field'),
                t('automationPanels.event.value', 'Value'),
              ]}
              names={Object.keys(match)}
              nameOf={(name) => (
                <TextField
                  label={t('automationPanels.event.field', 'Field')}
                  isLabelHidden
                  size="compact"
                  className="font-mono"
                  defaultValue={name}
                  onBlur={(event) => {
                    const renamed = event.target.value.trim();

                    if (renamed !== '' && renamed !== name && !(renamed in match)) {
                      onChange({
                        ...trigger,
                        match: Object.fromEntries(
                          Object.entries(match).map(([key, value]) => [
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
                <TextField
                  label={t('automationPanels.event.value', 'Value')}
                  isLabelHidden
                  size="compact"
                  className="font-mono"
                  value={
                    typeof match[name] === 'string'
                      ? match[name]
                      : JSON.stringify(match[name] ?? '')
                  }
                  onChange={(event) => {
                    props.onChange(
                      { ...trigger, match: { ...match, [name]: event.target.value } },
                      { coalesce: `match.${name}` },
                    );
                  }}
                />
              )}
              onRemove={(name) => {
                const rest = Object.fromEntries(
                  Object.entries(match).filter(([key]) => key !== name),
                );

                onChange(
                  Object.keys(rest).length === 0
                    ? withoutKey(trigger, 'match')
                    : { ...trigger, match: rest },
                );
              }}
              addLabel={t('automationPanels.event.addField', 'Add a field')}
              onAdd={() => {
                let key = 'field';

                for (let suffix = 2; key in match; suffix += 1) {
                  key = `field${String(suffix)}`;
                }

                onChange({ ...trigger, match: { ...match, [key]: '' } });
              }}
            />
          </CanvasPanelSection>
        </>
      );
    }
    case 'webhook': {
      return (
        <>
          <CanvasPanelSection title={t('automationPanels.webhook.address', 'Address')}>
            <div className="flex h-11 items-center gap-0.5 rounded-tile border border-border-strong bg-canvas pr-1 pl-3">
              <code className="min-w-0 grow truncate font-mono text-[12px] text-foreground">
                {webhookAddress(trigger.hookId)}
              </code>
              <IconButton
                size="small"
                label={t('automationPanels.webhook.copy', 'Copy the address')}
                title={t('automationPanels.webhook.copyTitle', 'Copy')}
                onClick={() => {
                  void navigator.clipboard.writeText(webhookAddress(trigger.hookId)).then(() => {
                    toast.success({
                      title: t('automationTree.block.copied', 'Copied'),
                      message: t(
                        'automationPanels.webhook.copied',
                        'The address is on the clipboard.',
                      ),
                    });
                  });
                }}
              >
                <AppIcon id="copy" size={14} />
              </IconButton>
              <IconButton
                size="small"
                label={t('automationPanels.webhook.newAddress', 'A new address')}
                title={t(
                  'automationPanels.webhook.newAddressTitle',
                  'A new address: the old one stops working',
                )}
                onClick={() => {
                  onChange({ ...trigger, hookId: newHookId() });
                  toast.info({
                    title: t('automationPanels.webhook.newAddress', 'A new address'),
                    message: t(
                      'automationPanels.webhook.newAddressNote',
                      'The old one stops working once you save.',
                    ),
                  });
                }}
              >
                <AppIcon id="refresh-cw" size={14} />
              </IconButton>
            </div>
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.webhook.who', 'Who can call it')}>
            <OneOf
              label={t('automationPanels.webhook.method', 'Method')}
              options={[
                ...WEBHOOK_METHODS.map((method) => ({
                  value: method,
                  label: method,
                  leading: methodDot(method),
                })),
                {
                  value: 'any',
                  label: t('automationPanels.webhook.anyMethod', 'Any method'),
                  note: t(
                    'automationPanels.webhook.anyMethodNote',
                    'Whatever method the call uses',
                  ),
                },
              ]}
              value={trigger.method}
              onChange={(method) => {
                onChange({ ...trigger, method: method as WebhookMethod | 'any' });
              }}
            />
            <OneOf
              label={t('automationPanels.webhook.from', 'From')}
              options={[
                { value: 'local', label: t('automationPanels.webhook.local', 'This network') },
                {
                  value: 'internet',
                  label: t('automationPanels.webhook.internet', 'The internet'),
                },
              ]}
              value={trigger.reach}
              onChange={(reach) => {
                onChange({ ...trigger, reach: reach as 'local' | 'internet' });
              }}
            />
            {trigger.reach === 'internet' ? (
              <Note tone="warning">
                {t(
                  'automationPanels.webhook.internetNote',
                  'Anyone with the address can run it. Share it only with what needs it.',
                )}
              </Note>
            ) : null}
          </CanvasPanelSection>
        </>
      );
    }
    case 'manual': {
      return null;
    }
  }
}

/**
 * The sun's elevation, a degree at a time.
 *
 * @param props - The elevation and where it goes.
 * @param props.value - The degrees.
 * @param props.onChange - Called with the new degrees.
 * @returns The stepper.
 */
export function ElevationStepper(props: {
  readonly value: number;
  readonly onChange: (value: number) => void;
}) {
  const label = translate('automationPanels.sun.elevation', 'Elevation');

  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption font-medium text-foreground-muted">{label}</span>
      <Stepper
        label={label}
        size="field"
        value={props.value}
        min={-90}
        max={90}
        step={1}
        format={(degrees) => `${String(degrees)}°`}
        onChange={props.onChange}
      />
    </div>
  );
}
