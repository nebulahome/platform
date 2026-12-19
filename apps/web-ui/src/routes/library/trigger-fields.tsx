/**
 * The fields one trigger needs, which depend on what kind of trigger it is (board
 * N-Blocks-Triggers).
 *
 * An entity is chosen first and the rest fits it (`entity-match-fields.tsx`). A time is Simple - a
 * time of day, the days of the week and the months it fires on - or Advanced, a cron expression
 * said back in words with its next runs. The sun is one of its moments - sunrise, the golden
 * hour, the sun crossing an elevation - worked out where the house stands, with when it next
 * comes. `manual` has no fields and says how it runs; `event` is an event entity and one of the
 * types it reports, typed when it names none; a webhook is its address
 * (`automation/webhook-fields.tsx`).
 */
import { useTranslation } from 'react-i18next';

import {
  CALENDAR_TRIGGER_OFFSET_MAXIMUM_MINUTES,
  clockAtToCron,
  MONTHS,
  nextSunEvent,
  QUIET_TIME_ENTITY_ID,
  SUN_EVENTS,
  TWICE_DAILY_SUN_EVENTS,
  withChoice,
  type AutomationTrigger,
  type EntityView,
  type Month,
  type SunEvent,
  type Target,
} from '@nebulahome/contracts';
import {
  CatalogueIcon,
  ChoiceChips,
  cn,
  Note,
  Segmented,
  SelectField,
  TAG_FILL_CLASSES,
  TAG_TINT_CLASSES,
  TextField,
  TimeField,
  WeekdayPicker,
} from '@nebulahome/ui';

import { sunEventWord } from '@/lib/block-summary';
import { humanise } from '@/lib/command-choices';
import { cronWords, nextCronRuns, shortMoment } from '@/lib/cron-words';
import { partialEntityId, withoutKey } from '@/library/automation-draft';
import { hasCapability, paramsOf } from '@/library/entity-control';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { EntityTriggerFields } from '@/routes/library/automation/entity-match-fields';
import { WebhookFields } from '@/routes/library/automation/webhook-fields';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { EntityField } from '@/routes/library/entity-field';
import { groupEntityOf, resolveTargetView } from '@/routes/library/targets/group-entity';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';

export { operatorOptions, StateField } from '@/routes/library/automation/entity-match-fields';

/** What the fields need. */
export type TriggerFieldsProps = {
  /** The trigger being edited. */
  readonly trigger: AutomationTrigger;

  /** Called with the trigger as it now stands. */
  readonly onChange: (trigger: AutomationTrigger) => void;
};

/**
 * Renders the fields for one trigger.
 *
 * @param props - See {@link TriggerFieldsProps}.
 * @returns The fields.
 */
export function TriggerFields(props: TriggerFieldsProps) {
  const { t } = useTranslation();

  const { trigger, onChange } = props;

  switch (trigger.type) {
    case 'manual': {
      return (
        <p className="text-ui-sm text-foreground-subtle">
          {t(
            'library.triggerFields.runsFromItsRun',
            'Runs from its Run button, from the API, or from another automation.',
          )}
        </p>
      );
    }
    case 'entity': {
      return <EntityTriggerFields trigger={trigger} onChange={onChange} />;
    }
    case 'webhook': {
      return <WebhookFields trigger={trigger} onChange={onChange} />;
    }
    case 'time':
    case 'sun':
    case 'quiet': {
      return <TimeTriggerFields trigger={trigger} onChange={onChange} />;
    }
    case 'calendar': {
      return <CalendarTriggerFields trigger={trigger} onChange={onChange} />;
    }
    case 'event': {
      return <EventTriggerFields trigger={trigger} onChange={onChange} />;
    }
  }
}

/** A device event trigger. */
type EventTrigger = Extract<AutomationTrigger, { type: 'event' }>;

