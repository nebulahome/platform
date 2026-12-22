/**
 * The top of the log: whether something went wrong, when, and how many lines of each level.
 */
import { useTranslation } from 'react-i18next';

import {
  LOG_PERIODS,
  LOG_VIEW_LEVELS,
  type LogBar,
  type LogPeriod,
  type LogSummary,
  type LogViewLevel,
} from '@nebulahome/contracts';
import {
  AppIcon,
  EventBars,
  IconWell,
  Segmented,
  ToggleChip,
  type ToggleChipProps,
} from '@nebulahome/ui';

import { dateTimeFormat, numberFormat } from '@/i18n/formatters';
import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import { clockText } from '@/lib/format-time';
import { isNarrowed, PROBLEM_LEVELS, toggleLevel, type LogFilter } from '@/logs/log-filters';
import { PERIOD_NAMES, useSourceNames } from '@/logs/log-text';
import { HeroCard } from '@/routes/settings/settings-ui';

/** What each level is called in the legend, and its dot. */
const LEVELS: Readonly<
  Record<
    LogViewLevel,
    { readonly name: Message; readonly dot: NonNullable<ToggleChipProps['dot']> }
  >
> = {
  error: { name: defineMessage('logs.legend.errors', 'Errors'), dot: 'danger' },
  warning: { name: defineMessage('logs.legend.warnings', 'Warnings'), dot: 'warning' },
  info: { name: defineMessage('logs.legend.info', 'Info'), dot: 'primary' },
  debug: { name: defineMessage('logs.legend.debug', 'Every step'), dot: 'cyan' },
};

/** Half a day, in milliseconds. */
const HALF_DAY_MS = 12 * 60 * 60 * 1000;

/** What the summary needs. */
export type LogsSummaryProps = {
  readonly summary: LogSummary;
  readonly filter: LogFilter;
  readonly onChange: (change: Partial<LogFilter>) => void;
};

/**
 * When a bar is: the time it starts at, or its day.
 *
 * @param bar - The bar.
 * @param period - The period it is cut from.
 * @returns "08:00", or "21 Dec".
 */
function barTime(bar: Pick<LogBar, 'from'>, period: LogPeriod): string {
  return period === '1h' || period === '24h'
    ? clockText(bar.from)
    : // Its middle: it starts at the house's midnight, which can be the day before in a browser
      // somewhere else.
      dateTimeFormat({ day: 'numeric', month: 'short' }).format(
        new Date(bar.from.getTime() + HALF_DAY_MS),
      );
}

/**
 * When the stretch chosen is, for the title.
 *
 * @param filter - The filter.
 * @param chosen - The bar it is, when it is one.
 * @returns The moment, and whether it is a whole day; null when no stretch is chosen.
 */
function stretchOf(
  filter: LogFilter,
  chosen: LogBar | undefined,
): { readonly time: string; readonly isDay: boolean } | null {
  if (chosen !== undefined) {
    return {
      time: barTime(chosen, filter.period),
      isDay: filter.period === '7d' || filter.period === '14d',
    };
  }

  // The lines around one: the middle is the line they are around.
  return filter.from === '' || filter.to === ''
    ? null
    : {
        time: clockText(new Date((Date.parse(filter.from) + Date.parse(filter.to)) / 2)),
        isDay: false,
      };
}

/**
 * How many problems there are, and when.
 *
 * @param count - How many.
 * @param period - The period looked at.
 * @param stretch - The stretch of it chosen, when one is.
 * @returns The sentence.
 */
function titleOf(count: number, period: LogPeriod, stretch: ReturnType<typeof stretchOf>): string {
  if (count === 0) {
    return translate('logs.found.none', 'Nothing went wrong');
  }

  if (stretch !== null) {
    const { time, isDay } = stretch;

    return isDay
      ? translate('logs.found.on', {
          count,
          time,
          defaultValue_one: '{{count}} problem on {{time}}',
          defaultValue_other: '{{count}} problems on {{time}}',
        })
      : translate('logs.found.around', {
          count,
          time,
          defaultValue_one: '{{count}} problem around {{time}}',
          defaultValue_other: '{{count}} problems around {{time}}',
        });
  }

  switch (period) {
    case '1h': {
      return translate('logs.found.hour', {
        count,
        defaultValue_one: '{{count}} problem in the last hour',
        defaultValue_other: '{{count}} problems in the last hour',
      });
    }
    case '24h': {
      return translate('logs.found.day', {
        count,
        defaultValue_one: '{{count}} problem in the last 24 hours',
        defaultValue_other: '{{count}} problems in the last 24 hours',
      });
    }
    case '7d': {
      return translate('logs.found.week', {
        count,
        defaultValue_one: '{{count}} problem in the last 7 days',
        defaultValue_other: '{{count}} problems in the last 7 days',
      });
    }
    case '14d': {
      return translate('logs.found.fortnight', {
        count,
        defaultValue_one: '{{count}} problem in the last 14 days',
        defaultValue_other: '{{count}} problems in the last 14 days',
      });
    }
  }
}

