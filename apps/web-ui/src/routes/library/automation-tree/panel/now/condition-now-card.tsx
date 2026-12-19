/**
 * A condition's Now card (Appendix A.2): whether it holds right now - It holds, It does not hold,
 * or Unknown when the house cannot tell - with what it read, and a picture: the threshold bar, the
 * day with its window, the sun's day with the stretches it holds.
 */
import { useTranslation } from 'react-i18next';

import {
  isSunPhase,
  numericReadingOf,
  stateTokenOf,
  sunState,
  type ConditionNode,
  type GeoPosition,
} from '@nebulahome/contracts';
import { AppIcon, DayStrip, NowCard, ReadingBar } from '@nebulahome/ui';

import { dateTimeFormat, listFormat } from '@/i18n/formatters';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { readingOf } from '@/routes/library/automation/entity-match-fields';
import { stateLabel } from '@/routes/library/automation/state-choices';
import { clockWords, SunArc } from '@/routes/library/automation-tree/panel/fields/sun-arc';
import {
  clockOf,
  conditionHolds,
  matchHolds,
} from '@/routes/library/automation-tree/panel/now/condition-now';
import { readingBarOf } from '@/routes/library/automation-tree/panel/now/reading-scale';
import {
  hoursOf,
  startOfHouseDay,
  sunDayOf,
  useHouseNow,
} from '@/routes/library/automation-tree/panel/now/use-house-now';
import { resolveTargetView } from '@/routes/library/targets/group-entity';
import { domainNoun } from '@/routes/library/targets/target-words';

/** How finely the sun's day is sampled for the stretches a phase holds, in minutes. */
const SAMPLE_MINUTES = 5;

/**
 * The stretches of today a sun condition holds, in hours on the house's clock.
 *
 * @param condition - The sun condition.
 * @param position - Where the house stands.
 * @param now - Now.
 * @param timeZone - The house's zone.
 * @returns The stretches.
 */
function sunBands(
  condition: Extract<ConditionNode, { type: 'sun' }>,
  position: GeoPosition,
  now: Date,
  timeZone: string,
): [number, number][] {
  const start = startOfHouseDay(now, timeZone).getTime();
  const bands: [number, number][] = [];
  let open: number | null = null;

  for (let minute = 0; minute <= 24 * 60; minute += SAMPLE_MINUTES) {
    const at = new Date(start + minute * 60_000);
    const holds =
      minute < 24 * 60 &&
      isSunPhase(
        {
          phase: condition.phase,
          ...(condition.elevation === undefined ? {} : { elevation: condition.elevation }),
          ...(condition.period === undefined ? {} : { period: condition.period }),
        },
        sunState(at, position),
      );

    if (holds && open === null) {
      open = minute / 60;
    } else if (!holds && open !== null) {
      bands.push([open, minute / 60]);
      open = null;
    }
  }

  return bands;
}

/**
 * Renders a condition's Now card.
 *
 * @param props - The condition.
 * @param props.condition - The condition.
 * @returns The card.
 */
