/**
 * The days of the week as chips: several at once, or exactly one.
 *
 * A row of seven short names rather than a list: the week reads at a glance, and the chosen days
 * stand out. Each chip is a checkbox - or a radio, choosing one - hidden behind its label, so the
 * keyboard and a screen reader get the control they expect.
 */
import { useTranslation } from 'react-i18next';

import { DAYS_OF_WEEK, type DayOfWeek } from '@nebulahome/contracts';

import { cn } from '../lib/cn.js';

import { Button } from './button.js';

/** What the picker needs. */
export type WeekdayPickerProps = {
  /** What the group is, to a screen reader. */
  readonly label: string;

  /** The days chosen. */
  readonly value: readonly DayOfWeek[];

  /** Called with the days chosen now. */
  readonly onChange: (days: DayOfWeek[]) => void;

  /** Whether exactly one day is chosen, as radios, rather than any number. */
  readonly isSingle?: boolean;

  readonly disabled?: boolean;
  readonly className?: string;

  /**
   * A line under the days: the days chosen in words, and Weekdays, Weekend and Every day to
   * choose them at once. None chosen reads as every day.
   */
  readonly hasPresets?: boolean;
};

/** Monday to Friday. */
const WEEKDAYS: readonly DayOfWeek[] = DAYS_OF_WEEK.slice(0, 5);

/** Saturday and Sunday. */
const WEEKEND: readonly DayOfWeek[] = DAYS_OF_WEEK.slice(5);

/**
 * Whether two lists hold the same days.
 *
 * @param days - Some days.
 * @param others - Other days.
 * @returns True when both hold exactly the same.
 */
function isSameDays(days: readonly DayOfWeek[], others: readonly DayOfWeek[]): boolean {
  return days.length === others.length && others.every((day) => days.includes(day));
}

/**
 * Renders the picker.
 *
 * @param props - See {@link WeekdayPickerProps}.
 * @returns The chips.
 */
export function WeekdayPicker(props: WeekdayPickerProps) {
  const { t } = useTranslation();
  const {
    label,
    value,
    onChange,
    isSingle = false,
    disabled = false,
    className,
    hasPresets = false,
  } = props;

  const days = (
    <div
      role="group"
      aria-label={label}
      // With its presets, the panel's row: seven equal columns across the field.
      className={cn(
        hasPresets ? 'grid grid-cols-7 gap-1' : 'flex flex-wrap gap-1.5',
        hasPresets ? undefined : className,
      )}
    >
      {DAYS_OF_WEEK.map((day) => {
        const isChosen = value.includes(day);

        return (
          <label
            key={day}
            className={cn(
              // The board's day chips: 44 by 34, chosen in the colour of the lane they sit in.
              'press flex items-center justify-center rounded-field border text-ui-sm capitalize',
              hasPresets ? 'h-9 min-w-0 px-0' : 'h-8.5 min-w-11 px-2',
              disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
              isChosen
                ? 'border-[color-mix(in_srgb,var(--lane,var(--color-primary))_60%,transparent)] bg-[color-mix(in_srgb,var(--lane,var(--color-primary))_14%,transparent)] text-foreground'
                : 'border-border-strong text-foreground-muted hover:text-foreground',
            )}
          >
            <input
              type={isSingle ? 'radio' : 'checkbox'}
              name={isSingle ? label : undefined}
              checked={isChosen}
              disabled={disabled}
              className="sr-only"
              onChange={() => {
                if (isSingle) {
                  onChange([day]);

                  return;
                }

                onChange(
                  isChosen
                    ? value.filter((one) => one !== day)
                    : DAYS_OF_WEEK.filter((one) => one === day || value.includes(one)),
                );
              }}
            />
            {day.slice(0, 3)}
          </label>
        );
      })}
    </div>
  );

  if (!hasPresets) {
    return days;
  }

  const words =
    value.length === 0 || value.length === DAYS_OF_WEEK.length
      ? t('ui.weekdayPicker.everyDay', 'Every day')
      : isSameDays(value, WEEKDAYS)
        ? t('ui.weekdayPicker.weekdays', 'Weekdays')
        : isSameDays(value, WEEKEND)
          ? t('ui.weekdayPicker.weekends', 'Weekends')
          : DAYS_OF_WEEK.filter((day) => value.includes(day))
              .map((day) => `${day.charAt(0).toUpperCase()}${day.slice(1, 3)}`)
              .join(', ');
  const presets = [
    { key: 'weekdays', name: t('ui.weekdayPicker.pickWeekdays', 'Weekdays'), chosen: WEEKDAYS },
    { key: 'weekend', name: t('ui.weekdayPicker.pickWeekend', 'Weekend'), chosen: WEEKEND },
    { key: 'every', name: t('ui.weekdayPicker.pickEveryDay', 'Every day'), chosen: [] },
  ] as const;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {days}
      <div className="flex items-center gap-1 text-caption text-foreground-subtle">
        <span className="mr-auto">{words}</span>
        {presets.map((preset) => (
          <Button
            key={preset.key}
            variant="bare"
            size="compact"
            disabled={disabled}
            onClick={() => {
              onChange([...preset.chosen]);
            }}
          >
            {preset.name}
          </Button>
        ))}
      </div>
    </div>
  );
}