/**
 * Renders the card.
 *
 * @param props - See {@link LogsSummaryProps}.
 * @returns The card.
 */
export function LogsSummary(props: LogsSummaryProps) {
  const { t } = useTranslation();
  const { summary, filter, onChange } = props;
  const nameOf = useSourceNames();
  const { problems, bars, counts } = summary;
  const chosen = bars.find((bar) => bar.from.toISOString() === filter.from);
  // None found is not none there, while something narrows what is looked at.
  const isUnknown = problems.length === 0 && isNarrowed(filter);
  const worst = problems.some((problem) => problem.level === 'error')
    ? 'danger'
    : problems.length > 0
      ? 'warning'
      : isUnknown
        ? 'primary'
        : 'success';
  const [first, ...others] = problems;
  const often = others.reduce(
    (most, each) => (each.count > (most?.count ?? 0) ? each : most),
    first,
  );
  const levels = filter.view === 'problems' ? PROBLEM_LEVELS : LOG_VIEW_LEVELS;

  return (
    <HeroCard
      tone={worst}
      leading={
        <IconWell size={40} tone={worst}>
          <AppIcon
            id={
              isUnknown
                ? 'search'
                : worst === 'success'
                  ? 'circle-check'
                  : worst === 'danger'
                    ? 'circle-alert'
                    : 'triangle-alert'
            }
            size={20}
          />
        </IconWell>
      }
      title={
        isUnknown
          ? t('logs.found.narrowed', 'No problem found')
          : titleOf(problems.length, filter.period, stretchOf(filter, chosen))
      }
      subtitle={
        often === undefined
          ? undefined
          : t('logs.mostOften', {
              count: often.count,
              what: [nameOf(often.source), often.device?.name]
                .filter((name) => name !== undefined)
                .join(', '),
              defaultValue_one: 'Most often: {{what}} ({{count}} time)',
              defaultValue_other: 'Most often: {{what}} ({{count}} times)',
            })
      }
      actions={
        <Segmented
          label={t('logs.period', 'How far back')}
          size="compact"
          options={LOG_PERIODS.map((period) => ({
            value: period,
            label: text(PERIOD_NAMES[period]),
          }))}
          value={filter.period}
          onChange={(period) => {
            onChange({ period, from: '', to: '' });
          }}
        />
      }
    >
      <div className="flex flex-col gap-3 pt-1">
        <EventBars
          bars={bars.map((bar) => ({
            key: bar.from.toISOString(),
            label: t('logs.barLabel', '{{time}}: errors {{errors}}, warnings {{warnings}}', {
              time: barTime(bar, filter.period),
              errors: bar.errors,
              warnings: bar.warnings,
            }),
            parts: [
              { tone: 'warning', count: bar.warnings },
              { tone: 'danger', count: bar.errors },
            ],
          }))}
          axis={[
            ...[0, 1, 2, 3].flatMap((quarter) => {
              const bar = bars[Math.floor((bars.length * quarter) / 4)];

              return bar === undefined ? [] : [barTime(bar, filter.period)];
            }),
            t('logs.now', 'Now'),
          ]}
          label={t('logs.chart', 'Problems over time')}
          chosen={chosen?.from.toISOString() ?? null}
          onPress={(key) => {
            const bar = bars.find((each) => each.from.toISOString() === key);

            onChange(
              bar === undefined || bar === chosen
                ? { from: '', to: '' }
                : // The last one is still being written: what comes next is in it too.
                  { from: key, to: bar === bars.at(-1) ? '' : bar.to.toISOString() },
            );
          }}
        />
        {filter.view === 'live' ? null : (
          <div
            role="group"
            aria-label={t('logs.which', 'Which lines')}
            className="-ml-1 flex flex-wrap gap-1.5"
          >
            {levels.map((level) => (
              <ToggleChip
                key={level}
                label={text(LEVELS[level].name)}
                count={numberFormat().format(counts[level])}
                dot={LEVELS[level].dot}
                isOn={filter.levels.length === 0 || filter.levels.includes(level)}
                onToggle={() => {
                  onChange({ levels: toggleLevel(filter.levels, level, levels) });
                }}
              />
            ))}
          </div>
        )}
      </div>
    </HeroCard>
  );
}