/**
 * A device event trigger: the event entity it comes from, then one of the types that entity
 * reports. With no entity, or one that lists no types, the type is typed.
 *
 * @param props - The trigger and its change.
 * @param props.trigger - The trigger.
 * @param props.onChange - Called with the trigger as it now stands.
 * @returns The fields.
 */
function EventTriggerFields(props: {
  trigger: EventTrigger;
  onChange: (trigger: AutomationTrigger) => void;
}) {
  const { t } = useTranslation();
  const { trigger, onChange } = props;
  const house = useEditorHouse();
  /**
   * Filters candidates to event-capable entities.
   *
   * @param candidate - Entity to check.
   * @returns True when it declares the `event` capability.
   */
  const accept = (candidate: EntityView): boolean => hasCapability(candidate, 'event');
  const resolved = resolveTargetView(trigger.target, house.membersOf, accept);
  const entity = resolved.entity;
  const types = entity === undefined ? [] : (paramsOf(entity, 'event')?.eventTypes ?? []);
  // A type no longer listed stays offered, so the trigger is shown as it is.
  const offered =
    trigger.event === '' || types.includes(trigger.event) ? types : [trigger.event, ...types];
  const label = t('library.triggerFields.event', 'Event');

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TargetField
        label={t('library.triggerFields.from', 'From')}
        pick={PICK.entities}
        isOptional
        size="compact"
        hint={t('library.triggerFields.anyEntityWhenNone', 'Any entity, when none is chosen.')}
        accept={accept}
        value={trigger.target ?? null}
        onChange={(choice, picked) => {
          const rest = withoutKey(trigger, 'target');

          if (choice === null) {
            onChange(rest);

            return;
          }

          const nextTarget: Target = withChoice(
            trigger.target ?? null,
            choice,
            choice.kind === 'entity' ? undefined : 'event',
          );
          const nextMembers =
            choice.kind === 'entity'
              ? picked
              : picked.filter((member) => member.domain === 'event');
          const nextEntity = groupEntityOf(nextMembers, 'event');
          const chosenTypes =
            nextEntity === undefined ? [] : (paramsOf(nextEntity, 'event')?.eventTypes ?? []);

          onChange({
            ...rest,
            target: nextTarget,
            // A new entity starts on its first type, unless it reports the one chosen.
            event:
              chosenTypes.length === 0 || chosenTypes.includes(trigger.event)
                ? trigger.event
                : (chosenTypes[0] ?? ''),
          });
        }}
      />
      {types.length === 0 ? (
        <TextField
          label={label}
          size="compact"
          value={trigger.event}
          onChange={(event) => {
            onChange({ ...trigger, event: event.target.value });
          }}
        />
      ) : (
        <SelectField
          label={label}
          size="compact"
          options={offered.map((value) => ({ value, label: humanise(value) }))}
          value={trigger.event}
          onChange={(value) => {
            onChange({ ...trigger, event: value });
          }}
        />
      )}
    </div>
  );
}

/** A time trigger. */
type TimeTrigger = Extract<AutomationTrigger, { type: 'time' }>;

/** The months as chips: three letters each. */
const MONTH_CHIPS = MONTHS.map((month) => ({
  value: month,
  label: month.charAt(0).toUpperCase() + month.slice(1, 3),
}));

/**
 * Where a Time block is: a time of day, a moment of the sun, the quietest time, a cron schedule, or
 * an entity's time.
 */
type TimeAt = 'clock' | 'sun' | 'quiet' | 'cron' | 'entity';

/**
 * Renders the fields of a Time trigger (N-Blocks-Triggers): At - Time of day, Sun or Cron - then
 * what that one needs. Sun is its own block in the format; here it is a Time picked under At, as
 * the board draws it, and switching keeps the block's name and whether it is on.
 *
 * @param props - The trigger and its change handler.
 * @param props.trigger - The time or sun trigger.
 * @param props.onChange - Called with it as it now stands.
 * @returns The fields.
 */