export function ConditionNow(props: { readonly condition: ConditionNode }) {
  const { condition } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const now = useHouseNow();
  const holds = conditionHolds(condition, now);
  const tone = holds === true ? 'success' : 'neutral';
  const icon = <AppIcon id={holds === true ? 'circle-check' : 'circle-minus'} size={19} />;
  const label = t('automationPanels.now.rightNow', 'Right now');
  const value =
    holds === null
      ? t('automationPanels.now.unknown', 'Unknown')
      : holds
        ? t('automationPanels.now.holds', 'It holds')
        : t('automationPanels.now.doesNotHold', 'It does not hold');

  switch (condition.type) {
    case 'entity': {
      if (condition.target.kind !== 'entity') {
        const resolved = resolveTargetView(condition.target, house.membersOf);
        const total = resolved.activeMembers.length;
        const count = resolved.activeMembers.filter(
          (member) => matchHolds(condition.match, house.stateOf(member.entityId)) === true,
        ).length;
        const nouns =
          resolved.domain === undefined
            ? t('targets.picker.tab.entities', 'Entities').toLocaleLowerCase()
            : domainNoun(resolved.domain, total);
        const qualifier =
          condition.members === 'all'
            ? t('automationPanels.now.everyOne', 'every one has to be')
            : t('automationPanels.now.oneEnough', 'one is enough');
        const body =
          condition.match.kind === 'numeric'
            ? t(
                'automationPanels.now.groupPast',
                '{{count}} of {{total}} {{nouns}} are past the line',
                {
                  count,
                  total,
                  nouns,
                },
              )
            : t(
                'automationPanels.now.groupState',
                '{{count}} of {{total}} {{nouns}} are {{state}}',
                {
                  count,
                  total,
                  nouns,
                  state: listFormat({ style: 'long', type: 'disjunction' }).format(
                    condition.match.states.map((token) => stateLabel(token, resolved.entity)),
                  ),
                },
              );

        return (
          <NowCard
            tone={tone}
            icon={icon}
            label={label}
            value={value}
            note={`${body} · ${qualifier}`}
          />
        );
      }

      const entityId = condition.target.entityId;
      const entity = house.entityOf(entityId);
      const name = house.names.entity(entityId) ?? entityId;
      const state = house.stateOf(entityId);

      if (condition.match.kind === 'numeric') {
        const reading = numericReadingOf(state) ?? null;
        const unit = readingOf(entity)?.unit ?? '';

        return (
          <NowCard
            tone={tone}
            icon={icon}
            label={label}
            value={value}
            note={t('automationPanels.now.reads', '{{entity}} reads {{reading}}.', {
              entity: name,
              reading: reading === null ? '—' : `${String(reading)} ${unit}`.trim(),
            })}
          >
            <ReadingBar
              {...readingBarOf(entity, condition.match.operator, condition.match.value, reading)}
            />
          </NowCard>
        );
      }

      const token = stateTokenOf(state);

      return (
        <NowCard
          tone={tone}
          icon={icon}
          label={label}
          value={value}
          note={t('automationPanels.now.isState', '{{entity}} is {{state}}.', {
            entity: name,
            state: token === undefined ? '—' : stateLabel(token, entity),
          })}
        />
      );
    }
    case 'time': {
      const { minutes } = clockOf(now.now, now.timeZone);
      const weekday = dateTimeFormat({ weekday: 'long', timeZone: now.timeZone }).format(now.now);
      const isWindow = condition.from !== undefined || condition.to !== undefined;
      const [fromH = 0, fromM = 0] = (condition.from ?? '00:00').split(':').map(Number);
      const [toH = 24, toM = 0] = (condition.to ?? '24:00').split(':').map(Number);

      return (
        <NowCard
          tone={tone}
          icon={icon}
          label={label}
          value={value}
          note={t('automationPanels.now.itIs', 'It is {{day}}, {{time}}.', {
            day: weekday,
            time: clockWords(minutes / 60),
          })}
        >
          {isWindow ? (
            <DayStrip
              label={t('automationPanels.now.window', 'From {{from}} to {{to}}; now {{now}}', {
                from: condition.from ?? '00:00',
                to: condition.to ?? '24:00',
                now: clockWords(minutes / 60),
              })}
              windows={[{ from: fromH * 60 + fromM, to: toH * 60 + toM }]}
              now={minutes}
            />
          ) : undefined}
        </NowCard>
      );
    }
    case 'sun': {
      if (condition.phase === 'midnight_sun' || condition.phase === 'polar_night') {
        return (
          <NowCard
            tone="neutral"
            icon={<AppIcon id="circle-minus" size={19} />}
            label={t('automationPanels.now.whereHouseIs', 'Where this house is')}
            value={t('automationPanels.now.neverHolds', 'It never holds')}
            note={t('automationPanels.now.polarState', 'A whole-day state, only near the poles.')}
          />
        );
      }

      if (now.position === null) {
        return (
          <NowCard
            tone="neutral"
            icon={icon}
            label={label}
            value={value}
            note={t('automationPanels.now.noPosition', 'The house has no position')}
          />
        );
      }

      const sun = sunState(now.now, now.position);
      const day = sunDayOf(now.position, now.now, now.timeZone);

      return (
        <NowCard
          tone={tone}
          icon={icon}
          label={label}
          value={value}
          note={t('automationPanels.now.sunAt', 'The sun is at {{elevation}}° and {{way}}.', {
            elevation: Math.round(sun.elevation),
            way: sun.isRising
              ? t('automationPanels.now.rising', 'rising')
              : t('automationPanels.now.setting', 'setting'),
          })}
        >
          {day === null ? undefined : (
            <SunArc
              label={label}
              isBare
              {...day}
              marks={[hoursOf(now.now, now.timeZone)]}
              bands={sunBands(condition, now.position, now.now, now.timeZone)}
              elevation={
                condition.phase === 'above' || condition.phase === 'below'
                  ? (condition.elevation ?? 10)
                  : null
              }
            />
          )}
        </NowCard>
      );
    }
    case 'expression': {
      const readings = Object.entries(condition.variables ?? {}).map(([name, entityId]) => {
        const reading = numericReadingOf(house.stateOf(entityId));

        return `${name} ${reading === undefined ? '—' : String(reading)}`;
      });

      return (
        <NowCard
          tone={tone}
          icon={icon}
          label={label}
          value={value}
          {...(readings.length === 0 ? {} : { note: readings.join(' · ') })}
        />
      );
    }
    case 'and':
    case 'or': {
      const count = condition.conditions.filter(
        (member) => conditionHolds(member, now) === true,
      ).length;

      return (
        <NowCard
          tone={tone}
          icon={icon}
          label={label}
          value={value}
          note={t('automationPanels.now.groupCount', '{{k}} of {{n}} hold.', {
            k: count,
            n: condition.conditions.length,
          })}
        />
      );
    }
  }
}