function TimeTriggerFields(props: {
  readonly trigger: TimeTrigger | SunTrigger | QuietTrigger;
  readonly onChange: (trigger: AutomationTrigger) => void;
}) {
  const { t } = useTranslation();

  const { trigger, onChange } = props;
  const at: TimeAt = trigger.type === 'time' ? trigger.at.kind : trigger.type;
  const meta = {
    ...(trigger.name === undefined ? {} : { name: trigger.name }),
    ...(trigger.isEnabled === undefined ? {} : { isEnabled: trigger.isEnabled }),
  };

  /**
   * Switches to another At, starting from what the one left said where it can.
   *
   * @param next - Where to.
   */
  const switchTo = (next: TimeAt): void => {
    if (next === at) {
      return;
    }

    if (next === 'sun') {
      onChange({ ...meta, type: 'sun', event: 'sunset' });
    } else if (next === 'quiet') {
      onChange({ ...meta, type: 'quiet' });
    } else if (next === 'clock') {
      onChange({ ...meta, type: 'time', at: { kind: 'clock', time: '07:00' } });
    } else if (next === 'entity') {
      onChange({
        ...meta,
        type: 'time',
        at: { kind: 'entity', entityId: partialEntityId(QUIET_TIME_ENTITY_ID) },
      });
    } else {
      onChange({
        ...meta,
        type: 'time',
        at: {
          kind: 'cron',
          // The same moments, written as cron: Cron starts from what Time of day said.
          expression:
            trigger.type === 'time' && trigger.at.kind === 'clock'
              ? clockAtToCron(trigger.at)
              : '0 7 * * *',
        },
      });
    }
  };

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span className="text-caption font-medium text-foreground-muted">
          {t('library.triggerFields.at', 'At')}
        </span>
        <Segmented
          label={t('library.triggerFields.at', 'At')}
          size="compact"
          className="self-start"
          options={[
            { value: 'clock', label: t('library.triggerFields.timeOfDay', 'Time of day') },
            { value: 'sun', label: t('library.triggerFields.sun', 'Sun') },
            { value: 'quiet', label: t('library.triggerFields.quiet', 'Quietest') },
            { value: 'cron', label: t('library.triggerFields.cron', 'Cron') },
            { value: 'entity', label: t('library.triggerFields.fromEntity', 'Entity') },
          ]}
          value={at}
          onChange={switchTo}
        />
      </div>
      {trigger.type === 'sun' ? (
        <SunTriggerFields trigger={trigger} onChange={onChange} />
      ) : trigger.type === 'quiet' ? (
        <TextField
          label={t('library.triggerFields.offsetMin', 'Offset (min)')}
          size="compact"
          type="number"
          className="font-mono"
          min={-720}
          max={720}
          hint={t(
            'library.triggerFields.quietHint',
            'Once a day at the quietest time, learned from the house; what this automation does is left out of it. Negative is before.',
          )}
          value={String(trigger.offsetMinutes ?? 0)}
          onChange={(event) => {
            const minutes = Math.round(Number(event.target.value));
            const rest = withoutKey(trigger, 'offsetMinutes');

            onChange(
              Number.isFinite(minutes) && minutes !== 0
                ? { ...rest, offsetMinutes: Math.max(-720, Math.min(720, minutes)) }
                : rest,
            );
          }}
        />
      ) : trigger.at.kind === 'clock' ? (
        <SimpleTimeFields trigger={{ ...trigger, at: trigger.at }} onChange={onChange} />
      ) : trigger.at.kind === 'entity' ? (
        <EntityField
          label={t('library.triggerFields.timeFrom', 'Time from')}
          size="compact"
          hint={t(
            'library.triggerFields.timeFromHint',
            "Each day at the time it holds, HH:MM on the house's clock; it follows the entity as it changes.",
          )}
          value={trigger.at.entityId}
          onChange={(entityId) => {
            onChange({
              ...trigger,
              at: { kind: 'entity', entityId: partialEntityId(entityId || QUIET_TIME_ENTITY_ID) },
            });
          }}
        />
      ) : (
        <CronFields trigger={{ ...trigger, at: trigger.at }} onChange={onChange} />
      )}
    </>
  );
}

/**
 * Simple: a time of day with its seconds, the weekdays and the months.
 *
 * @param props - The trigger and its change handler.
 * @param props.trigger - The time trigger, written simply.
 * @param props.onChange - Called with it as it now stands.
 * @returns The fields.
 */
function SimpleTimeFields(props: {
  readonly trigger: TimeTrigger & { readonly at: Extract<TimeTrigger['at'], { kind: 'clock' }> };
  readonly onChange: (trigger: AutomationTrigger) => void;
}) {
  const { t } = useTranslation();

  const { trigger, onChange } = props;
  const { at } = trigger;

  /**
   * Writes the time back with a change.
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
      <div className="grid gap-3 sm:grid-cols-2">
        <TimeField
          label={t('library.triggerFields.time', 'Time')}
          size="compact"
          hint={t('library.triggerFields.onTheHouseS', "On the house's clock.")}
          value={at.time.slice(0, 5)}
          onChange={(clock) => {
            write({ time: clock });
          }}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-caption font-medium text-foreground-muted">
          {t('common.on', 'On')}
        </span>
        <WeekdayPicker
          label={t('common.on', 'On')}
          value={at.weekdays ?? []}
          onChange={(weekdays) => {
            write({ weekdays });
          }}
        />
        {(at.weekdays ?? []).length === 0 ? (
          <span className="text-caption text-foreground-subtle">
            {t('library.triggerFields.noneChosenEveryDay', 'None chosen: every day.')}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-caption font-medium text-foreground-muted">
          {t('library.triggerFields.in', 'In')}
        </span>
        <ChoiceChips
          label={t('library.triggerFields.in', 'In')}
          options={MONTH_CHIPS}
          value={at.months ?? []}
          onChange={(months) => {
            write({ months: months as Month[] });
          }}
        />
        {(at.months ?? []).length === 0 ? (
          <span className="text-caption text-foreground-subtle">
            {t('library.triggerFields.noneChosenEveryMonth', 'None chosen: every month.')}
          </span>
        ) : null}
      </div>
    </>
  );
}

/**
 * Advanced: a cron expression, said back in words, with when it next fires.
 *
 * @param props - The trigger and its change handler.
 * @param props.trigger - The time trigger, written as cron.
 * @param props.onChange - Called with it as it now stands.
 * @returns The fields.
 */
function CronFields(props: {
  readonly trigger: TimeTrigger & { readonly at: Extract<TimeTrigger['at'], { kind: 'cron' }> };
  readonly onChange: (trigger: AutomationTrigger) => void;
}) {
  const { t } = useTranslation();

  const { trigger, onChange } = props;
  const house = useEditorHouse();
  const { expression } = trigger.at;
  const words = cronWords(expression);
  const next = words === null ? null : nextCronRuns(expression, house.timeZone, 3);
  const said =
    words === null
      ? undefined
      : `${words}${
          next === null || next.length === 0
            ? ''
            : ` · next: ${next.map((moment) => shortMoment(moment, house.timeZone)).join(', ')}`
        }`;

  return (
    <TextField
      label={t('library.triggerFields.expression', 'Expression')}
      size="compact"
      className="font-mono"
      placeholder="0 */2 * * 1-5"
      hint={
        said ??
        t(
          'library.triggerFields.fiveFieldsAsCron',
          'Five fields as cron writes them - minute, hour, day, month, weekday - or six with seconds first.',
        )
      }
      {...(words === null && expression.trim() !== ''
        ? { error: t('library.triggerFields.notAScheduleCron', 'Not a schedule cron can read') }
        : {})}
      value={expression}
      onChange={(event) => {
        onChange({ ...trigger, at: { kind: 'cron', expression: event.target.value } });
      }}
    />
  );
}

/** A sun trigger. */
type SunTrigger = Extract<AutomationTrigger, { type: 'sun' }>;

/** A quiet-time trigger. */
type QuietTrigger = Extract<AutomationTrigger, { type: 'quiet' }>;

/**
 * The moments of the sun, as the dropdown offers them, in the order of a day.
 *
 * @returns The options, in the language spoken now.
 */
function sunEventOptions(): { readonly value: SunEvent; readonly label: string }[] {
  return SUN_EVENTS.map((event) => ({ value: event, label: sunEventWord(event) }));
}

/** Events that are a moment on their own: an offset from them means nothing. */
const NO_OFFSET: ReadonlySet<SunEvent> = new Set<SunEvent>([
  'midnight_sun_start',
  'midnight_sun_end',
  'polar_night_start',
  'polar_night_end',
  'elevation_changed',
]);

/**
 * Renders the fields for a sun trigger: the moment, then what the moment needs, and when it next
 * comes where the house stands.
 *
 * @param props - The trigger and its change handler.
 * @param props.trigger - The sun trigger.
 * @param props.onChange - Called with it as it now stands.
 * @returns The fields.
 */
function SunTriggerFields(props: {
  readonly trigger: SunTrigger;
  readonly onChange: (trigger: AutomationTrigger) => void;
}) {
  const { t } = useTranslation();

  const { trigger, onChange } = props;
  const house = useEditorHouse();
  const isTwice = TWICE_DAILY_SUN_EVENTS.has(trigger.event);

  /**
   * Picks another moment, keeping what still applies to it.
   *
   * @param event - The moment.
   */
  const setEvent = (event: SunEvent): void => {
    onChange({
      type: 'sun',
      ...(trigger.name === undefined ? {} : { name: trigger.name }),
      ...(trigger.isEnabled === undefined ? {} : { isEnabled: trigger.isEnabled }),
      event,
      ...(event === 'elevation_crossed' ? { elevation: trigger.elevation ?? 10 } : {}),
      ...(NO_OFFSET.has(event) || trigger.offsetMinutes === undefined
        ? {}
        : { offsetMinutes: trigger.offsetMinutes }),
    });
  };
  const next =
    house.position === null || trigger.event === 'elevation_changed'
      ? null
      : nextSunEvent(trigger, house.position, new Date());

  return (
    <>
      {house.hasPosition ? null : (
        <Note tone="warning">
          {t(
            'library.triggerFields.houseHasNoPosition',
            'The house has no position yet, so the sun has no time here. Set it on the house, under Library › Areas.',
          )}
        </Note>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-foreground-muted">
            {t('library.triggerFields.event', 'Event')}
          </span>
          <Segmented
            label={t('library.triggerFields.event', 'Event')}
            size="compact"
            className="self-start"
            options={[
              { value: 'sunrise', label: sunEventWord('sunrise') },
              { value: 'sunset', label: sunEventWord('sunset') },
              { value: 'other', label: t('library.triggerFields.otherMoment', 'Other…') },
            ]}
            value={
              trigger.event === 'sunrise' || trigger.event === 'sunset' ? trigger.event : 'other'
            }
            onChange={(value) => {
              setEvent(value === 'other' ? 'dawn' : value);
            }}
          />
        </div>
        {NO_OFFSET.has(trigger.event) ? null : (
          <TextField
            label={t('library.triggerFields.offsetMin', 'Offset (min)')}
            size="compact"
            type="number"
            className="font-mono"
            min={-720}
            max={720}
            hint={t('library.triggerFields.negativeIsBefore', 'Negative is before.')}
            value={String(trigger.offsetMinutes ?? 0)}
            onChange={(event) => {
              const minutes = Math.round(Number(event.target.value));
              const rest = withoutKey(trigger, 'offsetMinutes');

              onChange(
                Number.isFinite(minutes) && minutes !== 0
                  ? { ...rest, offsetMinutes: Math.max(-720, Math.min(720, minutes)) }
                  : rest,
              );
            }}
          />
        )}
      </div>

      {trigger.event === 'sunrise' || trigger.event === 'sunset' ? null : (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={t('library.triggerFields.moment', 'Moment')}
            size="compact"
            options={sunEventOptions().filter(
              (option) => option.value !== 'sunrise' && option.value !== 'sunset',
            )}
            value={trigger.event}
            onChange={(value) => {
              setEvent(value as SunEvent);
            }}
          />
        </div>
      )}

      {isTwice ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-foreground-muted">
            {t('library.triggerFields.which', 'Which')}
          </span>
          <Segmented
            label={t('library.triggerFields.which', 'Which')}
            size="compact"
            options={[
              { value: 'both', label: t('library.triggerFields.both', 'Both') },
              { value: 'morning', label: t('library.triggerFields.morning', 'Morning') },
              { value: 'evening', label: t('library.triggerFields.evening', 'Evening') },
            ]}
            value={trigger.period ?? 'both'}
            onChange={(period) => {
              const rest = withoutKey(trigger, 'period');

              onChange(period === 'both' ? rest : { ...rest, period });
            }}
          />
        </div>
      ) : null}

      {trigger.event === 'elevation_crossed' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('library.triggerFields.elevation', 'Elevation (°)')}
            size="compact"
            type="number"
            className="font-mono"
            min={-90}
            max={90}
            hint={t(
              'library.triggerFields.aboveTheHorizonNegative',
              'Above the horizon; negative is below it.',
            )}
            value={String(trigger.elevation ?? 0)}
            onChange={(event) => {
              const degrees = Number(event.target.value);

              onChange({
                ...trigger,
                elevation: Number.isFinite(degrees) ? Math.max(-90, Math.min(90, degrees)) : 0,
              });
            }}
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-foreground-muted">
              {t('library.triggerFields.going', 'Going')}
            </span>
            <Segmented
              label={t('library.triggerFields.going', 'Going')}
              size="compact"
              options={[
                { value: 'either', label: t('library.triggerFields.eitherWay', 'Either way') },
                { value: 'rising', label: t('library.triggerFields.rising', 'Rising') },
                { value: 'setting', label: t('library.triggerFields.setting', 'Setting') },
              ]}
              value={trigger.direction ?? 'either'}
              onChange={(direction) => {
                const rest = withoutKey(trigger, 'direction');

                onChange(direction === 'either' ? rest : { ...rest, direction });
              }}
            />
          </div>
        </div>
      ) : null}

      <p className="text-caption text-foreground-subtle">
        {trigger.event === 'elevation_changed'
          ? t(
              'library.triggerFields.firesEachTimeThe',
              'Fires each time the sun entity reports its elevation, about once a minute.',
            )
          : next === null
            ? house.position === null
              ? t(
                  'library.triggerFields.workedOutWhereThe',
                  'Worked out where the house stands, once it has a position.',
                )
              : t(
                  'library.triggerFields.thisDoesNotHappen',
                  'This does not happen where the house is.',
                )
            : t('library.triggerFields.nextNextOnThe', "Next: {{next}}, on the house's clock.", {
                next: shortMoment(next, house.timeZone),
              })}
      </p>
    </>
  );
}

/** A calendar trigger. */
type CalendarTrigger = Extract<AutomationTrigger, { type: 'calendar' }>;

/**
 * Renders the fields of a Calendar trigger (CAL-Automation): the calendar, its events' start or
 * end, an offset, and - only for a calendar that has models - which models.
 *
 * @param props - The trigger and its change handler.
 * @param props.trigger - The calendar trigger.
 * @param props.onChange - Called with it as it now stands.
 * @returns The fields.
 */
function CalendarTriggerFields(props: {
  readonly trigger: CalendarTrigger;
  readonly onChange: (trigger: AutomationTrigger) => void;
}) {
  const { t } = useTranslation();

  const { trigger, onChange } = props;
  const { calendars } = useEditorHouse();
  const calendar = calendars.find((one) => one.id === trigger.calendarId);
  const models = calendar?.models ?? [];
  const icons = useCatalogueIcons(models.map((model) => model.icon));
  const limit = CALENDAR_TRIGGER_OFFSET_MAXIMUM_MINUTES;

  return (
    <>
      <SelectField
        label={t('library.triggerFields.calendar', 'Calendar')}
        size="compact"
        options={[
          ...(calendar === undefined
            ? [{ value: '', label: t('library.triggerFields.pickACalendar', 'Pick a calendar') }]
            : []),
          ...calendars.map((one) => ({
            value: one.id,
            label: one.name,
            leading: <span className={cn('size-2.5 rounded-full', TAG_FILL_CLASSES[one.color])} />,
          })),
        ]}
        value={trigger.calendarId}
        onChange={(calendarId) => {
          // Models belong to their calendar: another calendar starts with none picked.
          const rest = withoutKey(trigger, 'modelIds');

          onChange({ ...rest, calendarId });
        }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-foreground-muted">
            {t('library.triggerFields.when', 'When')}
          </span>
          <Segmented
            label={t('library.triggerFields.when', 'When')}
            size="compact"
            className="self-start"
            options={[
              { value: 'start', label: t('library.triggerFields.starts', 'Starts') },
              { value: 'end', label: t('library.triggerFields.ends', 'Ends') },
            ]}
            value={trigger.edge}
            onChange={(edge) => {
              onChange({ ...trigger, edge });
            }}
          />
        </div>
        <TextField
          label={t('library.triggerFields.offsetMin', 'Offset (min)')}
          size="compact"
          type="number"
          className="font-mono"
          min={-limit}
          max={limit}
          hint={t(
            'library.triggerFields.calendarOffsetHint',
            'Negative is before. An all-day event starts at midnight: -240 is 20:00 the day before.',
          )}
          value={String(trigger.offsetMinutes)}
          onChange={(event) => {
            const minutes = Math.round(Number(event.target.value));

            onChange({
              ...trigger,
              offsetMinutes: Number.isFinite(minutes)
                ? Math.max(-limit, Math.min(limit, minutes))
                : 0,
            });
          }}
        />
      </div>
      {calendar === undefined ? null : models.length === 0 ? (
        <span className="text-caption text-foreground-subtle">
          {t('library.triggerFields.noModels', '{{calendar}} has no models: no model filter.', {
            calendar: calendar.name,
          })}
        </span>
      ) : (
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-foreground-muted">
            {t('library.triggerFields.onlyTheseModels', 'Only these models')}
          </span>
          <ChoiceChips
            label={t('library.triggerFields.onlyTheseModels', 'Only these models')}
            options={models.map((model) => {
              const icon = icons.get(model.icon);

              return {
                value: model.id,
                label: model.name,
                leading: (
                  <span
                    className={cn(
                      'flex size-5 items-center justify-center rounded-full border',
                      TAG_TINT_CLASSES[model.color],
                    )}
                  >
                    {icon === undefined ? null : (
                      <CatalogueIcon node={icon.node} frame={icon.frame} size={12} />
                    )}
                  </span>
                ),
              };
            })}
            value={trigger.modelIds ?? []}
            onChange={(modelIds) => {
              const rest = withoutKey(trigger, 'modelIds');

              onChange(modelIds.length === 0 ? rest : { ...rest, modelIds });
            }}
          />
          <span className="text-caption text-foreground-subtle">
            {t('library.triggerFields.noModelPicked', 'None picked: any event of the calendar.')}
          </span>
        </div>
      )}
    </>
  );
}
